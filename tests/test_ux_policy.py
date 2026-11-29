import ast
import asyncio
import json
from pathlib import Path
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import AsyncMock, Mock, patch

from src.bandwidth import BandwidthLimiter, pace_downloader


class ResourceSettingsTests(TestCase):
    def test_low_resource_overrides_are_effective_only_not_persisted(self):
        tree = ast.parse(Path('src/api.py').read_text('utf-8'))
        method = next(node for cls in tree.body if isinstance(cls, ast.ClassDef)
                      for node in cls.body if isinstance(node, ast.FunctionDef) and node.name == '_load_settings')
        namespace = {'Path': Path, 'json': json, 'SETTINGS_FILE': 'settings.json'}
        exec(compile(ast.Module(body=[method], type_ignores=[]), 'settings', 'exec'), namespace)
        original = {'parallel_workers': 8, 'per_account_workers': 4, 'low_resource_sync': True}
        with patch.object(Path, 'read_text', return_value=json.dumps(original)):
            settings = namespace['_load_settings'](None)
        self.assertEqual((settings['parallel_workers'], settings['per_account_workers'], settings['bandwidth_kib']), (1, 1, 2048))
        self.assertEqual(original['parallel_workers'], 8)

    def test_pacing_reserves_shared_bandwidth_and_is_cancellable(self):
        limiter = BandwidthLimiter(1)
        with patch('src.bandwidth.time.monotonic', return_value=100):
            self.assertEqual(limiter.reserve(1024), 1)
            self.assertEqual(limiter.reserve(1024), 2)
            self.assertFalse(limiter.wait(1024, lambda: True))
        self.assertEqual(BandwidthLimiter().reserve(100000), 0)

    def test_f2_adapter_keeps_writer_and_download_arguments(self):
        file = SimpleNamespace(write=AsyncMock())
        async def download(request, writer, length, task):
            await writer.write(b'chunk')
            return 'done'
        downloader = SimpleNamespace(_download_chunks=download)
        pace_downloader(downloader, 1024)
        self.assertEqual(asyncio.run(downloader._download_chunks('request', file, 5, 'task')), 'done')
        file.write.assert_awaited_once_with(b'chunk')
