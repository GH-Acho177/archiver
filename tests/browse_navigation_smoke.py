"""Headless navigation regression using mocked APIs and an instrumented iframe."""
import json
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
loads = []
deletion_jobs = [{'platform': 'x', 'account_id': 'old-job', 'status': 'completed', 'done': 1, 'total': 1, 'error': None}]

def route_request(route):
    path = urlsplit(route.request.url).path
    if path == '/viewer/':
        loads.append(route.request.url)
        route.fulfill(content_type='text/html', body='''<html><body style="height:4000px">
          <script>window.marker=crypto.randomUUID();window.active=null;
          addEventListener('message',e=>{if(e.data.type==='archiver:viewer-active')window.active=e.data.active;});</script>
          <p>Preserved viewer</p></body></html>''')
    elif path.startswith('/api/') or path.startswith('/viewer/api/'):
        data = {'creators': [], 'entries': [{'id': 'test', 'platform': 'x', 'handle': 'Sample account|sample', 'creator_id': None}]} if path == '/api/accounts' else {
            'running': False, 'total_downloads': 0, 'accounts': [], 'days': {}, 'items': [], 'total': 0,
            'status': 'stopped', 'history': [], 'logs': [], 'addresses': [], 'enabled': False}
        if path.endswith('/deletion-jobs'):
            data = deletion_jobs
        if path.endswith('/untrack-preview'):
            data = {'keep': 1, 'delete': 2, 'refreshing': False}
        if path == '/api/history':
            data = []
        if path == '/api/logs':
            data = {'last': 0, 'events': []}
        route.fulfill(content_type='application/json', body=json.dumps(data))
    else:
        target = root / 'ui' / 'dist' / path.lstrip('/')
        route.fulfill(path=str(target if target.is_file() else root / 'ui' / 'dist' / 'index.html'))

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(channel='msedge', headless=True)
    page = browser.new_page()
    page.set_default_timeout(8000)
    page.on('pageerror', lambda error: print('Browser error:', error, flush=True))
    page.route('**/*', route_request)
    page.goto('http://localhost:59999')
    page.locator('iframe').wait_for()
    frame = page.frames[1]
    frame.wait_for_function('window.active === true')
    marker = frame.evaluate('window.marker')
    frame.evaluate('window.scrollTo(0, 600)')
    position = frame.evaluate('window.scrollY')
    for _ in range(2):
        page.locator('.studio-nav').get_by_role('button', name='Settings', exact=True).click()
        frame.wait_for_function('window.active === false')
        page.locator('.studio-nav button').nth(0).click()
        frame.wait_for_function('window.active === true')
        assert frame.evaluate('window.marker') == marker
        assert frame.evaluate('window.scrollY') == position
    assert len(loads) == 1, loads
    page.evaluate("dispatchEvent(new CustomEvent('archiver:open-viewer',{detail:'daily:2026-10-08:all'}))")
    frame.wait_for_url('**/viewer/?*day=2026-10-08*')
    frame.wait_for_function('window.active === true')
    marker = frame.evaluate('window.marker')
    page.locator('.studio-nav').get_by_role('button', name='Settings', exact=True).click()
    frame.wait_for_function('window.active === false')
    page.locator('.studio-nav button').nth(0).click()
    frame.wait_for_function('window.active === true')
    assert frame.evaluate('window.marker') == marker
    assert len(loads) == 2, loads
    page.locator('.studio-nav button').nth(1).click()
    page.get_by_text('Sample account', exact=True).first.dblclick()
    frame.wait_for_url('**/viewer/?*account=x%3Asample*')
    frame.wait_for_function('window.active === true')
    first_account_url = frame.url
    frame.evaluate("parent.postMessage({type:'archiver:back'},'*')")
    frame.wait_for_function('window.active === false')
    page.wait_for_function("document.querySelector('.studio-nav [aria-current]').textContent.includes('Accounts')")
    page.get_by_text('Sample account', exact=True).first.dblclick()
    frame.wait_for_function('window.active === true')
    page.wait_for_function('(previous) => document.querySelector(\"iframe\").src !== previous', arg=first_account_url)
    assert 'account=x%3Asample' in page.locator('iframe').get_attribute('src')
    assert 'returnTo=accounts' in page.locator('iframe').get_attribute('src')
    page.locator('.studio-nav button').nth(1).click()
    page.get_by_role('button', name='Untrack account', exact=True).first.click()
    dialog = page.get_by_role('dialog')
    dialog.wait_for()
    assert dialog.evaluate("el => getComputedStyle(el).backgroundColor !== 'rgba(0, 0, 0, 0)'")
    assert dialog.evaluate("el => getComputedStyle(el).borderRadius === '12px'")
    dialog.get_by_text('Keep 1 posts · Delete 2 posts', exact=True).wait_for()
    account_dialog = dialog.inner_text()
    assert dialog.get_by_role('button', name='Untrack', exact=True).count() == 1
    dialog.get_by_role('button', name='Cancel', exact=True).click()
    page.locator('.studio-nav button').nth(0).click()
    frame.wait_for_url(lambda url: 'account=' not in url)
    frame.wait_for_function('window.active === true')
    frame.evaluate("parent.postMessage({type:'archiver:confirm-untrack',account:{name:'Sample account',id:'sample',platform:'x'}},'*')")
    dialog.wait_for()
    dialog.get_by_text('Keep 1 posts · Delete 2 posts', exact=True).wait_for()
    assert dialog.inner_text() == account_dialog
    dialog.get_by_role('button', name='Cancel', exact=True).click()
    page.locator('.task-dock').hover()
    deletion_jobs = [{'platform': 'x', 'account_id': 'new-job', 'status': 'queued', 'done': 0, 'total': 0, 'error': None}]
    page.get_by_text('Queued', exact=True).wait_for()
    deletion_jobs[0]['status'] = 'completed'
    page.get_by_text('Completed; liked/saved posts kept', exact=True).wait_for()
    deletion_jobs[0].update(status='error', error='Test locked file')
    page.get_by_text('Test locked file', exact=True).wait_for()
    page.reload()
    page.locator('iframe').wait_for()
    page.locator('.task-dock').hover()
    page.get_by_text('Test locked file', exact=True).wait_for()
    page.get_by_role('button', name='Retry task', exact=True).wait_for()
    browser.close()
print('Browse navigation preserves iframe, scroll, seed, and daily destination; activity messages verified.')
print('Task history retains completion and actionable failures across reloads.')
print('Account page and embedded viewer use the identical Untrack confirmation.')
