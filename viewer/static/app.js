const API_ROOT = '/viewer/api';
const feed = document.querySelector('#feed');
const launchParams = new URLSearchParams(location.search);
const template = document.querySelector('#postTemplate');
const gridTemplate = document.querySelector('#gridPostTemplate');
const stats = document.querySelector('#stats');
const playlistRuns = launchParams.get('runs') || '';
let dailyDay = launchParams.get('day') || '';
// Merely entering Browse must stay silent. Explicit playlists/posts may play.
let autoplayEnabled = Boolean(dailyDay || playlistRuns || launchParams.get('file'));
let playbackSuspended = false;
let viewerActive = launchParams.get('embedded') !== '1';
let filter = 'all', platform = 'all', offset = 0, total = 0, loading = false, ended = false;
let feedGeneration = 0;
let activeCard = null, toastTimer = null, infoIdleTimer = null, selectedAccount = null;
let accountView = 'grid', collectionPage = null;
let homeReturn = null, pendingPlaybackFocus = null;
let dailyReturn = null;
let dailyUnseenFocusPending = Boolean(dailyDay);
let accountGridReturn = null, pendingGridFocus = null;

let feedSeed = launchParams.get('seed') || sessionStorage.getItem('viewer-seed') || crypto.randomUUID();
sessionStorage.setItem('viewer-seed', feedSeed);
let playbackVolume = Math.max(0, Math.min(1, Number(localStorage.getItem('viewer-volume') ?? .8)));
let loopVideos = localStorage.getItem('viewer-loop') !== 'false';
let rightHoldTimer = null, rightHoldVideo = null, rightHoldActive = false;
let rightHoldWasPaused = false, rightHoldPreviousRate = 1;
let rightHoldTapAction = null;
let fullscreenRestore = null;
let homeSnapshot = null;
let feedIsHome = true;
const homeStorageKey = `archiver:home:${launchParams.get('seed') || 'standalone'}`;

function rememberHome() {
  if (!feedIsHome || selectedAccount || collectionPage || filter !== 'all') return;
  const card = activeCard?.isConnected ? activeCard : null;
  const video = card ? currentVideo(card) : null;
  homeSnapshot = {
    seed: feedSeed,
    focus: card ? {key: card.dataset.key, position: Number(card.dataset.position) || 0,
      mediaPage: Number(card.dataset.mediaPage) || 0, videoTime: video?.currentTime || 0,
      wasPaused: true} : null,
  };
  if (homeSnapshot.focus) {
    try { sessionStorage.setItem(homeStorageKey, JSON.stringify(homeSnapshot)); } catch (_) {}
  }
}

function restoreHomeFeed() {
  if (homeSnapshot) {
    feedSeed = homeSnapshot.seed;
    sessionStorage.setItem('viewer-seed', feedSeed);
  }
  autoplayEnabled = false;
  document.querySelectorAll('video').forEach(video => video.pause());
  pendingPlaybackFocus = homeSnapshot?.focus || homeReturn;
  pendingGridFocus = null;
  accountGridReturn = null;
  homeReturn = null;
  reloadFeed(Math.max(0, (pendingPlaybackFocus?.position || 0) - 6));
}

// The primary player is the only authority and the only source of audio.
function publishMirror() {
  let state = {visible: false};
  if (viewerActive && activeCard?.isConnected && !isGridPage() && autoplayEnabled && !playbackSuspended && !document.hidden) {
    const strip = activeCard.querySelector('.media-strip');
    const item = strip?.children[Math.round(strip.scrollLeft / Math.max(strip.clientWidth, 1))];
    const video = item?.tagName === 'VIDEO';
    const width = video ? item.videoWidth : item?.naturalWidth;
    const height = video ? item.videoHeight : item?.naturalHeight;
    if (width > 0 && height > width) state = {
      visible: true, src: item.src, kind: video ? 'video' : 'image',
      time: video ? item.currentTime : 0, rate: video ? item.playbackRate : 1,
      paused: !video || item.paused || item.seeking || item.readyState < 3,
      loop: video && item.loop, sent: Date.now(),
    };
  }
  if (window.parent !== window) window.parent.postMessage({type: 'archiver:mirror-state', state}, '*');
}
setInterval(publishMirror, 200);
window.addEventListener('pagehide', () => window.parent.postMessage({type: 'archiver:mirror-state', state: {visible: false}}, '*'));

fetch('/api/settings').then(response => response.json()).then(settings => {
  if (Number.isFinite(settings.viewer_volume)) {
    playbackVolume = Math.max(0, Math.min(1, settings.viewer_volume / 100));
    document.querySelectorAll('video').forEach(video => { video.volume = playbackVolume; });
  }
  if (typeof settings.viewer_loop === 'boolean') {
    loopVideos = settings.viewer_loop;
    document.querySelectorAll('video').forEach(video => { video.loop = loopVideos; });
  }
  if (settings.viewer_theme === 'dark' || settings.viewer_theme === 'light') {
    document.documentElement.dataset.theme = settings.viewer_theme;
    applyNativeTheme(settings.viewer_theme);
  }
}).catch(() => {});

const api = async (url, options = {}) => {
  if (url.startsWith('/api/')) url = `${API_ROOT}${url.slice(4)}`;
  const response = await fetch(url, {headers: {'Content-Type': 'application/json'}, ...options});
  if (!response.ok) throw new Error((await response.text()) || response.statusText);
  return response.json();
};

function applyNativeTheme(theme) {
  window.pywebview?.api?.set_theme?.(theme).catch?.(() => {});
}

function toast(message) {
  const element = document.querySelector('#toast');
  element.textContent = message; element.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => element.classList.remove('show'), 1800);
}

async function refreshStats() {
  const value = await api('/api/stats');
  stats.textContent = `${value.total.toLocaleString()} posts  ·  ${value.viewed.toLocaleString()} viewed  ·  ${value.liked.toLocaleString()} liked  ·  ${value.saved.toLocaleString()} saved`;
}

function createPost(post, position = 0) {
  const card = template.content.firstElementChild.cloneNode(true);
  card.classList.add('info-idle');
  card.querySelector('[data-action="daily-list"]').classList.toggle('hidden', !dailyDay);
  card.querySelector('.unseen-mark').classList.toggle('hidden', Boolean(post.state?.viewed));
  card.dataset.key = post.key; card.dataset.position = String(position);
  if (post.state?.viewed) card.dataset.viewedNotified = 'true';
  card.dataset.mediaPage = '0'; card.post = post;
  const avatar = card.querySelector('.account-avatar img');
  avatar.src = post.avatar; avatar.alt = post.account;
  card.querySelector('.post-account').textContent = `@${post.account}`;
  card.querySelector('.post-title').textContent = post.title;
  card.querySelector('.post-meta').textContent = post.date || '';
  card.querySelector('.post-meta').title = [post.group, post.platform, post.post_id].filter(Boolean).join(' · ');
  const strip = card.querySelector('.media-strip');
  const dots = card.querySelector('.media-dots');
  const counter = card.querySelector('.media-count');
  post.media.forEach((item, index) => {
    const element = document.createElement(item.kind === 'video' ? 'video' : 'img');
    element.className = 'media-item'; element.src = item.url;
    if (item.kind === 'video') {
      element.loop = loopVideos; element.volume = playbackVolume; element.playsInline = true;
      element.preload = 'metadata'; element.controls = false;
      element.addEventListener('timeupdate', () => updateProgress(card));
      element.addEventListener('durationchange', () => updateProgress(card));
      element.addEventListener('loadedmetadata', () => updateOrientation(card));
    }
    else {
      element.alt = post.title;
      element.addEventListener('load', () => updateOrientation(card));
    }
    element.addEventListener('error', () => card.querySelector('.media-error').classList.remove('hidden'));
    strip.appendChild(element);
    if (post.media.length > 1) {
      const dot = document.createElement('span'); dot.className = `media-dot ${index === 0 ? 'active' : ''}`; dots.appendChild(dot);
    }
  });
  strip.addEventListener('scroll', () => {
    const page = Math.round(strip.scrollLeft / Math.max(strip.clientWidth, 1));
    const changedMedia = page !== Number(card.dataset.visibleMediaPage || 0);
    card.dataset.visibleMediaPage = String(page);
    if (card.dataset.mediaTarget === undefined) {
      if (page !== Number(card.dataset.mediaPage)) hidePostInfo(card);
      card.dataset.mediaPage = String(page);
    }
    [...dots.children].forEach((dot, index) => dot.classList.toggle('active', index === page));
    if (post.media.length > 1) counter.textContent = `${page + 1} / ${post.media.length}`;
    updateOrientation(card);
    updateProgress(card);
    if (changedMedia && card === activeCard) playVisibleMedia(card);
  }, {passive: true});
  if (post.media.length > 1) {
    counter.textContent = `1 / ${post.media.length}`;
    card.querySelector('.media-prev').classList.remove('hidden');
    card.querySelector('.media-next').classList.remove('hidden');
  }
  updateButtons(card);
  if (post.media.some(item => item.kind === 'video')) {
    card.querySelector('.video-progress').classList.remove('hidden');
  }
  const progress = card.querySelector('.video-progress');
  const seekVideo = event => {
    const video = currentVideo(card);
    if (!video || !Number.isFinite(video.duration)) return;
    const box = progress.getBoundingClientRect();
    video.currentTime = Math.max(0, Math.min(1, (event.clientX - box.left) / box.width)) * video.duration;
  };
  progress.addEventListener('pointerdown', event => {
    event.stopPropagation(); event.preventDefault();
    progress.setPointerCapture(event.pointerId);
    progress.classList.add('dragging');
    seekVideo(event);
  });
  progress.addEventListener('pointermove', event => {
    if (!progress.classList.contains('dragging')) return;
    event.stopPropagation(); seekVideo(event);
  });
  const finishSeek = event => {
    if (progress.hasPointerCapture(event.pointerId)) {
      progress.releasePointerCapture(event.pointerId);
    }
    progress.classList.remove('dragging');
  };
  progress.addEventListener('pointerup', finishSeek);
  progress.addEventListener('pointercancel', finishSeek);
  progress.addEventListener('click', event => {
    event.stopPropagation(); seekVideo(event);
  });
  card.addEventListener('click', event => {
    const button = event.target.closest('[data-action]');
    if (button) handleAction(card, button.dataset.action);
    else if (event.target.tagName === 'VIDEO') togglePlayback(event.target);
  });
  card.querySelector('.media-stage').addEventListener('dblclick', event => {
    if (event.target.closest('[data-action], .video-progress')) return;
    event.preventDefault();
    toggleFullscreen(card);
  });
  observer.observe(card);
  return card;
}

function createGridPost(post, position) {
  const card = gridTemplate.content.firstElementChild.cloneNode(true);
  card.dataset.key = post.key;
  card.dataset.position = String(position);
  const preview = card.querySelector('.grid-preview');
  const first = post.media[0];
  if (!first) {
    preview.innerHTML = '<div class="deleted-post"><span>−</span><strong>Deleted</strong></div>';
    card.querySelector('.grid-badge').textContent = post.deletion?.status === 'error' ? 'Delete error' : 'Deleted';
    card.querySelector('.grid-reactions').innerHTML = '<span class="grid-reaction disliked" title="Disliked">−</span>';
    card.querySelector('.grid-caption strong').textContent = post.title;
    card.querySelector('.grid-caption small').textContent = post.date || '';
    card.disabled = true;
    return card;
  }
  const media = document.createElement(first.kind === 'video' ? 'video' : 'img');
  media.src = first.url;
  if (first.kind === 'video') {
    media.preload = 'metadata'; media.muted = true; media.playsInline = true;
  } else media.alt = post.title;
  preview.appendChild(media);
  if (post.media.length > 1) card.querySelector('.grid-badge').textContent = `${post.media.length} files`;
  else if (first.kind === 'video') card.querySelector('.grid-badge').textContent = 'Video';
  const reactions = card.querySelector('.grid-reactions');
  if (post.state.reaction === 'like') {
    reactions.insertAdjacentHTML('beforeend', '<span class="grid-reaction liked" title="Liked">♥</span>');
  }
  if (post.state.reaction === 'dislike') {
    reactions.insertAdjacentHTML('beforeend', '<span class="grid-reaction disliked" title="Disliked">−</span>');
  }
  if (post.state.saved) {
    reactions.insertAdjacentHTML('beforeend', '<span class="grid-reaction saved" title="Saved">★</span>');
  }
  card.querySelector('.grid-caption strong').textContent = post.title;
  card.querySelector('.grid-caption small').textContent = post.date || '';
  card.addEventListener('click', () => {
    accountGridReturn = {
      key: post.key, position, scrollTop: feed.scrollTop,
    };
    startAccountPlayback('newest', position, post.key);
  });
  return card;
}

function updateButtons(card) {
  const state = card.post.state;
  card.querySelector('[data-action="like"]').classList.toggle('active', state.reaction === 'like');
  card.querySelector('[data-action="dislike"]').classList.toggle('active', state.reaction === 'dislike');
  card.querySelector('[data-action="save"]').classList.toggle('active', state.saved);
}

async function saveState(card, patch) {
  const previous = {...card.post.state};
  Object.assign(card.post.state, patch);
  updateButtons(card);
  try {
    const saved = await api('/api/state', {method: 'POST', body: JSON.stringify({key: card.post.key, ...patch})});
    Object.assign(card.post.state, saved.state); updateButtons(card); refreshStats();
    if (patch.viewed === true && saved.state?.viewed
        && card.dataset.viewedNotified !== 'true') {
      card.dataset.viewedNotified = 'true';
      window.parent.postMessage({
        type: 'archiver:post-viewed',
        day: card.post.published_date || card.post.date || '',
        key: card.post.key,
      }, '*');
    }
    if (saved.deletion?.status === 'cancelled') {
      toast('Scheduled deletion cancelled');
    }
  }
  catch (error) { Object.assign(card.post.state, previous); updateButtons(card); toast(`Could not save: ${error.message}`); }
}

function handleAction(card, action) {
  const state = card.post.state;
  if (action === 'like') saveState(card, {reaction: state.reaction === 'like' ? null : 'like'});
  if (action === 'dislike') saveState(card, {reaction: state.reaction === 'dislike' ? null : 'dislike'});
  if (action === 'save') saveState(card, {saved: !state.saved});
  if (action === 'account') {
    openAccount(card.post, card);
  }
  if (action === 'daily-list') openDailyList();
  if (action === 'previous-media') moveMedia(card, -1);
  if (action === 'next-media') moveMedia(card, 1);
  if (action === 'rotate') rotateCurrentMedia(card);
  if (action === 'fullscreen') {
    toggleFullscreen(card);
  }
}

async function toggleFullscreen(card) {
  try {
    const strip = card?.querySelector('.media-strip');
    fullscreenRestore = null;
    if (card?.isConnected && strip) {
      const page = Math.round(strip.scrollLeft / Math.max(strip.clientWidth, 1));
      card.dataset.mediaPage = String(page);
      fullscreenRestore = {card, strip, page};
    }

    if (window.parent !== window) {
      window.parent.postMessage({type: 'archiver:toggle-viewer-fullscreen'}, '*');
      return;
    }
    if (window.pywebview?.api?.toggle_fullscreen) {
      const fullscreen = await window.pywebview.api.toggle_fullscreen();
      applyMonitorFullscreen(Boolean(fullscreen));
      return;
    }
    if (document.fullscreenElement) await document.exitFullscreen();
    else await (card?.querySelector('.media-stage') || document.documentElement).requestFullscreen();
  } catch (_) {
    toast('Fullscreen is unavailable');
  }
}

function applyMonitorFullscreen(fullscreen) {
  document.documentElement.classList.toggle('native-fullscreen', fullscreen);
  const restore = fullscreenRestore;
  if (!restore?.card?.isConnected) return;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    restore.strip.scrollLeft = restore.page * restore.strip.clientWidth;
    restore.card.dataset.mediaPage = String(restore.page);
    restore.card.scrollIntoView({behavior: 'auto', block: 'start'});
    activeCard = restore.card;
  }));
}

document.addEventListener('fullscreenchange', () => {
  document.documentElement.classList.toggle(
    'native-fullscreen', Boolean(document.fullscreenElement));
});

function playVisibleMedia(card) {
  const video = currentVideo(card);
  document.querySelectorAll('video').forEach(other => { if (other !== video) other.pause(); });
  if (video && viewerActive && autoplayEnabled && !playbackSuspended && !document.hidden && card === activeCard) {
    video.play().catch(() => {});
  }
}

function togglePlayback(video) {
  if (!viewerActive) return;
  autoplayEnabled = true; playbackSuspended = false;
  video.paused ? video.play().catch(() => {}) : video.pause();
}

window.viewerPauseAll = () => {
  playbackSuspended = true;
  document.querySelectorAll('video').forEach(video => video.pause());
};

function moveMedia(card, direction) {
  autoplayEnabled = true;
  const strip = card.querySelector('.media-strip');
  const measured = Math.round(strip.scrollLeft / Math.max(strip.clientWidth, 1));
  const stored = Number(card.dataset.mediaTarget ?? card.dataset.mediaPage);
  const current = Number.isInteger(stored) ? stored : measured;
  const target = Math.max(0, Math.min(strip.children.length - 1, current + direction));
  if (target !== current) hidePostInfo(card);
  card.dataset.mediaPage = String(target);
  card.dataset.mediaTarget = String(target);
  strip.scrollTo({left: target * strip.clientWidth, behavior: 'smooth'});
  clearTimeout(card.mediaTargetTimer);
  card.mediaTargetTimer = setTimeout(() => {
    delete card.dataset.mediaTarget;
    card.dataset.mediaPage = String(
      Math.round(strip.scrollLeft / Math.max(strip.clientWidth, 1))
    );
  }, 450);
}

function currentVideo(card) {
  const item = currentMediaItem(card);
  return item?.tagName === 'VIDEO' ? item : null;
}

function currentMediaItem(card) {
  const strip = card.querySelector('.media-strip');
  const page = Math.round(strip.scrollLeft / Math.max(strip.clientWidth, 1));
  return strip.children[page];
}

function applyMediaRotation(item, stage) {
  const rotation = ((Number(item?.dataset.rotation || 0) % 360) + 360) % 360;
  const rotated = rotation !== 0;
  item?.classList.toggle('rotated', rotated);
  if (!rotated) {
    item?.style.removeProperty('--rotate-scale');
    item?.style.removeProperty('--rotate-angle');
    return;
  }
  const width = item.videoWidth || item.naturalWidth;
  const height = item.videoHeight || item.naturalHeight;
  const bounds = stage?.getBoundingClientRect();
  if (!width || !height || !bounds?.width || !bounds?.height) {
    item.style.setProperty('--rotate-scale', '1');
    return;
  }
  const displayedWidth = Math.min(bounds.width, bounds.height * width / height);
  const displayedHeight = displayedWidth * height / width;
  const swapsDimensions = rotation === 90 || rotation === 270;
  const visualWidth = swapsDimensions ? displayedHeight : displayedWidth;
  const visualHeight = swapsDimensions ? displayedWidth : displayedHeight;
  const scale = Math.min(
    bounds.width / visualWidth,
    bounds.height / visualHeight,
  );
  item.style.setProperty('--rotate-scale', String(Number.isFinite(scale) && scale > 0 ? scale : 1));
  item.style.setProperty('--rotate-angle', `${rotation}deg`);
}

function updateRotateButton(card, item) {
  const button = card.querySelector('[data-action="rotate"]');
  if (!button) return;
  const portraitVideo = item?.tagName === 'VIDEO'
    && item.videoWidth > 0 && item.videoHeight > item.videoWidth * 1.15;
  const rotation = ((Number(item?.dataset.rotation || 0) % 360) + 360) % 360;
  const rotated = rotation !== 0;
  button.classList.toggle('hidden', !portraitVideo);
  button.classList.toggle('active', portraitVideo && rotated);
  button.setAttribute('aria-pressed', String(portraitVideo && rotated));
  const label = `Rotate video 90° clockwise (current: ${rotation}°)`;
  button.title = label;
  button.setAttribute('aria-label', label);
}

function updateOrientation(card) {
  const item = currentMediaItem(card);
  const width = item?.tagName === 'VIDEO' ? item.videoWidth : item?.naturalWidth;
  const height = item?.tagName === 'VIDEO' ? item.videoHeight : item?.naturalHeight;
  if (width && height) {
    card.dataset.orientation = width / height > 1.15 ? 'landscape' : 'portrait';
  }
  applyMediaRotation(item, card.querySelector('.media-stage'));
  updateRotateButton(card, item);
}

function rotateCurrentMedia(card) {
  const item = currentMediaItem(card);
  if (!item || item.tagName !== 'VIDEO' || !item.videoWidth
      || item.videoHeight <= item.videoWidth * 1.15) return;
  item.dataset.rotation = String((Number(item.dataset.rotation || 0) + 90) % 360);
  updateOrientation(card);
  wakePostInfo(1800);
}

window.addEventListener('resize', () => {
  document.querySelectorAll('.post-card').forEach(updateOrientation);
});

function updateProgress(card) {
  const video = currentVideo(card), progress = card.querySelector('.video-progress');
  const fill = card.querySelector('.video-progress-fill');
  progress.classList.toggle('hidden', !video);
  const ratio = video && Number.isFinite(video.duration) && video.duration > 0
    ? Math.min(1, video.currentTime / video.duration) : 0;
  fill.style.width = `${ratio * Math.max(0, progress.clientWidth - 8)}px`;
}

function hidePostInfo(card) {
  if (card === activeCard) clearTimeout(infoIdleTimer);
  card.classList.add('info-idle');
}

function wakePostInfo(delay = 1000) {
  if (!activeCard || isGridPage()) return;
  const card = activeCard;
  card.classList.remove('info-idle');
  clearTimeout(infoIdleTimer);
  infoIdleTimer = setTimeout(() => {
    card.classList.add('info-idle');
  }, delay);
}

function wakePostInfoNearTitle(event) {
  if (!activeCard || isGridPage()) return;
  const rect = activeCard.getBoundingClientRect();
  const hotspotHeight = 120;
  if (event.clientX >= rect.left && event.clientX <= rect.right
      && event.clientY >= rect.top && event.clientY <= rect.bottom
      && (event.clientY >= rect.bottom - hotspotHeight
          || event.clientY <= rect.top + 65
          || event.clientX <= rect.left + 75
          || event.clientX >= rect.right - 100)) {
    wakePostInfo();
  }
}

function openAccount(post, sourceCard = null) {
  rememberHome();
  document.querySelector('#dailyHeading')?.classList.add('hidden');
  document.querySelector('#browseActions').classList.add('hidden');
  feed.classList.remove('hidden');
  if (!selectedAccount && !collectionPage && filter === 'all' && sourceCard) {
    const video = currentVideo(sourceCard);
    homeReturn = {
      key: post.key,
      position: Number(sourceCard.dataset.position) || 0,
      mediaPage: Number(sourceCard.dataset.mediaPage) || 0,
      videoTime: video?.currentTime || 0,
      wasPaused: video ? video.paused : true,
    };
  }
  if (dailyDay && sourceCard && !selectedAccount) {
    const video = currentVideo(sourceCard);
    dailyReturn = {
      key: post.key,
      position: Number(sourceCard.dataset.position) || 0,
      mediaPage: Number(sourceCard.dataset.mediaPage) || 0,
      videoTime: video?.currentTime || 0,
      wasPaused: video ? video.paused : true,
    };
  }
  filter = 'all';
  document.querySelectorAll('[data-account-filter]').forEach(button =>
    button.classList.toggle('active', button.dataset.accountFilter === 'all'));
  document.querySelectorAll('.nav-item').forEach(item =>
    item.classList.toggle('active', item.dataset.filter === 'all'));
  selectedAccount = {
    id: post.account_id, platform: post.platform,
    name: post.account, avatar: post.avatar,
  };
  collectionPage = null;
  document.querySelector('#accountPageBar').classList.remove('collection-page');
  document.querySelector('#accountPageBar').classList.remove('deleted-collection');
  document.querySelector('#accountPageAvatar').src = post.avatar;
  document.querySelector('#accountPageName').textContent = post.account;
  document.querySelector('#accountPageMeta').textContent = `${post.platform} · loading posts…`;
  document.querySelector('#accountPageBar').classList.remove('hidden');
  loadRelatedAccounts();
  setAccountView('grid');
  reloadFeed();
}

document.querySelector('#clearDeleted').addEventListener('click', () => {
  const dialog = document.createElement('dialog');
  dialog.className = 'account-delete-dialog';
  dialog.innerHTML = '<h2 id="deleteDialogTitle">Clear deleted history?</h2><p>Hide completed deletions from this list. Their media files have already been removed. Pending deletions and errors stay visible, and cleared posts stay blocked from future syncs.</p><p role="alert"></p><div class="dialog-actions"><button data-cancel autofocus>Cancel</button><button data-clear>Clear history</button></div>';
  dialog.setAttribute('aria-labelledby', 'deleteDialogTitle');
  let busy = false;
  dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
  dialog.addEventListener('close', () => dialog.remove());
  dialog.querySelector('[data-cancel]').onclick = () => dialog.close();
  dialog.querySelector('[data-clear]').onclick = async () => {
    busy = true;
    dialog.querySelectorAll('button').forEach(button => { button.disabled = true; });
    try {
      const result = await api('/api/deletion-history/clear', {method: 'POST'});
      dialog.close();
      if (collectionPage === 'disliked') reloadFeed();
      toast(`Cleared ${result.cleared} deleted posts from history.`);
    } catch (error) {
      dialog.querySelector('[role="alert"]').textContent = error.message;
    } finally {
      busy = false;
      dialog.querySelectorAll('button').forEach(button => { button.disabled = false; });
    }
  };
  document.body.append(dialog); dialog.showModal();
});

document.querySelector('#deleteAccount').addEventListener('click', () => {
  if (!selectedAccount) return;
  const account = {...selectedAccount};
  if (window.parent !== window) {
    window.parent.postMessage({type: 'archiver:confirm-untrack', account}, '*');
    return;
  }
  const dialog = document.createElement('dialog');
  dialog.className = 'account-delete-dialog';
  dialog.innerHTML = '<h2 id="deleteDialogTitle">Untrack account?</h2><p class="account-name"></p><p>Liked or saved posts will be preserved in the shared 未分类 folder. All other posts will be permanently deleted in the background. Other accounts are not affected.</p><p role="alert"></p><div class="dialog-actions"><button data-choice="cancel" autofocus>Cancel</button><button data-choice="delete">Untrack</button></div>';
  dialog.setAttribute('aria-labelledby', 'deleteDialogTitle');
  dialog.querySelector('.account-name').textContent = account.name;
  let busy = false;
  dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
  dialog.addEventListener('close', () => dialog.remove());
  dialog.querySelectorAll('button').forEach(button => button.addEventListener('click', async () => {
    if (button.dataset.choice === 'cancel') { dialog.close(); return; }
    busy = true;
    dialog.querySelectorAll('button').forEach(item => { item.disabled = true; });
    try {
      const response = await fetch('/api/accounts/delete-local', {
        method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({platform: account.platform, account_id: account.id}),
      });
      if (!response.ok) throw new Error(await response.text());
      dialog.close();
      returnAfterUntrack();
      toast('Untracking in the background. Liked and saved posts will be kept in 未分类.');
    } catch (error) {
      dialog.querySelector('[role="alert"]').textContent = error.message;
    } finally {
      busy = false;
      dialog.querySelectorAll('button').forEach(item => { item.disabled = false; });
    }
  }));
  document.body.append(dialog); dialog.showModal();
});

function returnAfterUntrack() {
  // Leave the deleted account directly, even when its player is open.
  // Keep the origin and playback snapshots used by normal Back navigation.
  accountView = 'grid';
  accountGridReturn = null;
  pendingPlaybackFocus = null;
  pendingGridFocus = null;
  closeAccount();
}

function closeAccount() {
  if ((selectedAccount || collectionPage) && accountView !== 'grid') {
    setAccountView('grid');
    if (accountGridReturn) {
      pendingGridFocus = accountGridReturn;
      accountGridReturn = null;
      reloadFeed(0);
    } else reloadFeed();
    return;
  }
  if (dailyDay && selectedAccount) {
    const focus = dailyReturn;
    dailyReturn = null;
    selectedAccount = null;
    collectionPage = null;
    document.querySelector('#browseActions').classList.remove('hidden');
    filter = launchParams.get('dailyFilter') === 'unseen' ? 'unseen' : 'all';
    document.querySelector('#dailyHeading')?.classList.remove('hidden');
    document.querySelector('#accountPageBar').classList.add('hidden');
    document.querySelector('#relatedAccounts').classList.add('hidden');
    feed.classList.remove('grid-mode');
    autoplayEnabled = false;
    pendingPlaybackFocus = focus;
    reloadFeed(Math.max(0, (focus?.position || 0) - 6));
    return;
  }
  if (dailyDay && collectionPage === 'daily') {
    exitDailyMode();
    return;
  }
  selectedAccount = null;
  collectionPage = null;
  document.querySelector('#browseActions').classList.remove('hidden');
  filter = dailyDay ? (launchParams.get('dailyFilter') === 'unseen' ? 'unseen' : 'all') : 'all';
  if (dailyDay) {
    document.querySelector('#browseActions').classList.add('hidden');
    document.querySelector('#dailyHeading')?.classList.remove('hidden');
  }
  document.querySelectorAll('.nav-item').forEach(item =>
    item.classList.toggle('active', item.dataset.filter === 'all'));
  document.querySelector('#accountPageBar').classList.add('hidden');
  document.querySelector('#relatedAccounts').classList.add('hidden');
  feed.classList.remove('grid-mode');
  restoreHomeFeed();
}

function exitDailyMode() {
  if (!dailyDay) return;
  dailyDay = '';
  launchParams.delete('day');
  launchParams.delete('dailyFilter');
  selectedAccount = null;
  collectionPage = null;
  dailyReturn = null;
  homeSnapshot = null;
  homeReturn = null;
  pendingPlaybackFocus = null;
  pendingGridFocus = null;
  accountGridReturn = null;
  document.querySelector('#browseActions').classList.remove('hidden');
  document.querySelector('#accountPageBar').classList.add('hidden');
  document.querySelector('#relatedAccounts').classList.add('hidden');
  document.querySelector('#dailyHeading')?.remove();
  feed.classList.remove('grid-mode');
  filter = 'all';
  document.querySelectorAll('.nav-item').forEach(item =>
    item.classList.toggle('active', item.dataset.filter === 'all'));
  reloadFeed();
}

function openDailyList() {
  if (!dailyDay) return;
  homeReturn = null; accountGridReturn = null; pendingPlaybackFocus = null; pendingGridFocus = null;
  document.querySelector('#dailyHeading')?.classList.add('hidden');
  feed.classList.remove('hidden');
  openCollection('daily');
}

function openCollection(name) {
  rememberHome();
  document.querySelector('#browseActions').classList.remove('hidden');
  document.querySelectorAll('.nav-item').forEach(item =>
    item.classList.toggle('active', item.dataset.filter === name || (name === 'retained' && item.id === 'deletedNav')));
  selectedAccount = null;
  collectionPage = name;
  const labels = {liked: 'Liked posts', saved: 'Saved posts', disliked: 'Deleted posts', retained: 'Preserved posts'};
  const label = name === 'daily' ? `Daily list · ${dailyDay}` : labels[name] || 'Posts';
  if (name === 'daily') filter = launchParams.get('dailyFilter') === 'unseen' ? 'unseen' : 'all';
  document.querySelector('#accountPageName').textContent = label;
  document.querySelector('#accountPageMeta').textContent = 'loading posts…';
  document.querySelector('#accountPageBar').classList.add('collection-page');
  document.querySelector('#accountPageBar').classList.toggle('retained-collection', name === 'retained');
  document.querySelector('#accountPageBar').classList.toggle('deleted-collection', name === 'disliked');
  document.querySelector('#accountPageBar').classList.remove('hidden');
  document.querySelector('#relatedAccounts').classList.add('hidden');
  setAccountView('grid');
  reloadFeed();
}

async function loadRelatedAccounts() {
  if (!selectedAccount) return;
  const requested = `${selectedAccount.platform}:${selectedAccount.id}`;
  const panel = document.querySelector('#relatedAccounts');
  const list = document.querySelector('#relatedList');
  list.innerHTML = '<div class="related-empty">Loading group…</div>';
  panel.classList.remove('hidden');
  try {
    const data = await api(`/api/accounts/${encodeURIComponent(selectedAccount.platform)}/${encodeURIComponent(selectedAccount.id)}/related`);
    if (!selectedAccount || `${selectedAccount.platform}:${selectedAccount.id}` !== requested) return;
    document.querySelector('#relatedHeading').textContent = data.group
      ? `Other accounts · ${data.group}` : 'Other accounts';
    list.innerHTML = '';
    if (!data.accounts.length) {
      list.innerHTML = '<div class="related-empty">No other accounts in this group.</div>';
      return;
    }
    data.accounts.forEach(account => {
      const button = document.createElement('button');
      button.className = 'related-account';
      button.innerHTML = '<img alt=""><div><strong></strong><small></small></div>';
      button.querySelector('img').src = account.avatar;
      button.querySelector('img').alt = account.account;
      button.querySelector('strong').textContent = account.account;
      button.querySelector('small').textContent = `${account.platform} · ${account.posts.toLocaleString()} posts`;
      button.addEventListener('click', () => openAccount(account));
      list.appendChild(button);
    });
  } catch (error) {
    list.innerHTML = '<div class="related-empty">Could not load group accounts.</div>';
  }
}

function isGridPage() {
  return Boolean(selectedAccount || collectionPage) && accountView === 'grid';
}

function setAccountView(view) {
  accountView = view;
  document.querySelectorAll('[data-account-view]').forEach(button =>
    button.classList.toggle('active', button.dataset.accountView === view));
  feed.classList.toggle('grid-mode', view === 'grid');
}

function setAccountFilter(nextFilter) {
  if (!selectedAccount) return;
  filter = nextFilter;
  document.querySelectorAll('[data-account-filter]').forEach(button =>
    button.classList.toggle('active', button.dataset.accountFilter === nextFilter));
  reloadFeed();
}

function startAccountPlayback(order, start = 0, key = '') {
  autoplayEnabled = true; playbackSuspended = false;
  if (order === 'random') {
    reseedFeed();
    pendingPlaybackFocus = null;
  }
  setAccountView(order);
  if (order === 'newest' && key) {
    pendingPlaybackFocus = {key, position: start, mediaPage: 0, loadFromStart: true};
    reloadFeed(0);
  } else reloadFeed(start);
}

function reseedFeed() {
  feedSeed = crypto.randomUUID();
  sessionStorage.setItem('viewer-seed', feedSeed);
}

const observer = new IntersectionObserver(entries => {
  if (!viewerActive) return;
  entries.forEach(entry => {
    const card = entry.target;
    if (entry.isIntersecting && entry.intersectionRatio > .65) {
      const changedPost = activeCard !== card;
      activeCard = card;
      if (changedPost) {
        if (Number(card.dataset.mediaPage) === 0) wakePostInfo(2800);
        else hidePostInfo(card);
      }
      document.querySelectorAll('video').forEach(video => { if (!card.contains(video)) video.pause(); });
      const video = currentVideo(card);
      if (video) {
        if (card.dataset.restorePaused === 'true') {
          video.pause(); delete card.dataset.restorePaused;
        } else playVisibleMedia(card);
      }
      // Every playback refreshes recency; it is the weighting signal for the
      // next randomized session, not merely a one-time seen flag.
      saveState(card, {viewed: true});
      const cards = [...feed.querySelectorAll('.post-card')];
      if (!ended && cards.indexOf(card) >= cards.length - 3) loadMore();
    }
  });
}, {root: feed, threshold: [.65]});

async function loadMore() {
  if (loading || ended) return;
  const generation = feedGeneration;
  loading = true;
  let loader = document.createElement('div'); loader.className = 'loader'; loader.textContent = 'Loading archive…'; feed.appendChild(loader);
  try {
    const accountQuery = selectedAccount
      ? `&account_id=${encodeURIComponent(selectedAccount.id)}` : '';
    const selectedPlatform = selectedAccount ? selectedAccount.platform : filter === 'retained' ? (window.retainedPlatform || 'all') : platform;
    const libraryPage = Boolean(selectedAccount || collectionPage);
    const inDailyList = dailyDay && !selectedAccount && (!collectionPage || collectionPage === 'daily');
    const order = inDailyList || (!selectedAccount && playlistRuns) || (libraryPage && accountView !== 'random') ? 'newest' : 'random';
    const pageSize = isGridPage() ? 60 : 16;
    const pageStart = offset;
    const playlistQuery = inDailyList ? `&day=${encodeURIComponent(dailyDay)}` : !selectedAccount && playlistRuns ? `&runs=${encodeURIComponent(playlistRuns)}` : '';
    const searchQuery = filter === 'retained' ? `&q=${encodeURIComponent(window.retainedSearch || '')}` : '';
    const data = await api(`/api/feed?filter=${encodeURIComponent(filter)}&platform=${encodeURIComponent(selectedPlatform)}${accountQuery}${playlistQuery}${searchQuery}&seed=${encodeURIComponent(feedSeed)}&order=${order}&offset=${offset}&limit=${pageSize}`);
    // A navigation may have replaced the feed while this request was in
    // flight. Never insert relative to a loader from the previous feed.
    if (generation !== feedGeneration) {
      loader.remove();
      return;
    }
    if (data.refreshing && !data.items.length) {
      loader.textContent = 'Indexing archive in the background…';
      await new Promise(resolve => setTimeout(resolve, 1500));
      setTimeout(() => { if (generation === feedGeneration) loadMore(); }, 0);
      return;
    }
    total = data.total;
    if (dailyUnseenFocusPending && dailyDay && !selectedAccount && !collectionPage) {
      const unseenIndex = data.items.findIndex(post => !post.state?.viewed);
      if (unseenIndex >= 0) {
        pendingPlaybackFocus = {
          key: data.items[unseenIndex].key,
          position: pageStart + unseenIndex,
          mediaPage: 0,
        };
        dailyUnseenFocusPending = false;
      } else if ((data.next_offset ?? offset + data.items.length) >= data.total) {
        dailyUnseenFocusPending = false;
      }
    }
    data.items.forEach((post, index) => feed.insertBefore(
      isGridPage()
        ? createGridPost(post, pageStart + index) : createPost(post, pageStart + index),
      loader,
    ));
    offset = data.next_offset ?? offset + data.items.length;
    if (selectedAccount) {
      const filterLabel = filter === 'liked' ? ' liked' : filter === 'saved' ? ' saved' : '';
      document.querySelector('#accountPageMeta').textContent =
        `${selectedAccount.platform} · ${total.toLocaleString()}${filterLabel} posts`;
    } else if (collectionPage) {
      document.querySelector('#accountPageMeta').textContent =
        `${total.toLocaleString()} ${collectionPage} posts`;
    }
    ended = offset >= total; if (!data.items.length && offset === 0) showEmpty();
    if (pendingPlaybackFocus) {
      const focus = pendingPlaybackFocus;
      const card = [...feed.querySelectorAll('.post-card')].find(
        item => item.dataset.key === focus.key
      );
      if (card) {
        pendingPlaybackFocus = null;
        requestAnimationFrame(() => {
          const strip = card.querySelector('.media-strip');
          const page = Math.max(0, Math.min(
            strip.children.length - 1, Number(focus.mediaPage) || 0,
          ));
          card.dataset.mediaPage = String(page);
          strip.scrollLeft = page * strip.clientWidth;
          if (focus.wasPaused) card.dataset.restorePaused = 'true';
          card.scrollIntoView({behavior: 'auto', block: 'start'});
          activeCard = card;
          const video = currentVideo(card);
          if (video && focus.videoTime) {
            video.currentTime = focus.videoTime;
          }
        });
      }
    }
    if (pendingGridFocus) {
      const focus = pendingGridFocus;
      const card = [...feed.querySelectorAll('.grid-post')].find(
        item => item.dataset.key === focus.key
      );
      if (card) {
        pendingGridFocus = null;
        requestAnimationFrame(() => {
          feed.scrollTop = focus.scrollTop;
          card.focus({preventScroll: true});
        });
      }
    }
  } catch (error) {
    if (generation !== feedGeneration) return;
    toast(`Could not load archive: ${error.message}`);
    const retry = document.createElement('button');
    retry.className = 'archive-retry'; retry.textContent = 'Connection failed. Retry loading';
    retry.onclick = () => { retry.remove(); loadMore(); };
    feed.append(retry);
  }
  loader.remove(); loading = false;
  if (dailyUnseenFocusPending && dailyDay && !selectedAccount && !collectionPage && !ended) {
    loadMore();
    return;
  }
  if ((pendingPlaybackFocus?.loadFromStart || pendingGridFocus) && !ended) loadMore();
}

function showEmpty() {
  activeCard = null;
  feed.innerHTML = '<div class="empty"><div><strong>No posts here</strong><p>Try another date or filter.</p><button class="empty-exit">Exit fullscreen</button></div></div>';
  feed.querySelector('.empty-exit').addEventListener('click', () => toggleFullscreen(null));
}
function reloadFeed(start = 0) {
  feedIsHome = !selectedAccount && !collectionPage && filter === 'all';
  feedGeneration += 1;
  loading = false;
  observer.disconnect(); feed.innerHTML = ''; offset = start;
  total = 0; ended = false; activeCard = null; loadMore();
}

document.querySelectorAll('.nav-item[data-filter]').forEach(button => button.addEventListener('click', () => {
  if (button.dataset.filter === 'all' && dailyDay) {
    exitDailyMode();
    return;
  }
  if (button.dataset.filter === 'all' && filter === 'all' && !selectedAccount && !collectionPage) return;
  rememberHome();
  document.querySelector('#browseActions').classList.remove('hidden');
  feed.classList.remove('hidden');
  document.querySelectorAll('.nav-item').forEach(item => item.classList.remove('active'));
  button.classList.add('active'); filter = button.dataset.filter;
  if (filter === 'liked' || filter === 'saved' || filter === 'disliked' || filter === 'retained') {
    openCollection(filter);
    return;
  }
  selectedAccount = null;
  collectionPage = null;
  document.querySelector('#accountPageBar').classList.add('hidden');
  document.querySelector('#relatedAccounts').classList.add('hidden');
  feed.classList.remove('grid-mode');
  restoreHomeFeed();
}));
document.querySelector('#accountBack').addEventListener('click', closeAccount);
document.querySelectorAll('[data-account-filter]').forEach(button => button.addEventListener('click', () => {
  setAccountFilter(button.dataset.accountFilter);
}));
document.querySelectorAll('[data-account-view]').forEach(button => button.addEventListener('click', () => {
  if (button.dataset.accountView === 'grid') {
    setAccountView('grid'); reloadFeed();
  } else startAccountPlayback(button.dataset.accountView);
}));
// Navigation enables playback for the next visible post, not on page entry.
feed.addEventListener('wheel', () => { autoplayEnabled = true; }, {passive: true});
feed.addEventListener('touchmove', () => { autoplayEnabled = true; }, {passive: true});
feed.addEventListener('pointerdown', event => {
  if (event.target === feed || event.target.closest?.('.media-strip')) autoplayEnabled = true;
}, {passive: true});
feed.addEventListener('scroll', () => {
  if (isGridPage()
      && feed.scrollTop + feed.clientHeight >= feed.scrollHeight - 500) loadMore();
}, {passive: true});
feed.addEventListener('pointermove', wakePostInfoNearTitle, {passive: true});
document.addEventListener('pointermove', event => {
  const drawer = document.querySelector('#relatedAccounts');
  if (!drawer.classList.contains('hidden') && event.clientX >= window.innerWidth - 32) {
    drawer.classList.add('edge-open');
  } else if (!drawer.classList.contains('hidden')
      && event.clientX < window.innerWidth - drawer.offsetWidth - 12) {
    drawer.classList.remove('edge-open');
  }
}, {passive: true});
document.documentElement.dataset.theme = localStorage.getItem('viewer-theme') || 'dark';
window.addEventListener('pywebviewready', () => {
  applyNativeTheme(document.documentElement.dataset.theme);
  setTimeout(() => applyNativeTheme(document.documentElement.dataset.theme), 300);
});

function keyboardCard() {
  const centered = document.elementFromPoint(
    Math.round(window.innerWidth / 2), Math.round(window.innerHeight / 2),
  )?.closest('.post-card');
  return centered || (activeCard?.isConnected ? activeCard : null);
}

function startRightHold(video, tapAction = null) {
  if (rightHoldVideo) return;
  rightHoldVideo = video;
  rightHoldActive = false;
  rightHoldWasPaused = video.paused;
  rightHoldPreviousRate = video.playbackRate || 1;
  rightHoldTapAction = tapAction;
  rightHoldTimer = setTimeout(() => {
    if (rightHoldVideo !== video) return;
    rightHoldActive = true;
    video.playbackRate = 2;
    video.play().catch(() => {});
  }, 280);
}

function finishRightHold(commitTap = true) {
  if (!rightHoldVideo) return;
  const video = rightHoldVideo;
  clearTimeout(rightHoldTimer); rightHoldTimer = null;
  if (rightHoldActive) {
    video.playbackRate = rightHoldPreviousRate;
    if (rightHoldWasPaused) video.pause();
  } else if (commitTap) {
    if (rightHoldTapAction) rightHoldTapAction();
    else {
      const duration = Number.isFinite(video.duration) ? video.duration : Infinity;
      video.currentTime = Math.max(0, Math.min(duration, video.currentTime + 5));
      const card = video.closest('.post-card');
      if (card) updateProgress(card);
    }
  }
  rightHoldVideo = null; rightHoldActive = false; rightHoldTapAction = null;
}

document.addEventListener('keydown', event => {
  if (event.target.closest?.('input, select, textarea')) return;
  if ((event.key === 'Escape' || event.key.toLowerCase() === 'f')
      && document.documentElement.classList.contains('native-fullscreen')) {
    event.preventDefault();
    toggleFullscreen(activeCard);
    return;
  }
  const card = keyboardCard();
  if (!card) return;
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    autoplayEnabled = true;
    event.preventDefault(); const sibling = event.key === 'ArrowDown' ? card.nextElementSibling : card.previousElementSibling;
    if (sibling?.classList.contains('post-card')) sibling.scrollIntoView({behavior: 'smooth'});
  }
  if (event.key === 'ArrowRight') {
    event.preventDefault();
    const hasMultipleMedia = (card.post?.media?.length || 0) > 1;
    const video = currentVideo(card);
    if (hasMultipleMedia) {
      if (!event.repeat) {
        if (video) startRightHold(video, () => moveMedia(card, 1));
        else moveMedia(card, 1);
      }
    } else if (video) {
      if (!event.repeat) startRightHold(video);
    } else {
      moveMedia(card, 1);
    }
  }
  if (event.key === 'ArrowLeft') {
    event.preventDefault();
    const hasMultipleMedia = (card.post?.media?.length || 0) > 1;
    const video = currentVideo(card);
    if (hasMultipleMedia) {
      if (!event.repeat) moveMedia(card, -1);
    } else if (video) {
      const duration = Number.isFinite(video.duration) ? video.duration : Infinity;
      video.currentTime = Math.max(0, Math.min(duration, video.currentTime - 5));
      updateProgress(card);
    } else moveMedia(card, -1);
  }
  if (event.key.toLowerCase() === 'l') handleAction(card, 'like');
  if (event.key.toLowerCase() === 'd') handleAction(card, 'dislike');
  if (event.key.toLowerCase() === 's') handleAction(card, 'save');
  if (event.key.toLowerCase() === 'r') handleAction(card, 'rotate');
  if (event.key.toLowerCase() === 'f') handleAction(card, 'fullscreen');
  if (event.code === 'Space') { event.preventDefault(); const video = currentVideo(card); if (video) togglePlayback(video); }
});
document.addEventListener('keyup', event => {
  if (event.key === 'ArrowRight') finishRightHold(true);
});
let blurPauseTimer;
window.addEventListener('blur', () => {
  finishRightHold(false);
  clearTimeout(blurPauseTimer);
  blurPauseTimer = setTimeout(() => window.viewerPauseAll(), 300);
  if (window.parent !== window) window.parent.postMessage({type: 'archiver:mirror-focus-check'}, '*');
});
window.addEventListener('focus', () => { clearTimeout(blurPauseTimer); playbackSuspended = false; });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) window.viewerPauseAll();
});
window.addEventListener('message', event => {
  if (event.source !== window.parent) return;
  if (event.data?.type === 'archiver:untrack-started') {
    returnAfterUntrack();
    toast('Untracking in the background. Liked and saved posts will be kept in 未分类.');
  }
  if (event.data?.type === 'archiver:viewer-active') {
    viewerActive = Boolean(event.data.active);
    if (!viewerActive) {
      rememberHome();
      autoplayEnabled = false;
      window.viewerPauseAll();
      publishMirror();
    } else {
      playbackSuspended = false;
      // Initial embedded load waits for its parent's activity handshake.
      // Returning to an existing card must not move it or restart playback.
      if (!activeCard) {
        observer.disconnect();
        feed.querySelectorAll('.post-card').forEach(card => observer.observe(card));
      }
    }
  }
  if (event.data?.type === 'archiver:mirror-focus-result' && event.data.focused) clearTimeout(blurPauseTimer);
  if (viewerActive && event.data?.type === 'archiver:mirror-command' && activeCard?.isConnected && !isGridPage()) {
    const video = currentVideo(activeCard);
    const {action, value} = event.data;
    if (action === 'pause') window.viewerPauseAll();
    if (action === 'toggle' && video) togglePlayback(video);
    if (action === 'seek' && video && Number.isFinite(value) && Number.isFinite(video.duration)) video.currentTime = Math.max(0, Math.min(video.duration, video.currentTime + value));
    if (action === 'previous' || action === 'next') moveMedia(activeCard, action === 'next' ? 1 : -1);
    publishMirror();
  }
  if (event.data?.type === 'archiver:pause-viewer') {
    playbackSuspended = true;
    document.querySelectorAll('video').forEach(video => video.pause());
  }
  if (event.data?.type === 'archiver:viewer-fullscreen-changed') {
    applyMonitorFullscreen(Boolean(event.data.fullscreen));
  }
});

refreshStats().catch(() => {});
window.addEventListener('pagehide', rememberHome);
if (dailyDay) {
  filter = launchParams.get('dailyFilter') === 'unseen' ? 'unseen' : 'all';
  document.querySelector('#browseActions').classList.remove('hidden');
  const heading = document.createElement('div');
  heading.className = 'account-page-bar';
  heading.id = 'dailyHeading';
  heading.textContent = dailyDay;
  feed.before(heading);
}
const requestedFile = launchParams.get('file');
const requestedAccount = launchParams.get('account');
if (requestedFile) {
  api(`/api/locate?path=${encodeURIComponent(requestedFile)}`).then(located => {
    openAccount(located);
    setAccountView('newest');
    pendingPlaybackFocus = {
      key: located.key, position: located.position, mediaPage: 0, loadFromStart: true,
    };
    reloadFeed(Math.max(0, located.position - 6));
  }).catch(error => {
    toast(`Could not open post: ${error.message}`);
    loadMore();
  });
} else if (requestedAccount) {
  const separator = requestedAccount.indexOf(':');
  const requestedPlatform = requestedAccount.slice(0, separator);
  const requestedId = requestedAccount.slice(separator + 1);
  api('/api/accounts').then(value => {
    const account = value.accounts.find(item =>
      item.platform === requestedPlatform && item.account_id === requestedId
    );
    if (account) openAccount(account);
    else loadMore();
  }).catch(() => { loadMore(); });
} else {
  if (!dailyDay && !playlistRuns) {
    try { homeSnapshot = JSON.parse(sessionStorage.getItem(homeStorageKey) || 'null'); } catch (_) {}
  }
  if (homeSnapshot?.focus) restoreHomeFeed();
  else loadMore();
}
