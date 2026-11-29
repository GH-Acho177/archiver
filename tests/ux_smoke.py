"""Exercise the real viewer scripts with mocked media/APIs in headless Edge."""
import json
from pathlib import Path
from urllib.parse import urlsplit, parse_qs
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
post = dict(key='x:a:1', platform='x', account_id='a', account='Alice', post_id='1', date='2026-11-15',
            published_date='2026-11-15', title='Sample post', group='', avatar='', retained=True,
            media=[dict(token='one', kind='image', url='data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==')],
            state=dict(reaction='like', saved=True, viewed=True))
errors = []
requests = []
fail_feed = False


def route_request(route):
    global fail_feed
    parsed = urlsplit(route.request.url)
    path = parsed.path
    requests.append(route.request.url)
    if path.startswith('/viewer/api/') or path.startswith('/api/'):
        if path.endswith('/feed'):
            if fail_feed:
                route.fulfill(status=503, body='Test unavailable')
                return
            query = parse_qs(parsed.query)
            items = [] if query.get('q') == ['missing'] else [post]
            data = dict(items=items, total=len(items))
        elif path.endswith('/stats'):
            data = dict(total=1, viewed=1, liked=1, saved=1)
        elif path.endswith('/accounts'):
            data = dict(accounts=[dict(platform='x', account_id='a', account='Alice', avatar='', posts=1, group='')])
        elif path.endswith('/related'):
            data = dict(accounts=[], group='')
        elif path.endswith('/untrack-preview'):
            data = dict(keep=1, delete=0, total=1, refreshing=False)
        elif path.endswith('/state'):
            patch = route.request.post_data_json
            post['state'].update({key: value for key, value in patch.items() if key != 'key'})
            data = dict(state=post['state'])
            if 'reaction' in patch:
                data['deletion'] = {'status': 'pending' if patch['reaction'] == 'dislike' else 'cancelled'}
        else:
            data = {}
        route.fulfill(content_type='application/json', body=json.dumps(data))
    else:
        relative = path.removeprefix('/viewer/') or 'index.html'
        target = ROOT / 'viewer' / 'static' / relative
        if target.is_file():
            route.fulfill(path=str(target))
        else:
            route.fulfill(status=404, body='Not found')


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(channel='msedge', headless=True)
    page = browser.new_page(viewport={'width': 1280, 'height': 900})
    page.set_default_timeout(8000)
    page.on('pageerror', lambda error: (errors.append(str(error)), print('Browser error:', error, flush=True)))
    page.route('**/*', route_request)
    page.goto('http://localhost:59998/viewer/')
    page.locator('.post-card').wait_for()
    assert page.locator('#accountsNav, #accountsPage').count() == 0
    page.evaluate("document.querySelector('#toast').classList.remove('show')")
    page.locator('[data-action="dislike"]').click()
    page.wait_for_function("document.querySelector('[data-action=dislike]').classList.contains('active')")
    page.wait_for_timeout(200)
    assert not page.locator('#toast').evaluate("el => el.classList.contains('show')"), 'Delete must not show a toast'
    assert page.locator('#toast button').count() == 0, 'Delete must not inject an Undo button'
    page.locator('[data-action="dislike"]').click()
    page.get_by_text('Scheduled deletion cancelled', exact=True).wait_for()
    page.locator('.account-avatar').click()
    page.locator('.grid-post').wait_for()
    page.locator('#accountBack').click()
    page.locator('.post-card').wait_for()
    assert page.evaluate('selectedAccount === null')
    assert not page.locator('#feed').evaluate("el => el.classList.contains('grid-mode')")
    page.locator('[data-filter="liked"]').click()
    page.locator('.grid-post').wait_for()
    for collection in ['saved', 'disliked', 'retained', 'liked']:
        page.locator(f'[data-filter="{collection}"]').click()
        page.wait_for_function('collectionPage === ' + json.dumps(collection))
        assert page.locator('#browseActions').is_visible()
        assert page.locator(f'[data-filter="{collection}"]').evaluate("el => el.classList.contains('active')")
        assert not page.locator('#accountBack').is_visible()
    page.evaluate('openAccount(' + json.dumps(post) + ')')
    page.locator('#accountBack').click()
    page.wait_for_function("collectionPage === 'liked' && selectedAccount === null")
    assert page.locator('#browseActions').is_visible()
    page.locator('[data-filter="all"]').click()
    page.locator('.post-card').wait_for()
    assert not page.locator('[data-filter="retained"]').is_visible()
    page.locator('[data-filter="disliked"]').click()
    page.locator('[data-filter="retained"]').click()
    page.locator('.grid-post').wait_for()
    page.locator('.retained-filters input').fill('missing')
    page.get_by_text('No posts here', exact=True).wait_for()
    assert any('q=missing' in url for url in requests)
    page.locator('.retained-filters input').fill('Alice')
    page.locator('.grid-post').wait_for()
    page.locator('.retained-filters select').select_option('x')
    page.wait_for_function("window.retainedPlatform === 'x'")
    page.evaluate('openAccount(' + json.dumps(post) + ')')
    page.locator('#deleteAccount').click()
    dialog = page.locator('dialog[open]')
    dialog.get_by_text('Keep 1 · Delete 0', exact=True).wait_for()
    dialog.get_by_role('button', name='Cancel', exact=True).click()
    page.evaluate("localStorage.setItem('lang','zh'); dispatchEvent(new StorageEvent('storage',{key:'lang',newValue:'zh'}))")
    page.get_by_role('button', name='取消追踪', exact=True).wait_for()
    page.keyboard.press('?')
    page.get_by_role('heading', name='播放器操作').wait_for()
    page.locator('dialog[open]').get_by_role('button', name='关闭').click()
    fail_feed = True
    page.evaluate('reloadFeed()')
    page.get_by_role('button', name='连接失败，点击重试').wait_for()
    fail_feed = False
    page.get_by_role('button', name='连接失败，点击重试').click()
    page.locator('.grid-post').wait_for()
    assert not errors, errors
    page.evaluate("applyMonitorFullscreen(true)")
    page.mouse.move(400, 400)
    page.evaluate("window.cursorNoise = setInterval(() => document.dispatchEvent(new PointerEvent('pointermove', {screenX: 400, screenY: 400})), 100)")
    page.wait_for_function("document.documentElement.classList.contains('cursor-idle')", timeout=4000)
    page.evaluate('clearInterval(window.cursorNoise)')
    assert page.locator('body').evaluate("el => getComputedStyle(el).cursor") == 'none'
    page.mouse.move(450, 420)
    page.wait_for_function("!document.documentElement.classList.contains('cursor-idle')")
    page.evaluate("applyMonitorFullscreen(false)")
    page.wait_for_timeout(2200)
    assert not page.evaluate("document.documentElement.classList.contains('cursor-idle')")
    page.goto('http://localhost:59998/viewer/?account=x%3Aa&returnTo=accounts')
    page.locator('.grid-post').wait_for()
    page.evaluate("window.backMessages = []; addEventListener('message', e => backMessages.push(e.data.type))")
    page.locator('#accountBack').click()
    page.wait_for_function("backMessages.includes('archiver:back')")
    assert page.evaluate("selectedAccount.id === 'a'")
    browser.close()
print('Viewer navigation, preserved filters, untrack preview, language, help and retry passed.')
