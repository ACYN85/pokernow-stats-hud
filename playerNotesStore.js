/* Mutable player notes keyed only by canonical stable player ID. */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.PokerPlayerNotesStore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  var VERSION = 1;
  var MAX_NOTE_LENGTH = 5000;
  var MAX_PLAYERS = 500;
  var MAX_LEGACY_PLAYERS = MAX_PLAYERS + 1;
  var KEY = 'pokerNowHudPlayerNotesV1';
  var REVISIONS_KEY = 'pokerNowHudPlayerNoteRevisionsV1';
  var MAX_TOMBSTONES = 1024;

  function stableId(value) {
    value = String(value === undefined || value === null ? '' : value).trim();
    return value && value.length <= 500 && !/[\u0000-\u001f\u007f]/.test(value) ? value : null;
  }
  function normalize(saved) {
    var source = saved && saved.version === VERSION && saved.notes && typeof saved.notes === 'object' && !Array.isArray(saved.notes) ? saved.notes : {};
    var notes = {};
    Object.keys(source).sort().forEach(function (id) {
      var canonicalId = stableId(id); var note = source[id];
      if (Object.keys(notes).length < MAX_LEGACY_PLAYERS && canonicalId && typeof note === 'string' && note.length)
        Object.defineProperty(notes, canonicalId, { value: note.slice(0, MAX_NOTE_LENGTH), enumerable: true, writable: true, configurable: true });
    });
    return { version: VERSION, notes: notes };
  }
  function get(state, playerId) { var id = stableId(playerId); return id && state?.notes && Object.hasOwn(state.notes, id) ? state.notes[id] : ''; }
  function set(state, playerId, note) {
    var id = stableId(playerId); if (!id) throw new TypeError('canonical stable player ID is required');
    var next = normalize(state); var text = String(note === undefined || note === null ? '' : note).slice(0, MAX_NOTE_LENGTH);
    if (text && !Object.prototype.hasOwnProperty.call(next.notes, id) && Object.keys(next.notes).length >= MAX_PLAYERS) {
      var capacityError = new RangeError('Player note limit reached (' + MAX_PLAYERS + '). Clear an existing note before adding another.');
      capacityError.code = 'PLAYER_NOTES_CAPACITY';
      throw capacityError;
    }
    if (text) next.notes = { ...next.notes, [id]: text }; else delete next.notes[id];
    return next;
  }
  function has(state, playerId) { return Boolean(get(state, playerId)); }

  function revisionOf(state, id) {
    var revision = state?.byPlayer && Object.hasOwn(state.byPlayer, id) ? state.byPlayer[id] : state?.floor;
    return Number.isSafeInteger(revision) && revision >= 0 ? revision : 0;
  }

  // The legacy notes map is global across rooms. All mutations of this key
  // share one extension-worker queue and read the latest durable revision.
  function createWriter(storage) {
    var queue = Promise.resolve();
    return function (mutation) {
      var task = queue.then(async function () {
        var id = stableId(mutation.playerId), text = mutation.text, expected = mutation.expectedRevision;
        if (!id || id !== mutation.playerId || typeof text !== 'string' || text.length > MAX_NOTE_LENGTH ||
            !Number.isSafeInteger(expected) || expected < 0) throw Error('PLAYER_NOTE_INVALID');
        var saved = await storage.get([KEY, REVISIONS_KEY]);
        var notes = normalize(saved[KEY]);
        var versions = saved[REVISIONS_KEY] || { sequence: 0, floor: 0, byPlayer: {} };
        var revision = revisionOf(versions, id), value = get(notes, id);
        // An exact retry can acknowledge the value already durably present,
        // without replaying a stale write or returning any other note.
        if (text === value) return { accepted: true, revision: revision, text: value };
        if (expected !== revision) return { accepted: false, revision: revision, text: value };
        notes = set(notes, id, text);
        var sequence = versions.sequence + 1;
        if (!Number.isSafeInteger(sequence)) throw Error('PLAYER_NOTE_REVISION_UNAVAILABLE');
        var byPlayer = { ...versions.byPlayer, [id]: sequence };
        var tombstones = Object.keys(byPlayer).filter(function (key) { return !has(notes, key); });
        var floor = versions.floor;
        if (tombstones.length > MAX_TOMBSTONES) {
          tombstones.sort(function (a, b) { return byPlayer[a] - byPlayer[b]; });
          for (var key of tombstones.slice(0, tombstones.length - MAX_TOMBSTONES)) {
            floor = Math.max(floor, byPlayer[key]);
            delete byPlayer[key];
          }
        }
        await storage.set({ [KEY]: notes, [REVISIONS_KEY]: { sequence: sequence, floor: floor, byPlayer: byPlayer } });
        return { accepted: true, revision: sequence, text: text };
      });
      queue = task.catch(function () {});
      return task;
    };
  }

  return Object.freeze({ VERSION: VERSION, KEY: KEY, REVISIONS_KEY: REVISIONS_KEY, MAX_NOTE_LENGTH: MAX_NOTE_LENGTH, MAX_PLAYERS: MAX_PLAYERS, normalize: normalize, get: get, set: set, clear: function (state, id) { return set(state, id, ''); }, has: has, stableId: stableId, revisionOf: revisionOf, createWriter: createWriter });
});
