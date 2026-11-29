const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('viewer/static/app.js', 'utf8');
const toggle = source.slice(source.indexOf('async function toggleFullscreen('), source.indexOf('function applyMonitorFullscreen('));

async function run() {
  const messages = [];
  const embedded = vm.createContext({ window: { parent: { postMessage: (...args) => messages.push(args) } }, toast: message => assert.fail(message), fullscreenRestore: {} });
  vm.runInContext(toggle, embedded);
  await embedded.toggleFullscreen(null);
  assert.equal(messages[0][0].type, 'archiver:toggle-viewer-fullscreen');
  assert.equal(embedded.fullscreenRestore, null);

  let calls = 0, state;
  const nativeWindow = { pywebview: { api: { toggle_fullscreen: async () => { calls++; return false; } } } };
  nativeWindow.parent = nativeWindow;
  const native = vm.createContext({ window: nativeWindow, applyMonitorFullscreen: value => state = value, toast: message => assert.fail(message) });
  vm.runInContext(toggle, native);
  await native.toggleFullscreen(null);
  assert.equal(calls, 1);
  assert.equal(state, false);

  const browserWindow = {}; browserWindow.parent = browserWindow;
  let exits = 0;
  const browser = vm.createContext({ window: browserWindow, document: { fullscreenElement: {}, exitFullscreen: async () => exits++ }, toast: message => assert.fail(message) });
  vm.runInContext(toggle, browser);
  await browser.toggleFullscreen(null);
  assert.equal(exits, 1);
  console.log('Empty fullscreen escape passed: embedded, native, and browser paths.');
}
run().catch(error => { console.error(error); process.exitCode = 1; });
