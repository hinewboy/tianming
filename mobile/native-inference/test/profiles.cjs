// Use trusted extracted web assets. The bridge is instrumented, no real API calls.
const {chromium,devices}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
const root=path.resolve(process.argv[2]);
const http=require('node:http');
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

const rows=[
  ['极致',4096,256,384,120000],
  ['高级',3072,128,256,90000],
  ['低档',1024,0,96,40000],
  ['保守',768,0,64,30000],
  ['中等',2048,64,160,60000]
];
(async()=>{
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  const origin="http://127.0.0.1:"+server.address().port;
  const browser=await chromium.launch();
  try{
    const ctx=await browser.newContext({...devices['Pixel 7'],serviceWorkers:'block'});
    const errors=[];
    await ctx.route(url=>url.origin!==origin,route=>route.abort());
    await ctx.addInitScript(()=>{
      window.Capacitor={getPlatform:()=>'android',isNativePlatform:()=>true,
        isPluginAvailable:n=>n==='LocalInference',Plugins:{
          CapacitorUpdater:{notifyAppReady:async()=>{}},
          LocalInference:{complete:async req=>{
            window.sent=req;
            return {mode:req.mode,text:'0|请先查粮道。'};
          }}
        }};
    });
    const page=await ctx.newPage();
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(origin,{waitUntil:'domcontentloaded'});
    const button=page.locator('#tm-profile');
    assert.equal(await button.textContent(),'离线模型 · 中等');
    for(const [name,context,thinking,limit,budgetMs] of rows){
      await button.click({timeout:30000});
      const dialog=page.locator('#tm-profile-panel');
      await dialog.locator('label').filter({hasText:name}).click({timeout:30000});
      await dialog.locator('[data-apply]').click({timeout:30000});
      await page.reload({waitUntil:'domcontentloaded'});
      assert.equal(await button.textContent(),'离线模型 · '+name);
      const result=await page.evaluate(async()=>{
        const model=TM.localInference;
        const input={character:{name:'甲'},history:[],message:'详陈如何守关？'};
        const reply=await model.reply(input);
        const {context,thinking,limit,budgetMs,mode}=window.sent;
        await model.reply({...input,message:'用饭了吗？'});
        const ordinary=window.sent.thinking;
        return {context,thinking,limit,budgetMs,mode,ordinary,name:reply.profile};
      });
      assert.deepEqual(result,{context,thinking,limit,budgetMs,mode:thinking?3:1,ordinary:0,name});
      console.log(JSON.stringify(result));
    }
    const lifecycle=await page.evaluate(async()=>{
      const plugin=Capacitor.Plugins.LocalInference, model=TM.localInference;
      const ask=()=>model.reply({character:{name:"甲"},history:[],message:"安好？"});
      let calls=0,cancels=0,late;
      plugin.complete=()=>{calls++;return new Promise(r=>late=r);};
      plugin.cancel=()=>{cancels++;};
      const pending=ask();
      await Promise.resolve();
      Object.defineProperty(document,"hidden",{configurable:true,value:true});
      document.dispatchEvent(new Event("visibilitychange"));
      late({mode:1,text:"0|旧答。"});
      if(await pending || await ask())throw Error("hidden response");
      delete document.hidden;
      plugin.complete=async()=>{throw Error("model unavailable");};
      if(await ask())throw Error("unavailable model");
      plugin.complete=async()=>({mode:1,text:"0|安好。"});
      return {calls,cancels,resumed:!!(await ask())};
    });
    assert.deepEqual(lifecycle,{calls:1,cancels:1,resumed:true});
    console.log(JSON.stringify(lifecycle));
    assert.deepEqual(errors,[]);
  }finally{server.close();await browser.close();}
})().catch(e=>{server.close();console.error(e);process.exitCode=1;});
