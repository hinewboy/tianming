const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium, devices } = require('playwright');
// Synthetic profiles only. Never load a real player profile in this harness.
const [web,apk,offset,cp,lib,out,profile] = process.argv.slice(2);
assert.ok(['empty','saved'].includes(profile));
const variant=process.argv[9]||'normal';
assert.ok(['reload','normal','fault','dialogue','court','court-mock','r2','r2-mock','w07','w07-mock','w08','w08-mock','w10-mock','w11-mock','w12-mock','campaign-mock'].includes(variant));
const reload=variant==='reload';
function checkEgress(){
  if(process.env.REQUIRE_ZERO_EGRESS!=='1') return;
  assert.deepEqual(report.external,{});
  assert.equal(report.nativeAttempts,0);
  assert.ok(!report.sockets);
  for (const channel of ['fetch','xhr','native']) assert.equal(report.network[channel],0);
}
const root = path.resolve(web);
const report = {profile, online:process.env.START_ONLINE==="1", external:{}, model:[], errors:[]};
fs.mkdirSync(out,{recursive:true});
const started = Date.now();
function write() {
  fs.writeFileSync(path.join(out,profile+(variant==='normal'?'':'.'+variant)+'.json'),JSON.stringify(report,null,2)+'\n');
}
const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');
const model = variant!=='normal'&&variant!=='court'&&variant!=='r2'&&variant!=='w07'&&variant!=='w08'?null:spawn('java', ['-cp',cp,'com.tianming.history.LocalInferencePlugin',lib,apk,offset],
  {stdio:['pipe','pipe','inherit']});
const replies = model && createInterface({input:model.stdout})[Symbol.asyncIterator]();
const mime = {
  '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.wasm': 'application/wasm',
  '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2',
};
const server = http.createServer((req, res) => {
  const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  const file = path.resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
  if (!file.startsWith(root + path.sep)) return res.writeHead(403).end();
  res.setHeader('Content-Type', mime[path.extname(file)] || 'application/octet-stream');
  fs.createReadStream(file).on('error', () => res.writeHead(404).end()).pipe(res);
});
(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const lean=process.env.CAMPAIGN_LEAN==='1';
  if(lean)assert.ok(['reload','campaign-mock'].includes(variant));
  const options={...devices['Pixel 7'],...(lean?{deviceScaleFactor:1,reducedMotion:'reduce'}:{}),serviceWorkers:'block'};
  // Isolated, disk-backed IndexedDB for campaigns. Playwright removes this
  // temporary profile on close. Never use a player's browser profile.
  const browser=lean?await chromium.launchPersistentContext('',{...options,args:['--disable-gpu','--disable-smooth-scrolling']}):await chromium.launch();
  try {
    const context=lean?browser:await browser.newContext(options);
    let stage='boot';
    await context.exposeFunction('runJNI', async ({mode,limit,budgetMs,prompt,context=2048,thinking=64}) => {
      const startedAt=stage;
      if (variant.startsWith('w07') && mode===2 && limit===1 && budgetMs===20000) report.warmStarted=startedAt;
      if(variant.endsWith('-mock')) {
        report.model.push({stage,mode,limit,mock:true});
        if (variant==='w08-mock' && stage.startsWith('w08-choice')) return {mode,text:stage.at(-1)};
        if(mode===2) return {mode,text:'1'};
        return {mode,text:report.model.length%2?'1|宜先增兵以固关防。':'2|若加征则百姓难支。'};
      }
      if(!model) {
        report.model.push({stage,mode,rejected:true});
        throw Error('W01 model unavailable');
      }
      const t=Date.now();
      model.stdin.write([mode,limit,budgetMs,Buffer.from(prompt).toString('base64'),context,thinking].join(' ')+'\n');
      const line=await replies.next();
      assert.match(line.value||'',/^result:/);
      const text=Buffer.from(line.value.slice(7),'base64').toString();
      report.model.push({stage:startedAt,mode,context,thinking,limit,budgetMs,ms:Date.now()-t,chars:text.length});
      return {mode,text};
    });
    await context.exposeFunction('recordNative', (site,frames)=>{
      // Record script line numbers only, never URL parameters, payloads or credentials.
      report.nativeSites ||= {};
      const k=stage+' '+site+' '+frames.join(' ');
      report.nativeSites[k]=(report.nativeSites[k]||0)+1;
    });
    await context.addInitScript(({saved,online}) => {
      Object.defineProperty(navigator,'onLine',{value:online,configurable:true});
      if(saved) localStorage.setItem('tm_api',JSON.stringify({key:'synthetic-offline',url:'https://w01.invalid/v1',model:'offline-test'}));
      window.Capacitor={isNativePlatform:()=>true,getPlatform:()=>'android',
        isPluginAvailable:n=>n==='LocalInference',Plugins:{
          CapacitorUpdater:{notifyAppReady:async()=>{},download:async()=>{throw Error('blocked');}},
          CapacitorHttp:{request:async options=>{
            window.nativeAttempts=(window.nativeAttempts||0)+1;
            const frames=(new Error().stack.replace(/\.js\?[^:\s)]+:/g,'.js:').match(/[a-zA-Z0-9_-]+\.js:\d+/g)||[]).slice(0,9);
            await window.recordNative(new URL(options.url).hostname==='w01.invalid'?'mock':'other',frames);
            throw Error('blocked');
          }},
          LocalInference:{complete:r=>window.runJNI(r)}}};
    },{saved:profile==='saved',online:process.env.START_ONLINE==='1'});
    await context.routeWebSocket('**/*',socket=>{report.sockets=(report.sockets||0)+1;socket.close();});
    await context.route(url=>url.origin!==origin,route=>{
      const u=new URL(route.request().url());
      const k=stage+' '+u.origin+u.pathname;
      report.external[k]=(report.external[k]||0)+1;
      return route.abort('internetdisconnected');
    });
    const page=await context.newPage();
    page.on('pageerror',e=>report.errors.push(e.name));
    await page.goto(origin, { waitUntil: 'domcontentloaded' });
    async function waitForGame(predicate) {
      const deadline=Date.now()+60000;
      while (!await page.evaluate(predicate)) {
        if (Date.now()>deadline) throw Error('Game initialization timed out');
        await page.waitForTimeout(200);
      }
    }
    await waitForGame(() => typeof document.getElementById('btn-new-game')?.onclick === 'function');
    assert.equal(await page.locator('meta[name="tm-version"]').getAttribute('content'), '1.3.5.3');
    assert.equal(await page.evaluate(() => TM.platform.kind), 'capacitor');
    await page.evaluate(()=>{
      for(const fn of ['_tmAIFetch','callAI','callAISmart','callAIMessages']) {
        const original=window[fn];
        if(typeof original!=='function') continue;
        window[fn]=function(...args){
          const stack=new Error().stack.replace(/\.js\?[^:\s)]+:/g,'.js:').match(/[a-zA-Z0-9_-]+\.js:\d+/g)||[];
          window.recordNative(fn,stack.slice(0,8)).catch(()=>{});
          return original.apply(this,args);
        };
      }
    });
    if(process.env.REQUIRE_ZERO_EGRESS==='1') {
      const mode=page.locator('#tm-network-mode');
      await mode.waitFor({state:'visible'});
      assert.equal(await mode.textContent(),'纯离线');
      assert.equal(await page.locator('.home-tools > button').count(),5);
    }
    async function playTurns(steps){
      const checkpoint=process.env.CAMPAIGN_CHECKPOINT==='1';
      if(checkpoint)assert.equal(profile,'empty');
      if(process.env.INTERRUPT_OFFLINE){
        await page.evaluate(()=>{
          Object.defineProperty(navigator,'onLine',{value:false});
          window.dispatchEvent(new Event('offline'));
          Capacitor.Plugins.LocalInference.complete=async()=>{throw Error('unavailable');};
        });
      }
      assert.ok(Number.isInteger(steps)&&steps>0);
      report.storage=await page.evaluate(async()=>{
        const {usage,quota}=await navigator.storage.estimate();
        return {usage,quota};
      });
      let turnError;
      page.on('console',msg=>{
        if(/QuotaExceededError|SAVE_[A-Z_]+|IndexedDB.*失败/.test(msg.text())){
          report.storage.error=msg.text().match(/QuotaExceededError|SAVE_[A-Z_]+|IndexedDB.*失败/)[0].slice(0,80);
        }
        if(msg.type()==='error' && msg.text().startsWith('endTurn error:')){
          turnError=msg.text().slice(0,900);
        }
      });
      report.requestedTurns=steps;
      report.interrupted=!!process.env.INTERRUPT_OFFLINE;
      report.turns=[];
      report.lean=lean;
      const target=path.join(out,'checkpoint.gz');
      if(checkpoint)await page.exposeFunction('saveTestChunk',chunk=>{
        fs.appendFileSync(target+'.part',Buffer.from(chunk,'base64'));
      });
      let profiler;
      if(lean){
        await page.evaluate(()=>window.TM_Changelog?.markRead());
        const cdp=await context.newCDPSession(page);
        if(process.env.CAMPAIGN_PROFILE){
          profiler=cdp;
          await cdp.send('Profiler.enable');
          await cdp.send('Profiler.setSamplingInterval',{interval:10000});
        }
        await cdp.send('DOM.enable');
        await cdp.send('CSS.enable');
        const {frameTree}=await cdp.send('Page.getFrameTree');
        const {styleSheetId}=await cdp.send('CSS.createStyleSheet',{frameId:frameTree.frame.id});
        await cdp.send('CSS.setStyleSheetText',{styleSheetId,text:'*,*::before,*::after{backdrop-filter:none!important;filter:none!important;box-shadow:none!important;text-shadow:none!important;scroll-behavior:auto!important}'});
      }
      for(let i=0;i<steps;i++){
        const startedTurn=Date.now();
        const watchdog=setTimeout(()=>{
          report.timeoutAfterTurns=i;
          write();
          browser.close().catch(()=>{});
        },600000);
        try {
          if(profiler)await profiler.send('Profiler.start');
          const before=await page.evaluate(()=>GM.turn);
          await page.evaluate(()=>{window.endTurn();});
          await page.evaluate(()=>_postTurnCourtChoose(false));
          const deadline=Date.now()+600000;
          while(!await page.evaluate(t=>GM.turn>t&&!GM.busy&&!GM._endTurnCommitPending,before)){
            if(turnError)throw Error(turnError);
            if(Date.now()>deadline)throw Error('Turn stalled after '+before);
            if(Date.now()-startedTurn>5000 && await page.evaluate(t=>GM.turn===t&&!GM.busy&&!GM._endTurnCommitPending&&!GM._endTurnBusy,before)){
              const modal=await page.evaluate(()=>document.querySelector('#gm-overlay')?.innerText?.slice(0,150));
              throw Error('Turn returned idle without committing after '+before+' '+(modal||''));
            }
            if(Date.now()-startedTurn>15000 && Date.now()-(report.waiting?.at||0)>15000){
              report.waiting=await page.evaluate(()=>({at:Date.now(),turn:GM.turn,busy:!!GM.busy,commit:!!GM._endTurnCommitPending,
                dialogs:Array.from(document.querySelectorAll('dialog[open],[role="dialog"],.modal,.overlay')).filter(x=>x.getClientRects().length).map(x=>x.id||x.className).slice(-8),
                top:document.elementsFromPoint(innerWidth/2,innerHeight/2).slice(0,6).map(e=>e.id||e.className||e.tagName)
              }));
              write();
            }
            await page.waitForTimeout(500);
          }
          report.result=await page.evaluate(()=>{
            const s=GM.campaignBook;
            return {turn:GM.turn,last:s?.lastrelief,events:s?.events.length,entries:s?.ledger.length};
          });
          if(profiler){
            const {profile:cpu}=await profiler.send('Profiler.stop');
            const samples=new Map();
            for(const node of cpu.nodes){
              const {url,functionName,lineNumber}=node.callFrame;
              const key=url.split('/').pop().split('?')[0]+':'+(lineNumber+1)+' '+functionName;
              samples.set(key,(samples.get(key)||0)+node.hitCount);
            }
            report.result.cpu=[...samples].sort((a,b)=>b[1]-a[1]).slice(0,12);
          }
          delete report.waiting;
          const elapsed=Date.now()-startedTurn;
          const storageBytes=await page.evaluate(async()=>(await navigator.storage.estimate()).usage);
          report.turns.push({...report.result,ms:elapsed,storageBytes});
          report.network=await page.evaluate(()=>TMNetwork.counts());
          report.nativeAttempts=await page.evaluate(()=>window.nativeAttempts||0);
          write();
          checkEgress();
          assert.deepEqual(report.errors,[]);
          assert.equal(report.result.turn,before+1);
          assert.equal(report.result.last,before+1);
          if(checkpoint){
            fs.writeFileSync(target+'.part','',{mode:0o600});
            report.checkpoint=await page.evaluate(async()=>{
              const save=_buildSaveState({detach:true});
              if(save.P.ai?.key || !save.GM.campaignBook)throw Error('unexpected snapshot');
              const stream=new Blob([JSON.stringify(save)]).stream().pipeThrough(new CompressionStream('gzip'));
              for await(const block of stream){
                for(let k=0;k<block.length;k+=24576){
                  await window.saveTestChunk(btoa(String.fromCharCode(...block.subarray(k,k+24576))));
                }
              }
              return {turn:save.GM.turn,entries:save.GM.campaignBook.ledger.length,balance:save.GM.guoku.balance,grain:save.GM.guoku.grain};
            });
            assert.equal(report.checkpoint.turn,before+1);
            report.network=await page.evaluate(()=>TMNetwork.counts());
            report.nativeAttempts=await page.evaluate(()=>window.nativeAttempts||0);
            checkEgress();
            assert.deepEqual(report.errors,[]);
            const file='turn-'+report.checkpoint.turn+'.gz';
            fs.renameSync(target+'.part',path.join(out,file));
            const marker=path.join(out,'verified.json');
            fs.writeFileSync(marker+'.part',JSON.stringify({turns:report.turns,checkpoint:report.checkpoint,file}));
            fs.renameSync(marker+'.part',marker);
            if(i===steps-1)fs.copyFileSync(path.join(out,file),target);
          }
        } finally {clearTimeout(watchdog);}
      }
    }
    if(reload) {
      stage='reload';
      const archive=fs.readFileSync(path.join(out,profile+'.save.json.gz'));
      await page.route(origin+'/w01-archive',r=>r.fulfill({body:archive,contentType:'application/gzip'}));
      page.on('dialog',d=>d.accept());
      const switching=process.env.REQUIRE_ZERO_EGRESS==='1';
      report.restore=await page.evaluate(async switching=>{
        const raw=await fetch('/w01-archive');
        const save=await new Response(raw.body.pipeThrough(new DecompressionStream('gzip'))).json();
        if(save.P.ai?.key) throw Error('Unexpected credentials');
        const treasury=({guoku})=>[guoku.balance,guoku.grain];
        const beforeLoad=treasury(save.GM);
        let late, pending, plugin, original;
        if (switching) {
          plugin=Capacitor.Plugins.LocalInference;
          original=plugin.complete;
          plugin.complete=()=>new Promise(resolve=>{late=resolve;});
          pending=TM.localInference.reply({character:{name:'甲'},message:'可好？',history:[]});
          await Promise.resolve();
        }
        await fullLoadGame({gameState:save},{source:"w01-reload"});
        if (switching) {
          plugin.complete=original;
          late({mode:1,text:'0|旧回答。'});
          if (await pending) throw Error('Late dialogue survived load');
        }
        return {beforeLoad,afterLoad:treasury(GM),turn:GM.turn,sid:GM.sid,history:GM.shijiHistory.length,actors:GM.chars.length,
          dialogue:Object.values(GM.wenduiHistory).flat().some(x=>x.source==='local-model')};
      },switching);
      assert.deepEqual(report.restore.afterLoad,report.restore.beforeLoad,'Loading must not collect taxes or fixed expenses');
      const resume=process.env.CAMPAIGN_RESUME;
      if(resume){
        const expected=JSON.parse(resume);
        assert.deepEqual(await page.evaluate(()=>({turn:GM.turn,entries:GM.campaignBook.ledger.length,
          balance:GM.guoku.balance,grain:GM.guoku.grain})),expected);
      } else assert.equal(report.restore.turn,2);
      assert.equal(report.restore.sid,'sc-tianqi7-1627');
      assert.ok((resume||report.restore.dialogue) && report.restore.history>0 && report.restore.actors>0);
      if(process.env.CAMPAIGN_TURNS)await playTurns(Number(process.env.CAMPAIGN_TURNS));
      else if (switching && profile==='saved') {
        await page.evaluate(()=>{window.endTurn();});
        await page.evaluate(()=>_postTurnCourtChoose(false));
        const until=Date.now()+120000;
        while (!await page.evaluate(()=>GM.turn===3 && !GM.busy && !GM._endTurnCommitPending)) {
          if (Date.now()>until) throw Error('Restored turn did not commit');
          await page.waitForTimeout(250);
        }
        report.afterLoad=await page.evaluate(()=>({turn:GM.turn,history:GM.shijiHistory.length}));
        assert.equal(report.afterLoad.history,report.restore.history+1);
      }
      report.network=await page.evaluate(()=>window.TMNetwork?.counts());
      assert.deepEqual(report.errors,[]);
      report.nativeAttempts=await page.evaluate(()=>window.nativeAttempts||0);
      report.completed=true;
      checkEgress();
      return;
    }
    if (variant.startsWith('w08') || ['w10-mock','w11-mock','w12-mock','campaign-mock'].includes(variant)) await page.evaluate(()=>window.TM_Changelog?.markRead());
    await page.locator('#btn-new-game').click();
    await page.locator('.scn-page-title', { hasText: '选 择 剧 本' }).first().waitFor();
    await page.getByText(/天启七年/).first().waitFor();
    await page.waitForSelector('#tm-changelog-ov', {state:'attached', timeout:10000}).catch(() => null);
    await page.evaluate(() => { if (window.TM_Changelog) TM_Changelog.markRead(); });
    page.on('dialog', dialog => dialog.accept());
    stage='newGame';
    const sid=['w10-mock','w11-mock','w12-mock','campaign-mock'].includes(variant)?process.argv[10]:'sc-tianqi7-1627';
    await page.evaluate(id=>startGame(id),sid);
    await page.locator('#tm-op-enter').click({timeout: 60000}).catch(()=>{});
    await waitForGame(() => GM.running && GM.sid);
    assert.equal(await page.evaluate(()=>GM.sid),sid);
    await page.locator('#tm-firstturn-guide button').filter({hasText:'开始临朝'}).click({timeout:2000}).catch(()=>{});
    const start = await page.evaluate(() => ({ turn: GM.turn, cloudKeyConfigured: !!P.ai?.key }));
    report.start={...start,ms:Date.now()-started};
    assert.equal(start.cloudKeyConfigured,profile==='saved');
    write();
    if(variant==='campaign-mock'){
      report.campaign=await page.evaluate(async()=>{
        renderMemorials(true);
        document.querySelector('#campaign-open').click();
        const book=document.querySelector('#campaign-book');
        const tabs=Array.from(book.querySelectorAll('nav button'));
        const titles=tabs.map(b=>b.textContent);
        for(const b of titles){
          Array.from(book.querySelectorAll('nav button')).find(x=>x.textContent.replace('◆ ','')===b.replace('◆ ','')).click();
          await Promise.resolve();
        }
        let privacy;
        if(TM.CourtRecords){
          Array.from(book.querySelectorAll('nav button')).find(b=>b.textContent.includes('人事与内廷')).click();
          await Promise.resolve();
          const click=async label=>{
            Array.from(book.querySelectorAll('button')).find(b=>b.textContent===label).click();
            await Promise.resolve();
          };
          await click('请考官评卷');
          await click('确认执行');
          await click('家学');
          const c=GM.campaignBook.court;
          const note=c.notes.find(n=>n.type==='内廷密谈');
          if(!note||!c.exams.length)throw Error('missing confidential records');
          const publicText=JSON.stringify([GM.evtLog,GM.shijiHistory,GM.qijuHistory,GM.jishiRecords,GM.campaignBook.history]);
          const saved=_buildSaveState({detach:true});
          privacy={exam:c.exams.length,privateSaved:saved.GM.campaignBook.court.notes.some(n=>n.id===note.id),
            publicLeak:publicText.includes(note.body),outsider:GM.chars.some(ch=>!note.participants.includes(ch.id)&&TM.CourtRecords.read(GM,ch.id).some(n=>n.id===note.id))};
          if(privacy.publicLeak||privacy.outsider||!privacy.privateSaved)throw Error('private note scope');
        }
        book.close();
        return {titles,regions:TM.Campaign.places(GM).length,privacy};
      });
      write();
      await playTurns(Number(process.env.CAMPAIGN_TURNS||1));
      report.network=await page.evaluate(()=>TMNetwork.counts());
      report.nativeAttempts=await page.evaluate(()=>window.nativeAttempts||0);
      checkEgress();
      assert.deepEqual(report.errors,[]);
      report.completed=true;
      return;
    }
    if (variant==='w12-mock' || variant==='w11-mock') {
      const split=variant==='w12-mock' && process.env.W12_SPLIT;
      if(variant==='w12-mock' && split!=='staffing'){
        report.touch=await page.evaluate(()=>{
          const target=document.querySelector('#ming-map-layer,.tmf-map-stage');
          const box=target.getBoundingClientRect();
          const scale=()=>TMPhase8FormalBridge._state.mapView?.scale || 1;
          function pinch(type,radius){
            const touches=radius?[-1,1].map((sign,identifier)=>new Touch({identifier,target,
              clientX:box.x+box.width/2+sign*radius,clientY:box.y+box.height/2})):[];
            target.dispatchEvent(new TouchEvent(type,{touches,bubbles:true,cancelable:true}));
          }
          const before=scale();
          pinch('touchstart',30);
          pinch('touchmove',48);
          const peak=scale();
          pinch('touchmove',30);
          pinch('touchend',0);
          return {before,peak,after:scale(),width:box.width,height:box.height};
        });
        await page.waitForTimeout(200);
        await page.locator('button.map-scale[data-map-scale="prefecture"]').first().dispatchEvent('click');
        await page.waitForSelector('.tmf-region[data-region-id]',{state:'attached',timeout:120000});
        write();
        report.coverage=await page.evaluate(require('./coverage.cjs'),split==='coverage');
        write();
      }
      if(split!=='coverage')report.staffing=await page.evaluate(require('./staffing.cjs'),variant==='w12-mock');
      write();
      if(variant==='w12-mock' && split!=='staffing'){
        assert.ok(report.touch.peak>report.touch.before && report.touch.after<report.touch.peak,'pinch');
        assert.ok(report.coverage.every(r=>['通过','外辖'].includes(r.status)),'coverage');
      }
      if(split!=='coverage')for(const [key,value] of Object.entries(report.staffing.checks))assert.ok(value,key);
      report.network=await page.evaluate(()=>TMNetwork.counts());
      report.nativeAttempts=await page.evaluate(()=>window.nativeAttempts||0);
      checkEgress();
      assert.deepEqual(report.errors,[]);
      report.completed=true;
      return;
    }
    if (variant==='w10-mock') {
      await page.locator('button.map-scale[data-map-scale="prefecture"]').first().dispatchEvent('click',{timeout:10000});
      await page.waitForSelector('.tmf-region[data-region-id]',{state:'attached',timeout:120000});
      report.audit=await page.evaluate(require('./audit-map.cjs'));
      report.network=await page.evaluate(()=>TMNetwork.counts());
      report.nativeAttempts=await page.evaluate(()=>window.nativeAttempts||0);
      checkEgress();
      report.completed=true;
      return;
    }
    if (!variant.startsWith('w07') && variant!=='fault') {
      await page.evaluate(async()=>{
        if (TM.eventMemorials) {
          await TM.localInference.warm();
          await TM.eventMemorials.prepare(GM);
        }
      });
    }
    stage='dialogue';
    if (variant.startsWith('w08')) {
      const mock=variant.endsWith('-mock');
      await page.evaluate(async()=>{
        await TM.localInference.warm();
        TM.localInference.select('low');
        window.w08Base=JSON.parse(JSON.stringify(_buildSaveState({detach:true})));
      });
      async function sample(choice) {
        stage='w08-choice-'+choice;
        return page.evaluate(async longRun=>{
          const initial=structuredClone(window.w08Base);
          if(longRun) initial.GM.turn=10;
          await fullLoadGame({gameState:initial},{source:'w08-reload'});
          const api=TM.eventMemorials;

          GM.battleHistory=[];
          GM.activeDisasters=[{id:'w08-funds',type:'水灾',region:'开封',startedTurn:GM.turn,
            reason:'转运所需饷银已查明，急缺调拨',severity:'urgent'}];
          GM.currentIssues=[];
          GM.memorials=api.merge(GM,[]);
          const m=GM.memorials[0];
          const baseline=api.candidate(GM,m);
          if (!baseline.ok) throw Error(baseline.reason);
          await api.prepare(GM);
          const preview=api.candidate(GM,m);
          if (!preview.ok) throw Error(preview.reason);
          window.w08Preview=preview;
          renderMemorials(true);
          return {original:baseline.action.id,action:preview.action.id,
            cost:preview.action.cost,actor:preview.responsible,choice:m.adviceChoice ?? null,source:m.adviceSource || 'original'};
        },process.env.W09==='1');
      }
      report.choices=[await sample(0),await sample(2)];
      if (mock) {
        assert.equal(report.choices[0].action,'verify');
        assert.equal(report.choices[1].action,'fundraising');
        assert.deepEqual(report.choices.map(x=>x.choice),[0,2]);
      }
      if (report.choices[1].action==='fundraising') {
        const before=await page.evaluate(()=>GM.guoku.money);
        await page.evaluate(()=>_approveMemorial(GM.memorials[0].id));
        const dialog=page.locator('#tm-event-order');
        await dialog.getByText('筹饷调度 · 开封灾情').waitFor();
        assert.match(await dialog.textContent(),/承办人.+国库支出 1,000 两.*限第/);
        await dialog.getByRole('button',{name:'取消'}).click();
        assert.equal(await page.evaluate(()=>GM.guoku.money),before);
        report.execution=await page.evaluate(async()=>{
          const api=TM.eventMemorials;
          const old=GM;
          const m=GM.memorials[0];
          const preview=window.w08Preview;
          const original=structuredClone(GM.guoku);
          const checks={cancelled:!GM._eventExecutions?.length && m.status==='pending'};
          GM.guoku.money=GM.guoku.balance=10;
          if (GM.guoku.ledgers?.money) GM.guoku.ledgers.money.stock=10;
          const low=JSON.stringify(GM.guoku);
          const refused=api.execute(GM,m,preview,'');
          checks.insufficient=!refused.ok && /余额不足/.test(refused.reason) && JSON.stringify(GM.guoku)===low &&
            !GM._eventExecutions?.length && m.status==='pending';
          GM.guoku=original;
          const officer=GM.chars.find(c=>c.id===preview.actorId);
          officer._imprisoned=true;
          checks.permission=!api.execute(GM,m,preview,'').ok && !GM._eventExecutions?.length;
          officer._imprisoned=false;
          const money=GM.guoku.money;
          document.getElementById('mem-reply-'+m.id).value='核实后具奏';
          _approveMemorial(m.id);
          const submit=document.querySelector('#tm-event-order button.approve');
          submit.click();
          submit.click();
          const duplicate=api.execute(GM,m,preview,'');
          checks.doubleClick=duplicate.duplicate && GM._eventExecutions.length===1 && GM.guoku.money===money-1000;
          const record=duplicate.record;
          checks.linked=TM.ImperialOrders.all(GM).filter(x=>x.c.id===record.taskId&&x.c.sourceId===record.key&&
            x.c.deadline===2).length===1 && record.eventKey===m.eventKey && m.status==='approved' && m.reply==='核实后具奏';
          const saved=JSON.parse(JSON.stringify(_buildSaveState({detach:true})));
          await fullLoadGame({gameState:saved},{source:'w08-success-reload'});
          const loadedBalance=GM.guoku.money;
          const restored=GM.memorials.find(x=>x.id===m.id)||m;
          checks.reload=api.execute(GM,restored,preview,'').duplicate && GM.guoku.money===loadedBalance && loadedBalance===money-1000 &&
            GM._eventExecutions.length===1 && TM.ImperialOrders.all(GM).some(x=>x.c.id===record.taskId);
          if(record.turn===10){
            const orders=TM.ImperialOrders;
            const actor=()=>GM.chars.find(c=>c.id===record.actorId);
            for(let turn=11;turn<=30;turn++){
              GM.turn=turn;
              orders.tick(GM);
              orders.tick(GM);
            }
            checks.noSecondDebit=GM.guoku.money===money-1000;
            const later=JSON.parse(JSON.stringify(_buildSaveState({detach:true})));
            await fullLoadGame({gameState:later},{source:'w09-reload'});
            const question='第十回合交办的筹饷进展如何？';
            const answer=await TM.localInference.reply({character:actor(),message:question});
            checks.recall=answer.source==='local-record' && /第10回合/.test(answer.reply) &&
              /1000两/.test(answer.reply) && /第12回合/.test(answer.reply) && /逾期|尚无办结凭据/.test(answer.reply);
            checks.oneDueReport=GM._imperialReports.filter(r=>r.taskId===record.taskId && r.reason==='overdue').length===1;
            const afterLoad=GM.guoku.money;
            checks.retryAt30=api.execute(GM,m,preview,'').duplicate && GM.guoku.money===afterLoad;
            checks.singleTask=orders.all(GM).filter(x=>x.c.sourceId===record.key).length===1;
            renderMemorials(true);
            checks.archive=document.getElementById('zouyi-list').textContent.includes('第10回合交办');
          }
          await fullLoadGame({gameState:structuredClone(window.w08Base)},{source:'w08-independent-slot'});
          checks.isolated=!GM._eventExecutions?.length && !TM.ImperialOrders.all(GM).some(x=>x.c.id===record.taskId) &&
            !api.execute(old,m,preview,'').ok;
          return checks;
        });
        for (const [name,pass] of Object.entries(report.execution)) assert.ok(pass,name);
      }
      report.network=await page.evaluate(()=>TMNetwork.counts());
      report.nativeAttempts=await page.evaluate(()=>window.nativeAttempts||0);
      assert.deepEqual(report.errors,[]);
      checkEgress();
      report.completed=true;
      return;
    }
    if (variant==='w07'||variant==='w07-mock') {
      assert.equal(report.warmStarted,'newGame');
      stage='preload';
      await page.evaluate(()=>openPause());
      const control=page.locator('#tm-game-profile');
      await control.click({timeout:6000});
      const panel=page.locator('#tm-profile-panel');
      assert.equal(await panel.getByRole('radio').count(),5);
      const selected=profile==='saved'?'medium':'low';
      await panel.locator('input[value='+selected+']').check();
      await panel.locator('[data-apply]').click();
      assert.equal(await control.textContent(),'离线模型 · '+(selected==='low'?'低档':'中等'));
      await page.evaluate(()=>closePause());
      report.warm=await page.evaluate(async()=>{
        await TM.localInference.warm();
        return TM.localInference.status();
      });
      write();
      assert.equal(report.model.filter(x=>x.mode===2&&x.limit===1).length,1);
      await page.evaluate(()=>TM.eventMemorials.prepare(GM));
      stage='warm-dialogue';
      report.chat=await page.evaluate(async()=>{
        const character=GM.chars.find(c=>c.officialTitle&&!c.isPlayer&&!c.dead);
        const answer=await TM.localInference.reply({character,message:'你今天用过饭了吗？',history:[]});
        return answer?.reply?.length||0;
      });
      stage='turn';
      await page.evaluate(()=>{
        const sample={battleId:'w07-test',turn:GM.turn,location:'山海关',verdict:'小胜',attackerLoss:12,defenderLoss:8,priority:'urgent'};
        GM.battleHistory=[sample,{...sample,attackerLoss:17}];
        GM.currentIssues=[];
        window.endTurn();
      });
      await page.evaluate(()=>_postTurnCourtChoose(false));
      const max=Date.now()+120000;
      while (!await page.evaluate(()=>GM.turn===2&&!GM.busy&&!GM._endTurnCommitPending)) {
        if(Date.now()>max) throw Error('Turn did not settle');
        await page.waitForTimeout(300);
      }
      report.events=await page.evaluate(async()=>{
        await TM.eventMemorials.prepare(GM);
        const battle=()=>GM.memorials.filter(m=>m.eventKind==='battle'&&m.eventKey.includes('w07-test'));
        const [first]=battle();
        renderMemorials(true);
        const original=first?.id;
        const shown=!!document.getElementById('tm-advice-'+original);
        generateMemorials();
        const [next]=battle();
        return {turn:GM.turn,count:battle().length,same:!!original&&original===next?.id,shown,
          actual:next?.content.includes('17')&&!next.content.includes('12'),
          model:next?.adviceSource==='local-model',request:next?.request,
          suggestionChars:next?.suggestion?.length||0};
      });
      report.network=await page.evaluate(()=>TMNetwork.counts());
      report.nativeAttempts=await page.evaluate(()=>window.nativeAttempts||0);
      assert.ok(report.model.some(x=>x.stage==='turn' && x.mode===(selected==='low'?2:1)));
      assert.equal(report.events.count,1);
      for (const key of ['same','shown','actual','model']) assert.equal(report.events[key],true,key);
      assert.ok(report.chat);
      assert.deepEqual(report.errors,[]);
      checkEgress();
      report.completed=true;
      return;
    }
    if (variant==='r2' || variant==='r2-mock') {
      stage='r2';
      report.meetings=await page.evaluate(async()=>{
        _cc3_createModal();
        _cc3_overrideMockWithGM();
        const names=Object.keys(CHARS).filter(n=>!CHARS[n].absent && !_cyCannotAttend(findCharByName(n))).slice(0,2);
        if(names.length!==2) throw Error('Missing court participants');
        const [a,b]=names;
        const topic='山海关增兵是否可行？';
        const item={title:topic,detail:'边防吃紧，如何筹措军粮？',presenter:a,controversial:3};
        const seen=[];
        const plugin=Capacitor.Plugins.LocalInference,complete=plugin.complete;
        plugin.complete=r=>{seen.push(r.prompt);return complete(r);};
        AGENDA.splice(0,AGENDA.length,item);
        Object.assign(state,{phase:'detail',currentIdx:0,attendees:names,_transcript:[],decisions:[],done:false});
        showDetailActions();
        const before=(GM.jishiRecords||[]).length;
        await onPlayerSpeak(a+'，增兵是否可行？');
        await _ccLocalAsk(item,b+'，若不加赋，军粮从何而来？',false,true);
        const results=item._localReplies||[];
        const checks={named:results.length===2 && results[0].name===a && results[1].name===b,
          rebut:!!seen[1]?.includes('反驳') && seen[1].includes(results[0]?.line.slice(0,10)),
          noPrematureDecision:state.currentIdx===0 && !state.decisions.length};
        await Promise.all([doAction('hold'),doAction('hold')]);
        _cc3_persistCourtRecord();
        const records=GM._courtRecords.filter(r=>r.mode==='changchao');
        checks.closed=state.done && records.length===1 && records[0].decisions.length===1 &&
          records[0].transcript.filter(t=>t.source==='local-model').length===2 &&
          !records[0].transcript.some(t=>t.text==='…');
        _cc3_close();
        checks.removed=!document.getElementById('cy-stage');
        openChaoyi();
        CY._ty2={topic,attendees:names,stances:{},roundNum:1,stanceHistory:[]};
        await _ty2_playerTriggeredResponse(a+'，请议守关。');
        await _ty2_playerTriggeredResponse(b+'，请反驳此议并另献一策。');
        checks.tinyi=CY._ty2._allSpeeches?.length===2 && CY._ty2._allSpeeches[1].respondTo===a;
        _ty2_finalEnd();
        checks.tinyiClosed=!CY.open;
        openChaoyi();
        CY._yq2={topic,advisors:names,opinions:{},record:'secret'};
        await _yq2_doAskAdvisor(a,'应如何备粮？');
        await _yq2_doAskAdvisor(a,'若道路阻断，前策如何补救？');
        checks.private=CY._yq2._localSpeeches?.length===2 && !!seen[5]?.includes('上次你说');
        _yq2_doCloseSession();
        checks.privateClosed=!CY.open;
        checks.entries=GM.jishiRecords.slice(before).filter(t=>t.source==='local-model').length===4;
        return checks;
      });
      report.network=await page.evaluate(()=>TMNetwork.counts());
      report.nativeAttempts=await page.evaluate(()=>window.nativeAttempts||0);
      for(const [key,value] of Object.entries(report.meetings)) assert.equal(value,true,key);
      assert.equal(report.model.filter(x=>x.stage==='r2').length,6);
      assert.deepEqual(report.errors,[]);
      checkEgress();
      report.completed=true;
      return;
    }
    if (variant==='court' || variant==='court-mock') {
      stage='court';
      report.court=await page.evaluate(async()=>{
        const actors=GM.chars.filter(c=>c.name && !c.isPlayer && !_cyCannotAttend(c) && findCharByName(c.name)===c).slice(0,2);
        actors[0].officialTitle='兵部尚书';
        actors[1].officialTitle='户部尚书';
        const names=actors.map(c=>c.name), topic='是否增派边军驻守山海关，由各州加征粮饷？';
        const marker='青竹密函';
        const plugin=Capacitor.Plugins.LocalInference, original=plugin.complete;
        const prompts=[];
        plugin.complete=r=>{prompts.push(r.prompt);return original(r);};
        openChaoyi();
        CY._ty2={topic,attendees:names,stances:{},roundNum:1,stanceHistory:[]};
        CY._yq2={topic,advisors:names,opinions:{},record:'secret',topicCustom:marker};
        const before=(GM.jishiRecords||[]).length;
        for(const name of names) await _yq2_oneAdvisorSpeak(name,1);
        const privateCount=(GM.jishiRecords||[]).length-before;
        for(const name of names) await _ty2_genOneSpeech(name,1,[]);
        const speeches=CY._ty2._allSpeeches||[], opinions=Object.values(CY._yq2.opinions);
        const records=(GM.jishiRecords||[]).slice(before);
        const visible=[...document.querySelectorAll('#cy-body .cy-bubble')].filter(b=>b.textContent.includes('〔本地·')).length;
        const counts=_ty2_countStances();
        await _ty2_decide('majority');
        const decision=GM._courtRecords.at(-1).decision;
        const expected=counts.supportW>counts.opposeW?'允行':counts.supportW<counts.opposeW?'否决':'折中观望';
        const valid=list=>list.length===2 && list.every((s,i)=>s.source==='local-model' && s.name===names[i] &&
          s.actorId && s.reason && s.line && s.stance) && list[0].actorId!==list[1].actorId &&
          list[0].line!==list[1].line && list[1].respondTo===names[0];
        return {tinyi:_ty2_countStances(),yuqian:_yq2_opinionCounts(),
          lengths:[...opinions,...speeches].map(x=>x.line.length),
          checks:{visible:visible===4,decision:decision.direction===expected,public:valid(speeches),private:valid(opinions),
            isolation:privateCount===0 && prompts.length===4 && prompts.every((p,i)=>p.includes(marker)===(i<2)),
            recorded:records.length===2 && records.every((r,i)=>r.source==='local-model' && r.actorId===speeches[i].actorId && r.stance===speeches[i].stance),
            votes:speeches.every(s=>CY._ty2.stances[s.name].current===s.stance)}};
      });
      report.network=await page.evaluate(()=>TMNetwork.counts());
      report.nativeAttempts=await page.evaluate(()=>window.nativeAttempts||0);
      for(const [key,value] of Object.entries(report.court.checks)) assert.equal(value,true,key);
      assert.equal(report.model.filter(x=>x.stage==='court').length,4);
      assert.deepEqual(report.errors,[]);
      checkEgress();
      report.completed=true;
      return;
    }
    if (variant==='dialogue') {
      report.probe=await page.evaluate(async()=>{
        const ch=GM.chars.find(c=>c.name && c.alive!==false && !c.dead && c.officialTitle &&
          c.name!==P.playerInfo.characterName && !_wdIsPlayerConsort(c) && _wdIsPlayerSideChar(c) &&
          (!c.location || _isSameLocation(c.location,_getPlayerLocation())));
        openWenduiModal(ch.name,'formal');
        const input=document.getElementById('wd-modal-input');
        const send=async message=>{input.value=message; await sendWendui();};
        const log=()=>GM.wenduiHistory[ch.name];
        const state=GM._wdState[ch.name];
        state.turns=10;
        state.fatigued=false;
        const attrs=()=>JSON.stringify([ch.loyalty,ch.stress,ch._rapport,state.turns,state.fatigued,
          GM.jishiRecords?.length,log()?.filter(x=>x.role==='npc').length]);
        const initial=attrs();
        const plugin=Capacitor.Plugins.LocalInference;
        plugin.complete=async()=>{throw Error('mock rejection');};
        await send('尚书如何守关？');
        const rejected=initial===attrs() && log().at(-1).failed===true;
        plugin.complete=async()=>({mode:1,text:'1|待查。'});
        await send('有功当赏。');
        const invalid=initial===attrs() && log().at(-1).failed===true;
        let preview=false, hidden=false;
        const probe='私下密谈样例';
        log().push({role:'player',content:'旧版私话'},{role:'npc',mode:'private',content:probe});
        plugin.progress=async()=>({text:'0|0|臣请先核粮道'});
        plugin.complete=async req=>{
          hidden=!req.prompt.includes(probe) && !req.prompt.includes('有功当赏') && !req.prompt.includes('旧版私话');
          for(let n=0;n<25;n++) {
            await new Promise(resolve=>setTimeout(resolve,80));
            if(document.querySelector('#wd-stream-text')?.textContent==='臣请先核粮道'){preview=true;break;}
          }
          return {mode:1,text:'0|0|臣请先核粮道。忠诚+4 压力+5'};
        };
        const count=GM.jishiRecords?.length||0, loyalty=ch.loyalty, stress=ch.stress;
        await send('接着说。');
        const valid=log().at(-1);
        const written=valid.source==='local-model' && valid.content==='臣请先核粮道。' &&
          GM.jishiRecords.length===count+1 && ch.loyalty===loyalty && ch.stress===stress &&
          state.turns===11 && state.fatigued;
        plugin.complete=async()=>{throw Error('Record queries must bypass inference');};
        await send('你现任何职？');
        const record=log().at(-1);
        await send('国库还有多少两？');
        const cash=GM.guoku.money ?? GM.guoku.balance;
        const treasury=log().at(-1).source==='local-record' && log().at(-1).content.includes(String(Number(cash.toFixed(2))));
        await send('民心几何？');
        const morale=log().at(-1).source==='local-record' &&
          log().at(-1).content.includes(String(Number(GM.minxin.perceivedIndex.toFixed(2))));
        return {rejected,invalid,preview,hidden,written,treasury,morale,
          title:record.source==='local-record' && record.content.includes(ch.officialTitle),
          unlocked:!_wenduiSending && !document.getElementById('wd-send-btn').disabled};
      });
      report.network=await page.evaluate(()=>TMNetwork.counts());
      report.nativeAttempts=await page.evaluate(()=>window.nativeAttempts||0);
      assert.deepEqual(report.errors,[]);
      for(const [key,value] of Object.entries(report.probe)) assert.equal(value,true,key);
      checkEgress();
      report.completed=true;
      return;
    }
    const dialogue = await page.evaluate(async () => {
      const candidates = GM.chars.filter(ch => ch.name && ch.alive !== false && !ch.dead &&
        ch.name !== P.playerInfo.characterName && ch.officialTitle && !_wdIsPlayerConsort(ch) && _wdIsPlayerSideChar(ch) &&
        (!ch.location || _isSameLocation(ch.location, _getPlayerLocation())));
      let ch;
      for (const candidate of candidates) {
        openWenduiModal(candidate.name, 'formal');
        if (document.getElementById('wd-modal-input')) { ch = candidate; break; }
      }
      if (!ch) throw Error('No available courtier: ' + candidates.map(ch => ch.name));
      const input = document.getElementById('wd-modal-input');
      input.value='你今天吃饭了没有？';
      const then=performance.now();
      await sendWendui();
      const row=GM.wenduiHistory[ch.name].at(-1);
      return {ms:Math.round(performance.now()-then),source:row.source||row.role,chars:row.content.length,name:ch.name,
        profile:row.profile,elapsedMs:row.elapsedMs,
        labelled:Array.from(document.querySelectorAll('.wendui-npc-name')).some(x=>/本地 · 中等 · [0-9.]+ 秒/.test(x.textContent)),
        unlocked:!document.getElementById('wd-send-btn')?.disabled && !_wenduiSending};
    });
    const {name,...meta}=dialogue;
    report.dialogue=meta;
    if (process.env.R1_PACKAGE==='1') {
      assert.ok(meta.unlocked);
      if(variant==='normal'){
        assert.ok(meta.labelled && meta.elapsedMs>0 && meta.profile==='中等');
        const q=report.model.find(x=>x.stage==='dialogue');
        assert.ok(q.context===2048 && q.thinking===0 && q.limit===96);
      }
    }
    if (process.env.REQUIRE_ZERO_EGRESS==='1') {
      assert.ok(await page.evaluate(()=>window.TMNetwork?.offlineOnly()));
      if (variant==='fault') assert.equal(await page.locator('.wd-local-notice').count(),1);
    }
    write();
    stage='turn';
    const turnStart=Date.now();
    await page.evaluate(() => {
      if(typeof closeWenduiModal==='function') closeWenduiModal();
      window.endTurn();
    });
    assert.equal(await page.getByRole('button', {name:'本回合使用云端推演'}).count(), 0);
    await page.evaluate(() => _postTurnCourtChoose(false));
    try {
      const deadline = Date.now() + 75000;
      for (;;) {
        const frame = await page.evaluate(() => ({turn:GM.turn,busy:GM.busy,pending:GM._endTurnCommitPending}));
        if (frame.turn > start.turn && !frame.busy && !frame.pending) break;
        if (Date.now() > deadline) throw Error('Local turn did not commit');
        await page.waitForTimeout(250);
      }
    } catch (error) {
      console.log(await page.evaluate(() => ({
        turn:GM.turn, busy:GM.busy, pending:GM._endTurnCommitPending,
        body:document.body.innerText.slice(-450),
      })));
      throw error;
    }
    report.turn=await page.evaluate(()=>({turn:GM.turn,history:GM.shijiHistory.length,
      council:/朝廷召勉/.test(GM.shijiHistory.at(-1)?.shizhengji||'')}));
    report.network=await page.evaluate(()=>window.TMNetwork?.counts());
    report.turn.ms=Date.now()-turnStart;
    write();
    if(variant==='fault'){
      report.nativeAttempts=await page.evaluate(()=>window.nativeAttempts||0);
      assert.equal(report.turn.turn,start.turn+1);
      assert.notEqual(meta.source,'local-model');
      assert.deepEqual(report.errors,[]);
      report.completed=true;
      checkEgress();
      return;
    }
    model?.kill();
    stage='snapshot';
    const snapshot=await page.evaluate(()=>{
      const data=_buildSaveState({detach:true});
      return JSON.stringify(data);
    });
    assert.ok(!snapshot.includes('synthetic-offline'));
    assert.ok(snapshot.length>5000);
    fs.writeFileSync(path.join(out,profile+'.save.json.gz'),require('node:zlib').gzipSync(snapshot));
    report.snapshotBytes=Buffer.byteLength(snapshot);
    stage='court';
    if(profile==='empty') report.court=await page.evaluate(async name=>{
      const old=[CY._ty2,CY._yq2,window.addCYBubble,window._cy_jishiAdd];
      const lines=[];
      try {
        CY._ty2={topic:'赈济'};CY._yq2={opinions:{}};
        window.addCYBubble=(_,line)=>lines.push(line);
        window._cy_jishiAdd=()=>{};
        await _ty2_genOneSpeech(name,1,[]);
        await _yq2_oneAdvisorSpeak(name,1);
        return {placeholders:lines.filter(l=>l.includes('臣以为……')).length};
      }finally{[CY._ty2,CY._yq2,window.addCYBubble,window._cy_jishiAdd]=old;}
    },name);
    write();
    stage='map';
    await page.locator('button.map-scale[data-map-scale="prefecture"]').first().dispatchEvent('click',{timeout:5000});
    await page.waitForTimeout(1200);
    report.map=await page.evaluate(()=>{
      const map=TMPhase8FormalBridge.map.getMapData();
      const ids=map.regions.map(r=>r.id);
      const rendered=new Set(Array.from(document.querySelectorAll('.tmf-region[data-region-id]'),x=>x.dataset.regionId));
      const input=document.querySelector('#map-search');
      input.value='顺天府';
      input.dispatchEvent(new Event('input',{bubbles:true}));
      return {regions:ids.length,unique:new Set(ids).size,rendered:rendered.size,
        missing:ids.filter(id=>!rendered.has(id)),band:TMPhase8FormalBridge._state.mapScale};
    });
    write();
    await page.locator('#map-search-results [data-region-id="ming-01-p01"]').first().dispatchEvent('click',{timeout:4000});
    await page.waitForTimeout(800);
    report.map.panel=await page.locator('.region-panel.show').filter({hasText:'顺天府'}).count();
    report.nativeAttempts=await page.evaluate(()=>window.nativeAttempts||0);
    assert.equal(meta.source,'local-model');
    assert.equal(report.turn.turn,start.turn+1);
    assert.ok(report.turn.history>0);
    assert.ok(report.map.panel);
    assert.equal(report.map.band,'prefecture');
    assert.deepEqual(report.map.missing,[]);
    assert.deepEqual(report.errors,[]);
    report.completed=true;
    checkEgress();
  } finally {
    write();
    await browser.close();
    server.close(); model?.kill();
  }
})().catch(error => { console.error(error); model?.kill(); process.exit(1); });
