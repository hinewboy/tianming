// Network boundaries and queue races with deterministic mock transports.
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const tick = () => new Promise(resolve=>setImmediate(resolve));
const remote = 'https://example.invalid/api';
const store = new Map();
let native = 0, web = 0, respond;
function boot() {
  const events = new EventTarget();
  const button={hidden:true};
  const root = {
    button,confirm:()=>true,
    navigator:{onLine:true}, location:{reload(){root.reloaded=true;},href:'https://localhost/index.html',origin:'https://localhost'},
    localStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)},
    document:{createElement:()=>({}),head:{appendChild(){}},getElementById:id=>id==='tm-network-mode'?button:null,
      addEventListener(name,fn){if(name==='DOMContentLoaded') fn();}},
    addEventListener:events.addEventListener.bind(events), events,
    fetch:async()=>{web++;return {};}, XMLHttpRequest:class {open(){} send(){web++;}},
    Capacitor:{isNativePlatform:()=>true,getPlatform:()=>'android',isPluginAvailable:()=>true,
      nativePromise:async()=>{native++;},Plugins:{CapacitorHttp:{request:()=>new Promise(r=>{native++;respond=r;})},LocalInference:{}}},
    GM:{turn:1}, URL, AbortController, Headers, Response, clearTimeout, clearInterval, setInterval,
    setTimeout:(cb,ms)=>setTimeout(cb,ms===75000?90:ms)
  };
  root.window=root;
  vm.createContext(root);
  for(const name of ['network-policy','ai-infra-retry','ai-infra','local-inference'])
    vm.runInContext(fs.readFileSync(__dirname+'/../tm-'+name+'.js','utf8'),root);
  return root;
}
(async()=>{
  let r=boot();
  await r.fetch('/map');
  await assert.rejects(r.fetch(remote),{code:'TM_OFFLINE'});
  assert.throws(()=>new r.XMLHttpRequest().open('GET',remote),{code:'TM_OFFLINE'});
  await assert.rejects(r.Capacitor.nativePromise('CapacitorHttp','request'),{code:'TM_OFFLINE'});
  await assert.rejects(r._tmAIFetch(remote),{code:'TM_OFFLINE'});
  assert.equal(native,0);
  assert.equal(web,1);
  assert.equal(r.button.hidden,false);
  assert.equal(r.button.textContent,'纯离线');
  r.button.onclick();
  assert.ok(r.reloaded);
  assert.ok(r.TMNetwork.blocked());
  r=boot();
  assert.ok(!r.TMNetwork.blocked());
  let dispatches=0;
  const queued=Array.from({length:12},()=>r._aiQueue.enqueue(async()=>++dispatches));
  const drained=Promise.allSettled(queued);
  assert.ok(r._aiQueue.stats().queued>0);
  const backoff=r._aiWaitForRetry(60000);
  const pending=r._tmAIFetch(remote);
  await tick();
  assert.equal(native,1);
  r.navigator.onLine=false;
  r.events.dispatchEvent(new Event('offline'));
  assert.equal(r._aiQueue.stats().queued,0);
  assert.ok((await drained).some(x=>x.reason?.code==='TM_OFFLINE'));
  await assert.rejects(backoff,{code:"TM_OFFLINE"});
  await assert.rejects(pending,{name:'AbortError'});
  respond({status:200,data:'ignored'});
  await assert.rejects(r._tmAIFetch(remote),{code:'TM_OFFLINE'});
  r.navigator.onLine=true;
  const race=r._tmAIFetch(remote);
  assert.equal(r.button.textContent,'允许联网');
  r.button.onclick();
  assert.equal(r.button.textContent,'纯离线');
  await assert.rejects(race,{name:'AbortError'});
  assert.equal(native,1);
  assert.ok(boot().TMNetwork.offlineOnly());

  const ai=r.TM.localInference, plugin=r.Capacitor.Plugins.LocalInference;
  const ask=()=>ai.reply({character:{name:'甲'},message:'可好？',history:[]});
  const calls=[], cancelled=[];
  plugin.complete=({id,mode})=>new Promise(resolve=>calls.push({id,finish:()=>resolve({mode,text:'0|安好。'})}));
  plugin.cancel=({id})=>cancelled.push(id);
  const first=ask(), second=ask();
  await tick();
  assert.equal(calls.length,1);
  assert.equal(await ask(),null);
  ai.cancelAll();
  assert.equal(await first,null);
  assert.equal(await second,null);
  assert.deepEqual(cancelled,[calls[0].id]);
  calls[0].finish();
  const old=ask();
  await tick();
  r.GM={turn:1};
  calls[1].finish();
  assert.equal(await old,null);
  const stale=ask();
  await tick();
  r.GM.turn++;
  calls[2].finish();
  assert.equal(await stale,null);
  assert.equal(await ask(),null);
  assert.equal(cancelled[1],calls[3].id);
  const next=ask();
  await tick();
  calls[4].finish();
  assert.ok((await next).reply);
  console.log('Offline routing, disconnect, queue, cancellation, timeout and stale results passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
