(function (root) {
  'use strict';

  var TM = root.TM || (root.TM = {});
  var busy = false;

  function available() {
    var cap = root.Capacitor;
    return !!(cap && cap.getPlatform() === 'android' && cap.isPluginAvailable('LocalInference'));
  }

  function canUseCloud(settings) {
    return root.navigator.onLine !== false && !!String(settings && settings.ai && settings.ai.key || '').trim();
  }

  function useForDialogue(message, settings) {
    if (!root.Capacitor || root.Capacitor.getPlatform() !== 'android') return false;
    if (!canUseCloud(settings)) return true;
    return available() && message.length <= 120 &&
      !/谋划|战略|推演|全局|正式诏书|详细分析|多方|外交条约/.test(message);
  }

  function snippet(value, limit) {
    return String(value == null ? '' : value).replace(/[<>\r\n]/g, ' ').slice(0, limit).trim();
  }

  async function complete(system, question, limit, timeout) {
    if (!available() || busy) return '';
    busy = true;
    var timer;
    var result = Promise.resolve().then(function () {
      return root.Capacitor.Plugins.LocalInference.complete({
        prompt: '<|im_start|>system\n' + system + '<|im_end|>\n<|im_start|>user\n' +
          question + '<|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n\n',
        limit: limit,
        budgetMs: Math.min(timeout, 10000)
      });
    }).then(function (response) {
      return snippet(String(response.text || '').split('<|')[0], 140);
    }).catch(function () {
      return '';
    }).finally(function () {
      busy = false;
    });
    try {
      return await Promise.race([result, new Promise(function (resolve) {
        timer = setTimeout(function () { resolve(''); }, timeout);
      })]);
    } finally {
      clearTimeout(timer);
    }
  }

  async function reply(request) {
    var history = (request.history || []).slice(-2).map(function (entry) {
      return (entry.role === 'player' ? '皇帝：' : '朝臣：') + snippet(entry.content, 36);
    }).join('；');
    var chronicle = snippet(request.chronicle, 65);
    var answer = await complete('你是朝臣' + snippet(request.name, 16) +
      '。直接回皇帝一句短话，勿寒暄。以实录为准，未知就说待查。',
      '实录：' + chronicle + '。前情：' + history + '。今问：' + snippet(request.message, 96), 40, 18000);
    return /[\u3400-\u9fff]/.test(answer) ? answer : '';
  }

  async function title(changes) {
    var titles = { variables: '国政纪事', characters: '官员纪事', factions: '朝局纪事',
      military: '军务纪事', map: '地方纪事' };
    var candidates = Object.keys(titles).filter(function (key) {
      return Array.isArray(changes[key]) && changes[key].length > 0;
    });
    if (candidates.length <= 1) return titles[candidates[0]] || '本回合纪事';
    var options = candidates.map(function (key, index) {
      return (index + 1) + ' ' + titles[key] + ' ' + changes[key].length + '项';
    }).join('；');
    var choice = await complete('你是史官，按变动条目选最值得记的分类。只输出选项数字。', options, 3, 3500);
    return /^[1-5]$/.test(choice) && titles[candidates[Number(choice) - 1]] || titles[candidates[0]];
  }

  TM.localInference = { available: available, canUseCloud: canUseCloud,
    reply: reply, useForDialogue: useForDialogue, title: title };
})(window);
