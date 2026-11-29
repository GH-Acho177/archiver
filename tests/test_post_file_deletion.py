import tempfile
import threading
import unittest
from contextlib import closing
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch

from viewer import app as viewer


class PostFileDeletionTests(unittest.TestCase):
    def test_whole_post_files_removed_after_grace_period(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            media = {name: root / name for name in ('one.jpg', 'two.mp4', 'keep.jpg')}
            for path in media.values():
                path.touch()
            post = {'key': 'x:a:1', 'media': [{'token': 'one.jpg'}, {'token': 'two.mp4'}]}
            index = SimpleNamespace(lock=threading.RLock(), media=media, rebuild=Mock())
            with patch.object(viewer, 'index', index), patch.object(viewer, 'DB_FILE', root / 'viewer.db'), patch.object(viewer, '_download_root', return_value=root):
                viewer._queue_post_deletion(post)
                viewer._process_due_deletions()
                self.assertTrue(media['one.jpg'].exists())
                self.assertTrue(media['two.mp4'].exists())
                viewer._process_due_deletions(force=True)
                self.assertFalse(media['one.jpg'].exists())
                self.assertFalse(media['two.mp4'].exists())
                self.assertTrue(media['keep.jpg'].exists())
                with closing(viewer._connect()) as db:
                    self.assertEqual(db.execute('SELECT status FROM deletion_queue').fetchone()[0], 'deleted')

    def test_locked_file_is_reported_as_error_not_deleted(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            path = root / 'locked.mp4'
            path.touch()
            index = SimpleNamespace(lock=threading.RLock(), media={'video': path}, rebuild=Mock())
            with patch.object(viewer, 'index', index), patch.object(viewer, 'DB_FILE', root / 'viewer.db'), patch.object(viewer, '_download_root', return_value=root):
                viewer._queue_post_deletion({'key': 'x:a:1', 'media': [{'token': 'video'}]})
                with patch.object(Path, 'unlink', side_effect=PermissionError('File is in use')):
                    viewer._process_due_deletions(force=True)
                self.assertTrue(path.exists())
                with closing(viewer._connect()) as db:
                    row = db.execute('SELECT status, error FROM deletion_queue').fetchone()
                    self.assertEqual(row['status'], 'error')
                    self.assertIn('File is in use', row['error'])
