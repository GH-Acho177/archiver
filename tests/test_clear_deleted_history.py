import json
import tempfile
import threading
import unittest
from pathlib import Path
from contextlib import closing
from types import SimpleNamespace
from unittest.mock import patch
from viewer import app as viewer
from src import sync_exclusions


class ClearDeletedHistoryTests(unittest.TestCase):
    def test_clear_hides_only_completed_and_keeps_exclusions_and_files(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            retained = root / 'keep.jpg'
            retained.touch()
            index = SimpleNamespace(lock=threading.RLock(), posts=[], sequences={'old': []})
            with patch.object(viewer, 'DB_FILE', root / 'viewer.db'), \
                 patch.object(viewer, 'index', index), patch.object(sync_exclusions, 'CONFIG_DIR', root):
                with closing(viewer._connect()) as db:
                    for post_id, status in [('1','deleted'), ('2','pending'), ('3','error'), ('4','deleting')]:
                        post = dict(key=f'x:a:{post_id}', platform='x', account_id='a', post_id=post_id, media=[])
                        db.execute('INSERT INTO deletion_queue(post_key,snapshot_json,paths_json,delete_after,status) VALUES (?,?,?,?,?)',
                                   (post['key'], json.dumps(post), json.dumps([str(retained)]), '2099-01-01', status))
                    db.commit()
                self.assertEqual(viewer.clear_deletion_history(), {'cleared': 1})
                self.assertEqual(viewer.clear_deletion_history(), {'cleared': 0})
                self.assertTrue(retained.exists())
                self.assertEqual(sync_exclusions.excluded_post_ids('x'), {'1','2','3','4'})
                self.assertEqual(index.sequences, {})
                with closing(viewer._connect()) as db:
                    rows = db.execute('SELECT status,history_hidden FROM deletion_queue').fetchall()
                self.assertEqual(dict(rows), {'deleted':1,'pending':0,'error':0,'deleting':0})
                response = viewer.feed(filter='disliked', order='newest')
                self.assertEqual([post['post_id'] for post in response['items']], ['3'])
