const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const source = fs.readFileSync('viewer/static/app.js', 'utf8');
let handler, plays=0, pauses=0;
const video = {play(){plays++;return Promise.resolve();},pause(){pauses++;}};
const card = {isConnected:true};
const parent = {};
const context = {
  viewerActive:true, autoplayEnabled:true, playbackSuspended:false, activeCard:card,
  document:{hidden:false,querySelectorAll:()=>[video]}, currentVideo:()=>video,
  window:{parent,addEventListener:(_, callback)=>{handler=callback;}},
  publishMirror(){}, isGridPage:()=>false,
};
vm.createContext(context);
const pauseStart = source.indexOf('window.viewerPauseAll =');
vm.runInContext(source.slice(pauseStart, source.indexOf('\nfunction moveMedia', pauseStart)), context);
const playStart = source.indexOf('function playVisibleMedia');
vm.runInContext(source.slice(playStart, source.indexOf('\nfunction togglePlayback', playStart)), context);
const messageStart = source.indexOf("window.addEventListener('message', event => {");
vm.runInContext(source.slice(messageStart, source.indexOf('\n\nrefreshStats()', messageStart)), context);
handler({source:parent,data:{type:'archiver:viewer-active',active:false}});
assert.equal(context.viewerActive,false);
assert.equal(context.autoplayEnabled,false);
assert.equal(pauses,1);
context.playVisibleMedia(card); assert.equal(plays,0);
handler({source:parent,data:{type:'archiver:viewer-active',active:true}});
assert.equal(context.activeCard,card);
context.playVisibleMedia(card); assert.equal(plays,0);
context.autoplayEnabled=true;
context.playVisibleMedia(card); assert.equal(plays,1);
console.log('Inactive Browse pauses; returning preserves the card without autoplay; explicit playback still works.');
