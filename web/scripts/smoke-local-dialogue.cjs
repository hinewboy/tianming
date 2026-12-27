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
  assert.ok(sent.prompt.endsWith('<think>\n'));
  assert.ok(!sent.prompt.includes('</think>'));
  assert.ok(!sent.prompt.includes('山海关'));
  await model.reply({...input, message:'继续说。'});
  assert.ok(sent.prompt.includes('山海关'));
  assert.equal(sent.mode, 1);
  assert.equal(sent.limit, 384);
  assert.equal(sent.budgetMs, 180000);
  const long = '守关先要保住粮道。'.repeat(20);
  response = '1|' + long + '尚须';
  const reply = await model.reply({...input, message:'如何守关？'});
  assert.equal(reply.reply, long);
  assert.equal(reply.loyaltyDelta, 1);
  response = '无效';
  assert.equal(await model.reply(input), null);
  console.log('local dialogue bridge passed');
}
test().catch(error => { console.error(error); process.exitCode = 1; });
