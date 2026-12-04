(function () {
  'use strict';
  var mainWorldRuntimeScope = window.PokerNowRuntimeScope;
  function mainWorldFallbackGuard(locationLike) {
    try { var protocol = String(locationLike && locationLike.protocol || '').toLowerCase(); var hostname = String(locationLike && locationLike.hostname || '').toLowerCase(); var pathname = String(locationLike && locationLike.pathname || '').split(/[?#]/)[0]; return protocol === 'https:' && (hostname === 'pokernow.com' || hostname === 'www.pokernow.com') && /^\/games\/[^/]+\/?$/.test(pathname); } catch (error) { return false; }
  }
  var mainWorldGameGuard = mainWorldRuntimeScope && typeof mainWorldRuntimeScope.isPokerNowGamePage === 'function' ? mainWorldRuntimeScope.isPokerNowGamePage : mainWorldFallbackGuard;
  if (!mainWorldRuntimeScope) console.warn('[HUD PACKAGING ERROR] MAIN-world runtimeScope.js missing; WebSocket hook using its self-contained page guard');
  if (!mainWorldGameGuard(window.location)) return;
  function canonicalGameId(locationLike) {
    try { var match = String(locationLike && locationLike.pathname || '').match(/^\/games\/([^/?#]+)\/?$/i); return match ? decodeURIComponent(match[1]) : null; } catch (error) { return null; }
  }
  var installedGameId = canonicalGameId(window.location);
  console.log('[HUD BUILD] websocketHook ' + (mainWorldRuntimeScope && mainWorldRuntimeScope.buildId || 'runtime-scope-build-unknown'));
  if (window.__POKERNOW_HUD_WEBSOCKET_HOOKED__) return;
  window.__POKERNOW_HUD_WEBSOCKET_HOOKED__ = true;
  window.__PNHUD_WEBSOCKET_HOOK_INSTALLATION_COUNT__ = Number(window.__PNHUD_WEBSOCKET_HOOK_INSTALLATION_COUNT__ || 0) + 1;
  var hookInstanceId = String(mainWorldRuntimeScope && mainWorldRuntimeScope.buildId || 'unknown-build') + ':hook:' + window.__PNHUD_WEBSOCKET_HOOK_INSTALLATION_COUNT__ + ':' + Date.now();
  var NativeWebSocket = window.WebSocket;
  var nativePostMessage = window.postMessage;
  var nativePushState = history.pushState;
  var nativeReplaceState = history.replaceState;
  var relaySequence = 0;
  var relayQueue = Promise.resolve();
  var relayPendingCount = 0;
  var socketSequence = 0;
  var active = true;
  function bridge(message) { nativePostMessage.call(window, message, window.location.origin); }
  function announceHookInstalled() { bridge({ source: 'pokernow-stats-hud-main', type: 'websocket-hook-status', installed: true, framesCaptured: relaySequence, hookInstallationCount: window.__PNHUD_WEBSOCKET_HOOK_INSTALLATION_COUNT__, hookInstanceId: hookInstanceId }); }
  function handleProbe(event) {
    if (event.source !== window || event.origin !== window.location.origin) return;
    if (!event.data || event.data.source !== 'pokernow-stats-hud-content') return;
    if (event.data.type === 'websocket-hook-probe') announceHookInstalled();
  }
  window.addEventListener('message', handleProbe);
  function relay(socketRecord, direction, data) {
    if (!active || !mainWorldGameGuard(window.location)) return;
    relaySequence += 1;
    var receiptSequence = relaySequence;
    var capturedAt = Date.now();
    function send(text, dataType, binaryBytes) {
      if (!active) return null;
      var frameId = 'ws-' + receiptSequence;
      var message = { source: 'pokernow-stats-hud-main', type: 'websocket-frame', frameId: frameId, hookInstanceId: hookInstanceId, capturedAt: capturedAt, framesCaptured: receiptSequence, socketId: socketRecord.socketId, socketUrl: socketRecord.url, direction: direction, dataType: dataType, data: text, binaryBytes: binaryBytes || null };
      bridge(message);
    }
    function processReceipt() {
      if (!active) return null;
      if (typeof data === 'string') return send(data, 'string');
      if (data instanceof Blob) {
        return data.arrayBuffer().then(function (buffer) {
          var bytes = Array.from(new Uint8Array(buffer)); var text = '';
          try { text = new TextDecoder().decode(buffer); } catch (error) {}
          return send(text, 'blob', bytes);
        }).catch(function () { return null; });
      }
      if (data instanceof ArrayBuffer) { var arrayBufferBytes = Array.from(new Uint8Array(data)); try { return send(new TextDecoder().decode(data), 'arraybuffer', arrayBufferBytes); } catch (error) { return send('', 'arraybuffer-unreadable', arrayBufferBytes, data.byteLength); } }
      if (ArrayBuffer.isView(data)) { var viewBytes = Array.from(new Uint8Array(data.buffer, data.byteOffset, data.byteLength)); try { return send(new TextDecoder().decode(data), 'typed-array', viewBytes); } catch (error) { return send('', 'typed-array-unreadable', viewBytes, data.byteLength); } }
      return null;
    }
    if (relayPendingCount === 0 && !(data instanceof Blob)) {
      try { return processReceipt(); } catch (_) { return null; }
    }
    relayPendingCount += 1;
    var pending = relayQueue.then(processReceipt);
    relayQueue = pending.catch(function () {}).then(function (result) { relayPendingCount -= 1; return result; });
    return pending;
  }
  class HudWebSocket extends NativeWebSocket {
    constructor(url, protocols) {
      if (protocols === undefined) super(url); else super(url, protocols);
      socketSequence += 1;
      var socketRecord = { socketId: 'pnhud-ws-' + socketSequence, url: String(url) };
      this.addEventListener('message', function (event) { relay(socketRecord, 'incoming', event.data); });
      this.addEventListener('close', function (event) {
        if (!event.isTrusted) return;
        function publishClose() {
          if (active && mainWorldGameGuard(window.location)) {
            bridge({ source: 'pokernow-stats-hud-main', type: 'websocket-source-close', hookInstanceId: hookInstanceId, socketId: socketRecord.socketId });
          }
        }
        // A close follows any earlier frame whose Blob is still being decoded.
        if (relayPendingCount === 0) publishClose();
        else {
          relayPendingCount += 1;
          relayQueue = relayQueue.then(publishClose).finally(function () { relayPendingCount -= 1; });
        }
      });
      var nativeSend = this.send;
      this.send = function (data) { relay(socketRecord, 'outgoing', data); return nativeSend.call(this, data); };
    }
  }
  Object.defineProperties(HudWebSocket, { CONNECTING: { value: NativeWebSocket.CONNECTING }, OPEN: { value: NativeWebSocket.OPEN }, CLOSING: { value: NativeWebSocket.CLOSING }, CLOSED: { value: NativeWebSocket.CLOSED } });
  window.WebSocket = HudWebSocket;
  function cleanupHook() { if (!active) return; active = false; window.removeEventListener('message', handleProbe); window.removeEventListener('popstate', handleLocationChange); window.removeEventListener('hashchange', handleLocationChange); window.removeEventListener('pagehide', cleanupHook); if (window.WebSocket === HudWebSocket) window.WebSocket = NativeWebSocket; if (history.pushState !== nativePushState) history.pushState = nativePushState; if (history.replaceState !== nativeReplaceState) history.replaceState = nativeReplaceState; window.__POKERNOW_HUD_WEBSOCKET_HOOKED__ = false; }
  function handleLocationChange() { document.dispatchEvent(new CustomEvent('pokernow-hud-location-change')); if (!mainWorldGameGuard(window.location) || canonicalGameId(window.location) !== installedGameId) cleanupHook(); }
  history.pushState = function () { var result = nativePushState.apply(this, arguments); handleLocationChange(); return result; };
  history.replaceState = function () { var result = nativeReplaceState.apply(this, arguments); handleLocationChange(); return result; };
  window.addEventListener('popstate', handleLocationChange); window.addEventListener('hashchange', handleLocationChange); window.addEventListener('pagehide', cleanupHook, { once: true });
  console.log('[HUD] websocket hook installed'); announceHookInstalled(); setTimeout(announceHookInstalled, 0);
})();
