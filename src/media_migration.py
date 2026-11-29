"""Copy and verify an archive before committing its new location."""
import hashlib
import json
import shutil
import threading
from pathlib import Path


def digest(path):
    result = hashlib.sha256()
    with path.open('rb') as stream:
        for block in iter(lambda: stream.read(4 * 1024 * 1024), b''):
            result.update(block)
    return result.digest()


def remap(value, source, target):
    if isinstance(value, dict):
        return {key: remap(item, source, target) for key, item in value.items()}
    if isinstance(value, list):
        return [remap(item, source, target) for item in value]
    if isinstance(value, str):
        try:
            path = Path(value)
            if path.is_absolute() and path.is_relative_to(source):
                return str(target / path.relative_to(source))
        except (OSError, ValueError):
            pass
    return value


def copy_archive(source, target, progress):
    source, target = source.resolve(), target.resolve()
    if not source.is_dir() or target == source or target.is_relative_to(source) or source.is_relative_to(target):
        raise ValueError('Source and destination must be separate folders')
    target.mkdir(parents=True, exist_ok=True)
    files = []
    for path in source.rglob('*'):
        if path.is_symlink() or getattr(path, 'is_junction', lambda: False)():
            raise ValueError('Linked folders/files are not supported')
        if path.is_file():
            files.append(path)
    total = sum(path.stat().st_size for path in files)
    required = sum(path.stat().st_size for path in files if not (target / path.relative_to(source)).exists())
    if shutil.disk_usage(target).free < required:
        raise ValueError('Not enough free space at destination')
    done = 0
    for path in files:
        destination = target / path.relative_to(source)
        destination.parent.mkdir(parents=True, exist_ok=True)
        if destination.exists():
            if not destination.is_file() or digest(path) != digest(destination):
                raise ValueError(f'Destination conflict: {destination.name}')
        else:
            temporary = destination.with_name(destination.name + '.archiver-migration-part')
            shutil.copy2(path, temporary)
            if digest(path) != digest(temporary):
                raise OSError(f'Verification failed: {path.name}')
            temporary.replace(destination)
        done += path.stat().st_size
        progress.update(done=done, total=total, files=len(files))
    return files


def install(app):
    from fastapi import HTTPException
    from fastapi.responses import JSONResponse
    import importlib
    api = importlib.import_module('src.api')
    progress = {'running': False, 'status': 'idle', 'done': 0, 'total': 0}
    guard = threading.Lock()

    @app.middleware('http')
    async def protect_migration(request, call_next):
        if progress['running'] and request.method not in ('GET', 'HEAD', 'OPTIONS'):
            return JSONResponse({'detail': 'Media migration is running'}, status_code=409)
        return await call_next(request)

    @app.get('/api/media-migration')
    def status():
        return dict(progress)

    def run(source, target):
        from contextlib import closing
        viewer = importlib.import_module('viewer.app')
        backups = {}
        committed = False
        try:
            # Stop writers while copying; reads use the existing state snapshot.
            with api._post_index_lock, viewer.index._rebuild_lock, viewer.db_lock, closing(viewer._connect()) as connection:
                files = copy_archive(source, target, progress)
                progress.update(status='updating_index')
                for path in (Path(api.POST_INDEX_FILE), Path(api.UPDATE_HISTORY_FILE), Path(api.DOWNLOAD_PATH_FILE)):
                    backups[path] = path.read_bytes() if path.exists() else None
                backup_dir = api.CONFIG_DIR / 'media-migration-backup'
                backup_dir.mkdir(exist_ok=True)
                for path, content in backups.items():
                    if content is not None:
                        (backup_dir / path.name).write_bytes(content)
                for table, columns in [('retained_posts', ['snapshot_json']), ('deletion_queue', ['snapshot_json', 'paths_json'])]:
                    for row in connection.execute(f'SELECT * FROM {table}').fetchall():
                        for column in columns:
                            updated = json.dumps(remap(json.loads(row[column]), source, target), ensure_ascii=False)
                            connection.execute(f'UPDATE {table} SET {column}=? WHERE post_key=?', (updated, row['post_key']))
                # Path-derived IDs need the same state key at the new location.
                for post in viewer.index.posts:
                    for media in post['media']:
                        media_path = media.get('path') or viewer.index.media.get(media.get('token'))
                        if media_path is None:
                            continue
                        old = Path(media_path)
                        if old.is_relative_to(source) and post['post_id'] == hashlib.sha256(str(old).encode()).hexdigest()[:16]:
                            new_id = hashlib.sha256(str(target / old.relative_to(source)).encode()).hexdigest()[:16]
                            new_key = f"{post['platform']}:{post['account_id']}:{new_id}"
                            for table in ('post_state', 'retained_posts', 'deletion_queue'):
                                connection.execute(f'UPDATE {table} SET post_key=? WHERE post_key=?', (new_key, post['key']))
                            break
                for path in (Path(api.POST_INDEX_FILE), Path(api.UPDATE_HISTORY_FILE)):
                    if backups[path] is not None:
                        temporary = path.with_suffix('.migration-tmp')
                        temporary.write_text(json.dumps(remap(json.loads(backups[path]), source, target), ensure_ascii=False), 'utf-8')
                        temporary.replace(path)
                Path(api.DOWNLOAD_PATH_FILE).write_text(str(target), 'utf-8')
                connection.commit()
                committed = True
            progress.update(status='rebuilding_index')
            viewer.index.rebuild()
            progress.update(status='verifying', done=0)
            # Only remove the exact files that were copied and verified.
            for path in files:
                if digest(path) != digest(target / path.relative_to(source)):
                    raise OSError('Source changed; original files retained')
                progress['done'] += path.stat().st_size
            progress.update(status='cleaning', done=0, total=len(files))
            for path in files:
                path.unlink()
                progress['done'] += 1
            progress.update(status='completed', error='')
        except Exception as error:
            if not committed:
                for path, content in backups.items():
                    if content is not None:
                        path.write_bytes(content)
            progress.update(status='error', error=str(error), switched=committed)
        finally:
            api.state.running = False
            api.state.status = 'Idle'
            progress['running'] = False
            guard.release()

    @app.post('/api/media-migration')
    def start(target: str):
        from src.account_deletion import jobs
        if api.state.running or any(job['status'] in ('queued', 'preparing', 'deleting') for job in jobs()) or not guard.acquire(blocking=False):
            raise HTTPException(409, 'Wait for active tasks to finish')
        source = api.state._download_root().resolve()
        destination = Path(target).expanduser()
        if not destination.is_absolute() or destination.resolve() == source or destination.resolve().is_relative_to(source) or source.is_relative_to(destination.resolve()):
            guard.release()
            raise HTTPException(400, 'Choose a separate absolute destination folder')
        api.state.running = True
        api.state.status = 'Migrating media'
        progress.update(running=True, status='copying', done=0, total=0, source=str(source), target=str(destination.resolve()), error='')
        threading.Thread(target=run, args=(source, destination.resolve()), daemon=True).start()
        return dict(progress)
