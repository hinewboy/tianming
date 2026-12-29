// Isolate campaign migrations and idempotence from the full browser turn loop.
const assert=require('node:assert/strict');
const {world,reload,TM}=require('./campaign-world.cjs');
const {tick,state}=TM.Campaign;
for(const mode of ['legacy','checkpoint']){
  let g=world();
  assert.ok(!g.campaignBook);
  if(mode==='checkpoint'){
    tick(g);
    g=reload();
    g.turn++;
  }
  for(let i=0;i<100;i++){
    tick(g);
    const s=state(g);
    for(const name of ['front','court','relief'])assert.equal(s['last'+name],g.turn);
    for(const e of s.events){
      if(e.phase==='核实'){
        const q=TM.Relief.plan(g,e.id);
        TM.Relief.send(g,q);
        assert.throws(()=>TM.Relief.send(g,q));
      }
    }
    const snapshot=()=>JSON.stringify([state(g),g.guoku.balance,g.guoku.grain]);
    const before=snapshot();
    if(i%5===0)g=reload();
    tick(g);
    assert.equal(snapshot()===before,true,'duplicate update after reload at '+g.turn);
    assert.equal(new Set(s.ledger.map(e=>e.key)).size,s.ledger.length);
    console.log(JSON.stringify({mode,turn:g.turn,events:s.events.length,entries:s.ledger.length,balance:g.guoku.balance,grain:g.guoku.grain}));
    g.turn++;
  }
}
