// Use trusted extracted web assets. The bridge is instrumented, no real API calls.
const {chromium,devices}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
const root=path.resolve(process.argv[2]);
const origin='https://localhost';
const rows=[
  ['极致',4096,256,384,120000],
  ['高级',3072,128,256,90000],
  ['低档',1024,0,96,40000],
  ['保守',768,0,64,30000],
  ['中等',2048,64,160,60000]
];
(async()=>{
  const browser=await chromium.launch();
  try{
    const ctx=await browser.newContext({...devices['Pixel 7'],serviceWorkers:'block'});
    const errors=[];
    await ctx.route('**/*',route=>{
      const url=new URL(route.request().url());
      const file=path.resolve(root,'.'+(url.pathname==='/'?'/index.html':url.pathname));
      if(url.origin!==origin||!file.startsWith(root+path.sep)||!fs.existsSync(file))return route.abort();
      return route.fulfill({path:file});
    });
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
      await button.click({timeout:8000});
      const dialog=page.locator('#tm-profile-panel');
      await dialog.locator('label').filter({hasText:name}).click({timeout:5000});
      await dialog.locator('[data-apply]').click({timeout:5000});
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
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
