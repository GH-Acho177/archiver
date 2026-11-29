import tempfile
import unittest
from pathlib import Path
from contextlib import closing
from unittest.mock import Mock, patch

from src import account_deletion as jobs


class AccountDeletionJobTests(unittest.TestCase):
    def test_enqueue_is_durable_and_does_no_filesystem_deletion(self):
        with tempfile.TemporaryDirectory() as directory, \
             patch.object(jobs.viewer, 'DB_FILE', Path(directory) / 'test.db'), \
             patch.object(jobs.viewer, 'queue_account_deletions') as delete:
            jobs.enqueue('x', 'one')
            jobs.enqueue('x', 'one')
            delete.assert_not_called()
            self.assertEqual(len(jobs.jobs()), 1)
            self.assertEqual(jobs.jobs()[0]['status'], 'queued')
            self.assertTrue(jobs.active())
            with closing(jobs.connect()) as db:
                db.execute("UPDATE account_delete_jobs SET status='deleting',done=2,total=5")
                db.commit()
            jobs.enqueue('x', 'one')
            self.assertEqual(jobs.jobs()[0]['done'], 2)

    def test_restart_requeues_interrupted_jobs_without_running_in_request(self):
        with tempfile.TemporaryDirectory() as directory, \
             patch.object(jobs.viewer, 'DB_FILE', Path(directory) / 'test.db'), \
             patch.object(jobs, '_started', False), \
             patch.object(jobs.threading, 'Thread') as thread:
            jobs.enqueue('x', 'one')
            with closing(jobs.connect()) as db:
                db.execute("UPDATE account_delete_jobs SET status='preparing'")
                db.commit()
            run = Mock()
            jobs.start_worker(run, lambda: False)
            run.assert_not_called()
            thread.return_value.start.assert_called_once()
            self.assertEqual(jobs.jobs()[0]['status'], 'queued')
            with closing(jobs.connect()) as db:
                db.execute("UPDATE account_delete_jobs SET status='error',error='locked'")
                db.commit()
            self.assertFalse(jobs.active())
            self.assertEqual(jobs.jobs()[0]['error'], 'locked')
            jobs.enqueue('x', 'one')
            self.assertEqual(jobs.jobs()[0]['status'], 'queued')
            self.assertIsNone(jobs.jobs()[0]['error'])
