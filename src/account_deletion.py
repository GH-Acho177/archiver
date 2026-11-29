"""Durable account-deletion jobs; all disk scans and removals run off-request."""
import threading
from contextlib import closing
from viewer import app as viewer

_wake = threading.Event()
_worker_lock = threading.Lock()
_started = False


def connect():
    db = viewer._connect()
    db.execute('''CREATE TABLE IF NOT EXISTS account_delete_jobs (
        platform TEXT NOT NULL, account_id TEXT NOT NULL,
        status TEXT NOT NULL, error TEXT, done INTEGER NOT NULL DEFAULT 0,
        total INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY(platform, account_id))''')
    if 'account' not in {row[1] for row in db.execute('PRAGMA table_info(account_delete_jobs)')}:
        db.execute("ALTER TABLE account_delete_jobs ADD COLUMN account TEXT NOT NULL DEFAULT ''")
        db.commit()
    return db


def jobs():
    with viewer.db_lock, closing(connect()) as db:
        return [dict(row) for row in db.execute('SELECT * FROM account_delete_jobs')]


def active():
    return any(job['status'] in ('queued', 'preparing', 'deleting') for job in jobs())


def enqueue(platform, account_id):
    with viewer.index.lock:
        name = next((post.get('account', '') for post in viewer.index.posts
                     if post['platform'] == platform and post['account_id'] == account_id), '')
    with viewer.db_lock, closing(connect()) as db:
        db.execute('''INSERT INTO account_delete_jobs(platform,account_id,status)
            VALUES (?,?,'queued') ON CONFLICT(platform,account_id) DO UPDATE SET
            status='queued',error=NULL,done=0,total=0
            WHERE account_delete_jobs.status IN ('completed','error')''', (platform, account_id))
        if name:
            db.execute('UPDATE account_delete_jobs SET account=? WHERE platform=? AND account_id=?', (name, platform, account_id))
        db.commit()
    _wake.set()


def start_worker(run, busy):
    global _started
    with _worker_lock:
        if _started:
            return
        with viewer.db_lock, closing(connect()) as db:
            db.execute("UPDATE account_delete_jobs SET status='queued' WHERE status IN ('preparing','deleting')")
            db.commit()
        _started = True

    def work():
        while True:
            _wake.wait(1)
            _wake.clear()
            if busy():
                continue
            for job in jobs():
                if job['status'] != 'queued' or busy():
                    continue
                def update(status, done=0, total=0, error=None):
                    with viewer.db_lock, closing(connect()) as db:
                        db.execute('UPDATE account_delete_jobs SET status=?,done=?,total=?,error=? WHERE platform=? AND account_id=?',
                                   (status, done, total, error, job['platform'], job['account_id']))
                        db.commit()
                try:
                    update('preparing')
                    count = run(job['platform'], job['account_id'],
                                lambda done, total: update('deleting', done, total))
                    update('completed', count, count)
                except Exception as exc:
                    update('error', error=str(exc))
    threading.Thread(target=work, name='account-delete-jobs', daemon=True).start()
