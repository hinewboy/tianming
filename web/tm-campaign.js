// Persistent campaign systems. All decisions are checked against the live world.
(function(root){
  'use strict';
  const TM=root.TM=root.TM||{};
  const modules=[];
  const clamp=(n,lo=0,hi=100)=>Math.max(lo,Math.min(hi,n));
  function requireValid(value,message){if(!value)throw Error(message);}
  function state(g){
    if(!g.campaignBook){
      let seed=17;
      for(const c of String(g._campaignId||g.sid))seed=(Math.imul(seed,31)+c.charCodeAt(0))>>>0;
      g.campaignBook={version:1,seed,ledger:[],history:[],events:[],cooldown:{},disabled:{}};
    }
    return g.campaignBook;
  }
  function random(s){
    s.seed=(Math.imul(1664525,s.seed)+1013904223)>>>0;
    return s.seed/4294967296;
  }
  function own(g,x){
    const p=TM.TaxPolicy.player(g);
    return !!p && !!x && [p.id,p.name].filter(Boolean).includes(x.currentOwnerKey||x.factionId||x.faction||x.owner);
  }
  function live(g,c){
    return own(g,c)&&c.id&&!c.isPlayer&&c.alive!==false&&!c.dead&&!c._retired&&!c.retired&&!c._missing&&!c._exiled&&!c._imprisoned&&!c.imprisoned;
  }
  function places(g){
    const result=[];
    function visit(nodes,province){
      for(const d of nodes||[]){
        if(d.children?.length)visit(d.children,province||d.name);
        else if(d.id&&d.mapRegionId&&own(g,d))result.push({d,province});
      }
    }
    visit(g.adminHierarchy?.player?.divisions);
    return result;
  }
  function log(g,line){
    const s=state(g);
    s.history.push('第'+g.turn+'回合 · '+line);
    if(s.history.length>120)s.history.shift();
  }
  function debit(g,key,money,grain,label){
    const s=state(g);
    requireValid(!s.ledger.some(e=>e.key===key),'此项已入账');
    requireValid([money,grain].every(n=>Number.isSafeInteger(n)&&n>=0),'金额异常');
    const staged={...g,guoku:JSON.parse(JSON.stringify(g.guoku||{}))};
    const result=root.FiscalEngine.trySpendFromGuoku({gameRef:staged,amounts:{money,grain},sinkTag:label,requireFullAmount:true});
    requireValid(result.ok,'库存不足或账本不可用，未扣款');
    g.guoku=staged.guoku;
    const entry={key,turn:g.turn,money,grain,label};
    s.ledger.push(entry);
    return entry;
  }
  function tick(g){
    if(!g?.running||!Number.isInteger(g.turn))return;
    const s=state(g);
    for(const m of modules){
      const key='last'+m.id;
      if((s[key]??-1)>=g.turn)continue;
      m.tick(g,s,!s.disabled[m.id]);
      s[key]=g.turn;
    }
  }
  function ready(g){
    requireValid(root.GM===g&&g.running&&!g.busy&&!g._endTurnCommitPending&&!g._partyClassPreSubmitBusy,'请在当前存档回合空闲时操作');
    requireValid(g.chars.some(c=>c.isPlayer&&c.alive!==false&&!c.dead),'当前没有裁决权');
  }
  function open(selected){
    const g=root.GM,s=state(g);
    const dialog=document.createElement('dialog');
    dialog.id='campaign-book';
    dialog.style.cssText='width:min(94vw,40rem);max-height:84vh;overflow:auto;margin:auto;background:#211e19;color:#f3e6ca;border:1px solid #b59560;padding:1rem;line-height:1.65';
    const el=(tag,text,parent=dialog)=>{
      const node=document.createElement(tag);
      node.textContent=text;parent.append(node);return node;
    };
    function draw(id){
      dialog.replaceChildren();
      const turn=g.turn,gen=root._tmLoadGen;
      const current=()=>root.GM===g&&gen===root._tmLoadGen&&turn===g.turn&&dialog.open;
      function button(label,fn,parent=dialog){
        const b=el('button',label,parent);
        b.type='button';b.className='mem-btn';b.style.cssText='min-height:44px;margin:3px;white-space:normal';
        b.onclick=async()=>{
          b.disabled=true;
          try{
            requireValid(current(),'回合或存档已变化，请重新打开');
            await fn();
          }catch(e){root.toast(e.message);}finally{b.disabled=false;}
        };
        return b;
      }
      const close=el('button','关闭');
      close.className='mem-btn';close.style.cssText='float:right;min-height:44px';
      close.onclick=()=>dialog.close();
      el('strong','政务簿 · 第'+turn+'回合');
      const nav=el('nav','');
      for(const m of modules)button((id===m.id?'◆ ':'')+m.name,()=>draw(m.id),nav);
      button('账册与纪事',()=>draw('history'),nav);
      const note=text=>el('p',text);
      function action(label,preview,commit){
        button(label,()=>{
          ready(g);
          const plan=preview();
          dialog.replaceChildren();
          el('h3',label);note(plan.text);
          button('返回',()=>draw(id));
          button('确认执行',()=>{
            ready(g);
            requireValid(JSON.stringify(plan)===JSON.stringify(preview()),'条件变化，请返回复核');
            commit(plan);draw(id);
          });
        });
      }
      const m=modules.find(x=>x.id===id);
      if(!m){
        for(const h of s.history.slice().reverse())note(h);
        for(const r of s.ledger.slice().reverse())note('第'+r.turn+'回合 · '+r.label+' 支银 '+r.money+' 两，粮 '+r.grain+' 石 · '+(r.receipt||'已支出'));
        if(!s.history.length&&!s.ledger.length)note('尚无记录');
      }else{
        m.render(g,s,{button,action,note,el,current,refresh:()=>draw(id)});
        button(s.disabled[id]?'恢复新提案':'暂停新提案',()=>{ready(g);s.disabled[id]=!s.disabled[id];draw(id);});
      }
      dialog.scrollTop=0;
    }
    dialog.onclose=()=>dialog.remove();
    document.body.append(dialog);
    dialog.showModal();draw(selected||modules[0].id);
  }
  function mount(list){
    let b=document.getElementById('campaign-open');
    if(!b){
      b=document.createElement('button');b.type='button';b.id='campaign-open';b.className='mem-btn';
      b.style.cssText='min-height:44px;width:100%;margin:.4em 0';
      b.onclick=()=>open();
      list.before(b);
    }
    b.textContent='政务簿 · '+modules.map(m=>m.name).join(' / ');
  }
  TM.Campaign={state,random,own,live,places,log,debit,tick,ready,open,mount,clamp,requireValid,register:m=>modules.push(m)};
})(window);
