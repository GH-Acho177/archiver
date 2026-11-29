const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('viewer/static/app.js', 'utf8');
const helper = source.slice(source.indexOf('function playVisibleMedia('), source.indexOf('function togglePlayback('));
let plays = 0, pauses = 0;
const video = { play() { plays++; return Promise.resolve(); } };
const other = { pause() { pauses++; } };
const card = {};
const context = vm.createContext({ autoplayEnabled: false, playbackSuspended: false,
  viewerActive: true,
  activeCard: card, currentVideo: () => video,
  document: { hidden: false, querySelectorAll: () => [video, other] } });
vm.runInContext(helper, context);
context.playVisibleMedia(card);
assert.equal(plays, 0, 'Browse entry stays paused');
context.autoplayEnabled = true;
context.playVisibleMedia(card);
assert.equal(plays, 1, 'Explicit viewing autoplays');
context.playbackSuspended = true;
context.playVisibleMedia(card);
assert.equal(plays, 1, 'Background playback stays paused');
context.playbackSuspended = false;
context.document.hidden = true;
context.playVisibleMedia(card);
assert.equal(plays, 1, 'Hidden document stays paused');
context.document.hidden = false;
context.playVisibleMedia({});
assert.equal(plays, 1, 'Inactive post does not autoplay');
assert.equal(pauses, 5, 'Other media are paused on every transition');
console.log('Viewer playback checks passed');
