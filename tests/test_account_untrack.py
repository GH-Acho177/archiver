import json
import tempfile
import threading
import unittest
from contextlib import closing
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch

from viewer import app as viewer


class UntrackDeletionTests(unittest.TestCase):
    def test_only_selected_account_deleted_immediately(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            posts = [dict(key='x:a:1', platform='x', account_id='a', media=[{'token': 'one'}, {'token': 'two'}]),
                     dict(key='x:b:2', platform='x', account_id='b', media=[{'token': 'other'}]),
                     dict(key='douyin:a:3', platform='douyin', account_id='a', media=[])]
            index = SimpleNamespace(
                lock=threading.RLock(), posts=posts,
                media={'one': root / '1.jpg', 'two': root / '2.mp4', 'other': root / 'other.jpg'},
                rebuild=Mock(), refresh_background=Mock(return_value=True),
            )
            for path in index.media.values():
                path.touch()
            with patch.object(viewer, 'index', index), patch.object(viewer, 'DB_FILE', root / 'viewer.db'), patch.object(viewer, '_download_root', return_value=root):
                with closing(viewer._connect()) as db:
                    db.execute("INSERT INTO post_state(post_key,saved,viewed) VALUES ('x:a:1',0,1)")
                    db.execute("INSERT INTO deletion_queue(post_key,snapshot_json,paths_json,delete_after,status) VALUES (?,?,?,?,?)",
                               ('unrelated', '{}', json.dumps([str(root / 'other.jpg')]), '2000-01-01', 'pending'))
                    db.commit()
                self.assertEqual(viewer.queue_account_deletions('x', 'a'), 1)
                index.rebuild.assert_not_called()
                index.refresh_background.assert_called_once_with(force=True)
                with closing(viewer._connect()) as db:
                    rows = db.execute('SELECT * FROM deletion_queue').fetchall()
                    self.assertEqual(len(rows), 2)
                    selected = next(row for row in rows if row['post_key'] == 'x:a:1')
                    self.assertEqual(len(json.loads(selected['paths_json'])), 2)
                    self.assertEqual(selected['status'], 'deleted')
                    self.assertEqual(next(row for row in rows if row['post_key'] == 'unrelated')['status'], 'pending')
                    saved = db.execute("SELECT * FROM post_state WHERE post_key='x:a:1'").fetchone()
                    self.assertEqual((saved['saved'], saved['viewed'], saved['reaction']), (0, 1, 'dislike'))
                self.assertFalse(viewer._cancel_post_deletion('x:a:1'))
                self.assertFalse((root / '1.jpg').exists())
                self.assertFalse((root / '2.mp4').exists())
                self.assertTrue((root / 'other.jpg').exists())

    def test_liked_or_saved_media_survive_move_retry_and_reindex(self):
        for reaction, saved in [('like', 0), (None, 1), ('like', 1)]:
            with self.subTest(reaction=reaction, saved=saved), tempfile.TemporaryDirectory() as folder:
                root = Path(folder)
                original = root / 'account' / 'video.mp4'
                original.parent.mkdir()
                original.write_bytes(b'original media')
                post = dict(key='x:a:1', platform='x', account_id='a', post_id='1', account='Alice',
                            date='', media=[{'token': 'one'}])
                current = SimpleNamespace(lock=threading.RLock(), posts=[post], media={'one': original},
                                          refresh_background=Mock())
                with patch.object(viewer, 'index', current), patch.object(viewer, 'DB_FILE', root / 'viewer.db'), \
                     patch.object(viewer, '_download_root', return_value=root), \
                     patch.object(viewer, 'INDEX_FILE', root / 'missing.json'), \
                     patch.object(viewer, '_account_metadata', return_value=({}, {})):
                    with closing(viewer._connect()) as db:
                        db.execute('INSERT INTO post_state(post_key,reaction,saved,viewed) VALUES (?,?,?,1)',
                                   (post['key'], reaction, saved))
                        db.commit()
                    self.assertEqual(viewer.queue_account_deletions('x', 'a'), 0)
                    self.assertEqual(viewer.queue_account_deletions('x', 'a'), 0)
                    self.assertFalse(original.exists())
                    kept = list((root / '未分类').rglob('*.mp4'))
                    self.assertEqual(len(kept), 1)
                    self.assertEqual(kept[0].read_bytes(), b'original media')
                    rebuilt = viewer.ViewerIndex()
                    rebuilt._rebuild()
                    self.assertEqual([p['key'] for p in rebuilt.posts], ['x:a:1'])
                    with closing(viewer._connect()) as db:
                        state = db.execute('SELECT * FROM post_state').fetchone()
                        self.assertEqual((state['reaction'], state['saved'], state['viewed']), (reaction, saved, 1))
                        self.assertEqual(db.execute('SELECT count(*) FROM deletion_queue').fetchone()[0], 0)

    def test_outside_root_rejected_before_any_database_changes(self):
        root = Path('archive').resolve()
        index = SimpleNamespace(lock=threading.RLock(), rebuild=Mock(),
            posts=[dict(key='p', platform='x', account_id='a', media=[{'token': 'bad'}])],
            media={'bad': root.parent / 'private.txt'})
        with patch.object(viewer, 'index', index), patch.object(viewer, '_download_root', return_value=root), patch.object(viewer, '_connect') as connect:
            with self.assertRaises(ValueError):
                viewer.queue_account_deletions('x', 'a')
            connect.assert_not_called()


if __name__ == '__main__':
    unittest.main()
