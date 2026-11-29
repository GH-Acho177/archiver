const stage = document.querySelector('#stage');
let media = null, latest = null, received = 0, controlsTimer, lastSeek = 0, loadTimer;
function clearMirror() {
  clearTimeout(loadTimer);
  if (media?.tagName === 'VIDEO') { media.pause(); media.removeAttribute('src'); media.load(); }
  stage.replaceChildren(); media = null; lastSeek = 0;
}
function syncMirror() {
  if (!latest || !media || media.tagName !== 'VIDEO' || !media.readyState) return;
  const advancing = !latest.paused;
  const elapsed = Math.max(0, (Date.now() - latest.sent) / 1000);
  let target = latest.time + (advancing ? elapsed * latest.rate : 0);
  if (Number.isFinite(media.duration) && media.duration > 0) {
    target = latest.loop ? target % media.duration : Math.min(target, media.duration);
  }
  const drift = target - media.currentTime;
  // Let a seek finish before correcting again. On a slow disk, repeatedly
  // seeking toward a moving target can starve the decoder of its first frame.
  if (!media.seeking && (Date.now() - lastSeek > 1000 || !advancing) &&
      (Math.abs(drift) > .75 || (!advancing && Math.abs(drift) > .04))) {
    lastSeek = Date.now();
    media.currentTime = target;
  }
  media.playbackRate = Math.max(.1, Math.min(16, latest.rate + (advancing && Math.abs(drift) > .06 ? Math.sign(drift)*.03 : 0)));
  media.loop = latest.loop;
  media.muted = true;
  if (advancing) media.play().catch(() => { document.querySelector('#error').textContent = 'Playback unavailable — use the main player.'; });
  else media.pause();
}
window.receiveMirror = state => {
  received = Date.now();
  if (!state.visible) { latest = null; clearMirror(); return; }
  latest = state;
  if (!media || media.src !== state.src) {
    clearMirror();
    const status = document.querySelector('#error');
    status.textContent = 'Loading mirror…';
    media = document.createElement(state.kind === 'video' ? 'video' : 'img');
    if (state.kind === 'video') {
      media.muted = true; media.playsInline = true; media.preload = 'auto';
      media.addEventListener('loadedmetadata', syncMirror);
    } else media.alt = 'Mirrored portrait';
    const current = media;
    const loaded = () => {
      if (media !== current) return;
      clearTimeout(loadTimer); status.textContent = '';
    };
    media.addEventListener(state.kind === 'video' ? 'loadeddata' : 'load', loaded);
    media.addEventListener('error', () => {
      if (media !== current) return;
      clearTimeout(loadTimer); status.textContent = 'Cannot display this media. Main playback is unaffected.';
    });
    loadTimer = setTimeout(() => {
      if (media === current) status.textContent = 'Still loading. Try pausing the main video or reopening this media.';
    }, 15000);
    media.src = state.src;
    stage.append(media);
  }
  syncMirror();
};
setInterval(() => { if (Date.now()-received > 1500) { latest = null; clearMirror(); } }, 500);
function command(action, value=0) { window.pywebview?.api?.command(action, value); }
document.querySelectorAll('[data-action]').forEach(button => button.onclick = () => command(button.dataset.action));
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') command('close');
  else if (event.code === 'Space') { event.preventDefault(); command('toggle'); }
  else if (event.key === 'ArrowLeft') command('seek', -5);
  else if (event.key === 'ArrowRight') command('seek', 5);
});
document.addEventListener('mousemove', () => {
  document.body.classList.add('controls'); clearTimeout(controlsTimer);
  controlsTimer = setTimeout(() => document.body.classList.remove('controls'), 1500);
});
