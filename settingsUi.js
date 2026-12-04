/* Pure settings metadata and UI-preference normalization. */
(function (root) {
  'use strict';

  var VERSION = 12;
  var MIN_OPACITY_PERCENT = 50;
  // diagnostics remains a valid saved/deep-linked section, outside primary nav.
  var SECTIONS = Object.freeze(['general', 'overlay', 'hud', 'pot-odds', 'players', 'widgets', 'appearance', 'career-data', 'about', 'diagnostics']);
  var HUD_SIZES = Object.freeze(['small', 'default', 'large']);
  var OPPORTUNITY_STATS_LAYOUTS = Object.freeze(['combined', 'stacked']);
  var SEAT_HUD_STAT_SOURCES = Object.freeze(['session', 'career']);
  var SIZE_PRESETS = Object.freeze({
    small: Object.freeze({ baseWidth: 136, perStatWidth: 48, minWidth: 270, maxWidth: 420 }),
    default: Object.freeze({ baseWidth: 170, perStatWidth: 64, minWidth: 320, maxWidth: 520 }),
    large: Object.freeze({ baseWidth: 200, perStatWidth: 76, minWidth: 380, maxWidth: 640 })
  });
  var LEGACY_THEMES = Object.freeze({
    teal: Object.freeze({ id: 'teal', label: 'Teal', color: '#5eead4', panel: '#081613', control: '#153d33', muted: '#cbd5e1' }),
    blue: Object.freeze({ id: 'blue', label: 'Blue', color: '#60a5fa', panel: '#101b2c', control: '#203754', muted: '#cbd5e1' }),
    purple: Object.freeze({ id: 'purple', label: 'Purple', color: '#c084fc', panel: '#21172b', control: '#382642', muted: '#cbd5e1' }),
    amber: Object.freeze({ id: 'amber', label: 'Amber', color: '#fbbf24', panel: '#251e10', control: '#43351c', muted: '#cbd5e1' }),
    emerald: Object.freeze({ id: 'emerald', label: 'Emerald', color: '#6ee7b7', panel: '#102219', control: '#1d3b2b', muted: '#cbd5e1' }),
    coral: Object.freeze({ id: 'coral', label: 'Coral', color: '#fda48e', panel: '#291b17', control: '#482c24', muted: '#cbd5e1' }),
    pink: Object.freeze({ id: 'pink', label: 'Pink', color: '#f9a8d4', panel: '#281826', control: '#42283e', muted: '#cbd5e1' }),
    black: Object.freeze({ id: 'black', label: 'Black', color: '#d4d4d8', panel: '#151518', foreground: '#fafafa', muted: '#d4d4d8', control: '#303036' }),
    white: Object.freeze({ id: 'white', label: 'White', color: '#334155', panel: '#f8fafc', foreground: '#172033', muted: '#334155', control: '#e9eef4', onAccent: '#ffffff' }),
    slate: Object.freeze({ id: 'slate', label: 'Slate', color: '#cbd5e1', panel: '#1d222b', control: '#323c49', muted: '#cbd5e1' })
  });
  // Keep legacy IDs (including black/white accents) readable without reinterpreting
  // stored v12 values. The new literal black and white inks have distinct IDs.
  var OUTER_COLORS = Object.freeze({
    red: { label: 'Red', color: '#ef4444' },
    orange: { label: 'Orange', color: '#fb923c' },
    yellow: { label: 'Yellow', color: '#facc15' },
    green: { label: 'Green', color: '#4ade80' },
    teal: LEGACY_THEMES.teal,
    cyan: { label: 'Cyan', color: '#22d3ee' },
    blue: LEGACY_THEMES.blue,
    purple: LEGACY_THEMES.purple,
    pink: LEGACY_THEMES.pink,
    'white-ink': { label: 'White', color: '#ffffff' },
    gray: { label: 'Gray', color: '#9ca3af' },
    'black-ink': { label: 'Black', color: '#000000' }
  });
  var PANEL_COLORS = Object.freeze({
    'black-bg': { id: 'black-bg', label: 'Black', panel: '#070708', control: '#242426', foreground: '#fafafa', muted: '#d4d4d8' },
    charcoal: { id: 'charcoal', label: 'Charcoal', panel: '#28282d', control: '#3b3b42', foreground: '#fafafa', muted: '#d4d4d8' },
    navy: Object.assign({}, LEGACY_THEMES.blue, { label: 'Navy' }),
    'dark-green': Object.assign({}, LEGACY_THEMES.teal, { label: 'Dark Green' }),
    'light-gray': { id: 'light-gray', label: 'Light Gray', panel: '#e3e7ec', control: '#d3dae2', foreground: '#172033', muted: '#334155' },
    white: LEGACY_THEMES.white
  });
  var ACCENT_THEMES = Object.freeze(Object.assign({}, LEGACY_THEMES, OUTER_COLORS));

  var DEFAULTS = Object.freeze({
    version: VERSION,
    settingsOpen: false,
    selectedSettingsSection: 'general',
    hudOpacity: 0.96,
    seatHudBackgroundOpacity: 0.96,
    settingsBackgroundOpacity: 0.99,
    dashboardBackgroundOpacity: 0.96,
    accentTheme: 'teal',
    panelTheme: null,
    hudSize: 'small',
    opportunityStatsLayout: 'combined',
    seatHudStatSource: 'session',
    leaderboardStatSource: 'session',
    showPlayerProfiles: true,
    showPotOdds: true,
    potOddsDraggingLocked: false,
    potOddsOffsetX: 0,
    potOddsOffsetY: 0,
    seatOverlaysEnabled: true,
    leaderboardEnabled: false,
    developerToolsVisible: false,
    leaderboardCollapsedByDefault: false
  });

  var THEME_PRESETS = Object.freeze({
    teal: { label: 'Teal', accentTheme: 'teal', panelTheme: 'dark-green' },
    dark: { label: 'Dark', accentTheme: 'gray', panelTheme: 'charcoal' },
    blue: { label: 'Blue', accentTheme: 'blue', panelTheme: 'navy' },
    light: { label: 'Light', accentTheme: 'black-ink', panelTheme: 'white' }
  });

  function luminance(hex) {
    var linear = hex.slice(1).match(/../g).map(function (pair) {
      var value = parseInt(pair, 16) / 255;
      return value <= 0.04045 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4);
    });
    return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
  }

  function contrast(left, right) {
    var a = luminance(left), b = luminance(right);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  }

  function panelColor(id) {
    return (Object.hasOwn(PANEL_COLORS, id) && PANEL_COLORS[id]) ||
      (Object.hasOwn(LEGACY_THEMES, id) && LEGACY_THEMES[id]);
  }

  function mix(left, right, amount) {
    var channels = right.slice(1).match(/../g);
    return '#' + left.slice(1).match(/../g).map(function (pair, index) {
      var from = parseInt(pair, 16);
      return Math.round(from + (parseInt(channels[index], 16) - from) * amount).toString(16).padStart(2, '0');
    }).join('');
  }

  function themeTokens(preference) {
    var outer = Object.hasOwn(ACCENT_THEMES, preference.accentTheme) ? ACCENT_THEMES[preference.accentTheme] : LEGACY_THEMES.teal;
    var inner = panelColor(preference.panelTheme) || panelColor(preference.accentTheme) || LEGACY_THEMES.teal;
    var light = luminance(inner.panel) > 0.5;
    var foreground = inner.foreground || '#ecfdf5';
    // Include a sample of table show-through alongside the opaque accent surfaces.
    var surfaces = [inner.panel, inner.control, mix(inner.panel, light ? '#000000' : '#ffffff', .25)];
    var accent = outer.color;
    for (var step = 1; step <= 10 && surfaces.some(function (surface) { return contrast(accent, surface) < 4.5; }); step += 1) {
      accent = mix(outer.color, foreground, step / 10);
    }
    return { id: inner.id, color: accent, border: surfaces.every(function (surface) { return contrast(outer.color, surface) >= 3; }) ? outer.color : accent,
      panel: inner.panel, control: inner.control, light: light, foreground: foreground, muted: inner.muted || foreground,
      onAccent: contrast(accent, '#000000') >= 4.5 ? '#000000' : '#ffffff' };
  }

  function normalize(stored) {
    var storedVersion = stored && typeof stored === 'object' && !Array.isArray(stored) ? stored.version : null;
    var validObject = Number.isInteger(storedVersion) && storedVersion >= 1 && storedVersion <= VERSION;
    var source = validObject ? stored : {};
    var invalidFields = [];
    function booleanField(name) {
      if (typeof source[name] === 'boolean') return source[name];
      if (Object.prototype.hasOwnProperty.call(source, name)) invalidFields.push(name);
      return DEFAULTS[name];
    }
    function offsetField(name) {
      if (typeof source[name] === 'number' && Number.isFinite(source[name]) && Math.abs(source[name]) <= 100000) return Math.round(source[name]);
      if (Object.prototype.hasOwnProperty.call(source, name)) invalidFields.push(name);
      return DEFAULTS[name];
    }
    var section = SECTIONS.includes(source.selectedSettingsSection) ? source.selectedSettingsSection : DEFAULTS.selectedSettingsSection;
    if (Object.prototype.hasOwnProperty.call(source, 'selectedSettingsSection') && section !== source.selectedSettingsSection) invalidFields.push('selectedSettingsSection');
    function opacityField(name) {
      var raw = source[name];
      var effective = typeof raw === 'number' && Number.isFinite(raw)
        ? Math.round(Math.max(MIN_OPACITY_PERCENT / 100, Math.min(1, raw)) * 100) / 100
        : DEFAULTS[name];
      if (Object.prototype.hasOwnProperty.call(source, name) && effective !== raw) invalidFields.push(name);
      return effective;
    }
    var accent = Object.hasOwn(ACCENT_THEMES, source.accentTheme) ? source.accentTheme : DEFAULTS.accentTheme;
    if (Object.prototype.hasOwnProperty.call(source, 'accentTheme') && accent !== source.accentTheme) invalidFields.push('accentTheme');
    var size = HUD_SIZES.includes(source.hudSize) ? source.hudSize : DEFAULTS.hudSize;
    if (Object.prototype.hasOwnProperty.call(source, 'hudSize') && size !== source.hudSize) invalidFields.push('hudSize');
    var opportunityStatsLayout = OPPORTUNITY_STATS_LAYOUTS.includes(source.opportunityStatsLayout) ? source.opportunityStatsLayout : DEFAULTS.opportunityStatsLayout;
    if (Object.prototype.hasOwnProperty.call(source, 'opportunityStatsLayout') && opportunityStatsLayout !== source.opportunityStatsLayout) invalidFields.push('opportunityStatsLayout');
    var seatHudStatSource = SEAT_HUD_STAT_SOURCES.includes(source.seatHudStatSource) ? source.seatHudStatSource : DEFAULTS.seatHudStatSource;
    if (Object.prototype.hasOwnProperty.call(source, 'seatHudStatSource') && seatHudStatSource !== source.seatHudStatSource) invalidFields.push('seatHudStatSource');
    var leaderboardStatSource = ['session', 'career'].includes(source.leaderboardStatSource) ? source.leaderboardStatSource : DEFAULTS.leaderboardStatSource;
    if (Object.prototype.hasOwnProperty.call(source, 'leaderboardStatSource') && leaderboardStatSource !== source.leaderboardStatSource) invalidFields.push('leaderboardStatSource');
    var value = {
      version: VERSION,
      settingsOpen: booleanField('settingsOpen'),
      selectedSettingsSection: section,
      // The legacy HUD preference has always belonged to the Leaderboard.
      hudOpacity: opacityField('hudOpacity'),
      seatHudBackgroundOpacity: opacityField('seatHudBackgroundOpacity'),
      settingsBackgroundOpacity: opacityField('settingsBackgroundOpacity'),
      dashboardBackgroundOpacity: opacityField('dashboardBackgroundOpacity'),
      accentTheme: accent,
      panelTheme: panelColor(source.panelTheme) ? source.panelTheme : null,
      hudSize: size,
      opportunityStatsLayout: opportunityStatsLayout,
      seatHudStatSource: seatHudStatSource,
      leaderboardStatSource: leaderboardStatSource,
      showPlayerProfiles: booleanField('showPlayerProfiles'),
      showPotOdds: booleanField('showPotOdds'),
      potOddsDraggingLocked: booleanField('potOddsDraggingLocked'),
      potOddsOffsetX: offsetField('potOddsOffsetX'),
      potOddsOffsetY: offsetField('potOddsOffsetY'),
      seatOverlaysEnabled: booleanField('seatOverlaysEnabled'),
      leaderboardEnabled: booleanField('leaderboardEnabled'),
      developerToolsVisible: booleanField('developerToolsVisible'),
      leaderboardCollapsedByDefault: booleanField('leaderboardCollapsedByDefault')
    };
    return { value: value, defaultUsed: !validObject, migratedFromVersion: validObject && storedVersion !== VERSION ? storedVersion : null, invalidFields: invalidFields };
  }

  function equal(left, right) {
    return Object.keys(DEFAULTS).every(function (key) { return left && right && left[key] === right[key]; });
  }

  function merge(current, patch) {
    return normalize(Object.assign({}, current || DEFAULTS, patch || {}, { version: VERSION })).value;
  }

  function visibilityForMode(mode) {
    mode = ['seat-overlays-only', 'seat-overlays-leaderboard', 'leaderboard-only', 'hidden'].includes(mode) ? mode : 'seat-overlays-only';
    return {
      seatOverlaysEnabled: mode === 'seat-overlays-only' || mode === 'seat-overlays-leaderboard',
      leaderboardEnabled: mode === 'leaderboard-only' || mode === 'seat-overlays-leaderboard'
    };
  }

  function modeForVisibility(seatOverlaysEnabled, leaderboardEnabled) {
    if (seatOverlaysEnabled && leaderboardEnabled) return 'seat-overlays-leaderboard';
    if (seatOverlaysEnabled) return 'seat-overlays-only';
    if (leaderboardEnabled) return 'leaderboard-only';
    return 'hidden';
  }

  function normalizeVisibility(stored, legacyDisplayMode) {
    var source = stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {};
    var normalized = normalize(stored);
    var legacy = visibilityForMode(legacyDisplayMode);
    var seatExplicit = typeof source.seatOverlaysEnabled === 'boolean';
    var leaderboardExplicit = typeof source.leaderboardEnabled === 'boolean';
    normalized.value.seatOverlaysEnabled = seatExplicit ? source.seatOverlaysEnabled : legacy.seatOverlaysEnabled;
    normalized.value.leaderboardEnabled = leaderboardExplicit ? source.leaderboardEnabled : legacy.leaderboardEnabled;
    normalized.displayMode = modeForVisibility(normalized.value.seatOverlaysEnabled, normalized.value.leaderboardEnabled);
    normalized.explicit = { seatOverlaysEnabled: seatExplicit, leaderboardEnabled: leaderboardExplicit };
    normalized.legacyFieldsUsed = [seatExplicit ? null : 'seatOverlaysEnabled', leaderboardExplicit ? null : 'leaderboardEnabled'].filter(Boolean);
    return normalized;
  }

  function renderNative(value,section) {
    value=normalize(value).value;section=SECTIONS.includes(section)?section:'general';
    var esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    var controls='';
    if(section==='appearance'){
      ['settingsBackgroundOpacity','dashboardBackgroundOpacity','hudOpacity'].forEach(function(key){controls+='<label class="pnhud-settings-field"><span>'+({settingsBackgroundOpacity:'Settings opacity',dashboardBackgroundOpacity:'Dashboard opacity',hudOpacity:'HUD opacity'})[key]+'</span><input data-native-preference="'+key+'" type="range" min="'+MIN_OPACITY_PERCENT+'" max="100" step="1" value="'+Math.round(value[key]*100)+'"></label>';});
      controls+='<label class="pnhud-settings-field">Accent<select data-native-preference="accentTheme">'+Object.keys(ACCENT_THEMES).map(k=>'<option value="'+k+'"'+(value.accentTheme===k?' selected':'')+'>'+ACCENT_THEMES[k].label+'</option>').join('')+'</select></label>';
    }else if(['general','overlay','hud'].includes(section)){
      controls='<p>Visibility changes apply to the selected native HUD. Statistics require a current explicit HUD refresh. Pot Odds stays disabled when the current source cannot authenticate the local player or decision.</p>';
      ['seatOverlaysEnabled','leaderboardEnabled','showPlayerProfiles','showPotOdds'].forEach(k=>{controls+='<label class="pnhud-settings-check"><input data-native-preference="'+k+'" type="checkbox"'+(value[k]?' checked':'')+'> '+esc(({seatOverlaysEnabled:'Seat overlays',leaderboardEnabled:'Leaderboard',showPlayerProfiles:'Player profiles',showPotOdds:'Pot Odds'})[k])+'</label>';});
    }else if(section==='players')controls='<p>Select exact typed players and manually reviewed Persons. Equal names never link identities.</p><div data-native-players></div>';
    else if(section==='career-data')controls='<h2>Data</h2><p>Review exact portable Replace or Merge. Source authorization and unfinished recovery are excluded.</p><div data-native-data></div>';
    else if(section==='diagnostics')controls='<p>Source admission remains blocked for genuine gameplay. This interface never restores authorization from stored labels.</p>';
    else controls='<h2>PokerNow Stats HUD</h2><p>Selected native generation. Production activation remains disabled.</p>';
    var labels={general:'General',overlay:'Seat HUD',hud:'Leaderboard','pot-odds':'Pot Odds',widgets:'Widgets',appearance:'Appearance',players:'Players','career-data':'Data & Exports',diagnostics:'Advanced / Troubleshooting',about:'About'};
    return '<div class="pnhud-settings-window" role="document"><header><div><strong>PokerNow Stats HUD</strong><span>Settings</span></div><button type="button" class="pnhud-settings-close" aria-label="Close settings">×</button></header><div class="pnhud-settings-layout"><nav aria-label="Settings sections">'+SECTIONS.map(k=>'<button type="button" class="pnhud-settings-nav-button'+(k===section?' active':'')+'" data-native-section="'+k+'" aria-current="'+(k===section?'page':'false')+'">'+labels[k]+'</button>').join('')+'</nav><main tabindex="-1">'+controls+'</main></div></div>';
  }
  var api = Object.freeze({
    renderNative:renderNative,
    VERSION: VERSION,
    MIN_OPACITY_PERCENT: MIN_OPACITY_PERCENT,
    SECTIONS: SECTIONS,
    HUD_SIZES: HUD_SIZES,
    OPPORTUNITY_STATS_LAYOUTS: OPPORTUNITY_STATS_LAYOUTS,
    SEAT_HUD_STAT_SOURCES: SEAT_HUD_STAT_SOURCES,
    SIZE_PRESETS: SIZE_PRESETS,
    ACCENT_THEMES: ACCENT_THEMES,
    OUTER_COLORS: OUTER_COLORS,
    PANEL_COLORS: PANEL_COLORS,
    DEFAULTS: DEFAULTS,
    normalize: normalize,
    themeTokens: themeTokens,
    contrast: contrast,
    THEME_PRESETS: THEME_PRESETS,
    normalizeVisibility: normalizeVisibility,
    visibilityForMode: visibilityForMode,
    modeForVisibility: modeForVisibility,
    equal: equal,
    merge: merge
  });
  root.PokerHudSettings = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
