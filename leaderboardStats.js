/* Leaderboard column preferences layered on the shared overlay statistic registry. */
(function (root) {
  'use strict';

  var overlayStats = root.PokerOverlayStats;
  if (!overlayStats && typeof module !== 'undefined' && module.exports) overlayStats = require('./overlayStats.js');
  var VERSION = 2;
  var DEFAULTS = Object.freeze({
    version: VERSION,
    syncWithOverlay: true,
    displayedStatIds: overlayStats.DEFAULT_DISPLAYED_STAT_IDS.slice()
  });

  function normalize(stored) {
    var storedVersion = stored && typeof stored === 'object' && !Array.isArray(stored) ? stored.version : null;
    var validObject = Boolean(storedVersion === 1 || storedVersion === VERSION);
    var syncValid = validObject && typeof stored.syncWithOverlay === 'boolean';
    var normalizedIds = overlayStats.normalizePreference(validObject ? {
      version: storedVersion === VERSION ? overlayStats.PREFERENCE_VERSION : 2,
      displayedStatIds: stored.displayedStatIds
    } : null);
    return {
      preference: {
        version: VERSION,
        syncWithOverlay: syncValid ? stored.syncWithOverlay : DEFAULTS.syncWithOverlay,
        displayedStatIds: normalizedIds.normalizedDisplayedStatIds.slice()
      },
      storedSyncWithOverlay: validObject ? stored.syncWithOverlay : null,
      storedDisplayedStatIds: normalizedIds.storedDisplayedStatIds,
      normalizedDisplayedStatIds: normalizedIds.normalizedDisplayedStatIds.slice(),
      defaultUsed: !validObject || !syncValid || normalizedIds.defaultUsed,
      invalidIdsRemoved: normalizedIds.invalidIdsRemoved.slice(),
      duplicateIdsRemoved: normalizedIds.duplicateIdsRemoved.slice(),
      migratedFromVersion: validObject && storedVersion !== VERSION ? storedVersion : null
    };
  }

  function effectiveDisplayedStatIds(preference, overlayDisplayedStatIds) {
    var normalized = normalize(preference).preference;
    if (!normalized.syncWithOverlay) return normalized.displayedStatIds.slice();
    return overlayStats.normalizePreference({
      version: overlayStats.PREFERENCE_VERSION,
      displayedStatIds: Array.isArray(overlayDisplayedStatIds) ? overlayDisplayedStatIds : []
    }).normalizedDisplayedStatIds;
  }

  function definitions(ids) {
    return overlayStats.definitionsFor(ids);
  }

  function tableLabel(definition) {
    return definition && (definition.tableLabel || definition.label || definition.shortLabel) || '';
  }

  function formatValue(definition, playerStats) {
    if (!definition) return '';
    var value = definition.getValue(playerStats || {});
    return definition.leaderboardFormatValue
      ? definition.leaderboardFormatValue(value, playerStats || {})
      : definition.formatValue(value);
  }

  function numericSortValue(definition, row) {
    if (row.careerPending || row.careerUnavailable || row.careerIdentityUnavailable) return null;
    var value = definition.getValue(row);
    if (value && typeof value === 'object') {
      if (!(value.denominator > 0)) return null;
      value = value.numerator / value.denominator;
    } else if (definition.id !== 'hands' && !(row.handsPlayed > 0)) {
      return null;
    }
    return typeof value === 'number' && !Number.isNaN(value) ? value : null;
  }

  function nextSort(previous, column) {
    var direction = column === 'player' ? 'ascending' : 'descending';
    if (previous && previous.column === column) {
      direction = previous.direction === 'ascending' ? 'descending' : 'ascending';
    }
    return { column: column, direction: direction };
  }

  var nameOrder = new Intl.Collator(undefined, { sensitivity: 'base' });

  function sortRows(rows, sort, displayedDefinitions, playerLabel) {
    if (!sort) return rows;
    var byName = sort.column === 'player';
    var definition = displayedDefinitions.find(function (column) { return column.id === sort.column; });
    if (!byName && !definition) return rows;
    var direction = sort.direction === 'ascending' ? 1 : -1;
    return rows.map(function (row) {
      return { row: row, label: playerLabel(row), value: byName ? null : numericSortValue(definition, row) };
    }).sort(function (a, b) {
      if (!byName && a.value !== b.value) {
        if (a.value === null) return 1;
        if (b.value === null) return -1;
        return direction * (a.value < b.value ? -1 : 1);
      }
      var byLabel = nameOrder.compare(a.label, b.label);
      if (byLabel) return byName ? direction * byLabel : byLabel;
      var aId = String(a.row.playerId ?? '');
      var bId = String(b.row.playerId ?? '');
      if (aId !== bId) return aId < bId ? -1 : 1;
      return String(a.row.player).localeCompare(String(b.row.player));
    }).map(function (entry) { return entry.row; });
  }

  var api = Object.freeze({
    VERSION: VERSION,
    DEFAULTS: DEFAULTS,
    normalize: normalize,
    effectiveDisplayedStatIds: effectiveDisplayedStatIds,
    definitions: definitions,
    tableLabel: tableLabel,
    formatValue: formatValue,
    nextSort: nextSort,
    sortRows: sortRows
  });
  root.PokerLeaderboardStats = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
