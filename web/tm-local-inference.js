(function (root) {
  'use strict';

  var TM = root.TM || (root.TM = {});
  var active = null, waiting = null, sequence = 0;

  var profiles = [
    {id:'max', name:'极致', context:4096, thinking:256, limit:384, budget:120000, history:5, hint:'复杂推演，等待和耗电最高'},
    {id:'high', name:'高级', context:3072, thinking:128, limit:256, budget:90000, history:5, hint:'适合比较多种方案'},
    {id:'medium', name:'中等', context:2048, thinking:64, limit:160, budget:60000, history:3, hint:'推荐，日常直接回答，需要时深思'},
    {id:'low', name:'低档', context:1024, thinking:0, limit:96, budget:40000, history:2, hint:'简短回复，关闭深思'},
    {id:'safe', name:'保守', context:768, thinking:0, limit:64, budget:30000, history:1, hint:'只做主动问对，关闭深思与后台召勉'}
  ];
  profiles.forEach(Object.freeze);
  var pref = 'tm.android.inference.v1';
  function profile() {
    try {
      var selected = root.localStorage.getItem(pref);
      return profiles.find(function (p) {return p.id === selected;}) || profiles[2];
    } catch (_) {return profiles[2];}
  }
  function select(id) {
    var next = profiles.find(function (p) {return p.id === id;});
    if (!next) throw new RangeError('未知推理档位');
    root.localStorage.setItem(pref, id);
    if (profile() !== next) throw new Error('未能保存档位');
    if (next.id === 'safe' && active && (active.mode === 2 || active.background)) active.stop();
  }
  if (root.document && root.Capacitor && root.Capacitor.getPlatform() === 'android') {
    root.document.addEventListener('DOMContentLoaded', function () {
      var button = root.document.getElementById('tm-profile');
      if (!button) return;
      var panel = root.document.getElementById('tm-profile-panel');
      root.document.body.appendChild(panel);
      var options = panel.querySelector('fieldset');
      profiles.forEach(function (p) {
        var label = document.createElement('label');
        var radio = document.createElement('input');
        radio.type = 'radio';
        radio.name = 'strength';
        radio.value = p.id;
        label.append(radio, p.name + ' · ' + p.hint);
        var detail = document.createElement('small');
        detail.textContent = '上下文 ' + p.context + '　深思 ' + p.thinking + '　回复 ' + p.limit;
        label.appendChild(detail);
        options.appendChild(label);
      });
      function refresh() {
        button.textContent = '离线模型 · ' + profile().name;
        var game = root.document.getElementById('tm-game-profile');
        if (game) game.textContent = button.textContent;
      }
      refresh();
      button.hidden = false;
      TM.localInference.showSettings = button.onclick = function () {
        status(profile().id === 'safe' ? '保守档不自动预热' : lastReady && Date.now()-lastReady >= 180000 ? '空闲已久，按需重新加载' : warmState);
        panel.querySelector('input[value="' + profile().id + '"]').checked = true;
        panel.showModal();
      };
      panel.querySelector('[data-apply]').onclick = function () {
        try {
          select(options.querySelector(':checked').value);
          refresh();
          panel.close();
          warm();
        } catch (_) {root.alert('无法保存，请检查本机存储。');}
      };
      panel.querySelector('[data-close]').onclick = function () {panel.close();};
    });
  }

  function cancel(dialogueOnly) {
    if (waiting) waiting.stop();
    if (active && (!dialogueOnly || active.mode !== 2)) active.stop();
  }
  function cancelAll() { cancel(false); }
  if (root.addEventListener) root.addEventListener('pagehide', cancelAll);
  if (root.document && root.document.addEventListener) {
    root.document.addEventListener('visibilitychange', function () {
      if (root.document.hidden) cancelAll();
    });
  }

  function available() {
    var cap = root.Capacitor;
    return !!(cap && cap.getPlatform() === 'android' && cap.isPluginAvailable('LocalInference'));
  }

  function canUseCloud(settings) {
    return !(root.TMNetwork && root.TMNetwork.blocked()) && root.navigator.onLine !== false && !!String(settings && settings.ai && settings.ai.key || '').trim();
  }

  function wantsDepth(message) {
    return /深思|详陈|细说|深度分析|详细分析|权衡利弊|详细推演/.test(message);
  }

  function useForDialogue(message, settings) {
    if (!root.Capacitor || root.Capacitor.getPlatform() !== 'android') return false;
    if (wantsDepth(message) && available()) return true;
    if (!canUseCloud(settings)) return true;
    return available() && message.length <= 120 &&
      !/谋划|战略|推演|全局|正式诏书|详细分析|多方|外交条约/.test(message);
  }

  function snippet(value, limit) {
    return String(value == null ? '' : value).replace(/[<>\r\n]/g, ' ').slice(0, limit).trim();
  }

  function visibleMetric(request, key) {
    var item = request.variables && request.variables[key];
    if (item && item.visible === false) return '';
    var value = item && item.value, unit = '';
    if (key === '国库' && Number.isFinite(request.treasury)) {
      value = request.treasury;
      unit = snippet(request.currency, 6);
    }
    if (key === '民心' && Number.isFinite(request.perceived)) value = request.perceived;
    if (!Number.isFinite(value)) return '';
    var rounded = Number(value.toFixed(2));
    return key + (rounded === value ? '为' : '约为') + rounded + unit;
  }

  // Only explicit self queries can be answered by the speaker's record.
  function recordReply(request, title, location) {
    var q = request.message.trim().replace(/^(?:请问|朕问)[，, ]*/, '').replace(/[？?。！!]+$/, '');
    var self = /^(?:你|卿|爱卿|阁下)?(?:如今|现在|目前|现|当下|今)?/;
    var subject = q.replace(self, '');
    var name = snippet(request.character.name, 16);
    var text;
    if (/^(?:身居何职|任何职|任什么职务|任什么官|何职|官居何职|担任何职|担任什么(?:官职|职务)|的?官职(?:是什么|为何)|是什么官)$/.test(subject)) {
      text = title ? name + '现任' + title + '。' : '官册未列明' + name + '的现职。';
    } else if (/^(?:身?在何处|身?在哪里|在哪儿|身在何方)$/.test(subject)) {
      text = location ? name + '现居' + location + '。' : '当前没有' + name + '的行止记录。';
    } else if (/^(?:你|卿|爱卿|阁下)(?:是谁|叫什么(?:名字)?|姓甚名谁)$/.test(q) && name) {
      text = [name, title].filter(Boolean).join('，') + '。';
    } else {
      var metric = /^(?:当前|现在|目前)?(国库|民心|军心)(?:余额|数值|现银)?(?:还有|有|是|剩余)?(?:多少|几何)(?:两)?$/.exec(q);
      if (!metric) return null;
      var fact = visibleMetric(request, metric[1]);
      text = fact ? fact + '。' : '本期账册未列明' + metric[1] + '。';
    }
    return {source:'local-record',reply:text,loyaltyDelta:0,stressDelta:0};
  }

  function persona(person, consort) {
    if (person.isSovereign) return {self:'孤',role:'邻国君主，按本国利害平等作答'};
    if (person._envoy || person.isEnvoy) return {self:'外使',role:'来使，只代表本国交涉，不指挥对方军队'};
    if (consort) return {self:'妾',role:'内廷眷属，私下向陛下说话'};
    var title = String(person.officialTitle || person.title || '');
    var angle = /户部|主计|度支|粮储/.test(title) ? '可从钱粮调度与百姓负担入手，不调兵' :
      /兵部|总兵|将军|提督|都督/.test(title) ? '从守备、侦察与兵力调度入手' :
      /御史|都察院|给事中/.test(title) ? '可从监察与问责入手，比对奏报，防止将领虚报' :
      /礼部|鸿胪/.test(title) ? '从交涉和礼制入手' : '结合本职提出建议';
    return {self:'臣',role:'朝臣，向陛下回话',angle:angle};
  }

  function issue(text) {
    if (/山海关|后金|后清|军情|兵马|陈兵|守关|边防|战事|敌军|用兵|粮道|守军|斥候|军心/.test(text)) return 'border';
    if (/国库|税|饷|财政|银两|钱粮/.test(text)) return 'finance';
    if (/旱|洪水|赈|灾|饥荒/.test(text)) return 'relief';
    if (/官职|任免|举荐|罢免|吏治|贪腐/.test(text)) return 'office';
    if (/吃|用膳|饭|粥|喝茶|早膳|晚膳/.test(text)) return 'meal';
    if (/睡|歇息|休息|身体|家人|近来可好/.test(text)) return 'life';
    return '';
  }

  function thread(current, history, depth) {
    if (/换个?话题|另问|不谈|先不说/.test(current)) return [];
    var topic = issue(current);
    var explicit = /^(?:那[么就]?|再|请|你|卿)?(?:继续|接着|为何|为什么|然后|还有|怎么做|如何办|具体|详细说|说下去|再说|详陈[。？！?]*$)|刚才|方才|所言|此事|上次|前面说/.test(current);
    var recent = history.filter(function (entry) {
      return entry && !entry.failed && !entry._histConflict && (entry.role === 'npc' || entry.role === 'player');
    });
    // A reply may focus on pay while the original question was about border defence.
    // Keep both sides together when the player explicitly asks for a continuation.
    if (explicit && !topic && recent.length) {
      var last = recent.slice(-Math.min(2, depth));
      if (last.length === 2 && last[0].role !== 'player') return last.slice(-1);
      return last;
    }
    var out = [];
    for (var i = recent.length - 1; i >= 0 && out.length < depth; --i) {
      var row = recent[i];
      var prior = issue(row.content);
      if (prior && topic && prior !== topic) break;
      if (!topic) break;
      if (!explicit && !prior && !out.length) break;
      out.unshift(row);
      if (row.role === 'player' && prior) break;
    }
    return out;
  }

  function historyExcerpt(entry, limit) {
    var text = snippet(entry.content, 1200);
    if (text.length <= limit) return text;
    // The recommendation often follows a long preamble.
    var head = Math.floor(limit / 3);
    return text.slice(0, head) + '…' + text.slice(-(limit - head - 1));
  }

  function narrator(clean, speaker) {
    var quotes = [];
    clean = clean.replace(/\u0001|\u0002/g, '').replace(/“[^”]*(?:”|$)|「[^」]*(?:」|$)|『[^』]*(?:』|$)/g, function (quote) {
      quotes.push(quote);
      return '\u0001' + (quotes.length - 1) + '\u0002';
    });
    var switchAt = clean.search(/(?:^|[。！？!?\n])\s*(?:皇帝[：:]|陛下[：:]|玩家[：:]|朕|寡人|孤王)/);
    if (switchAt >= 0) clean = clean.slice(0, switchAt ? switchAt + 1 : 0).trim();
    if (speaker) {
      clean = clean.replace(/(^|[，。！？；])(?:微臣|臣妾|臣|妾|外使|孤)(?=以为|认为|愿|请|已|昨|今|方才|不敢|等|用过|吃过|建议|当|在|奉命|领命|未|想|看|闻|恐|忧|自)/g, '$1'+speaker.self);
    }
    if (speaker && speaker.self === '臣') {
      // A courtier cannot issue a capital sentence on the player's behalf.
      clean = (clean.match(/[^。！？!?]+[。！？!?]?/g) || []).filter(function (sentence) {
        return !/(?:不待奏报|不必奏报|无须奏报|先斩后奏|者(?:一律|皆|立)?斩|就地正法|立即处斩|格杀勿论)/.test(sentence)
          || /请陛下|请旨|切勿|不得|不可|反对/.test(sentence);
      }).join('');
      // Preserve a proposal as a proposal. Do not turn it into an enacted order.
      clean = clean.replace(/(?:妾身|臣妾|本妃|本宫)(?=有|无|曾|已|昨|今|方才|还|不|正|想|看|闻|恐|忧|自|愿|请|以为|在|尚|刚|也|是|的)/g, '臣')
        .replace(/(^|[，。！？；])臣(?:当|将|拟|即刻)?(?:差遣|调遣|派遣|派出|指派|遣)(钦差|御史|六科|京营)/g, '$1臣请陛下遣$2')
        .replace(/(^|[，。！？；])臣(?:当|将|即|这就|拟)(?:立刻|即刻|立即)?(?:下令|命令|令)(?=[一-龥])/g, '$1臣请旨令')
        .replace(/(^|[，。！？；])(?:臣)?(?:即刻|立即|当即|当|将|拟)?(立令|责令|下令|命令|[令命](?=边军|京营|御史|诸将|各部|兵部|户部|守将|边镇|六部|各营)|(?:急调|调拨|暂调|调)(?:内库|内府|内帑|京营))/g, '$1臣请旨$2');
    }
    return clean.replace(/\u0001(\d+)\u0002/g, function (_, i) {return quotes[i];});
  }

  function spoken(value, preview, speaker) {
    var clean = value.replace(/(^|[。！？!?，,；;\s])(?:\s*[0-3]\s*[|｜])+\s*/g, '$1')
      .replace(/^\s*[0-3](?:[.、:：]\s*|\s+)(?=[\u3400-\u9fff])/, '')
      .replace(/〔?忠诚\s*[+\-]?\d+\s*[,，、；;]?\s*压力\s*[+\-]?\d+〕?/g, '')
      .replace(/^(?:回禀陛下|启禀陛下|回陛下|陛下圣明)[，,。！!]\s*(?=.{3})/, '')
      .trim();
    // Suppress theatrical stage directions, including an unclosed trailing aside.
    clean = clean.replace(/(^|[。！？!?])\s*[（(][^（）()]*[）)]/g, '$1')
      .replace(/(^|[。！？!?])\s*[（(][^（）()]*$/, '$1').trim();
    clean = narrator(clean, speaker);
    // First edition of Tiangong Kaiwu, National Museum of China (see W04.md).
    if (speaker && speaker.year > 0 && speaker.year < 1637) {
      clean = clean.replace(/《天工开物》/g, '工艺书');
    }
    if (speaker && speaker.previous && !preview) {
      // Drop copied sentences only when a new answer remains.
      if (/^臣以为[，,]/.test(speaker.previous)) clean = clean.replace(/^臣以为[，,]\s*/, '');
      var parts = clean.match(/[^。！？!?]+[。！？!?]?/g) || [];
      var fresh = parts.filter(function (part) {
        var body = part.trim().replace(/[。！？!?]$/, '');
        return body.length < 10 || !speaker.previous.includes(body);
      });
      clean = fresh.join('');
    }
    if (speaker && speaker.border) {
      // A hypothetical question is not evidence of a dispatch or a troop count.
      clean = (clean.match(/[^。！？!?]+[。！？!?]?/g) || []).filter(function (sentence) {
        if (/(?:已|刚|昨夜|臣|方才)(?:接获|接到|收到|得|获悉|查明|探明|接|闻)(?:边关|前线|探马|斥候)?(?:急报|密报|线报|军报|战报|奏报)|据(?:探马|斥候|密报|军报|线报|前线)(?:来报|回报|所报|称|显示|，)|(?:大营|营垒|敌军|敌骑|敌兵)(?:现已|已经|已)(?:成|建|破|占|至|攻|渡|抵|集结)/.test(sentence)) return false;
        if (!/若|倘|如若|一旦|假使|恐/.test(sentence) &&
            /(?:仓储|库存|存粮|余粮|库银|粮草|军粮)(?:现已|已经|已|仅剩|尚余)(?:近极限|不足|枯竭|告罄|耗尽|见底|充裕|[一二三四五六七八九十百千万\d])/.test(sentence)) return false;
        var numbers = sentence.match(/[零〇一二三四五六七八九十百千万两\d]+(?:万|千|百)?(?:兵马|大军|骑兵|精兵|人马|余人|名士兵|士卒|兵卒|骑|兵|两白银|石粮)/g);
        return !numbers || numbers.every(function (n) {return speaker.evidence.includes(n);});
      }).join('');
    }
    // Remove isolated Latin filler between Chinese phrases in a Chinese conversation.
    if (speaker && speaker.chinese) clean = clean.replace(/([一-龥])\s+[a-z]{2,}\s+的?(?=[一-龥])/g, '$1');
    if (preview) return clean.replace(/[0-3][|｜]?\s*$/, '');
    if (/^(?:待查|臣以为|臣遵旨|陛下圣明|容臣再议)[。！…]*$/.test(clean)) return '';
    // Keep complete sentences when the decoder stops in the middle of a clause.
    if (!/[。？！!?」”]$/.test(clean)) {
      var end = clean.search(/[。？！!?][^。？！!?]*$/);
      if (end >= 0) clean = clean.slice(0, end + 1);
      else if (/[，、；：…]|(?:但是|因为|所以|然后|首先|若是|以及|必须|应当|还需|如果)$/.test(clean.slice(-2))) return '';
    }
    return clean;
  }

  // A real one-token native pass faults in mmap pages on the existing worker.
  // Keep the same memory checks and idle-unload policy as ordinary inference.
  var warming = null, lastReady = 0, warmState = '尚未预热';
  function status(value) {
    if (value) warmState = value;
    var field = root.document && root.document.getElementById('tm-warm-status');
    if (field) field.textContent = warmState;
    return warmState;
  }
  function warm() {
    if (warming) return warming;
    if (!available() || profile().id === 'safe' || !root.GM || !root.GM.running ||
        root.document && root.document.hidden || active || waiting) return Promise.resolve(false);
    if (Date.now()-lastReady < 165000) return Promise.resolve(true);
    status('后台预热中，可继续游戏');
    warming = complete('只答1','一',1,90000,2,null,null,profile(),null,'warm')
      .then(function (out) {
        status(out ? '预热完成，空闲后自动释放' : '未完成预热，提问时重试');
        return !!out;
      }).finally(function () { warming = null; });
    return warming;
  }

  async function advise(report) {
    var config = profile();
    if (config.id === 'safe' || !available()) return null;
    if (warming) await warming;
    if (active || waiting || config !== profile() || !report.current()) return null;
    // The low-power path decodes one constrained token. The selected request
    // is built from the actual event category, even when free prose is too slow.
    if (config.id === 'low') {
      var pick = await complete('按原报选择下一步：未核实选0，须急办选1，已核实且须调拨钱粮选2。只答编号。',snippet(report.evidence,64),
        1,50000,2,null,null,config,null,'report');
      if (!/^[012]$/.test(pick) || !report.current() || config !== profile()) return null;
      return {choice:Number(pick),suggestion:''};
    }
    var input = snippet(report.evidence,128);
    var prompt = '按原报拟议：0核实未明事实，1加急办理，2筹措调拨钱粮，3会商。答编号|一句简短建议。勿虚构或下令。';
    var raw = await complete(prompt,input,Math.min(config.limit,84),65000,1,null,null,config,null,'report');
    var found = /^([0-3])[|｜](.+)$/.exec(raw);
    if (!found || !report.current() || config !== profile()) return null;
    var line = found[2].trim();
    // Only recommendations may accompany the evidence. Never parse quantities from prose.
    if (!/[。！？]$/.test(line) || line.length < 6 || /[<>|｜]|待查|圣旨|朕|奉旨|已[经令查派拨发]|据报|接获|查得|即刻下令|[0-9０-９百千万亿]/.test(line)) line = '';
    return {choice:Number(found[1]),suggestion:line};
  }

  async function complete(system, question, limit, timeout, mode, onText, speaker, config, signal, purpose) {
    if (!available() || (root.document && root.document.hidden) || (signal && signal.aborted)) return '';
    var world = root.GM, turn = world && world.turn, generation = root._tmLoadGen;
    function current() {
      return !(signal && signal.aborted) && root.GM === world && (!world || world.turn === turn) && root._tmLoadGen === generation;
    }
    // One worker, one bounded foreground waiter. Never queue background work.
    if (active || waiting) {
      if (mode === 2 || waiting || purpose === 'report') return '';
      if (active && active.background === 'report') active.stop();
      var ready = await new Promise(function (resolve) {
        var deadline = setTimeout(function () { next.stop(); }, active && active.background === 'warm' ? 92000 : 4500);
        function finish(ok) {
          if (waiting !== next) return;
          clearTimeout(deadline);
          if (signal) signal.removeEventListener("abort", next.stop);
          waiting = null;
          resolve(ok);
        }
        var next = waiting = {stop:function () {finish(false);}, start:function () {finish(true);}};
        if (signal) signal.addEventListener("abort", next.stop, {once:true});
      });
      if (!ready || !current() || active) return '';
    }
    var timer, poll, reading = false, closed = false;
    var id = Date.now() + '-' + (++sequence);
    var plugin = root.Capacitor.Plugins.LocalInference;
    var stopped = new Promise(function (resolve) {
      function stop() {
        if (closed) return;
        closed = true;
        resolve('');
        try {
          if (typeof plugin.cancel === 'function') Promise.resolve(plugin.cancel({id:id})).catch(function () {});
        } catch (_) {}
      }
      active = {mode:mode, stop:stop, background:purpose};
      timer = setTimeout(stop, timeout);
    });
    var task = active;
    if (signal) signal.addEventListener("abort", task.stop, {once:true});
    if (onText && typeof plugin.progress === 'function') {
      poll = setInterval(async function () {
        if (reading || closed) return;
        reading = true;
        try {
          var update = await plugin.progress({id: id});
          var partial = /^[0-3][|｜]([^<>]+)/.exec(update.text || '');
          if (!closed && current() && partial) onText(spoken(partial[1], true, speaker));
        } catch (_) { /* Final completion is independent of preview support. */ }
        finally { reading = false; }
      }, 240);
    }
    var result = Promise.resolve().then(function () {
      if (closed || !current()) return {};
      return plugin.complete({
        id: id,
        prompt: '<|im_start|>system\n' + system + '<|im_end|>\n<|im_start|>user\n' +
          question + '<|im_end|>\n<|im_start|>assistant\n<think>\n' + (mode === 3 ? '' : '\n</think>\n\n'),
        limit: limit, context:config.context, thinking:mode === 3 ? config.thinking : 0,
        budgetMs: purpose === 'warm' ? 20000 : purpose === 'report' ? (mode === 2 ? 40000 : 55000) : mode === 2 ? 3500 : config.budget,
        mode: mode
      });
    }).then(function (response) {
      if (response.mode !== mode) return '';
      if (response.text) lastReady = Date.now();
      return snippet(String(response.text || '').split('<|')[0], 1200);
    }).catch(function () {
      return '';
    });
    try {
      var text = await Promise.race([result, stopped]);
      return !closed && current() ? text : '';
    } finally {
      closed = true;
      clearInterval(poll);
      clearTimeout(timer);
      if (signal) signal.removeEventListener("abort", task.stop);
      active = null;
      if (waiting && purpose === 'report') {
        // Java releases BUSY only after decoding has unwound.
        var queued = waiting;
        await Promise.race([result, new Promise(function(resolve){setTimeout(resolve,1200);})]);
        if (waiting === queued) queued.start();
      } else if (waiting) waiting.start();
    }
  }

  async function reply(request) {
    var config = profile();
    var person = request.character;
    var original = snippet(request.message, 400);
    // A discarded topic should not influence the route, prompt or effect cues.
    var reset = original.match(/^(?:先?不(?:谈|说|提|聊)[^，,。；;]{1,24}|换个?话题|另问(?:一句)?)[，,。；;]\s*(.+)$/);
    var current = reset ? reset[1] : original;
    var title = snippet(person.officialTitle || person.title, 32);
    var location = snippet(person.location, 28);
    var report = TM.ImperialOrders?.recallEvent?.(root.GM,person,current);
    if (report) return {source:'local-record',reply:report,loyaltyDelta:0,stressDelta:0};
    var record = recordReply(request, title, location);
    if (record) return record;
    var speaker = persona(person, request.consort);
    var deep = config.thinking > 0 && wantsDepth(current);
    var recent = reset ? [] : thread(current, request.history || [], config.history);
    var history = recent.map(function (entry) {
      return (entry.role === 'player' ? '帝：' : '答：') + historyExcerpt(entry, config.context <= 1024 ? 28 : deep ? 100 : 64);
    }).join('；');
    var topic = issue(current) || issue(history);
    var policy = deep || (topic ? !/^(meal|life)$/.test(topic) : /军|兵|战|守|粮|饷|税|赈|灾|民心|朝政|政务|策|谋|治|贪|城|敌/.test(current + history));
    var period = [snippet(request.dynasty, 12), Number.isInteger(request.year) ? request.year + '年' : ''].filter(Boolean).join(' ');
    var identity = [snippet(person.name, 16),title,snippet(person.personality, 22)].filter(Boolean).join('，');
    var facts = location ? ['现居' + location] : [];
    if (policy) {
      ['国库','民心','军心'].forEach(function (key) {
        var fact = visibleMetric(request, key);
        if (fact && (current + history).includes(key)) facts.push(fact);
      });
      var chronicle = snippet(request.chronicle, deep ? 120 : 48);
      if (chronicle && topic && issue(chronicle) === topic) facts.push('近况：' + chronicle);
    }
    var last = recent[recent.length-1];
    speaker.previous = last && last.role === 'npc' ? snippet(last.content, 400) : '';
    speaker.year = request.year;
    speaker.chinese = !/[a-z]/i.test(current);
    speaker.border = topic === 'border';
    speaker.evidence = facts.join('；');
    var style = policy ? (speaker.border ?
      '军情视作假设，不虚构军报、兵数和库存。' : '不虚构数额和战果。') +
      (deep ? '权衡利弊，说明对策与代价。' : '先正面回答问题，再提契合本职的办法。') + (speaker.angle ? speaker.angle + '。' : '') :
      '先用自然中文直答，带一个合乎时代的生活细节，不铺陈景色，不谈公事。';
    if (!policy && /身体|病情|安康|气色/.test(current)) style += '说清自己身体好不好。';
    if (policy && /相反|矛盾|真伪|哪份/.test(current)) style += '先说明如何辨别真伪。';
    if (!policy && speaker.self === '臣') style += '说自己府中日常，勿编造宫中经历。';
    if (history && policy) {
      if (/第一步|具体|如何办|怎么做/.test(current)) style += '直接说第一步由谁做什么。';
      else if (/不通|不成|受阻|失败/.test(current)) style += '说一个与上次不同的可行办法。';
      else if (/为何|为什么|原因/.test(current)) style += '说明上策的理由及风险。';
      else style += '围绕前议补充新信息。';
    }
    // Keep the actual answer ahead of any preamble on short generation budgets.
    if (/怎么|怎样|如何|怎么办|该当何策|有何对策/.test(current) && policy) {
      style += '开口先给一个能立即执行的办法，然后解释，不复述问题。';
    } else if (!policy && /还是|偏爱|更爱/.test(current)) {
      style += '先选自己更喜欢的一项。';
    } else if (!policy && /休沐|闲暇|平日/.test(current)) {
      style += '直接说自己的爱好。';
    }
    if (!policy && /饭|早膳|早食|午膳|晚膳/.test(current)) style += '说一顿饭即可，时辰与餐次须一致。';
    if (policy && !deep) style += '两句为宜，给出具体行动和依据。';
    if (history && /风险/.test(current)) style += '指明上策的一项弊端和补救办法。';
    var answer = await complete(
      (period ? '时在' + period + '。' : '') + '你是' + identity + '，' + speaker.role + '，自称' + speaker.self + '。' + style +
      (policy && speaker.self === '臣' ? '只议本职，调动他人须请旨。' : '') +
      '免套话旁白。编号|台词，0常1赏2责3慰。' +
      facts.join('；') + (history ? ' 前情：' + history + '。接续作答，不复述。' : ''), current,
      policy ? config.limit : Math.min(96, config.limit), config.budget + 15000, deep ? 3 : 1,
      request.onText, speaker, config);
    var match = /^([0-3])[|｜](.+)$/.exec(answer);
    if (!match || !/[\u3400-\u9fff]/.test(match[2])) return null;
    var effects = [[0, 0], [1, 0], [-1, 1], [0, -1]];
    var text = spoken(match[2], false, speaker);
    if (!/[\u3400-\u9fff]/.test(text)) return null;
    if (!/[。？！!?…」”]$/.test(text)) text += '。';
    // A neutral question cannot grant a reward or reprimand on a misclassified token.
    var cues = [null, /赏|赐|赞|嘉奖|辛苦|做得好|有功|好样|甚好|干得好/,
      /罚|责|斥|失职|混账|大胆|废物|无能|问罪/, /宽心|莫怕|无妨|放心|别怕|免礼|不必担心|不怪/];
    var tag = Number(match[1]);
    var denied = /不(?:必|要|再)?(?:赏|罚|责|赐)|免罚|未曾|不予/.test(current);
    var delta = !denied && cues[tag] && cues[tag].test(current) ? effects[tag] : effects[0];
    return { profile:config.name, reply: text, loyaltyDelta: delta[0], stressDelta: delta[1] };
  }

  // Mode 1 already constrains the first token to 0..3 in the native engine.
  // Court requests interpret it as a vote, never as a loyalty adjustment.
  async function deliberate(req) {
    var config = profile();
    if (!available() || config.id === 'safe' && !req.question) return null;
    var person = req.character;
    var title = snippet(person.officialTitle || person.title, 28);
    var topic = snippet(req.topic, 128);
    var question = snippet(req.question, 96);
    if (!topic || !person.name || !req.actorId || person.dead || person.alive === false) return null;
    var role = persona(person, false);
    role.border = issue(topic + question) === 'border';
    role.evidence = '';
    role.year = req.year;
    role.chinese = true;
    var prior = req.prior;
    var own = req.own;
    role.previous = own && own.line;
    var context = '';
    if (own) context += '上次你说：' + snippet(own.line, 48) + '。';
    if (prior) context += '同议者' + snippet(prior.name, 16) + '说：' + snippet(prior.line, 56) + '。';
    var task = question ? '先直接回应皇帝追问。' : prior ? '指出前议的不足或补充不同办法。' : '先说主张，再给理由。';
    var system = (req.private ? '御前密议。' : req.kind === 'yuqian' ? '御前会议。' : req.kind === 'changchao' ? '常朝奏对。' : '廷议。') +
      '你是' + title + snippet(person.name,16) + '，' + snippet(person.personality,16) +
      '。' + (role.angle || role.role) + '。' + task +
      '紧扣本职，限两句共六十字，不能代君下令，不编数字、军报。只输出一次编号|台词，0中立1全案支持2反对3部分同意或折中。';
    var prompt = '议题：' + topic + '。' + context + (question ? '皇帝追问：' + question : '');
    var raw = await complete(system,prompt,Math.min(config.limit,160),config.budget+15000,
      1,req.onText,role,config,req.signal);
    var match = /^([0-3])[|｜](.+)$/.exec(raw);
    if (!match) return null;
    // Some decoders append another numbered candidate or separate the rationale.
    var body = match[2].split(/[0-3]\s*[|｜]/)[0].replace(/[|｜]+/g,'。');
    var line = spoken(body,false,role).replace(/^(?:支持|反对|折中|中立)[|｜：:]/,'').trim();
    if (!/[\u3400-\u9fff]{2}/.test(line) || line.length < 6 || /[|｜]|无 AI|^\s*待查[。…]*$/.test(line) ||
        (prior && line === prior.line) || (own && line === own.line)) return null;
    if (!/[。？！!?」”]$/.test(line)) line += '。';
    var stance = ['中立','支持','反对','折中'][Number(match[1])];
    // An explicit spoken vote takes precedence over an inconsistent numeric prefix.
    var vote = line.match(/^(?:臣|微臣)?(?:坚决|明确|主张)?(反对|不赞成|不可赞同|赞成|支持|附议|折中|暂缓)/);
    if (vote) stance = /反对|不赞成|不可赞同/.test(vote[1]) ? '反对' :
      /暂缓|折中/.test(vote[1]) ? '折中' : '支持';
    if (stance === '支持' && /(?:但|却|然而|然若|而|然).{0,20}(?:不宜|不可|恐|不妥|切勿|暂缓)/.test(line)) stance = '折中';
    var clauses = line.split(/[。；！？]/).filter(Boolean);
    var objection = clauses.find(function (s) {return /反对|不可|不宜|不妥|恐|未必|难以|不足|风险/.test(s);});
    return {source:'local-model',profile:config.name,actorId:req.actorId,name:person.name,
      round:req.round,stance:stance,line:line,reason:clauses.find(function(s){return /因|若|恐|故|以免|倘/.test(s);}) || line,
      objection:objection || (stance==='反对' ? line : ''),respondTo:prior ? prior.name : ''};
  }

  async function council(world, playerName) {
    var config = profile();
    if (config.id === 'safe') return null;
    var turn = world.turn;
    var eligible = (world.chars || []).filter(function (ch) {
      return ch && ch.name && ch.name !== playerName && !ch.isPlayer && ch.alive !== false &&
        !ch.dead && !ch._envoy && !ch.isEnvoy && !ch.fromFaction &&
        !ch._imprisoned && !ch.imprisoned && !ch._exiled && ch.officialTitle &&
        typeof root._tmIsPlayerFactionCharLoose === 'function' && root._tmIsPlayerFactionCharLoose(ch);
    });
    var candidates = eligible.filter(function (ch) {
      return Number.isFinite(ch.loyalty) && ch.loyalty >= 15 && ch.loyalty <= 85;
    }).sort(function (a, b) { return a.loyalty - b.loyalty; }).slice(0, 2);
    if (!candidates.length) return null;

    var options = candidates.map(function (ch, i) {
      return (i + 1) + '召勉' + snippet(ch.name, 12) + '（' +
        snippet(ch.officialTitle, 18) + '，忠' + Math.round(ch.loyalty) + '）';
    });
    var choice = await complete('选一名最需勉励的大臣，只答编号。', options.join('；'),
      2, 4500, 2, null, false, config);
    if (!/^[12]$/.test(choice)) return null;
    var selected = candidates[Number(choice) - 1];
    if (root.GM !== world || world.turn !== turn || !selected || selected.dead || selected.alive === false || !world.chars.includes(selected) ||
        typeof root.adjustCharacterLoyalty !== 'function') return null;
    var reason = '本地推演·朝廷例行召勉';
    var result = root.adjustCharacterLoyalty(selected, 1, reason, {
      source: 'local-council', maxAbs: 1, ai: true, oncePerTurn: true
    });
    return result.ok && !result.skipped ? { name: selected.name, delta: result.delta } : null;
  }

  TM.localInference = { warm:warm, status:status, advise:advise, profile:profile, select:select, available: available, canUseCloud: canUseCloud,
    cancelAll:cancelAll, cancelDialogue:function () {cancel(true);},
    reply: reply, deliberate: deliberate, useForDialogue: useForDialogue, council: council };
})(window);
