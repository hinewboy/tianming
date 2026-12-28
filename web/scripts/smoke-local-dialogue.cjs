// Contract test for the Android bridge. Real model quality needs a separate device test.
const assert = require('node:assert/strict');
let sent;
global.window = { Capacitor: {
  getPlatform: () => 'android', isPluginAvailable: () => true,
  Plugins: { LocalInference: { complete: async request => {
    sent = request;
    return { mode: request.mode, text: response };
  } } }
} };
require('../tm-local-inference.js');
let response = '0|吃过了。';
const input = { character: { name: '孙承宗' }, history: [{role:"npc", content:"山海关险要"}], message: '吃饭了吗？' };
async function test() {
  const model = window.TM.localInference;
  assert.equal((await model.reply(input)).reply, '吃过了。');
  assert.ok(sent.prompt.includes('</think>'));
  assert.ok(!sent.prompt.includes('山海关'));
  await model.reply({...input, message:'继续说。'});
  assert.ok(sent.prompt.includes('山海关'));
  assert.equal(sent.mode, 1);
  assert.equal(sent.limit, 160);
  assert.equal(sent.budgetMs, 60000);
  const long = '守关先要保住粮道。'.repeat(20);
  response = '1|' + long;
  const reply = await model.reply({...input, message:'详陈如何守关？'});
  assert.equal(reply.reply, long);
  assert.equal(reply.loyaltyDelta, 0);
  assert.equal(sent.mode, 3);
  assert.ok(sent.prompt.endsWith('<think>\n'));
  assert.equal((await model.reply({...input, message:'有功，当赏！'})).loyaltyDelta, 1);
  const bridge = window.Capacitor.Plugins.LocalInference;
  const previews = [];
  bridge.progress = async ({id}) => {
    assert.equal(id, sent.id);
    return {text: '0|今早喝了粥'};
  };
  bridge.complete = async request => {
    sent = request;
    await new Promise(resolve => setTimeout(resolve, 350));
    return {mode: request.mode, text: '0|今早喝了粥。'};
  };
  const streamed = await model.reply({...input, onText: t => previews.push(t)});
  assert.equal(streamed.reply, '今早喝了粥。');
  assert.deepEqual(previews, ['今早喝了粥']);
  bridge.complete = async request => ({mode: request.mode, text: response});
  response = '0|关口须守。 1| 请拨援军。';
  assert.equal((await model.reply(input)).reply, '关口须守。请拨援军。');
  response = '0|0 臣用过饭了。';
  assert.equal((await model.reply(input)).reply, '臣用过饭了。');
  response = '0|臣请增援。朕已下令。';
  assert.equal((await model.reply(input)).reply, '臣请增援。');
  response = '0|朕已下令。';
  assert.equal(await model.reply(input), null);
  response = '无效';
  assert.equal(await model.reply(input), null);
  let pref='unknown', calls=0, changes=0;
  window.localStorage={getItem:()=>pref,setItem:(key,value)=>{pref=value;}};
  assert.equal(model.profile().id,'medium');
  assert.throws(()=>model.select('typo'),RangeError);
  window.GM={turn:1,chars:[{name:'甲',officialTitle:'侍郎',loyalty:40}]};
  window._tmIsPlayerFactionCharLoose=()=>true;
  window.adjustCharacterLoyalty=()=>{changes++;return {ok:true,delta:1};};
  bridge.complete=async req=>{calls++;return {mode:req.mode,text:'1'};};
  model.select('safe');
  assert.equal(await model.council(window.GM,''),null);
  assert.equal(calls,0);
  model.select('medium');
  assert.equal((await model.council(window.GM,'')).delta,1);
  assert.equal(calls,1);
  assert.equal(changes,1);
  console.log('local dialogue bridge and background policy passed');
}
test().catch(error => { console.error(error); process.exitCode = 1; });
