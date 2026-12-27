// Loaded before other game scripts. Only the Android app opts into this policy.
(function (root) {
  'use strict';
  var cap = root.Capacitor;
  if (!cap || typeof cap.getPlatform !== 'function' || cap.getPlatform() !== 'android') return;
  var key = 'tm.android.network.v1';
  var locked = true;
  try { locked = localStorage.getItem(key) !== 'connected'; } catch (_) {}
  var controllers = new Set();
  var generation = 0, counters = {fetch:0,xhr:0,native:0,blocked:0};

  function blocked() { return locked || root.navigator.onLine === false; }
  function abortError() {
    counters.blocked++;
    var error = new Error('离线模式已阻止联网');
    error.name = 'AbortError';
    error.code = 'TM_OFFLINE';
    error._aiRetryExhausted = true;
    return error;
  }
  function assertOnline() { if (blocked()) throw abortError(); }
  function cancelCloud() {
    generation++;
    for (var ctrl of Array.from(controllers)) ctrl.abort(abortError());
    controllers.clear();
  }
  function track(ctrl) {
    assertOnline();
    controllers.add(ctrl);
    return function () { controllers.delete(ctrl); };
  }
  function local(input) {
    try {
      var url = new URL(input && input.url || input, location.href);
      return url.origin === location.origin || url.protocol === 'data:' || url.protocol === 'blob:';
    } catch (_) { return false; }
  }
  // A strict document never relaxes its CSP. Switching back requires a fresh page.
  function seal() {
    var meta = document.createElement('meta');
    meta.httpEquiv = 'Content-Security-Policy';
    meta.content = "connect-src 'self' blob: data:; img-src 'self' blob: data:; media-src 'self' blob: data:; frame-src 'self'";
    document.head.appendChild(meta);
  }
  if (locked) seal();
  root.addEventListener('offline', cancelCloud);
  root.addEventListener('pagehide', cancelCloud);
  var fetchOriginal = root.fetch.bind(root);
  root.fetch = function (input, opts) {
    if (local(input)) return fetchOriginal(input, opts);
    if (blocked()) return Promise.reject(abortError());
    counters.fetch++;
    var epoch = generation;
    var ctrl = new AbortController();
    var signal = (opts && opts.signal) || (input && input.signal);
    function abort() { ctrl.abort(signal.reason); }
    if (signal && signal.aborted) return Promise.reject(signal.reason || abortError());
    if (signal) signal.addEventListener('abort', abort, {once:true});
    var release = track(ctrl);
    return fetchOriginal(input, Object.assign({}, opts, {signal:ctrl.signal})).then(function (response) {
      if (epoch !== generation || blocked()) throw abortError();
      return response;
    }).finally(function () {
      release();
      if (signal) signal.removeEventListener('abort', abort);
    });
  };
  var xhr = root.XMLHttpRequest && root.XMLHttpRequest.prototype;
  if (xhr) {
    var open = xhr.open, send = xhr.send, remote = new WeakSet();
    xhr.open = function (method, url) {
      if (local(url)) remote.delete(this);
      else { assertOnline(); remote.add(this); }
      return open.apply(this, arguments);
    };
    xhr.send = function () {
      if (remote.has(this)) {
        assertOnline();
        counters.xhr++;
        var handle = {abort:this.abort.bind(this)};
        controllers.add(handle);
        this.addEventListener('loadend', function () {controllers.delete(handle);}, {once:true});
      }
      return send.apply(this, arguments);
    };
  }
  // Capacitor also exposes HTTP outside the browser's fetch implementation.
  if (typeof cap.nativePromise === 'function') {
    var nativePromise = cap.nativePromise;
    cap.nativePromise = function (plugin, method, args) {
      if (blocked() && (plugin === 'CapacitorHttp' ||
          (plugin === 'CapacitorUpdater' && /^(download|getLatest|setChannel)$/.test(method)))) {
        return Promise.reject(abortError());
      }
      return nativePromise.apply(this, arguments);
    };
  }
  function setOffline(value) {
    if (typeof value !== 'boolean') throw new TypeError('Expected boolean');
    localStorage.setItem(key,value ? 'offline' : 'connected');
    if (value && !locked) {
      locked = true;
      seal();
      cancelCloud();
    }
    return value !== locked; // true if restart is required
  }
  root.TMNetwork = Object.freeze({blocked:blocked, assertOnline:assertOnline, track:track,
    counts:function () {return Object.assign({}, counters);},
    noteNative:function () {assertOnline(); counters.native++;},
    setOffline:setOffline, cancelCloud:cancelCloud, offlineOnly:function () {return locked;}});
  document.addEventListener('DOMContentLoaded', function () {
    var button = document.getElementById('tm-network-mode');
    if (!button) return;
    button.hidden = false;
    function render() {button.textContent = locked ? '纯离线' : '允许联网';}
    render();
    button.onclick = function () {
      if (!confirm(locked ? '允许联网并重新载入？更新和已配置的云端 API 可能自动发起请求并产生费用。请先保存进度。' :
        '切换为纯离线？已发出的网络请求无法撤回。将保留 API 配置。')) return;
      try {
        if (setOffline(!locked)) location.reload();
        render();
      } catch (_) { alert('网络偏好未保存，请检查本机存储。'); }
    };
  });
})(window);
