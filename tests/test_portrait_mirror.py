import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock, patch

from viewer.portrait_mirror import PortraitMirror, valid_state


class PortraitMirrorTests(unittest.TestCase):
    def test_only_local_indexed_media_allowed(self):
        origin = 'http://127.0.0.1:5173'
        for url in ['https://example.org/a.mp4', origin+'/api/settings',
                    'file:///C:/private.jpg', 'http://127.0.0.1:8888/viewer/api/media/abc']:
            self.assertFalse(valid_state(dict(visible=True, src=url), origin)['visible'])
        state = dict(visible=True, src=origin+'/viewer/api/media/abc')
        self.assertEqual(valid_state(state, origin), state)
        self.assertEqual(valid_state(None, origin), {'visible': False})

    def test_disabled_default_and_preference_roundtrip(self):
        with tempfile.TemporaryDirectory() as directory, patch('viewer.portrait_mirror.threading.Thread'), \
                patch('viewer.portrait_mirror.monitors', return_value=[{'id': 'main'}, {'id': 'side'}]):
            controller = PortraitMirror(lambda: None, 'http://127.0.0.1:5173', Path(directory))
            self.assertFalse(controller.enabled)
            controller.configure(True, 'side')
            restored = PortraitMirror(lambda: None, controller.origin, Path(directory))
            self.assertTrue(restored.enabled)
            self.assertEqual(restored.monitor, 'side')
            self.assertEqual(json.loads(controller.path.read_text())['monitor'], 'side')
            with self.assertRaises(ValueError):
                controller.configure(True, 'missing')
            self.assertEqual(controller.monitor, 'side')
            with patch('viewer.portrait_mirror.monitors', return_value=[]):
                controller.configure(False, 'side')
            self.assertFalse(controller.enabled)

    def test_dismiss_and_shutdown_are_safe(self):
        with tempfile.TemporaryDirectory() as directory, patch('viewer.portrait_mirror.threading.Thread'):
            main = Mock()
            controller = PortraitMirror(lambda: main, 'http://127.0.0.1:5173', Path(directory))
            controller.update(dict(visible=True, src=controller.origin+'/viewer/api/media/one'))
            controller.command('close')
            self.assertEqual(controller.dismissed, controller.state['src'])
            main.evaluate_js.assert_not_called()
            controller.update(dict(visible=True, src=controller.origin+'/viewer/api/media/two'))
            self.assertIsNone(controller.dismissed)
            controller.command('seek', 5)
            self.assertIn('archiver:mirror-command', main.evaluate_js.call_args.args[0])
            controller.window = Mock()
            controller.close()
            controller.close()
            controller.window.destroy.assert_called_once()
