(function () {
  'use strict';
  var Settings = globalThis.PokerHudSettings;
  var DISPLAY_MODE_KEY = 'pokerNowHudDisplayMode';
  var HUD_UI_PREFERENCES_KEY = 'hudUiPreferences';
  // Presentation-only resume hint; canonical visibility remains in the original keys.
  var RESUME_KEY = 'pokerNowHudResumeDisplayMode';
  var toggle = document.getElementById('pnhud-toggle-hud');
  var status = document.getElementById('pnhud-popup-status');
  var recovery = document.getElementById('pnhud-popup-recovery');
  var tableAvailable = false;
  var feedback = document.getElementById('pnhud-popup-feedback');
  var build = globalThis.PokerNowRuntimeScope;
  var PNHUD_BUILD_ID = globalThis.PokerNowRuntimeScope && globalThis.PokerNowRuntimeScope.buildId || 'unavailable';
  document.getElementById('pnhud-popup-build-id').textContent = 'Build ' + PNHUD_BUILD_ID;
  document.getElementById('pnhud-compatibility-scope').hidden = !(build && build.compatibilityOnly);
  function count(value) { return Number.isSafeInteger(value) && value >= 0 ? String(value) : 'Not loaded'; }
  function refreshStatus() {
    // Popup lifetime owns this bounded refresh; closing it destroys the timer.
    setTimeout(refreshStatus, 10000);
    tableAvailable = false;
    status.textContent = 'Table connection not verified';
    document.getElementById('pnhud-popup-tracking').textContent = 'Waiting for table data';
    document.getElementById('pnhud-session-hands').textContent = 'Not loaded';
    document.getElementById('pnhud-tracked-players').textContent = 'Not loaded';
    chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
      var tab = tabs && tabs[0];
      if (chrome.runtime.lastError || !tab) { recovery.hidden = false; return; }
      chrome.tabs.sendMessage(tab.id, { type: 'PNHUD_POPUP_STATUS' }, function (reply) {
        if (chrome.runtime.lastError || !reply || reply.ok !== true || !Number.isFinite(reply.sampledAt) ||
            Date.now() < reply.sampledAt || Date.now() - reply.sampledAt > 5000 || reply.buildId !== PNHUD_BUILD_ID) {
          recovery.hidden = false; return;
        }
        tableAvailable = true;
        status.textContent = reply.connection === 'receiving' ? 'Receiving table data' : reply.connection === 'disconnected' ? 'Table disconnected' : 'Table connection not verified';
        document.getElementById('pnhud-popup-tracking').textContent = reply.tracking === 'observing' ? 'Observing current hand' : reply.tracking === 'paused' ? 'Table paused' : 'Waiting for table data';
        document.getElementById('pnhud-session-hands').textContent = count(reply.sessionHands);
        document.getElementById('pnhud-tracked-players').textContent = count(reply.trackedPlayers);
        recovery.hidden = reply.settingsAvailable === true;
      });
    });
  }
  function visibleMode(saved) {
    var fallback = Settings.visibilityForMode(saved[DISPLAY_MODE_KEY] || 'seat-overlays-only');
    var p = saved[HUD_UI_PREFERENCES_KEY] || {};
    return Settings.modeForVisibility(typeof p.seatOverlaysEnabled === 'boolean' ? p.seatOverlaysEnabled : fallback.seatOverlaysEnabled,
      typeof p.leaderboardEnabled === 'boolean' ? p.leaderboardEnabled : fallback.leaderboardEnabled);
  }
  function render() {
    chrome.storage.local.get([DISPLAY_MODE_KEY, HUD_UI_PREFERENCES_KEY], function (saved) {
      var theme = Settings.themeTokens(Settings.normalize(saved[HUD_UI_PREFERENCES_KEY]).value);
      var tokens = { panel: theme.panel, foreground: theme.foreground, control: theme.control, accent: theme.color,
        muted: theme.muted, 'on-accent': theme.onAccent };
      if (document.documentElement) Object.keys(tokens).forEach(function (name) {
        document.documentElement.style.setProperty('--pnhud-' + name, tokens[name]);
      });
      var on = visibleMode(saved) !== 'hidden';
      document.getElementById('pnhud-popup-visibility').textContent = on ? 'HUD shown' : 'HUD hidden';
      if (!tableAvailable) recovery.hidden = false;
      toggle.textContent = on ? 'Turn HUD off' : 'Turn HUD on';
      toggle.setAttribute('aria-pressed', String(on)); toggle.disabled = false;
    });
  }
  toggle.addEventListener('click', function () {
    toggle.disabled = true;
    chrome.storage.local.get([DISPLAY_MODE_KEY, HUD_UI_PREFERENCES_KEY, RESUME_KEY], function (saved) {
      var mode = visibleMode(saved), on = mode !== 'hidden', resume = saved[RESUME_KEY];
      var next = on ? 'hidden' : ['seat-overlays-only', 'seat-overlays-leaderboard', 'leaderboard-only'].includes(resume) ? resume : 'seat-overlays-only';
      var update = {};
      update[DISPLAY_MODE_KEY] = next;
      update[HUD_UI_PREFERENCES_KEY] = Object.assign({}, saved[HUD_UI_PREFERENCES_KEY] || {}, Settings.visibilityForMode(next), { version: Settings.VERSION });
      if (on) update[RESUME_KEY] = mode;
      chrome.storage.local.set(update, function () {
        feedback.textContent = chrome.runtime.lastError ? 'HUD preference could not be saved.' : on ? 'HUD hidden.' : 'HUD restored.';
        render();
      });
    });
  });
  document.getElementById('pnhud-open-settings').addEventListener('click', function () {
    chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
      var tab = tabs && tabs[0];
      if (chrome.runtime.lastError || !tab) { feedback.textContent = 'Open a PokerNow table, then choose Open Settings.'; return; }
      chrome.tabs.sendMessage(tab.id, { type: 'PNHUD_OPEN_SETTINGS' }, function (response) {
        feedback.textContent = chrome.runtime.lastError || !response || !response.ok ? 'Open a PokerNow table, then choose Open Settings. Reload an already-open table after updating.' : 'Settings opened on your PokerNow table.';
      });
    });
  });
  chrome.storage.onChanged.addListener(function (changes, area) {
    if (area === 'local' && (changes[DISPLAY_MODE_KEY] || changes[HUD_UI_PREFERENCES_KEY])) render();
  });
  render();
  refreshStatus();
})();
