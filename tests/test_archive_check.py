import ast
import json
import sys
import tempfile
import threading
import time
import unittest
from datetime import date
from pathlib import Path
from unittest.mock import patch

from src.archive_check import ArchiveChecks, classify, probe


class ArchiveCheckTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path = Path(self.tmp.name) / 'checks.json'
        self.posts = {str(i): {'status': 'unchecked'} for i in range(25)}
        self.saved = []

    def save(self, platform, account, pid, result):
        self.saved.append((pid, result))
        if result == 'ok':
            self.posts[pid].update(status='ok', checked=date.today().isoformat())

    def manager(self, **kwargs):
        return ArchiveChecks(self.path, lambda *_: self.posts, self.save, lambda *_: ['unused'], **kwargs)

    def run_job(self, manager, result='ok'):
        with patch('src.archive_check.probe', return_value=result), patch.object(manager.cancel, 'wait', return_value=False):
            manager.jobs.setdefault('x:a', {'running': True, 'done': 0, 'total': 0, 'attempts': {}})
            manager.run('x', 'a')

    def test_bounded_batch_and_resume_after_restart(self):
        manager = self.manager()
        self.run_job(manager)
        self.assertEqual(len(self.saved), 20)
        self.assertEqual(manager.status('x', 'a')['reason'], 'batch_limit')
        restarted = self.manager()
        restarted.jobs['x:a']['done'] = 0
        self.run_job(restarted)
        self.assertEqual(len(self.saved), 25)
        self.assertEqual(len({pid for pid, _ in self.saved}), 25)
        self.assertEqual(restarted.status('x', 'a')['status'], 'completed')

    def test_network_circuit_breaker_and_cooldown(self):
        manager = self.manager()
        self.run_job(manager, 'unknown')
        self.assertEqual(len(self.saved), 3)
        self.assertEqual(manager.status('x', 'a')['reason'], 'network')
        with self.assertRaises(ValueError):
            manager.start('x', 'a')

    def test_authentication_pauses_immediately(self):
        manager = self.manager()
        self.run_job(manager, 'blocked')
        self.assertEqual(len(self.saved), 1)

    def test_cancel_and_time_budget_do_not_start_probe(self):
        for cancelled in (True, False):
            manager = self.manager(seconds=0 if not cancelled else 60)
            if cancelled:
                manager.cancel.set()
            with patch('src.archive_check.probe') as mocked:
                manager.jobs['x:a'] = {'running': True, 'done': 0, 'total': 0, 'attempts': {}}
                manager.run('x', 'a')
                mocked.assert_not_called()
            self.assertEqual(manager.status('x', 'a')['done'], 0)

    def test_child_is_stopped_on_deadline(self):
        started = time.monotonic()
        result = probe([sys.executable, '-c', 'import time;time.sleep(20)'], threading.Event(), started + .2)
        self.assertEqual(result, 'unknown')
        self.assertLess(time.monotonic() - started, 3)

    def test_ambiguous_errors_are_not_deletions(self):
        for text in ('private', 'unavailable', '404', 'not found', 'suspended', 'TweetUnavailable'):
            self.assertEqual(classify(1, text), 'unknown')
        self.assertEqual(classify(1, '429 rate limit'), 'blocked')
        self.assertEqual(classify(1, 'Tweet has been deleted'), 'gone')

    def test_failed_check_preserves_confirmed_status_and_never_downloads(self):
        tree = ast.parse(Path('src/api.py').read_text('utf-8'))
        node = next(n for n in tree.body if getattr(n, 'name', '') == '_save_check_result')
        data = {'x': {'a': {'1': {'status': 'ok', 'checked': '2026-11-20', 'file': 'kept.mp4'}}}}
        namespace = {'_post_index_lock': threading.RLock(), '_load_post_index': lambda: data, '_save_post_index': lambda _: None}
        exec(compile(ast.Module(body=[node], type_ignores=[]), '<test>', 'exec'), namespace)
        namespace['_save_check_result']('x', 'a', '1', 'blocked')
        self.assertEqual(data['x']['a']['1']['status'], 'ok')
        self.assertEqual(data['x']['a']['1']['checked'], '2026-11-20')
        self.assertTrue(data['x']['a']['1']['check_error'])
        self.assertNotIn('_download_missing_after_check', Path('src/api.py').read_text('utf-8'))


if __name__ == '__main__':
    unittest.main()
