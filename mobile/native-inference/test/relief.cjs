const assert=require('node:assert/strict');
const {world,reload,TM}=require('./campaign-world.cjs');
const {tick,state,places}=TM.Campaign;
const {plan,send,issue}=TM.Relief;
function run(intervene,seed=7,turns=30){
  let g=world();
  const begin=g.turn;
  state(g).seed=seed;
  const start={money:g.guoku.balance,grain:g.guoku.grain};
  const phases=new Set(),kinds=new Set(),samples=[];
  for(let i=0;i<turns;i++){
    if(i)g.turn++;
    tick(g);
    const s=state(g);
    const before=JSON.stringify(s);
    tick(g);assert.equal(JSON.stringify(s),before);
    for(const e of s.events){
      phases.add(e.phase);kinds.add(e.kind);
      if(e.phase==='待核')assert.throws(()=>plan(g,e.id));
      if(intervene&&e.phase==='核实'){
        const q=plan(g,e.id);
        send(g,q);assert.throws(()=>send(g,q));
      }
      if(g.turn-e.start<8)samples.push([g.turn,e.id,e.phase,e.price,e.displaced]);
    }
    if(i===1||i===12||i===turns-1){
      const snapshot=JSON.stringify(s);
      g=reload();tick(g);
      assert.equal(JSON.stringify(state(g)),snapshot);
    }
  }
  const s=state(g);
  for(const [k,stock] of Object.entries(start)){
    const end=k==='money'?g.guoku.balance:g.guoku.grain;
    assert.ok(Math.abs(stock-end-s.ledger.reduce((sum,r)=>sum+r[k]-(r.refund?.[k]||0),0))<.001,k);
  }
  return {begin,turns,seed,kinds:[...kinds],phases:[...phases],entries:s.ledger,samples,
    corrections:s.history.filter(h=>h.includes('更正')).length,feedback:s.history.slice(-8)};
}
const relief=run(true),delay=run(false);
assert.deepEqual(run(true),relief);
assert.deepEqual(run(false),delay);
assert.equal(relief.kinds.length,2);
assert.ok(relief.entries.some(e=>e.grain&&e.receipt));
assert.ok(relief.entries.some(e=>!e.grain&&e.receipt));
assert.ok(delay.phases.includes('升级')&&delay.phases.includes('缓和'));
assert.ok(!delay.entries.length);
const correction=run(false,1);
assert.ok(correction.corrections);
const g=world(),s=state(g),place=places(g)[0];
const e=issue(g,s,'drought',place);
assert.ok(!issue(g,s,'drought',place));
e.phase='核实';
const quote=plan(g,e.id);
const old=g.guoku;g.guoku={money:0,grain:0,balance:0};
assert.throws(()=>send(g,quote));assert.equal(s.ledger.length,0);
g.guoku=old;
send(g,quote);place.d.blockaded=true;
g.turn=quote.due;tick(g);
assert.equal(s.ledger[0].refund.money,quote.principal);
assert.ok(!issue(g,s,'drought',place));
console.log(JSON.stringify({relief,delay,corrected:correction.corrections},null,2));
