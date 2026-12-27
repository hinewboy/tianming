// Compare synthetic runs and archive integrity. Failures in the shipped game are
// measured separately from whether the reproducer reached the expected state.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const root = process.argv[2];
const read = name => fs.readFileSync(path.join(root,name));
const json = name => JSON.parse(read(name+'.json'));
const hashes = {};
for (const profile of ['empty','saved']) {
  const r=json(profile), loaded=json(profile+'.reload');
  assert.ok(r.completed && loaded.completed);
  assert.equal(r.start.cloudKeyConfigured,profile==='saved');
  assert.equal(r.dialogue.source,'local-model');
  assert.ok(r.model.some(x=>x.mode===1 && x.chars>0));
  assert.equal(r.turn.turn,2);
  assert.equal(r.turn.history,loaded.restore.history);
  assert.equal(r.map.regions,307);
  assert.deepEqual(r.map.missing,[]);
  assert.ok(r.map.panel);
  const bytes=read(profile+'.save.json.gz');
  const data=zlib.gunzipSync(bytes);
  assert.equal(r.snapshotBytes,data.length);
  assert.ok(!data.includes('synthetic-offline'));
  const save=JSON.parse(data);
  assert.ok(!save.P.ai?.key);
  assert.equal(save.GM.sid,loaded.restore.sid);
  assert.equal(save.GM.turn,loaded.restore.turn);
  hashes[profile]=crypto.createHash('sha256').update(bytes).digest('hex');
}
assert.notEqual(hashes.empty,hashes.saved);
const fault=json('saved.fault');
assert.ok(fault.completed && fault.model.some(x=>x.rejected));
assert.equal(fault.turn.turn,2);
assert.ok(!fault.turn.council);
console.log('W01 snapshots verified',hashes);
