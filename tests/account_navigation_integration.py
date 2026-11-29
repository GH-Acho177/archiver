"""Real shell + real viewer on different origins, as in the desktop app."""
import json
from pathlib import Path
from urllib.parse import urlsplit, parse_qs
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
UI = 'http://127.0.0.1:59997'
API = 'http://127.0.0.1:59998'
requests = []
errors = []
check_job = dict(running=False, done=0, total=2, status='idle')
account = dict(platform='x', account_id='sample', account='Sample account', avatar='', posts=1, group='')
post = dict(key='x:sample:1', platform='x', account_id='sample', account='Sample account', post_id='1',
            date='2026-11-22', published_date='2026-11-22', title='Sample', group='', avatar='',
            media=[], state=dict(reaction='', saved=False, viewed=True))


def route_request(route):
    url = route.request.url
    path = urlsplit(url).path
    requests.append((route.request.method, path))
    if path.startswith('/viewer/api/') or path.startswith('/api/'):
        data = dict(running=False, total_downloads=0, accounts=[], days={}, items=[], total=0,
                    status='stopped', history=[], addresses=[], enabled=False, last=0, events=[])
        if path == '/api/accounts':
            data = dict(creators=[], entries=[dict(id='sample', platform='x', handle='Sample account|sample', creator_id=None)])
        elif path == '/viewer/api/accounts':
            data = dict(accounts=[account])
        elif path.endswith('/feed'):
            query = parse_qs(urlsplit(url).query)
            if 'account_id' in query:
                data = dict(items=[post], total=1)
            else:
                start = int(query.get('offset', ['0'])[0])
                limit = int(query.get('limit', ['16'])[0])
                items = [dict(post, key=f'x:sample:{i}', post_id=str(i)) for i in range(40)]
                data = dict(items=items[start:start + limit], total=40, next_offset=min(start + limit, 40))
        elif path.endswith('/stats'):
            data = dict(total=1, viewed=1, liked=0, saved=0)
        elif path == '/api/history':
            data = [dict(run_key=str(i), date='2026-11-22', time='12:00', mode='Update', duration='1m',
                         users=[dict(platform='x', handle='sample', display='Sample account', count=1, files=[])]) for i in range(20)]
        elif path == '/api/posts/x/sample':
            data = [dict(post_id='1', date='2026-11-22', file='', files=[], status='unchecked', checked=''),
                    dict(post_id='2', date='2026-11-22', file='', files=[], status='missing', checked='2026-11-22')]
        elif path.endswith('/check'):
            if route.request.method == 'POST':
                check_job.update(running=True, status='running')
            elif route.request.method == 'DELETE':
                check_job.update(running=False, status='paused', reason='cancelled')
            data = dict(ok=True, **check_job)
        elif path.endswith('/deletion-jobs'):
            data = []
        route.fulfill(content_type='application/json', body=json.dumps(data))
    elif path.startswith('/viewer/'):
        target = ROOT / 'viewer/static' / (path.removeprefix('/viewer/') or 'index.html')
        route.fulfill(path=str(target)) if target.is_file() else route.fulfill(status=404)
    else:
        target = ROOT / 'ui/dist' / path.lstrip('/')
        route.fulfill(path=str(target if target.is_file() else ROOT / 'ui/dist/index.html'))


with sync_playwright() as p:
    browser = p.chromium.launch(channel='msedge', headless=True)
    page = browser.new_page()
    page.set_default_timeout(8000)
    page.add_init_script(f"window.__apiBase = {json.dumps(API)}")
    page.route('**/*', route_request)
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.goto(UI)
    page.locator('iframe').wait_for()
    initial_frame = page.frames[1]
    initial_frame.locator('.post-card[data-position="14"]').wait_for()
    initial_frame.locator('.post-card[data-position="14"]').scroll_into_view_if_needed()
    initial_frame.wait_for_function("activeCard?.dataset.position === '14'")
    original_seed = initial_frame.evaluate('feedSeed')
    page.locator('.studio-nav').get_by_role('button', name='Accounts', exact=True).click()
    page.get_by_text('Sample account', exact=True).first.wait_for()
    for attempt in range(3):
        page.get_by_text('Sample account', exact=True).first.dblclick()
        frame = page.frame_locator('iframe')
        frame.locator('#accountPageName').get_by_text('Sample account', exact=True).wait_for()
        frame.locator('.grid-post').wait_for()
        assert page.locator('.studio-nav [aria-current]').inner_text() == 'Accounts'
        assert page.locator('.studio-nav').get_by_role('button', name='Browse', exact=True).get_attribute('aria-current') is None
        frame.locator('#accountBack').click()
        page.get_by_text('Sample account', exact=True).first.wait_for(state='visible')
        page.wait_for_function("document.querySelector('.studio-nav [aria-current]').textContent.includes('Accounts')")
        page.locator('.studio-nav').get_by_role('button', name='Browse', exact=True).click()
        frame.locator('.post-card').first.wait_for()
        assert page.locator('.studio-nav [aria-current]').inner_text() == 'Browse'
        assert frame.locator('#accountPageBar').is_hidden()
        assert 'account=' not in page.locator('iframe').get_attribute('src')
        restored_frame = page.frames[1]
        restored_frame.wait_for_function("activeCard?.dataset.key === 'x:sample:14'")
        assert restored_frame.evaluate('feedSeed') == original_seed
        page.locator('.studio-nav').get_by_role('button', name='Accounts', exact=True).click()
    assert not any('/api/posts/' in path for _, path in requests), 'Account list must not scan every account'
    assert not any(method == 'POST' and '/avatars/' in path for method, path in requests)
    assert page.get_by_role('button', name='Posts / Ghost check', exact=True).count() == 0
    assert page.get_by_role('button', name='Viewer', exact=True).count() == 0
    page.get_by_role('button', name='Account actions', exact=True).first.click()
    page.get_by_text('Check archive', exact=True).click()
    panel = page.locator('dialog[open]')
    panel.get_by_role('heading', name='Check archive', exact=True).wait_for()
    panel.get_by_role('button', name='Download missing (1)', exact=True).wait_for()
    screenshot = ROOT / 'build/ux-review/archive-check.png'
    screenshot.parent.mkdir(parents=True, exist_ok=True)
    page.screenshot(path=str(screenshot))
    assert not any(method == 'POST' and path.endswith('/check') for method, path in requests)
    panel.get_by_role('button', name='Check unconfirmed / stale posts', exact=True).click()
    panel.get_by_role('button', name='Cancel check', exact=True).click()
    panel.get_by_text('Cancelled; progress saved', exact=False).wait_for()
    assert not any(path == '/api/posts/download-missing' for _, path in requests)
    panel.get_by_role('button', name='Download missing (1)', exact=True).click()
    assert any(path == '/api/posts/download-missing' for _, path in requests)
    panel.get_by_role('button', name='Close', exact=True).click()
    page.get_by_text('Sample account', exact=True).first.dblclick()
    frame.locator('.account-maintenance summary').click()
    frame.locator('#checkArchive').click()
    panel.get_by_role('heading', name='Check archive', exact=True).wait_for()
    panel.get_by_role('button', name='Close', exact=True).click()
    page.locator('.studio-nav').get_by_role('button', name='Sync', exact=True).click()
    page.get_by_role('button', name='History', exact=True).click()
    page.get_by_role('checkbox', name='Select sync from 2026-11-22 12:00').first.wait_for()
    assert page.get_by_text('Sample account', exact=True).count() == 1, 'History details stay unmounted until expanded'
    assert page.get_by_role('button', name='Load more', exact=True).is_visible()
    assert not errors, errors
    browser.close()
print('Account navigation, opt-in maintenance, cancellation, explicit downloads, and shared account menu passed.')
