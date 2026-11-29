const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('viewer/static/app.js', 'utf8');
const save = source.slice(source.indexOf('async function saveState('), source.indexOf('function handleAction('));
const messages = [];
let status = 'pending';
const context = vm.createContext({
  updateButtons() {}, refreshStats() {}, toast: message => messages.push(message),
  api: async () => ({state: {reaction: status === 'pending' ? 'dislike' : null}, deletion: {status}}),
});
vm.runInContext(save, context);
(async () => {
  const card = {post: {key: 'post', state: {reaction: null}}, dataset: {}};
  await context.saveState(card, {reaction: 'dislike'});
  assert.deepEqual(messages, [], 'Deleting a post must stay silent');
  status = 'cancelled';
  await context.saveState(card, {reaction: null});
  assert.equal(messages.length, 1, 'Undo confirmation remains available');
  console.log('Deletion is silent; cancellation still confirms success.');
})().catch(error => { console.error(error); process.exitCode = 1; });
