// Shared viewer navigation and presentation. Post metadata is never translated.
(() => {
  let cursorTimer;
  let cursorPosition = '';
  function wakeCursor() {
    clearTimeout(cursorTimer);
    document.documentElement.classList.remove('cursor-idle');
    if (window.parent !== window) window.parent.postMessage({type: 'archiver:pointer-activity'}, '*');
    if (document.fullscreenElement || document.documentElement.classList.contains('native-fullscreen')) {
      cursorTimer = setTimeout(() => document.documentElement.classList.add('cursor-idle'), 2000);
    }
  }
  document.addEventListener('pointermove', event => {
    const position = `${event.screenX}:${event.screenY}`;
    if (position === cursorPosition) return;
    cursorPosition = position; wakeCursor();
  }, {passive: true, capture: true});
  document.addEventListener('pointerdown', wakeCursor, {passive: true, capture: true});
  document.addEventListener('fullscreenchange', wakeCursor);
  let cursorFullscreen = Boolean(document.fullscreenElement || document.documentElement.classList.contains('native-fullscreen'));
  new MutationObserver(() => {
    const fullscreen = Boolean(document.fullscreenElement || document.documentElement.classList.contains('native-fullscreen'));
    if (fullscreen !== cursorFullscreen) { cursorFullscreen = fullscreen; wakeCursor(); }
  }).observe(document.documentElement, {attributes: true, attributeFilter: ['class']});
  if (cursorFullscreen) wakeCursor();
  let language = localStorage.getItem('lang') === 'zh' ? 'zh' : 'en';
  const words = {
    'Home': '主页', 'Liked': '喜欢', 'Saved': '收藏', 'Deleted': '已删除',
    'Like': '喜欢', 'Save': '收藏', 'Delete post': '删除帖子', 'Untrack account': '取消追踪',
    'Archive accounts': '归档账号', 'Accounts': '归档账号', 'Preserved posts': '未分类／保留的帖子',
    'All': '全部', 'Grid': '网格', 'Newest play': '按时间播放', 'Random play': '随机播放',
    'Newest': '最新', 'Random': '随机',
    'Liked posts': '喜欢的帖子', 'Saved posts': '收藏的帖子', 'Deleted posts': '已删除的帖子',
    'Help (?)': '操作帮助 (?)', 'Back': '返回', 'Back to feed': '返回上一页',
    'View account': '查看账号', 'Switch theme': '切换主题', 'Cancel': '取消', 'Untrack': '取消追踪',
    'Untrack account?': '取消追踪账号？', 'Clear deleted history': '清空已删除记录',
    'Clear deleted history?': '清空已删除记录？', 'Clear history': '清空记录',
    'No posts here': '暂无帖子', 'Try another date or filter.': '试试其他日期或筛选条件。',
    'No accounts match this search.': '没有匹配的归档账号。',
    'Browse accounts in your archive.': '浏览本地归档账号（包含已停止追踪的账号）。',
    'Search accounts or groups…': '搜索归档账号或分组…', 'Loading archive…': '正在加载归档…',
    'loading posts…': '正在加载帖子…', 'Loading group…': '正在加载同组账号…',
    'Same group': '同组账号', 'Other accounts': '其他账号', 'No other accounts in this group.': '此分组暂无其他账号。',
    'Could not load group accounts.': '同组账号加载失败。',
    'This local file cannot be played.': '无法播放此本地文件。', 'NEW': '未看',
    'Previous media': '上一项媒体', 'Next media': '下一项媒体', 'Daily list': '每日列表',
    'Open daily list': '打开每日列表', 'Fullscreen is unavailable': '暂时无法进入全屏',
    'Toggle monitor fullscreen (F)': '切换全屏 (F)', 'Rotate video 90° to landscape': '顺时针旋转 90° (R)',
    'Like (L)': '喜欢 (L)', 'Save (S)': '收藏 (S)',
    'Delete local files (D); undo within 30 seconds': '删除本地文件 (D)，30 秒内可撤销',
    'Connection failed. Retry loading': '连接失败，点击重试', 'Exit fullscreen': '退出全屏',
    'Undo': '撤销删除', 'Scheduled deletion cancelled': '已撤销计划删除',
    'Video': '视频', 'Delete error': '删除失败', 'Disliked': '待删除', 'Unassigned': '未分组',
    'Check archive': '检查归档', 'Account actions': '账号操作',
    'Open preserved folder': '打开“未分类”文件夹', 'Close': '关闭',
    'Liked or saved posts will be preserved in the shared 未分类 folder. All other posts will be permanently deleted in the background. Other accounts are not affected.': '喜欢或收藏的帖子将移至公共“未分类”文件夹；其余帖子在后台永久删除。其他账号不受影响。',
    'Untracking in the background. Liked and saved posts will be kept in 未分类.': '正在后台取消追踪，喜欢或收藏的帖子将保留在“未分类”。',
  };
  const reverse = Object.fromEntries(Object.entries(words).map(([en, zh]) => [zh, en]));
  function translate(text) {
    const base = (reverse[text] || text).replace('Dislike again', 'Delete again');
    if (language !== 'zh') return base;
    if (words[base]) return words[base];
    return base.replace('Could not load archive:', '归档加载失败：').replace('Could not save:', '保存失败：')
      .replace('Could not open post:', '帖子打开失败：').replace('Could not load accounts:', '账号加载失败：')
      .replace('Post queued for deletion in 30 seconds', '帖子将于 30 秒后删除').replace('Delete again to undo', '再次点击删除可撤销')
      .replace(/([\d,]+) posts/g, '$1 帖').replace(/([\d,]+) viewed/g, '$1 已看').replace(/([\d,]+) liked/g, '$1 喜欢').replace(/([\d,]+) saved/g, '$1 收藏')
      .replace('Indexing archive in the background…', '正在后台建立归档索引…')
      .replace(/Daily list · /g, '每日列表 · ').replace('Newest first', '时间倒序').replace('All posts', '全部帖子').replace('Unseen', '未观看');
  }
  const excluded = '.post-info,.grid-caption,.account-name,#accountPageName,.related-account,.account-list-card strong';
  const textSources = new WeakMap();
  function localize(node) {
    if (node.nodeType === Node.TEXT_NODE) {
      if (node.parentElement?.closest(excluded) && !(node.parentElement.id === 'accountPageName' && !selectedAccount)) return;
      const current = node.textContent.trim();
      let entry = textSources.get(node);
      if (!entry || entry.rendered !== current) entry = {source: reverse[current] || current};
      const next = translate(entry.source);
      entry.rendered = next; textSources.set(node, entry);
      if (next !== node.textContent.trim()) node.textContent = next;
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE || node.matches('script,style')) return;
    for (const attr of ['title', 'aria-label', 'placeholder']) {
      if (node.hasAttribute(attr)) {
        const value = node.getAttribute(attr), next = translate(value);
        if (value !== next) node.setAttribute(attr, next);
      }
    }
    [...node.childNodes].forEach(localize);
  }
  const actions = document.querySelector('#browseActions');
  const deleteTemplate = template.content.querySelector('[data-action="dislike"]');
  deleteTemplate.querySelector('small').textContent = 'Delete post';
  deleteTemplate.title = 'Delete local files (D); undo within 30 seconds';
  const originalToast = toast;
  toast = message => originalToast(translate(message));
  const translations = new MutationObserver(records => {
    for (const record of records) {
      if (record.type === 'childList') record.addedNodes.forEach(localize);
      else localize(record.target);
    }
  });
  translations.observe(document.body, {childList: true, subtree: true, characterData: true});
  const setLanguage = value => {
    language = value === 'zh' ? 'zh' : 'en'; document.documentElement.lang = language;
    localize(document.body); localize(template.content.querySelector('article'));
  };
  window.addEventListener('storage', event => { if (event.key === 'lang') setLanguage(event.newValue); });
  window.addEventListener('message', event => {
    if (event.source === window.parent && event.data?.type === 'archiver:language') setLanguage(event.data.lang);
  });
  setLanguage(language);
  document.querySelector('#checkArchive').addEventListener('click', () => {
    if (!selectedAccount) return;
    document.querySelector('.account-maintenance').open = false;
    window.viewerPauseAll();
    window.parent.postMessage({type: 'archiver:check-archive', account: {...selectedAccount}}, launchParams.get('parentOrigin') || '*');
  });
  document.querySelector('#deleteAccount').addEventListener('click', async event => {
    if (window.parent !== window || !selectedAccount) return;
    event.stopImmediatePropagation();
    const account = {...selectedAccount}, zh = language === 'zh';
    const dialog = document.createElement('dialog'); dialog.className = 'account-delete-dialog';
    const title = document.createElement('h2'); title.textContent = translate('Untrack account?');
    const name = document.createElement('p'); name.className = 'account-name'; name.textContent = account.name;
    const warning = document.createElement('p'); warning.textContent = translate('Liked or saved posts will be preserved in the shared 未分类 folder. All other posts will be permanently deleted in the background. Other accounts are not affected.');
    const summary = document.createElement('p'); summary.setAttribute('role', 'status');
    const cancel = document.createElement('button'); cancel.textContent = translate('Cancel'); cancel.onclick = () => dialog.close();
    const confirm = document.createElement('button'); confirm.textContent = translate('Untrack'); confirm.disabled = true;
    const retry = document.createElement('button'); retry.textContent = zh ? '刷新预览' : 'Refresh preview';
    let busy = false;
    dialog.addEventListener('cancel', e => { if (busy) e.preventDefault(); });
    const load = async () => {
      confirm.disabled = true; summary.textContent = zh ? '正在加载…' : 'Loading…';
      try {
        const response = await fetch(`/api/accounts/untrack-preview?${new URLSearchParams({platform: account.platform, account_id: account.id})}`);
        if (!response.ok) throw new Error(await response.text());
        const data = await response.json();
        summary.textContent = zh ? `保留 ${data.keep} 帖 · 删除 ${data.delete} 帖${data.refreshing ? '（归档更新中，请刷新）' : ''}` : `Keep ${data.keep} · Delete ${data.delete}${data.refreshing ? ' (archive updating; refresh)' : ''}`;
        confirm.disabled = data.refreshing;
      } catch (error) { summary.textContent = error.message; }
    };
    retry.onclick = load;
    confirm.onclick = async () => {
      busy = true; confirm.disabled = cancel.disabled = retry.disabled = true;
      try {
        const response = await fetch('/api/accounts/delete-local', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({platform: account.platform, account_id: account.id})});
        if (!response.ok) throw new Error(await response.text());
        dialog.close(); returnAfterUntrack(); toast('Untracking in the background. Liked and saved posts will be kept in 未分类.');
      } catch (error) { summary.textContent = error.message; }
      finally { busy = false; confirm.disabled = cancel.disabled = retry.disabled = false; }
    };
    dialog.append(title, name, warning, summary, retry, cancel, confirm); document.body.append(dialog);
    dialog.addEventListener('close', () => dialog.remove()); dialog.showModal(); cancel.focus(); void load();
  }, true);

  // One bounded route stack for accounts, collections and daily feeds. Only
  // metadata and anchors are retained; video elements are recreated on return.
  const history = [];
  let initialAccountPending = Boolean(launchParams.get('account'));
  let restoring = false;
  const presentation = ['#browseActions', '#accountPageBar', '#relatedAccounts', '#dailyHeading'];
  const originalOpenAccount = openAccount, originalCollection = openCollection;
  const originalClose = closeAccount;
  function capture() {
    const card = activeCard?.isConnected ? activeCard : null;
    const video = card && currentVideo(card);
    const gridCard = feed.querySelector('.grid-post:focus') || [...feed.querySelectorAll('.grid-post')].find(card => card.getBoundingClientRect().bottom >= feed.getBoundingClientRect().top);
    return {
      selectedAccount, collectionPage, filter, platform, accountView, feedSeed, dailyDay,
      homeReturn, homeSnapshot, dailyReturn,
      accountGridReturn, scrollTop: feed.scrollTop,
      focus: card ? {key: card.dataset.key, position: Number(card.dataset.position) || 0,
        mediaPage: Number(card.dataset.mediaPage) || 0, videoTime: video?.currentTime || 0, wasPaused: true} : null,
      gridFocus: gridCard ? {key: gridCard.dataset.key, position: Number(gridCard.dataset.position) || 0, scrollTop: feed.scrollTop} : null,
      classes: presentation.map(selector => [selector, document.querySelector(selector)?.className]),
      name: document.querySelector('#accountPageName').textContent,
      meta: document.querySelector('#accountPageMeta').textContent,
      avatar: document.querySelector('#accountPageAvatar').getAttribute('src'),
      heading: document.querySelector('#dailyHeading')?.textContent,
    };
  }
  function remember() {
    if (restoring) return;
    history.push(capture()); if (history.length > 40) history.shift();
    updateBack();
  }
  function updateBack() {
    const previous = history.at(-1);
    const label = !previous ? 'Back' : previous.selectedAccount ? previous.selectedAccount.name : previous.dailyDay ? `Daily list · ${previous.dailyDay}` : previous.collectionPage ? translate({liked: 'Liked posts', saved: 'Saved posts', disliked: 'Deleted posts', retained: 'Preserved posts'}[previous.collectionPage] || 'Home') : 'Home';
    const button = document.querySelector('#accountBack');
    button.title = `${translate('Back')}: ${translate(label)}`;
    button.setAttribute('aria-label', button.title);
  }
  function back() {
    const previous = history.pop();
    if (!previous) {
      if (launchParams.get('returnTo') && launchParams.get('account')) {
        window.viewerPauseAll();
        window.parent.postMessage({type: 'archiver:back'}, launchParams.get('parentOrigin') || '*');
      } else originalClose();
      return;
    }
    restoring = true;
    window.viewerPauseAll();
    ({selectedAccount, collectionPage, filter, platform, accountView, feedSeed, dailyDay,
      homeReturn, homeSnapshot, dailyReturn, accountGridReturn} = previous);
    autoplayEnabled = false;
    for (const [selector, cls] of previous.classes) {
      if (cls != null && document.querySelector(selector)) document.querySelector(selector).className = cls;
    }
    if (dailyDay && !document.querySelector('#dailyHeading')) {
      const heading = document.createElement('div'); heading.id = 'dailyHeading';
      heading.className = 'account-page-bar'; heading.textContent = previous.heading || `Daily list · ${dailyDay}`;
      feed.before(heading);
    }
    document.querySelector('#accountPageName').textContent = previous.name;
    document.querySelector('#accountPageMeta').textContent = previous.meta;
    document.querySelector('#accountPageAvatar').setAttribute('src', previous.avatar || '');
    document.querySelectorAll('[data-account-filter]').forEach(button => button.classList.toggle('active', button.dataset.accountFilter === filter));
    document.querySelectorAll('.nav-item[data-filter]').forEach(button => button.classList.toggle('active', button.dataset.filter === filter || (filter === 'retained' && button.id === 'deletedNav')));
    feed.classList.remove('hidden'); setAccountView(accountView);
    feed.classList.toggle('grid-mode', isGridPage());
    dailyUnseenFocusPending = false;
    pendingPlaybackFocus = previous.focus; pendingGridFocus = previous.gridFocus;
    reloadFeed(isGridPage() ? 0 : Math.max(0, (previous.focus?.position || 0) - 6));
    if (selectedAccount) loadRelatedAccounts();
    restoring = false; updateBack();
  }
  openAccount = (...args) => {
    if (initialAccountPending) initialAccountPending = false;
    else remember();
    originalOpenAccount(...args); updateBack();
  };
  openCollection = (...args) => { remember(); originalCollection(...args); updateBack(); };
  closeAccount = () => {
    if (accountView !== 'grid' && (selectedAccount || collectionPage)) { originalClose(); return; }
    back();
  };
  document.querySelector('#accountBack').addEventListener('click', event => { event.stopImmediatePropagation(); closeAccount(); }, true);
  // Capture a collection's current filter before the existing nav handler changes it.
  actions.addEventListener('click', event => {
    const button = event.target.closest('[data-filter]');
    if (!button) return;
    const next = button.dataset.filter;
    if (['liked', 'saved', 'disliked', 'retained'].includes(next)) {
      event.stopImmediatePropagation();
      remember(); filter = next; originalCollection(next);
      feed.classList.remove('hidden');
      updateBack();
    } else history.length = 0;
  }, true);
  document.addEventListener('keydown', event => {
    if (event.altKey && event.key === 'ArrowLeft' && !event.target.closest('input,textarea')) {
      event.preventDefault(); event.stopImmediatePropagation();
      if (history.length) back(); else window.parent.postMessage({type: 'archiver:back'}, '*');
    }
  }, true);
  const folder = document.createElement('button'); folder.textContent = translate('Open preserved folder');
  folder.className = 'nav-item'; folder.onclick = async () => {
    try {
      const response = await fetch('/api/downloads/open?retained=true', {method: 'POST'});
      if (!response.ok) throw new Error(await response.text());
    } catch (error) { toast(error.message); }
  };
  document.querySelector('#accountPageBar').append(folder);
  const retainedFilters = document.createElement('div'); retainedFilters.className = 'retained-filters';
  const platformFilter = document.createElement('select'); platformFilter.setAttribute('aria-label', 'Platform');
  for (const value of ['all', 'x', 'douyin', 'bilibili', 'xiaohongshu']) {
    const option = document.createElement('option'); option.value = value; option.textContent = value === 'all' ? translate('All') : value; platformFilter.append(option);
  }
  platformFilter.onchange = () => { window.retainedPlatform = platformFilter.value; reloadFeed(); };
  const accountFilter = document.createElement('input'); accountFilter.type = 'search';
  accountFilter.placeholder = translate('Search accounts or groups…'); accountFilter.setAttribute('aria-label', accountFilter.placeholder);
  let searchTimer;
  accountFilter.oninput = () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => { window.retainedSearch = accountFilter.value.trim(); reloadFeed(); }, 250); };
  retainedFilters.append(platformFilter, accountFilter); document.querySelector('#accountPageBar').append(retainedFilters);
  const syncFolder = new MutationObserver(() => { folder.hidden = retainedFilters.hidden = collectionPage !== 'retained'; });
  syncFolder.observe(document.querySelector('#accountPageName'), {childList: true}); folder.hidden = true;
  retainedFilters.hidden = true;

  function help() {
    const dialog = document.createElement('dialog'); dialog.className = 'account-delete-dialog';
    const zh = language === 'zh';
    const title = document.createElement('h2'); title.textContent = zh ? '播放器操作' : 'Player controls';
    const body = document.createElement('p');
    body.textContent = zh ? '↑↓ 上下帖子；←→ 切换媒体（单视频后退 5 秒／长按右键 2 倍速）；空格 播放或暂停；L 喜欢；S 收藏；D 删除帖子（30 秒内可撤销）；R 每次旋转 90°；F 全屏；Esc 退出全屏；Alt+← 返回上一页。双击日历日期打开每日列表。' : '↑↓ Previous/next post; ←→ Switch media (single video: back 5s / hold right for 2× speed); Space Play/pause; L Like; S Save; D Delete local files (30s undo); R Rotate 90°; F Fullscreen; Esc Exit fullscreen; Alt+← Back. Double-click a calendar date to open its daily feed.';
    const close = document.createElement('button'); close.textContent = translate('Close'); close.onclick = () => dialog.close();
    dialog.append(title, body, close); document.body.append(dialog); dialog.addEventListener('close', () => dialog.remove()); dialog.showModal();
    localStorage.setItem('viewer-help-seen', '1');
  }
  document.querySelector('#viewerHelp').onclick = help;
  document.addEventListener('keydown', event => {
    if (event.key === '?' && !event.target.closest('input,textarea,select') && !document.querySelector('dialog[open]')) help();
  });
})();
