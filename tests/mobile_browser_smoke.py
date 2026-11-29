"""Optional headless Edge smoke check; serves only mock data on loopback."""
import sys
import threading
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from fastapi.responses import Response
from playwright.sync_api import sync_playwright
from viewer import mobile


def main():
    service = mobile.MobileService()
    post = {'key': 'test', 'account': 'Test account', 'account_id': 'test', 'platform': 'x',
            'title': 'Mobile preview', 'date': '2026-09-30', 'state': {},
            'media': [{'token': 'preview', 'kind': 'image'}]}
    index = SimpleNamespace(lock=threading.RLock(), posts=[post])
    output = Path('build/mobile-smoke')
    output.mkdir(parents=True, exist_ok=True)
    errors = []
    with patch.object(mobile, 'lan_addresses', return_value=['127.0.0.1']), \
         patch.object(mobile, 'is_lan', return_value=True), \
         patch.object(mobile.viewer, 'index', index), \
         patch.object(mobile.viewer, '_states', return_value={}), \
         patch.object(mobile.viewer, 'feed', return_value={'items': [post], 'total': 1}), \
         patch.object(mobile.viewer, 'accounts_list', return_value={'accounts': [{**post, 'posts': 1, 'group': ''}]}), \
         patch.object(mobile.viewer, 'daily_calendar', return_value={'days': {'2026-09-30': {'total': 1, 'unseen': 1}}, 'refreshing': False}), \
         patch.object(mobile.viewer, 'update_state', return_value={'state': {'viewed': True, 'saved': True, 'reaction': 'like'}}), \
         patch.object(mobile.viewer, 'media', return_value=Response('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="900"><rect width="600" height="900" fill="#164653"/><circle cx="300" cy="400" r="180" fill="#40b9aa"/></svg>', media_type='image/svg+xml')):
        try:
            status = service.start('127.0.0.1')
            with sync_playwright() as playwright:
                browser = playwright.chromium.launch(channel='msedge', headless=True)
                context = browser.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
                page = context.new_page()
                page.on('pageerror', lambda error: errors.append(str(error)))
                page.goto(status['url'])
                page.locator('#pin').fill(status['pin'])
                page.locator('#pairButton').click()
                page.locator('#grid button').wait_for()
                assert page.locator('video').count() == 0
                page.screenshot(path=str(output / 'library.png'))
                page.locator('#grid button').click()
                page.locator('#media img').wait_for()
                page.screenshot(path=str(output / 'player.png'))
                page.locator('#like').click()
                page.wait_for_function("document.getElementById('like').getAttribute('aria-pressed') === 'true'")
                page.locator('#person').click()
                page.wait_for_function("document.getElementById('heading').textContent === 'Test account'")
                page.locator('[data-view="daily"]').click()
                page.locator('#days button').first.wait_for()
                assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
                page.screenshot(path=str(output / 'calendar.png'))
                service.stop()
                page.locator('[data-view="all"]').click()
                browser.close()
            assert not errors, errors
            print('Mobile browser smoke passed: pairing, grid, player, shared state, account navigation, calendar, layout.')
        finally:
            service.stop()
            if service.thread:
                service.thread.join(4)


if __name__ == '__main__':
    main()
