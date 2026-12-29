// Compare the same revolt removals on an anonymous checkpoint.
const fs=require('node:fs'),vm=require('node:vm'),zlib=require('node:zlib');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const [file,archive,membership]=process.argv.slice(2);
const g=JSON.parse(zlib.gunzipSync(fs.readFileSync(archive))).GM;
let clones=0;
const env={GM:g,console,deepClone:x=>{clones++;return structuredClone(x);}};
env.window=env;
vm.runInNewContext(fs.readFileSync(file,'utf8'),env);
const api=env.TM.Factions;
vm.runInContext(fs.readFileSync(membership,'utf8'),env);
const factions=g.facs.filter(f=>f._revoltEntity);
const linked=f=>g.chars.some(c=>[f.id,f.name,'id:'+f.id].some(k=>c.factionId===k||c.faction===k));
const list=[...factions.filter(linked).slice(0,4),...factions.filter(f=>!linked(f)).slice(0,4)];
assert.equal(list.length,8);
const revoltMapBatch=new WeakMap();
const start=performance.now();
for(const f of list){
  const result=api.removeFaction(f.id,{world:g,removeArmies:true,revoltMapBatch});
  assert.ok(result.ok&&result.removed,String(result.error));
}
const ms=Math.round(performance.now()-start);
function digest(){return createHash('sha256').update(JSON.stringify(g)).digest('hex');}
const checksum=digest();
// Successful cleanup then a failed removal in the same batch. The
// transaction must undo changes to the already detached map.
const isolated={facs:[{id:'a',_revoltEntity:true,name:'A'},{id:'b',name:'B',aiStrategy:{enemyIds:['a']}},
  {id:'c',_revoltEntity:true,name:'C'}],
  chars:[{name:'actor',faction:'A',factionId:'a'}],armies:[],treaties:[],activeWars:[],activeSieges:[],
  mapData:{occupiedBy:'A',_occupiedTurn:2,other:{faction:'C'}}};
env.GM=isolated;
const options={world:isolated,removeArmies:true,revoltMapBatch:new WeakMap()};
assert.ok(api.removeFaction('c',options).removed);
const before=JSON.parse(JSON.stringify(isolated));
env.buildIndices=()=>{throw Error('simulated index failure');};
assert.equal(api.removeFaction('a',options).ok,false);
assert.deepEqual(JSON.parse(JSON.stringify(isolated)),before);
delete env.buildIndices;
assert.ok(api.removeFaction('a',options).removed);
assert.ok(!('occupiedBy' in isolated.mapData)&&!('_occupiedTurn' in isolated.mapData));
console.log(JSON.stringify({turn:g.turn,count:list.length,clones,ms,checksum}));
