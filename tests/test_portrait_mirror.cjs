const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
let element, cleared = 0;
const stage = {replaceChildren(){cleared++;}, append(item){element=item;}};
const context = {
  window: {}, Date, Math, Number, setInterval(){}, setTimeout(){}, clearTimeout(){},
  document: {
    querySelector: selector => selector === '#stage' ? stage : {},
    querySelectorAll: () => [], addEventListener(){},
    createElement: tag => ({tagName:tag.toUpperCase(), readyState:4, currentTime:0,
      duration:100, paused:true, pause(){this.paused=true;},
      play(){this.paused=false;return Promise.resolve();},
      removeAttribute(){}, load(){}, addEventListener(){}}),
  },
};
vm.runInNewContext(fs.readFileSync('viewer/static/mirror.js','utf8'), context);
const state = {visible:true, src:'http://localhost/viewer/api/media/one', kind:'video',
  time:10, paused:false, loop:true, rate:1, sent:Date.now()};
context.window.receiveMirror(state);
assert.equal(element.muted,true);
assert.equal(element.paused,false);
assert.ok(Math.abs(element.currentTime-10)<.1);
element.seeking=true;
context.window.receiveMirror({...state, time:35});
assert.ok(element.currentTime<11, 'A pending seek must not be restarted');
element.seeking=false;
context.window.receiveMirror({...state, paused:true, time:20});
assert.equal(element.paused,true);
assert.equal(element.currentTime,20);
const previous = element;
context.window.receiveMirror({...state,src:'http://localhost/viewer/api/media/two',kind:'image'});
assert.equal(previous.paused,true);
assert.equal(element.tagName,'IMG');
context.window.receiveMirror({visible:false});
assert.ok(cleared>=3);
console.log('Portrait mirror playback tests passed');

let published;
const item = {tagName:'VIDEO', videoWidth:1080, videoHeight:1920,
  src:state.src, currentTime:7, playbackRate:1, paused:false, seeking:false, readyState:4, loop:true};
const publishing = {
  activeCard:{isConnected:true,querySelector:()=>({children:[item],scrollLeft:0,clientWidth:800})},
  viewerActive:true, autoplayEnabled:true, playbackSuspended:false, isGridPage:()=>false,
  window:{parent:{postMessage:message=>{published=message.state;}}}, document:{hidden:false}, Date, Math,
};
const app = fs.readFileSync('viewer/static/app.js','utf8');
vm.runInNewContext(app.slice(app.indexOf('function publishMirror()'), app.indexOf('setInterval(publishMirror')), publishing);
publishing.publishMirror(); assert.equal(published.visible,true); assert.equal(published.time,7);
item.videoWidth=1920; item.videoHeight=1080;
publishing.publishMirror(); assert.equal(published.visible,false);
item.videoWidth=1080; item.videoHeight=1920;
publishing.autoplayEnabled=false;
publishing.publishMirror(); assert.equal(published.visible,false);
publishing.autoplayEnabled=true; publishing.playbackSuspended=true;
publishing.publishMirror(); assert.equal(published.visible,false);
publishing.playbackSuspended=false; publishing.isGridPage=()=>true;
publishing.publishMirror(); assert.equal(published.visible,false);
console.log('Portrait routing, startup, grid and suspended playback tests passed');
