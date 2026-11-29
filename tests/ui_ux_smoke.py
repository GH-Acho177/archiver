"""Real React UI regression for load failures, settings and task recovery."""
import json
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
screenshots = ROOT / 'build' / 'ux-review'
screenshots.mkdir(parents=True, exist_ok=True)
settings_fail = True
settings = {'low_resource_sync': False, 'parallel_workers': 3, 'download_path': 'E:/Archive'}
job = {'platform': 'x', 'account_id': 'a', 'account': 'Alice', 'status': 'error', 'error': 'Locked test file', 'done': 0, 'total': 2, 'kept': 1}
errors = []
logs_requested = []


def route_request(route):
    global settings
    path = urlsplit(route.request.url).path
    if path == '/viewer/':
        route.fulfill(content_type='text/html', body='<html><body>Viewer</body></html>')
        return
    if path.startswith('/api/') or path.startswith('/viewer/api/'):
        if path == '/api/settings':
            if settings_fail:
                route.fulfill(status=503, body='Settings temporarily unavailable')
                return
            if route.request.method == 'PUT':
                settings.update(route.request.post_data_json)
            data = settings
        elif path.startswith('/api/cookies/'):
            data = {'content': ''}
        elif path == '/api/accounts':
            data = {'creators': [], 'entries': [{'id': 'one', 'platform': 'x', 'handle': 'Alice|a', 'creator_id': None}]}
        elif path == '/api/accounts/untrack-preview':
            data = {'keep': 1, 'delete': 2, 'total': 3, 'refreshing': False}
        elif path == '/api/accounts/deletion-jobs':
            data = [job]
        elif path == '/api/accounts/delete-local':
            job.update(status='queued', error=None)
            route.fulfill(status=204)
            return
        elif path == '/api/logs':
            logs_requested.append(path)
            data = {'last': 0, 'events': []}
        elif path == '/api/history':
            data = []
        elif path == '/api/status':
            data = {'running': False, 'progress': [], 'status': 'stopped', 'mode': 'update', 'from_days': 0,
                    'tracking': 1, 'total_downloads': 0, 'version': 'test', 'scheduler_active': False, 'next_sync_at': 0}
        else:
            data = {'accounts': [], 'enabled': False, 'addresses': [], 'monitors': [], 'status': 'stopped', 'token_set': False, 'days': {}}
        route.fulfill(content_type='application/json', body=json.dumps(data))
        return
    target = ROOT / 'ui' / 'dist' / path.lstrip('/')
    route.fulfill(path=str(target if target.is_file() else ROOT / 'ui' / 'dist' / 'index.html'))


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(channel='msedge', headless=True)
    page = browser.new_page(viewport={'width': 1440, 'height': 1000})
    page.set_default_timeout(8000)
    page.on('pageerror', lambda error: (errors.append(str(error)), print(error, flush=True)))
    page.route('**/*', route_request)
    page.goto('http://localhost:59997')
    page.locator('iframe').wait_for()
    assert not logs_requested, 'Inactive sync page must not poll logs'
    page.locator('.studio-nav').get_by_role('button', name='Settings', exact=True).click()
    page.get_by_role('button', name='Retry loading settings').wait_for()
    assert page.get_by_role('button', name='Save', exact=True).count() == 0
    settings_fail = False
    page.get_by_role('button', name='Retry loading settings').click()
    page.get_by_label('Low resource sync', exact=False).check()
    page.get_by_text('Unsaved changes', exact=True).wait_for()
    page.get_by_role('button', name='Save', exact=True).click()
    page.get_by_text('Settings saved', exact=True).wait_for()
    assert settings['low_resource_sync'] is True
    assert page.get_by_role('button', name='Save', exact=True).count() == 1
    assert page.get_by_text('Theme, language, download folder, mobile access and mirror settings apply immediately.', exact=False).count() == 0
    page.screenshot(path=str(screenshots / 'settings-dark.png'))
    page.get_by_role('button', name='Light', exact=True).click()
    page.wait_for_function("document.documentElement.dataset.theme === 'light'")
    page.wait_for_timeout(300)
    assert page.locator('body').evaluate("el => getComputedStyle(el).color") == 'rgb(34, 34, 39)'
    page.screenshot(path=str(screenshots / 'settings-light.png'))
    page.get_by_role('button', name='Dark', exact=True).click()
    page.locator('.studio-nav').get_by_role('button', name='Accounts', exact=True).click()
    page.get_by_role('heading', name='Accounts', exact=True).wait_for()
    page.screenshot(path=str(screenshots / 'accounts-dark.png'))
    page.get_by_role('button', name='Untrack account', exact=True).first.click()
    dialog = page.locator('dialog[open]')
    dialog.get_by_text('Keep 1 posts · Delete 2 posts', exact=True).wait_for()
    assert dialog.get_by_role('button', name='Untrack', exact=True).is_enabled()
    page.keyboard.press('Escape')
    assert dialog.count() == 0
    assert not page.get_by_role('button', name='Background tasks', exact=False).is_visible()
    page.locator('.task-dock').hover()
    page.get_by_text('Locked test file', exact=True).wait_for()
    page.get_by_role('button', name='Retry task', exact=True).click()
    page.mouse.move(700, 300)
    page.mouse.move(30, 970)
    page.get_by_text('Queued', exact=True).wait_for()
    assert job['status'] == 'queued'
    page.mouse.move(700, 300)
    assert not page.get_by_role('button', name='Background tasks', exact=False).is_visible()
    page.locator('.task-dock').hover()
    page.get_by_role('button', name='Close', exact=True).click()
    page.evaluate("dispatchEvent(new CustomEvent('archiver:open-viewer',{detail:'daily:2026-11-15:all:first'}))")
    page.wait_for_function("document.querySelector('iframe').src.includes('session=first')")
    page.evaluate("dispatchEvent(new CustomEvent('archiver:open-viewer',{detail:'daily:2026-11-15:all:second'}))")
    page.wait_for_function("document.querySelector('iframe').src.includes('session=second')")
    assert not errors, errors
    browser.close()
print('Settings load protection/save feedback, untrack counts, task retry and inactive log polling passed.')
