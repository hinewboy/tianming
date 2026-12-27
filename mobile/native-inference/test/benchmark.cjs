// Run with node benchmark.cjs <host-classpath> <host-jni.so> <apk> <embedded-gguf-offset>.
const {spawn} = require('node:child_process');
const {createInterface} = require('node:readline');
const {once} = require('node:events');
const assert = require('node:assert/strict');
const [cp, lib, apk, offset] = process.argv.slice(2);
assert.ok(cp && lib && apk && Number(offset) > 0 && Number(offset) % 32 === 0);
const proc = spawn('java', ['-cp', cp, 'com.tianming.history.LocalInferencePlugin', lib, apk, offset],
  {stdio:['pipe','pipe','inherit']});
const lines = createInterface({input:proc.stdout})[Symbol.asyncIterator]();
const exit = once(proc, 'exit');
async function complete({mode, limit, budgetMs, prompt}) {
  proc.stdin.write([mode, limit, budgetMs, Buffer.from(prompt).toString('base64')].join(' ') + '\n');
  const line = await lines.next();
  assert.match(line.value || '', /^result:/);
  return {mode, text: Buffer.from(line.value.slice(7), 'base64').toString()};
}
global.window = {Capacitor:{getPlatform:()=>'android', isPluginAvailable:()=>true,
  Plugins:{LocalInference:{complete}}}};
require('../../../web/tm-local-inference.js');
async function run() {
  const history = [];
  const character = {name:'孙承宗',officialTitle:'兵部尚书',personality:'沉稳果断',loyalty:50};
  for (const message of ['你今天吃饭了没有？','后金陈兵山海关，你有何看法？']) {
    const start = Date.now();
    const result = await window.TM.localInference.reply({message,character,history});
    assert.ok(result && result.reply && !/[|｜<>]/.test(result.reply));
    assert.equal(result.loyaltyDelta, 0);
    console.log({elapsedMs:Date.now()-start,characters:result.reply.length,reply:result.reply});
    history.push({role:'player',content:message},{role:'npc',content:result.reply});
  }
  window.GM = {turn:1,chars:[character]};
  window._tmIsPlayerFactionCharLoose = () => true;
  window.adjustCharacterLoyalty = (ch, delta) => ({ok:ch===character,delta});
  console.log('Council decision', await window.TM.localInference.council(window.GM,'朱'));
}
run().finally(() => proc.stdin.end()).then(async () => {
  assert.equal((await exit)[0], 0);
}).catch(error => {console.error(error);proc.kill();process.exitCode=1;});
