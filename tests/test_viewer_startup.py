import json
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

from viewer import app as viewer


class StartupTests(unittest.TestCase):
    def test_startup_uses_cache_without_blocking_scan(self):
        index = Mock()
        index.load_cache.return_value = 7
        with patch.object(viewer, 'index', index), \
             patch.object(viewer, '_connect', return_value=Mock()), \
             patch.object(viewer, '_start_deletion_worker'), \
             patch.object(Path, 'mkdir'):
            self.assertEqual(viewer.initialize(), 7)
        index.rebuild.assert_not_called()
        index.refresh_background.assert_called_once_with(force=True)

    def test_load_cache_never_touches_media_disk(self):
        index = viewer.ViewerIndex()
        data = {'version': 1, 'root': 'archive', 'posts': [
            {'key': 'post', 'published_date': '2026-09-29', 'media': [{'token': 'abc'}]}
        ], 'media': {'abc': 'archive/video.mp4'}}
        with patch.object(viewer, '_download_root', return_value=Path('archive')), \
             patch.object(Path, 'read_text', return_value=json.dumps(data)), \
             patch.object(Path, 'stat', side_effect=AssertionError('No disk checks')), \
             patch.object(Path, 'resolve', side_effect=AssertionError('No path resolution')):
            self.assertEqual(index.load_cache(), 1)
            self.assertEqual(index.media['abc'], Path('archive/video.mp4'))

    def test_missing_or_invalid_cache_is_safe(self):
        for value in ('broken json', '{}', '{"version": 999}'):
            with patch.object(Path, 'read_text', return_value=value):
                self.assertEqual(viewer.ViewerIndex().load_cache(), 0)

    def test_first_scan_feed_reports_loading(self):
        index = viewer.ViewerIndex()
        index._refreshing = True
        with patch.object(viewer, 'index', index):
            self.assertEqual(viewer.feed(), {'items': [], 'total': 0, 'refreshing': True})

    def test_cache_written_atomically(self):
        index = viewer.ViewerIndex()
        with patch.object(Path, 'write_text') as write, \
             patch.object(Path, 'replace') as replace, \
             patch.object(viewer, '_download_root', return_value=Path('archive')):
            index.save_cache()
            self.assertEqual(json.loads(write.call_args.args[0])['version'], 1)
            replace.assert_called_once_with(viewer.CACHE_FILE)


if __name__ == '__main__':
    unittest.main()
