const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('viewer/static/app.js', 'utf8');
let reloaded, homeClick, paused=0;
const stored = new Map();
const context = {
  dailyDay:'',
  homeStorageKey:'home-test',
  homeSnapshot:null, feedIsHome:true, selectedAccount:null, collectionPage:null, filter:'all',
  feedSeed:'original-order', activeCard:{isConnected:true,dataset:{key:'post14',position:'14',mediaPage:'2'}},
  currentVideo:()=>({currentTime:42}), homeReturn:null, pendingPlaybackFocus:null,
  pendingGridFocus:null, accountGridReturn:null, autoplayEnabled:true,
  sessionStorage:{setItem(key, value){stored.set(key, value);}},
  document:{querySelector:()=>({classList:{contains:()=>true}}),
    querySelectorAll:()=>[{pause(){paused++;}}]},
  reloadFeed:start=>{reloaded=start;},
};
vm.createContext(context);
const start=source.indexOf('function rememberHome()');
vm.runInContext(source.slice(start, source.indexOf('// The primary player',start)), context);
context.rememberHome();
assert.equal(JSON.parse(stored.get('home-test')).focus.videoTime, 42);
assert.equal(JSON.parse(stored.get('home-test')).focus.mediaPage, 2);
context.feedSeed='account-random-order';
context.feedIsHome=false;
context.activeCard.dataset.key='account-post';
context.rememberHome();
context.restoreHomeFeed();
assert.equal(context.feedSeed,'original-order');
assert.equal(context.pendingPlaybackFocus.key,'post14');
assert.equal(context.pendingPlaybackFocus.mediaPage,2);
assert.equal(context.pendingPlaybackFocus.videoTime,42);
assert.equal(context.pendingPlaybackFocus.wasPaused,true);
assert.equal(reloaded,8);
assert.equal(context.autoplayEnabled,false);
assert.equal(paused,1);
const navStart=source.indexOf("document.querySelectorAll('.nav-item[data-filter]')");
context.document.querySelectorAll=()=>[{dataset:{filter:'all'},addEventListener:(_,fn)=>{homeClick=fn;}}];
vm.runInContext(source.slice(navStart, source.indexOf("document.querySelector('#accountBack')",navStart)),context);
reloaded=undefined;
homeClick();
assert.equal(reloaded,undefined,'Clicking Home while already there must do nothing');
console.log('Home restores its original order, post, media and time; repeated Home clicks do not reload.');
