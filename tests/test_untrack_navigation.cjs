const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('viewer/static/app.js', 'utf8');
const navigation = source.slice(source.indexOf('function returnAfterUntrack()'), source.indexOf('function exitDailyMode()'));
for (const origin of ['home', 'daily']) {
  let destination, start;
  const focus = {key: 'previous-post', position: 20, mediaPage: 2};
  const context = {
    selectedAccount: {id: 'removed'}, collectionPage: null, accountView: 'newest',
    accountGridReturn: {}, pendingPlaybackFocus: null, pendingGridFocus: {},
    dailyDay: origin === 'daily' ? '2026-11-14' : '', dailyReturn: focus,
    filter: 'all', autoplayEnabled: true,
    launchParams: new URLSearchParams(),
    document: {querySelector: () => ({classList: {add() {}, remove() {}}}), querySelectorAll: () => []},
    feed: {classList: {remove() {}}},
    reloadFeed: value => { destination = 'daily'; start = value; },
    restoreHomeFeed: () => { destination = 'home'; },
  };
  vm.createContext(context);
  vm.runInContext(navigation, context);
  context.returnAfterUntrack();
  assert.equal(destination, origin);
  assert.equal(context.selectedAccount, null);
  if (origin === 'daily') {
    assert.equal(context.pendingPlaybackFocus, focus);
    assert.equal(start, 14);
  }
}
assert.equal((source.match(/returnAfterUntrack\(\);/g) || []).length, 2);
console.log('Untracking returns to Home or daily feed according to its origin.');
