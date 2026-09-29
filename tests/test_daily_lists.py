import threading
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch

from viewer import app as viewer


class DailyListTests(unittest.TestCase):
    def setUp(self):
        self.states = {'seen': {'viewed': True}, 'deleted': {'reaction': 'dislike'}}
        self.index = SimpleNamespace(lock=threading.RLock(), sequences={}, rebuild=Mock(), refresh_background=Mock(return_value=False), posts=[
            dict(key='album', published_date='2026-09-28', date='2026-09-29', media=[{}, {}]),
            dict(key='video', published_date='2026-09-28', date='2026-09-29', media=[{}]),
            dict(key='seen', published_date='2026-09-28', date='2026-09-29'),
            dict(key='deleted', published_date='2026-09-28'),
            dict(key='unknown', published_date='', date='2026-09-28'),
            dict(key='today', published_date='2026-09-29'),
        ])
        self.state_patch = patch.object(viewer, '_states', lambda: self.states)
        self.index_patch = patch.object(viewer, 'index', self.index)
        self.state_patch.start()
        self.index_patch.start()
        self.addCleanup(self.state_patch.stop)
        self.addCleanup(self.index_patch.stop)

    def test_publication_date_not_download_date(self):
        self.assertEqual(viewer.daily_summary('2026-09-28'),
                         {'day': '2026-09-28', 'total': 3, 'unseen': 2})
        self.assertEqual([post['key'] for post in viewer.feed(day='2026-09-29')['items']], ['today'])

    def test_calendar_counts_posts_not_media(self):
        self.assertEqual(viewer.daily_calendar('2026-09'), {'month': '2026-09', 'refreshing': False, 'days': {
            '2026-09-28': {'total': 3, 'unseen': 2},
            '2026-09-29': {'total': 1, 'unseen': 1},
        }})
        self.assertEqual(viewer.daily_calendar('2026-10')['days'], {})
        self.index.rebuild.assert_not_called()

    def test_manual_refresh_is_background_only(self):
        self.index.refresh_background.return_value = True
        result = viewer.daily_calendar('2026-09', refresh=True)
        self.assertTrue(result['refreshing'])
        self.assertEqual(result['days']['2026-09-28']['total'], 3)
        self.index.refresh_background.assert_called_once_with(force=True)
        self.index.rebuild.assert_not_called()

    def test_background_refresh_coalesces_and_publishes(self):
        index = viewer.ViewerIndex()
        started, release, finished = threading.Event(), threading.Event(), threading.Event()
        def rebuild():
            started.set()
            release.wait(5)
            return 3
        original = index.rebuild
        def tracked():
            try:
                return original()
            finally:
                finished.set()
        with patch.object(index, '_stamp', return_value=('version',)), \
             patch.object(index, 'save_cache'), \
             patch.object(index, '_rebuild', side_effect=rebuild) as scan, \
             patch.object(index, 'rebuild', side_effect=tracked):
            try:
                self.assertTrue(index.refresh_background())
                self.assertTrue(started.wait(2))
                self.assertTrue(index.refresh_background())
                self.assertTrue(index.refresh_background(force=True))
                self.assertEqual(scan.call_count, 1)
            finally:
                release.set()
                self.assertTrue(finished.wait(2))
        self.assertEqual(index._source_stamp, ('version',))
        with patch.object(index, '_stamp', return_value=('version',)):
            # A completed index can be reused without another disk scan.
            with index.lock:
                index._refreshing = False
            self.assertFalse(index.refresh_background())

    def test_unseen_pagination_stays_stable(self):
        first = viewer.feed(day='2026-09-28', filter='unseen', seed='session', limit=1)
        self.assertEqual(first['total'], 2)
        self.assertEqual(first['items'][0]['key'], 'album')
        self.states['album'] = {'viewed': True}
        second = viewer.feed(day='2026-09-28', filter='unseen', seed='session', offset=1, limit=1)
        self.assertEqual(second['items'][0]['key'], 'video')

    def test_invalid_dates_rejected(self):
        for day in ('invalid', '2026-02-30', '2026-9-1'):
            with self.assertRaises(viewer.HTTPException):
                viewer.daily_summary(day)
        for month in ('2026-13', '2026-9', 'invalid'):
            with self.assertRaises(viewer.HTTPException):
                viewer.daily_calendar(month)

    def test_release_date_has_no_download_fallback(self):
        self.assertEqual(viewer._release_date([Path('2026-09-28_post_1.jpg')], ''), '2026-09-28')
        self.assertEqual(viewer._release_date([Path('undated.jpg')], ''), '')
        self.assertEqual(viewer._release_date([Path('2026-02-30_invalid.jpg')], ''), '')


if __name__ == '__main__':
    unittest.main()
