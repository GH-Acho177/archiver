import asyncio
import os
import threading
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, Mock, patch

from helpers import douyin_browser as browser


class BrowserRecoveryTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.state = patch.multiple(
            browser, _SESSION_ACTIVE=True, _SESSION_ERROR=None,
            _BROWSER_PROCESS=None, _BROWSER_PORT=None,
            _PROFILE_LOCK=threading.Lock(), _LAST_ENUMERATION_END=0,
            _ACCOUNT_COOLDOWN_SECONDS=0,
        )
        self.state.start()
        self.addCleanup(self.state.stop)

    async def test_failed_start_does_not_launch_for_each_remaining_account(self):
        with patch.object(browser, '_edge_executable', return_value='edge'), \
             patch.object(browser, '_free_port', return_value=1234), \
             patch.object(browser.subprocess, 'Popen') as launch, \
             patch.object(browser, '_json_url', AsyncMock(side_effect=RuntimeError('unreachable'))), \
             patch.object(browser, '_close_browser', AsyncMock()) as close:
            for account in ('first', 'second', 'third'):
                with self.assertRaises(RuntimeError):
                    async for _ in browser.fetch_user_posts(account, profile_dir=Path.cwd()):
                        pass
            launch.assert_called_once()
            close.assert_awaited_once()
            self.assertFalse(browser._PROFILE_LOCK.locked())
            self.assertIsNone(browser._BROWSER_PORT)
            browser.begin_browser_session()
            self.assertIsNone(browser._SESSION_ERROR)

    async def test_exited_launcher_is_probed_without_opening_another_window(self):
        browser._BROWSER_PROCESS = Mock()
        browser._BROWSER_PROCESS.poll.return_value = 0
        browser._BROWSER_PORT = 1234
        with patch.object(browser.subprocess, 'Popen') as launch, \
             patch.object(browser, '_json_url', AsyncMock(side_effect=RuntimeError('unreachable'))) as probe, \
             patch.object(browser, '_close_browser', AsyncMock()):
            with self.assertRaises(RuntimeError):
                async for _ in browser.fetch_user_posts('account', profile_dir=Path.cwd()):
                    pass
            launch.assert_not_called()
            probe.assert_awaited_once()

    async def test_sync_edge_starts_headless_by_default(self):
        with patch.dict(os.environ, {"ARCHIVER_DOUYIN_HEADLESS": "1"}), \
             patch.object(browser, '_edge_executable', return_value='edge'), \
             patch.object(browser, '_free_port', return_value=1234), \
             patch.object(browser.subprocess, 'Popen') as launch, \
             patch.object(browser, '_json_url', AsyncMock(side_effect=RuntimeError('unreachable'))), \
             patch.object(browser, '_close_browser', AsyncMock()):
            with self.assertRaises(RuntimeError):
                async for _ in browser.fetch_user_posts('account', profile_dir=Path.cwd()):
                    pass
            command = launch.call_args.args[0]
            self.assertIn('--headless=new', command)
            self.assertIn('--disable-gpu', command)
            self.assertNotIn('--new-window', command)

    def test_visible_edge_mode_is_opt_in(self):
        with patch.dict(os.environ, {"ARCHIVER_DOUYIN_HEADLESS": "0"}):
            self.assertFalse(browser._headless_enabled())

    async def test_cancel_releases_profile_lock(self):
        entered = asyncio.Event()

        async def blocked(*args, **kwargs):
            entered.set()
            await asyncio.Future()
            yield []

        async def consume():
            async for _ in browser.fetch_user_posts('account'):
                pass

        with patch.object(browser, '_fetch_user_posts_locked', blocked):
            task = asyncio.create_task(consume())
            await entered.wait()
            task.cancel()
            with self.assertRaises(asyncio.CancelledError):
                await task
            self.assertFalse(browser._PROFILE_LOCK.locked())


if __name__ == '__main__':
    unittest.main()
