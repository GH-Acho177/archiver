"""Bounded, serial, opt-in availability checks. No download or deletion code."""
from __future__ import annotations

import json
import subprocess
import tempfile
import threading
import time
from datetime import date
from pathlib import Path


def classify(returncode: int, output: str) -> str:
    text = output.casefold()
    if any(word in text for word in ('429', 'rate limit', 'login required', 'sign in', 'captcha', '403', 'cookies are no longer valid')):
        return 'blocked'
    if returncode == 0:
        return 'ok'
    if any(word in text for word in ('tweet has been deleted', 'tweet does not exist', 'video has been deleted', 'video is deleted')):
        return 'gone'
    return 'unknown'


def probe(command: list[str], cancel: threading.Event, deadline: float) -> str:
    """Stop the actual child on cancellation/timeout; never leave queued probes."""
    with tempfile.TemporaryFile() as output:
        process = subprocess.Popen(command, stdout=output, stderr=subprocess.STDOUT,
                                   creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
        try:
            while process.poll() is None:
                if cancel.wait(.1) or time.monotonic() >= deadline:
                    return 'cancelled' if cancel.is_set() else 'unknown'
            output.seek(0)
            return classify(process.returncode, output.read(65536).decode('utf-8', errors='replace'))
        finally:
            if process.poll() is None:
                process.kill()
            process.wait()


class ArchiveChecks:
    def __init__(self, path: Path, read, save, command, *, batch=20, seconds=60):
        self.path, self.read, self.save, self.command = path, read, save, command
        self.batch, self.seconds = batch, seconds
        self.lock = threading.RLock()
        self.cancel = threading.Event()
        self.worker = None
        try:
            self.jobs = json.loads(path.read_text('utf-8'))
            for job in self.jobs.values():
                if job.get('running'):
                    job.update(running=False, status='paused', reason='interrupted')
        except (OSError, ValueError, AttributeError):
            self.jobs = {}

    def _persist(self):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        temporary = self.path.with_suffix('.tmp')
        temporary.write_text(json.dumps(self.jobs), 'utf-8')
        temporary.replace(self.path)

    def status(self, platform, account):
        with self.lock:
            job = dict(self.jobs.get(f'{platform}:{account}', {}))
        job.pop('attempts', None)
        return {'running': False, 'done': 0, 'total': 0, 'status': 'idle', **job}

    def start(self, platform, account):
        with self.lock:
            if self.worker and self.worker.is_alive():
                raise ValueError('Another archive check is running')
            key = f'{platform}:{account}'
            previous = self.jobs.get(key, {})
            if previous.get('retry_at', 0) > time.time():
                raise ValueError('Check paused after network errors; try again in 15 minutes')
            self.jobs[key] = dict(running=True, status='running', done=0, total=0,
                                  attempts=previous.get('attempts', {}))
            self.cancel = threading.Event()
            self._persist()
            self.worker = threading.Thread(target=self.run, args=(platform, account), daemon=True)
            self.worker.start()
        return self.status(platform, account)

    def stop(self, platform, account):
        with self.lock:
            if self.jobs.get(f'{platform}:{account}', {}).get('running'):
                self.cancel.set()
        return self.status(platform, account)

    def run(self, platform, account):
        key = f'{platform}:{account}'
        job = self.jobs[key]
        deadline = time.monotonic() + self.seconds
        errors = 0
        reason = ''
        remaining = 0
        try:
            posts = self.read(platform, account)
            candidates = []
            for pid, meta in posts.items():
                if pid.startswith('_'):
                    continue
                try:
                    fresh = meta.get('status') in ('ok', 'gone', 'missing') and (date.today() - date.fromisoformat(meta['checked'][:10])).days < 7
                except (KeyError, ValueError, TypeError):
                    fresh = False
                if not fresh:
                    candidates.append((pid, meta))
            # Resume at unattempted posts, with uncertain/old results first.
            candidates.sort(key=lambda item: (job['attempts'].get(item[0], 0), bool(item[1].get('checked')), item[1].get('checked', '')))
            job['total'] = len(candidates)
            remaining = len(candidates)
            for pid, meta in candidates[:self.batch]:
                if self.cancel.is_set() or time.monotonic() >= deadline:
                    reason = 'cancelled' if self.cancel.is_set() else 'time_limit'
                    break
                result = probe(self.command(platform, pid), self.cancel, min(deadline, time.monotonic() + 15))
                if result == 'cancelled':
                    reason = 'cancelled'
                    break
                self.save(platform, account, pid, result)
                with self.lock:
                    job['attempts'][pid] = time.time()
                    job['done'] += 1
                    job['last_checked'] = time.time()
                    self._persist()
                remaining -= 1
                errors = errors + 1 if result in ('unknown', 'blocked') else 0
                if result == 'blocked' or errors >= 3:
                    reason = 'network'
                    job['retry_at'] = time.time() + 900
                    break
                if self.cancel.wait(.5):
                    reason = 'cancelled'
                    break
            if not reason and remaining:
                reason = 'batch_limit'
        except Exception:
            reason = 'error'
        finally:
            with self.lock:
                job.update(running=False, status='paused' if reason else 'completed',
                           reason=reason, remaining=remaining)
                self._persist()
