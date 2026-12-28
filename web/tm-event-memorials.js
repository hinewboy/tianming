// Source-bound reports. Only settled game records supply facts. Model prose is
// advisory and never becomes an edict, a balance change or a new event.
(function (root) {
  'use strict';
  const TM = root.TM || (root.TM = {});
  const jobs = new WeakMap();
  const list = x => Array.isArray(x) ? x : [];
  const text = x => typeof x === 'string' || typeof x === 'number' ? String(x).trim() : '';
  const visible = x => x && !x.secret && !x.hidden && !x.private && x.visible !== false &&
    !x.secretOrigin && !['secret','private','hidden'].includes(x.visibility);
  const plans = {
    battle:['复核战报与伤亡名册','急呈兵部核议边防','请核查兵粮接济','请兵户两部会商'],
    disaster:['核实灾区受损情况','急请地方先报救急所需','请核查仓储与转运','请地方与户部会商'],
    issue:['查明原委再议','提请优先审议','请核对可用人力钱粮','请相关衙门会商']
  };

  function sources(g) {
    const found = new Map();
    function add(kind,id,title,detail,raw,turn) {
      if (!id || !title || !detail) return;
      const key = JSON.stringify([kind,id]);
      const urgent = /urgent|critical|severe|极重|紧急|加急/.test(raw.priority || raw.urgency || raw.severity || '');
      found.set(key,{key,kind,title,detail,turn,urgent,author:text(raw.proposer || raw.from)});
    }
    for (const x of list(g.battleHistory).slice(-100)) {
      if (!visible(x) || !Number.isInteger(x.turn) || x.turn>g.turn || g.turn-x.turn>3) continue;
      const place = text(x.location);
      const facts = [];
      if (x.winner && x.loser) facts.push('胜方'+text(x.winner)+'，负方'+text(x.loser));
      else if (x.verdict && x.verdict!=='structured') facts.push('战果'+text(x.verdict));
      if (!x.structured) for (const [prop,label] of [['attackerLoss','攻方损失'],['defenderLoss','守方损失']]) {
        if (Number.isFinite(x[prop]) && x[prop]>=0) facts.push(label+x[prop]);
      }
      add('battle',text(x.battleId || x.id),place+'战报',facts.join('，') || text(x.report),x,x.turn);
    }
    for (const x of list(g.activeDisasters)) {
      if (!visible(x) || x.resolved || ['resolved','ended'].includes(x.status)) continue;
      const turn = x.startedTurn, area = text(x.region), type = text(x.type || x.category || x.name);
      if (!Number.isInteger(turn) || turn>g.turn || !area || !type ||
          (Number.isFinite(x.duration) && g.turn-turn>=x.duration)) continue;
      const loss = Number.isFinite(x.casualties) && x.casualties>0 ? '，伤亡'+x.casualties : '';
      add('disaster',text(x.id) || [turn,area,type],area+'灾情',area+'发生'+type+loss+(x.reason?'。'+text(x.reason):''),x,turn);
    }
    for (const x of list(g.currentIssues)) {
      if (!visible(x) || x.status!=='pending' || x.allocatedTo==='tinyi' || x.raisedTurn>g.turn) continue;
      const title = text(x.title || x.topic);
      add('issue',text(x.id),title,text(x.description || x.summary || x.detail || x.brief || x.narrative || x.text) || title,x,x.raisedTurn);
    }
    return found;
  }

  function author(g,src) {
    const title = src.kind==='battle' ? /兵部|总兵|都督/ : src.kind==='disaster' ? /户部|巡抚|布政使/ : /通政使|内阁/;
    const eligible = c=>c && c.name && c.officialTitle && !c.isPlayer && !c.dead && c.alive!==false &&
      !c._imprisoned && !c._exiled && !c.retired && !c._retired &&
      typeof root._memCanPresent==='function' && root._memCanPresent(c);
    const person = list(g.chars).find(c=>c && c.name===src.author && eligible(c)) ||
      list(g.chars).find(c=>c && title.test(c.officialTitle) && eligible(c));
    return person ? person.name : '有司';
  }

  function merge(g,base) {
    const old = new Map(list(g.memorials).filter(m=>m && m.eventKey).map(m=>[m.eventKey,m]));
    const index = new Map(list(g._eventMemorialIndex).map(e=>[e.key,e]));
    const entries = [];
    for (const src of sources(g).values()) {
      let link = index.get(src.key);
      const previous = old.get(src.key);
      if (!link) {
        g._eventMemorialSeq = (Number(g._eventMemorialSeq)||0)+1;
        link = {key:src.key,id:previous ? previous.id : 'event_mem_'+g._eventMemorialSeq,turn:src.turn ?? g.turn};
      }
      entries.push(link);
      if (previous && previous.status!=='pending' && previous.status!=='pending_review') link.closed=true;
      if (link.closed) {
        if (previous && (!previous._commitApplied || previous.turn===g.turn)) base.push(previous);
        continue;
      }
      const evidence = src.title+'。'+src.detail;
      const from = author(g,src);
      const same = previous && previous.evidence===evidence && previous.from===from;
      const m = same ? previous : {id:link.id,eventKey:src.key,eventKind:src.kind,sourceTurn:link.turn,
        title:src.title,type:'奏报',from,turn:g.turn,evidence,content:evidence,
        status:previous?.status==='pending_review'?'pending_review':'pending',
        request:plans[src.kind][0],priority:src.urgent?'urgent':'normal'};
      if (src.urgent) m.priority='urgent';
      base.push(m);
    }
    g._eventMemorialIndex = entries;
    return base;
  }

  function note(m) {
    return '第'+m.sourceTurn+'回合 · '+(m.adviceSource==='local-model'?'本地拟议':'原报待核')+' · '+m.request+
      (m.suggestion?'。'+m.suggestion:'');
  }

  async function prepare(g) {
    const ai=TM.localInference;
    if (!ai || !ai.available() || ai.profile().id==='safe' || !g.running) return;
    const turn=g.turn, generation=root._tmLoadGen;
    const old=jobs.get(g);
    if (old && old.turn===turn && old.generation===generation) return old.promise;
    const candidates=list(g.memorials).filter(m=>m && m.eventKey && m.status==='pending' && !m.adviceSource)
      .sort((a,b)=>Number(b.priority==='urgent')-Number(a.priority==='urgent') || a.sourceTurn-b.sourceTurn);
    if (!candidates.length) return;
    const session={turn,generation};
    jobs.set(g,session);
    const count=({max:3,high:2,medium:1,low:1})[ai.profile().id] || 0;
    session.promise=(async()=>{
      for (const m of candidates.slice(0,count)) {
        const current=()=>root.GM===g && g.running && g.turn===turn && root._tmLoadGen===generation &&
          jobs.get(g)===session && list(g.memorials).includes(m) && m.status==='pending' && !m._commitApplied;
        if (!current()) return;
        const answer=await ai.advise({evidence:m.evidence,current});
        if (!current() || !answer || !Number.isInteger(answer.choice) || !plans[m.eventKind][answer.choice]) return;
        const now=sources(g).get(m.eventKey);
        if (!now || now.title+'。'+now.detail!==m.evidence || author(g,now)!==m.from) continue;
        m.request=plans[m.eventKind][answer.choice];
        m.suggestion=answer.suggestion;
        m.adviceSource='local-model';
        if (answer.choice===1) m.priority='urgent';
        // Do not replace the panel or erase a reply the player is typing.
        const el=root.document && root.document.getElementById('tm-advice-'+m.id);
        if (el) el.textContent=note(m);
      }
    })().catch(error=>{ if (TM.errors) TM.errors.captureSilent(error,'event-memorial'); });
    return session.promise;
  }
  TM.eventMemorials={sources,merge,prepare,note};
})(window);
