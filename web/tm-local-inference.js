(function (root) {
  'use strict';

  var TM = root.TM || (root.TM = {});
  var workerUrl = new URL('tm-local-inference-worker.js', document.currentScript.src);
  var running = false;
  var smallTalk = /^(?:你好|请安|免礼|平身|辛苦了|近日可好|身体如何|退下吧)[。！？!? ]*$/;

  function useForDialogue(message, settings) {
    return !!(root.Capacitor && root.Capacitor.getPlatform() === 'android' &&
      (root.navigator.onLine === false ||
        !String(settings && settings.ai && settings.ai.key || '').trim() ||
        smallTalk.test(message)));
  }

  function reply(request) {
    if (running || typeof root.Worker !== 'function' ||
        (root.navigator.deviceMemory && root.navigator.deviceMemory < 4)) {
      return Promise.resolve('');
    }
    var worker;
    try {
      worker = new Worker(workerUrl, { type: 'module' });
    } catch (_) {
      return Promise.resolve('');
    }
    running = true;
    return new Promise(function (resolve) {
      function finish(result) {
        clearTimeout(timer);
        worker.terminate();
        running = false;
        resolve(result);
      }
      var timer = setTimeout(function () { finish(''); }, 60000);
      worker.onmessage = function (event) { finish(event.data && event.data.reply || ''); };
      worker.onerror = worker.onmessageerror = function () { finish(''); };
      try {
        worker.postMessage(request);
      } catch (_) {
        finish('');
      }
    });
  }

  TM.localInference = { reply: reply, useForDialogue: useForDialogue };
})(window);
