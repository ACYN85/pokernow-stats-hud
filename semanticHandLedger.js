/* Pure, bounded production shadow ledger for finalized live-hand semantics. */
(function (root) {
  'use strict';
  if (typeof window !== 'undefined' && !isSupportedRuntimePage(root.PokerNowRuntimeScope, window.location)) return;

  var SCHEMA_VERSION = 1;
  var CLEANUP_SENTINEL = '<D>';
  var DEFAULT_MAX_RECORDS = 50;
  var DEFAULT_MAX_OBSERVATIONS = 240;
  var DEFAULT_MAX_ATTEMPTS = 100;
  var STATE_FIELDS = [
    'hI', 'gN', 'gT', 'oTC', 'pot', 'tB', 'cHB', 'mR', 'cPI', 'pITT', 'cRPI',
    'sBPI', 'bBPI', 'dealerID', 'deadButton', 'smallBlind', 'bigBlind', 'iHPI', 'pGS', 'pC',
    'players', 'seats', 'gameResult', 'availableActions', 'legalActions',
    'allowedActions', 'actionsAvailable', 'canRaise', 'raiseAllowed', 'reopensAction'
  ];
  var LEGAL_ACTION_FIELDS = [
    'availableActions', 'legalActions', 'allowedActions', 'actionsAvailable',
    'canRaise', 'raiseAllowed', 'reopensAction'
  ];
  var AMBIGUITY_CODES = Object.freeze({
    ALL_IN_REOPENING_UNSUPPORTED: 'ALL_IN_REOPENING_UNSUPPORTED',
    PARTIAL_HISTORY_AFTER_RECOVERY: 'PARTIAL_HISTORY_AFTER_RECOVERY',
    SETTLEMENT_UNRESOLVED: 'SETTLEMENT_UNRESOLVED',
    SHOWDOWN_INFERRED_FROM_COMPLETE_RIVER: 'SHOWDOWN_INFERRED_FROM_COMPLETE_RIVER',
    SHOWDOWN_INFERRED_FROM_TERMINAL_LIVE_PLAYERS: 'SHOWDOWN_INFERRED_FROM_TERMINAL_LIVE_PLAYERS',
    SHOWDOWN_INFERRED_FROM_REVEAL: 'SHOWDOWN_INFERRED_FROM_REVEAL',
    SIDE_POT_UNSUPPORTED: 'SIDE_POT_UNSUPPORTED',
    SPARSE_TERMINAL_STACK_RETAINED: 'SPARSE_TERMINAL_STACK_RETAINED',
    REFUND_IMPLICIT: 'REFUND_IMPLICIT',
    OBSERVATION_LIMIT_REACHED: 'OBSERVATION_LIMIT_REACHED'
  });

  function isSupportedRuntimePage(scope, loc) {
    if (scope && typeof scope.isPokerNowGamePage === 'function') return scope.isPokerNowGamePage(loc);
    var host = String(loc && loc.hostname || '').toLowerCase();
    return String(loc && loc.protocol || '').toLowerCase() === 'https:' &&
      (host === 'pokernow.com' || host === 'www.pokernow.com') &&
      /^\/games\/[^/]+\/?$/.test(String(loc && loc.pathname || ''));
  }

  function clone(value) {
    return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  }

  function isObject(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
  }

  function numeric(value) {
    return typeof value === 'number' && Number.isFinite(value);
  }

  function boundedInteger(value, fallback, minimum, maximum) {
    var number = Number(value);
    return Number.isFinite(number) ? Math.max(minimum, Math.min(maximum, Math.floor(number))) : fallback;
  }

  function selectState(state) {
    if (!isObject(state)) return null;
    var selected = {};
    STATE_FIELDS.forEach(function (field) {
      if (Object.prototype.hasOwnProperty.call(state, field)) selected[field] = clone(state[field]);
    });
    return selected;
  }

  function phaseToStreet(gameType) {
    var phase = Array.isArray(gameType) ? Number(gameType[1]) : NaN;
    return phase === 0 ? 'preflop' : phase === 1 ? 'flop' : phase === 2 ? 'turn' : phase === 3 ? 'river' : phase === 5 ? 'terminal' : null;
  }

  function currentActor(state) {
    if (!state) return null;
    if (state.pITT && state.pITT !== CLEANUP_SENTINEL) return state.pITT;
    return state.cPI && state.cPI !== CLEANUP_SENTINEL ? state.cPI : null;
  }

  // Work in exact hundredths only inside the proof. Keep source units in every
  // event and checkpoint. Do not round an unsupported wire amount to fit.
  function chipUnits(value) {
    if (!numeric(value) || value < 0) return null;
    if (Number.isSafeInteger(value)) return BigInt(value) * 100n;
    var scaled = Math.round(value * 100);
    return Number.isSafeInteger(scaled) && scaled / 100 === value ? BigInt(scaled) : null;
  }

  // The client uses this amount for the table's 7-2 option. A separate
  // banner and result map describe the side award.
  function bountyAmount(value) {
    if (value == null || value === false || value === '' || value === CLEANUP_SENTINEL || value === '0') return 0;
    return Number.isSafeInteger(value) && value >= 0 ? value : null;
  }

  function bountyResultClear(state) {
    var banner = state.showingSevenDeuceBounty, result = state.sevenDeuceResult;
    return (banner == null || banner === false || banner === 0 || banner === CLEANUP_SENTINEL) &&
      (result == null || result === CLEANUP_SENTINEL ||
        isObject(result) && Object.values(result).every(value => value === CLEANUP_SENTINEL));
  }

  function hasExtraBoard(boards) {
    return isObject(boards) && Object.keys(boards).some(key => key !== '1' && boards[key] !== CLEANUP_SENTINEL);
  }

  function changedAfterPayout(previous, current, roster) {
    if (phaseToStreet(previous?.gT) !== 'terminal' || !isObject(previous.gameResult) ||
        !Object.values(previous.gameResult).some(r => numeric(r?.gained) && r.gained > 0)) return false;
    return phaseToStreet(current.gT) !== 'terminal' || previous.pot !== current.pot ||
      Object.values(current.tB || {}).some(v => v !== 0 && v !== CLEANUP_SENTINEL) ||
      roster.some(id => previous.players?.[id]?.stack !== current.players?.[id]?.stack ||
        previous.gameResult[id]?.gained !== current.gameResult?.[id]?.gained);
  }

  function settledPokerPlayUnchanged(previous, current) {
    return phaseToStreet(previous?.gT) === 'terminal' && phaseToStreet(current.gT) === 'terminal' &&
      previous.pot === 0 && current.pot === 0 &&
      [previous.tB,current.tB].every(wagers => isObject(wagers) &&
        Object.values(wagers).every(value => value === 0 || value === CLEANUP_SENTINEL)) &&
      ['gameResult','iHPI','pGS','oTC','pITT','cPI'].every(field =>
        JSON.stringify(previous[field]) === JSON.stringify(current[field])) &&
      JSON.stringify(revealedParticipants(previous).sort()) === JSON.stringify(revealedParticipants(current).sort());
  }

  // The display result identifies the recipient. The ordered stack changes
  // must independently account for the complete side transfer.
  function bountyPayoutFailure(hand, previous, current, patch) {
    if (!settledPokerPlayUnchanged(previous,current)) return 'bounty-poker-terminal-changed';
    var proof = hand.postedOpening;
    var rows = current.sevenDeuceResult;
    if (hand.bountyPayout) {
      if (!bountyResultClear(current) && (bountyResultClear(previous) || !isObject(rows) ||
          JSON.stringify(rows) !== JSON.stringify(previous.sevenDeuceResult))) return 'bounty-redisplay-changed';
      var stacksStable = Object.keys(previous.players || {}).length === Object.keys(current.players || {}).length &&
        Object.keys(previous.players || {}).every(id => Object.hasOwn(current.players || {},id) &&
          previous.players[id]?.stack === current.players[id]?.stack);
      return stacksStable ? null : 'bounty-post-transfer-stack-change';
    }
    if (!bountyResultClear(previous) || patch.showingSevenDeuceBounty !== true ||
        !isObject(patch.sevenDeuceResult) || !isObject(rows)) return 'bounty-transfer-marker-unproved';
    var results = Object.entries(rows).filter(([,row]) => row !== CLEANUP_SENTINEL);
    var winners = results.filter(([,row]) => numeric(row?.gained) && row.gained > 0);
    if (winners.length !== 1) return 'bounty-recipient-unproved';
    var [winner, result] = winners[0];
    var bounty = chipUnits(proof.bounty), credit = chipUnits(result.gained);
    if (!proof.clockwise.includes(winner) || !(previous.gameResult?.[winner]?.gained > 0) ||
        credit === null || credit !== bounty * BigInt(proof.clockwise.length - 1)) return 'bounty-credit-unreconciled';
    var allPlayers = new Set([...Object.keys(previous.players || {}), ...Object.keys(current.players || {})]);
    for (var id of allPlayers) {
      var before = previous.players?.[id], after = current.players?.[id];
      if (!proof.clockwise.includes(id)) {
        if (before?.stack !== after?.stack) return 'bounty-outsider-stack-change';
        continue;
      }
      var prior = chipUnits(before?.stack), final = chipUnits(after?.stack);
      if (prior === null || final === null || patch.players?.[id]?.stack !== after.stack ||
          final - prior !== (id === winner ? credit : -bounty)) return 'bounty-stack-transfer-unreconciled';
    }
    if (results.some(([id,row]) => !proof.clockwise.includes(id) ||
        id !== winner && (!numeric(row?.gained) || row.gained !== 0 && chipUnits(-row.gained) !== bounty))) return 'bounty-result-unreconciled';
    var last = hand.observations.at(-1);
    if (!last || !terminalReadinessForHand(hand).ready) return 'bounty-prior-settlement-unproved';
    hand.bountyPayout = { ordinarySequence: last.sequence };
    return null;
  }

  function ordinaryObservations(hand) {
    var observations = hand?.observations || [];
    if (!hand?.bountyPayout) return observations;
    var ordinary = observations.findIndex(row => row.sequence === hand.bountyPayout.ordinarySequence);
    return ordinary < 0 ? [] : observations.slice(0, ordinary + 1);
  }

  // A sparse pC record can contain only display-field removals. Even face-down
  // card slots are a fresh deal signal when the packet actually supplies them.
  function suppliedCardEvidence(cards) {
    if (cards == null || cards === CLEANUP_SENTINEL) return false;
    if (!isObject(cards)) return true;
    return Object.entries(cards).some(([key,value]) => {
      if (key === 'cards') return value != null && value !== CLEANUP_SENTINEL &&
        !(Array.isArray(value) && value.length === 0);
      return !['name1','name2','name1RH','name2RH','prob1'].includes(key) ||
        (value != null && value !== CLEANUP_SENTINEL);
    });
  }

  function outsiderActivity(state, patch, id) {
    var wager = state.tB?.[id];
    return state.cPI === id || state.pITT === id || (Array.isArray(state.cRPI) && state.cRPI.includes(id)) ||
      (wager != null && wager !== 0 && wager !== CLEANUP_SENTINEL) ||
      suppliedCardEvidence(patch.pC?.[id]);
  }

  function inactiveOutsiderFailure(before, patch, current, id) {
    var player = current.players?.[id], oldStack = before.players?.[id]?.stack;
    var newAction = ['fold','allIn'].includes(patch.pGS?.[id]) ||
      (patch.pGS?.[id] === 'inGame' && before.pGS?.[id] !== 'inGame');
    if (outsiderActivity(current,patch,id)) return suppliedCardEvidence(patch.pC?.[id]) ? 'outsider-supplied-cards' : 'outsider-hand-evidence';
    if (newAction) return 'outsider-new-action';
    // A positively deleted, unseated directory entry cannot supply a stack.
    if (player === CLEANUP_SENTINEL && Array.isArray(current.seats) &&
        current.seats.every(pair => Array.isArray(pair) && pair[1] !== id)) return null;
    if (!player || chipUnits(oldStack) === null || chipUnits(player.stack) === null) return 'outsider-stack-unproven';
    if (player.stack !== oldStack) return 'outsider-stack-changed';
    var inactive = player.status === 'standingUp' || player.status === 'waitingNextGameToEnter' ||
      (player.sUNH === true && current.dAC === false);
    return inactive ? null : 'outsider-inactivity-unproven';
  }

  function verifiedPostedOpening(before, patch, current, failures) {
    if (!before || !patch || !current) { if (failures) failures.push('predecessor'); return null; }
    var valid = true;
    function check(code, passed) {
      if (!passed) { valid = false; if (failures && !failures.includes(code)) failures.push(code); }
    }
    // The legacy merge retains an explicit deletion as a marker, even when
    // subsequent patches omit the field. Like null or absence, that marker
    // supplies no amount. The pool and stacks must still prove a zero ante.
    var ante = chipUnits(current.ante === CLEANUP_SENTINEL ? 0 : current.ante ?? 0);
    var pool = chipUnits(current.pot);
    var roster = Array.isArray(patch.iHPI) ? patch.iHPI : [];
    var small = current.sBPI, big = current.bBPI;
    check('ante-units', ante !== null);
    check('supplied-pool', ante === 0n || (chipUnits(patch.pot) !== null && patch.pot > 0));
    check('predecessor-clock', Number.isSafeInteger(before.now) && patch.pre === before.now);
    check('advancing-clock', Number.isSafeInteger(patch.now) && patch.now > patch.pre);
    check('explicit-preflop', Array.isArray(patch.gT) && patch.gT[0] === 1 && patch.gT[1] === 0);
    check('distinct-hand', patch.hI && patch.hI !== before.hI && patch.hI === current.hI);
    var waiting = before.gT?.[0] === 0 && before.gT[1] === 0 && Array.isArray(before.iHPI) && !before.iHPI.length;
    var settled = before.gT?.[0] === 1 && before.gT[1] === 5 && isObject(before.gameResult) &&
      Object.values(before.gameResult).some(result => result && numeric(result.gained) && result.gained > 0);
    check('predecessor-phase', waiting || settled);
    check('consecutive-deal', Number.isSafeInteger(patch.gN) && (waiting && before.gN === undefined && patch.gN === 1 ||
      Number.isSafeInteger(before.gN) && patch.gN === before.gN + 1));
    check('prior-pot-clear', before.pot === 0);
    check('prior-wagers-clear', isObject(before.tB) && Object.values(before.tB).every(v => v === CLEANUP_SENTINEL || v === 0));
    check('explicit-roster', Array.isArray(patch.iHPI) && roster.length >= 2);
    check('pool-funding', ante !== null && pool !== null && pool === BigInt(roster.length) * ante);
    check('holdem', current.gM === 'th');
    check('single-board', current.isDoublingBoard !== true);
    check('no-bomb-pot', current.executingBombPot !== true);
    check('ordinary-small-blind', current.dSB !== true);
    check('no-straddle', !current.lSPI || current.lSPI === CLEANUP_SENTINEL);
    var bounty = bountyAmount(current.sevenDeuceBounty);
    check('bounty-config', bounty !== null && (bounty === 0 || bounty === bountyAmount(before.sevenDeuceBounty)));
    check('bounty-result-clear', bountyResultClear(current));
    check('result-clear', !nonEmptyGameResult(current.gameResult));
    check('blind-amounts', chipUnits(current.smallBlind) !== null && chipUnits(current.bigBlind) !== null &&
      current.smallBlind > 0 && current.smallBlind < current.bigBlind);
    check('supplied-small-post', isObject(patch.tB) && patch.tB[small] === current.smallBlind);
    check('supplied-big-post', isObject(patch.tB) && patch.tB[big] === current.bigBlind);
    check('opening-price', current.cHB === current.bigBlind);
    check('opening-min-raise', current.mR === 2 * current.bigBlind);
    check('no-round-actions', Array.isArray(current.cRPI) && !current.cRPI.length);
    check('board-clear', isObject(current.oTC) && Array.isArray(current.oTC['1']) && !current.oTC['1'].length);
    check('no-extra-board', isObject(current.oTC) && !hasExtraBoard(current.oTC));
    check('only-live-blinds', isObject(current.tB) && Object.entries(current.tB).every(([id,v]) =>
      id === small || id === big || v === CLEANUP_SENTINEL || v === 0));
    var inactiveOutsiders = [];
    check('outsider-status', isObject(current.pGS));
    for (var outside of new Set([...Object.keys(current.pGS || {}), ...Object.keys(current.pC || {})])) {
      if (roster.includes(outside)) continue;
      var handStatus = ['inGame','allIn','fold'].includes(current.pGS?.[outside]);
      if (!handStatus && !suppliedCardEvidence(current.pC?.[outside]) && !suppliedCardEvidence(patch.pC?.[outside])) continue;
      var failure = inactiveOutsiderFailure(before, patch, current, outside);
      if (failure) { check('outsider-status', false); check(failure, false); }
      else inactiveOutsiders.push(outside);
    }
    var position = root.PokerPositionResolver.clockwiseDealtOrder({ dealtPlayerIds: roster, seats: current.seats,
      buttonPlayerId: current.dealerID, smallBlindPlayerId: small, bigBlindPlayerId: big, deadButton: current.deadButton });
    if (position.status !== 'supported') check(position.reason, false);
    var clockwise = position.evidence.clockwiseDealtPlayerIds;
    if (clockwise) {
      var firstActor = clockwise[(clockwise.indexOf(big) + 1) % clockwise.length];
      // Either explicit actor field can establish the first turn. Retained,
      // conflicting actors cannot corroborate it.
      check('actor-supplied', patch.cPI === firstActor || patch.pITT === firstActor);
      check('actor-agreement', [current.cPI,current.pITT].every(id =>
        id === undefined || id === null || id === CLEANUP_SENTINEL || id === firstActor) && currentActor(current) === firstActor);
    }
    for (var id of roster) {
      var prior = chipUnits(before.players?.[id]?.stack), stack = chipUnits(current.players?.[id]?.stack);
      check('dealt-status', current.pGS?.[id] === 'inGame');
      check('prior-stack', prior !== null);
      check('opening-stack', stack !== null);
      check('full-stack', stack !== null && current.players[id].stack > current.bigBlind);
      if (prior !== null && stack !== null && ante !== null) check('per-seat-debit', prior - stack === ante);
    }
    return valid ? { verified: true, handId: patch.hI, gameNumber: patch.gN, collected: current.pot,
      clockwise: clockwise, clock: patch.now, bounty: bounty, inactiveOutsiders: inactiveOutsiders } : null;
  }

  // Each price increase returns the decision to the remaining live players.
  // Checking only the actors who appeared loses a cold caller if their entire
  // first turn is missing and their later call brings them to the same price.
  function bettingRoundFailure(opening, first, observations, actions) {
    var seats = opening.clockwise;
    var live = new Set(seats), canAct = new Set(seats);
    function after(id) {
      var at = seats.indexOf(id) + 1;
      return seats.slice(at).concat(seats.slice(0, at)).filter(player => canAct.has(player));
    }
    var rounds = ['preflop','flop','turn','river'];
    var played = new Set(observations.map(o => phaseToStreet(o.currentState.gT)));
    for (var street of rounds) {
      if (!played.has(street)) {
        if (live.size > 1 && canAct.size > 1 && played.has('terminal')) return 'street-missing';
        continue;
      }
      var pending = after(street === 'preflop' ? first.bBPI : first.dealerID);
      if (canAct.size <= 1) pending = [];
      var price = street === 'preflop' ? first.bigBlind : 0;
      var paid = street === 'preflop' ? new Map([[first.bBPI,first.bigBlind],[first.sBPI,first.smallBlind]]) : new Map();
      for (var action of actions.filter(a => a.street === street && a.type !== 'post_blind')) {
        if (live.size < 2) return 'action-after-foldout';
        if (pending.shift() !== action.playerId) return 'unexpected-actor';
        if (action.type === 'check' && (paid.get(action.playerId) || 0) !== price) return 'unmatched-check';
        if (action.type === 'partial_call' && !action.isAllIn) return 'unproved-partial-call';
        if (numeric(action.amountTo)) paid.set(action.playerId,action.amountTo);
        if (action.type === 'fold') live.delete(action.playerId);
        if (action.type === 'fold' || action.isAllIn) canAct.delete(action.playerId);
        if (action.type === 'bet' || action.type === 'raise') {
          price = action.amountTo;
          pending = after(action.playerId).filter(player => player !== action.playerId);
        }
      }
      var lonePlayerMatched = canAct.size === 1 && pending.length === 1 && (paid.get(pending[0]) || 0) >= price;
      if (live.size > 1 && pending.length && !lonePlayerMatched) return 'outstanding-turn';
    }
    return null;
  }

  // Reconcile the actual gross awards with each player's opening stack.
  // An unmatched top wager can return only to its owner on that street.
  function postedSettlementFailure(first, terminal, actions) {
    if (!terminal || phaseToStreet(terminal.gT) !== 'terminal') return 'terminal-phase';
    if (terminal.pot !== 0) return 'terminal-pot';
    if (!isObject(terminal.gameResult)) return 'terminal-result';
    if (!isObject(terminal.players)) return 'terminal-players';
    var roster = first.iHPI, spent = new Map(), refundable = new Map(), streets = new Map(), folded = new Set();
    for (var action of actions) {
      if (!roster.includes(action.playerId)) return 'non-roster-action';
      if (action.type === 'fold') folded.add(action.playerId);
      if (!numeric(action.amountBy)) continue;
      var commitment = chipUnits(action.amountTo), previous = chipUnits(action.previousCommitment);
      if (commitment === null || previous === null || commitment < previous) return 'commitment-units';
      spent.set(action.playerId, (spent.get(action.playerId) || 0n) + commitment - previous);
      if (!streets.has(action.street)) streets.set(action.street, new Map());
      streets.get(action.street).set(action.playerId, commitment);
    }
    for (var commitments of streets.values()) {
      var ordered = Array.from(commitments).sort((a,b) => a[1] < b[1] ? 1 : a[1] > b[1] ? -1 : 0);
      var [player, high] = ordered[0], unmatched = high - (ordered[1] ? ordered[1][1] : 0n);
      if (unmatched > 0n) refundable.set(player, (refundable.get(player) || 0n) + unmatched);
    }
    var awards = new Map();
    for (var [id, result] of Object.entries(terminal.gameResult)) {
      if (result === CLEANUP_SENTINEL) continue;
      var award = chipUnits(result?.gained);
      if (!roster.includes(id)) return 'non-roster-award';
      if (award === null) return 'award-units';
      if (award > 0n && folded.has(id)) return 'folded-winner';
      awards.set(id, award);
    }
    var netChange = 0n;
    for (var id of roster) {
      var ending = chipUnits(terminal.players[id]?.stack), starting = chipUnits(first.players[id]?.stack);
      if (ending === null || starting === null) return 'balance-units';
      var change = ending - starting;
      var returned = change + (spent.get(id) || 0n) - (awards.get(id) || 0n);
      var overage = refundable.get(id) || 0n;
      if (returned !== 0n && returned !== overage) return 'unexplained-return';
      if (roster.length - folded.size > 1 && returned !== overage) return 'contested-refund';
      netChange += change;
    }
    if (netChange !== chipUnits(first.pot)) return 'net-funding';
    return Array.from(awards.values()).some(amount => amount > 0n) ? null : 'no-positive-award';
  }

  function pushBounded(array, value, limit) {
    array.push(value);
    while (array.length > limit) array.shift();
  }

  function recordAttempt(state, attempt) {
    pushBounded(state.finalizationAttempts, Object.assign({ timestamp: Date.now(), previouslyFinalized: false }, clone(attempt || {})), state.maxAttempts);
  }

  function createState(options) {
    options = options || {};
    var maxRecords = boundedInteger(options.maxRecords, DEFAULT_MAX_RECORDS, 1, 200);
    var records = clone(options.finalizedRecords || []).slice(-maxRecords);
    var ids = (options.finalizedHandIds || []).map(String);
    records.forEach(function (record) {
      if (record && record.handIdentity && record.handIdentity.handId) ids.push(String(record.handIdentity.handId));
    });
    return {
      schemaVersion: SCHEMA_VERSION,
      maxRecords: maxRecords,
      maxObservationsPerHand: boundedInteger(options.maxObservationsPerHand, DEFAULT_MAX_OBSERVATIONS, 20, 500),
      maxAttempts: boundedInteger(options.maxAttempts, DEFAULT_MAX_ATTEMPTS, 10, 300),
      activeHands: {},
      finalizedRecords: records,
      finalizedHandIds: new Set(ids),
      finalizationAttempts: [],
      ignoredFinalizedObservationIds: new Set(),
      observationSequence: 0
    };
  }

  function ensureHand(state, handId, timestamp) {
    handId = String(handId);
    if (!state.activeHands[handId]) {
      state.activeHands[handId] = {
        handId: handId,
        authoritativeHandId: null,
        gameNumber: null,
        previousHandId: null,
        nextHandId: null,
        createdAt: Number(timestamp || Date.now()),
        updatedAt: Number(timestamp || Date.now()),
        historyComplete: true,
        recovered: false,
        observationLimitReached: false,
        observations: [],
        fallbackEvents: [],
        fallbackParticipants: []
      };
    }
    return state.activeHands[handId];
  }

  function syncFinalizedHandIds(state, handIds) {
    (handIds || []).forEach(function (handId) {
      if (handId !== null && handId !== undefined) state.finalizedHandIds.add(String(handId));
    });
    return state.finalizedHandIds.size;
  }

  function seedRecoveredHand(state, recoveredHand) {
    if (!recoveredHand || !recoveredHand.handId) return { seeded: false, reason: 'recovered hand has no identity' };
    var handId = String(recoveredHand.handId);
    if (state.finalizedHandIds.has(handId)) {
      recordAttempt(state, { type: 'recovery-seed', handId: handId, accepted: false, duplicate: true, previouslyFinalized: true, reason: 'recovered hand identity was already finalized' });
      return { seeded: false, duplicate: true, reason: 'hand identity was already finalized' };
    }
    var hand = ensureHand(state, handId, recoveredHand.updatedAt || recoveredHand.createdAt);
    hand.historyComplete = false;
    hand.recovered = true;
    hand.fallbackEvents = clone(recoveredHand.events || []);
    hand.fallbackParticipants = Object.keys(recoveredHand.participants || {}).map(function (name) { return clone(recoveredHand.participants[name]); });
    hand.updatedAt = Number(recoveredHand.updatedAt || Date.now());
    return { seeded: true, handId: handId };
  }

  function activeHandSnapshot(state, handId) {
    handId = handId === null || handId === undefined ? null : String(handId);
    var hand = handId && state.activeHands[handId];
    if (!hand) return null;
    return {
      schemaVersion: SCHEMA_VERSION,
      kind: 'semantic-active-hand-shadow',
      hand: clone(hand)
    };
  }

  function restoreActiveHandSnapshot(state, snapshot) {
    if (!snapshot || snapshot.schemaVersion !== SCHEMA_VERSION || snapshot.kind !== 'semantic-active-hand-shadow' || !isObject(snapshot.hand) || !snapshot.hand.handId) {
      recordAttempt(state, { type: 'snapshot-restore', accepted: false, duplicate: false, reason: 'semantic active-hand snapshot is malformed or unsupported' });
      return { restored: false, reason: 'semantic active-hand snapshot is malformed or unsupported' };
    }
    var hand = clone(snapshot.hand);
    var handId = String(hand.handId);
    if (state.finalizedHandIds.has(handId)) {
      recordAttempt(state, { type: 'snapshot-restore', handId: handId, accepted: false, duplicate: true, previouslyFinalized: true, reason: 'semantic active-hand snapshot was already finalized' });
      return { restored: false, duplicate: true, previouslyFinalized: true, handId: handId };
    }
    hand.observations = Array.isArray(hand.observations) ? hand.observations : [];
    hand.fallbackEvents = Array.isArray(hand.fallbackEvents) ? hand.fallbackEvents : [];
    hand.fallbackParticipants = Array.isArray(hand.fallbackParticipants) ? hand.fallbackParticipants : [];
    hand.historyComplete = hand.historyComplete === true;
    if (hand.postedOpening) {
      var proof = hand.postedOpening, first = hand.observations[0] && hand.observations[0].currentState;
      var order = first && root.PokerPositionResolver.clockwiseDealtOrder({dealtPlayerIds:first.iHPI, seats:first.seats,
        buttonPlayerId:first.dealerID, smallBlindPlayerId:first.sBPI, bigBlindPlayerId:first.bBPI, deadButton:first.deadButton});
      if (!order || order.status !== 'supported' || proof.handId !== handId || first.hI !== handId ||
          proof.gameNumber !== first.gN || proof.collected !== first.pot || !Number.isSafeInteger(proof.clock) ||
          typeof proof.socket !== 'string' || JSON.stringify(proof.clockwise) !== JSON.stringify(order.evidence.clockwiseDealtPlayerIds)) {
        delete hand.postedOpening;
        hand.historyComplete = false;
      }
    }
    hand.recovered = hand.recovered === true;
    hand.observationLimitReached = hand.observationLimitReached === true;
    hand.exactRecoverySnapshotRestored = true;
    if (hand.observations.length > state.maxObservationsPerHand) {
      hand.observations = hand.observations.slice(-state.maxObservationsPerHand);
      hand.historyComplete = false;
      hand.observationLimitReached = true;
    }
    hand.observations.forEach(function (observation) {
      if (numeric(observation && observation.sequence)) state.observationSequence = Math.max(state.observationSequence, Number(observation.sequence));
    });
    state.activeHands[handId] = hand;
    recordAttempt(state, { type: 'snapshot-restore', handId: handId, accepted: true, duplicate: false, observationCount: hand.observations.length, historyComplete: hand.historyComplete });
    return { restored: true, handId: handId, observationCount: hand.observations.length, historyComplete: hand.historyComplete };
  }

  function observe(state, input) {
    input = input || {};
    if (!input.handId || !isObject(input.currentState)) return { observed: false, reason: 'hand identity and merged state are required' };
    var handId = String(input.handId);
    if (state.finalizedHandIds.has(handId)) {
      if (!state.ignoredFinalizedObservationIds.has(handId)) {
        state.ignoredFinalizedObservationIds.add(handId);
        recordAttempt(state, { type: 'observation', handId: handId, accepted: false, duplicate: true, previouslyFinalized: true, reason: 'replayed observation belongs to a finalized hand' });
      }
      return { observed: false, duplicate: true, previouslyFinalized: true };
    }
    var timestamp = Number(input.timestamp || Date.now());
    var hand = ensureHand(state, handId, timestamp);
    if (input.authoritativeHandId !== null && input.authoritativeHandId !== undefined && String(input.authoritativeHandId) !== CLEANUP_SENTINEL) hand.authoritativeHandId = String(input.authoritativeHandId);
    if (input.previousAuthoritativeHandId !== null && input.previousAuthoritativeHandId !== undefined && String(input.previousAuthoritativeHandId) !== String(hand.authoritativeHandId || '')) hand.previousHandId = String(input.previousAuthoritativeHandId);
    var priorHandId = input.previousHandId === null || input.previousHandId === undefined ? null : String(input.previousHandId);
    if (priorHandId && priorHandId !== handId) {
      hand.previousHandId = priorHandId;
      if (state.activeHands[priorHandId]) state.activeHands[priorHandId].nextHandId = handId;
    }
    var currentState = selectState(input.currentState);
    var previousState = input.sameHand === true || priorHandId === handId ? selectState(input.previousState) : null;
    var source = input.currentState;
    if (source.executingBombPot === true || source.isDoublingBoard === true || source.deadButton === true ||
        source.dSB === true || source.lSPI && source.lSPI !== CLEANUP_SENTINEL) hand.unsupportedGameConfiguration = true;
    if (!hand.observations.length && input.postedOpening && input.postedOpening.handId === handId && input.orderedSocket) {
      hand.postedOpening = Object.assign({ socket: input.orderedSocket }, input.postedOpening);
    }
    var proof = hand.postedOpening;
    var bounty = proof?.bounty || 0;
    if (!hand.bountyConflict) {
      var amount = bountyAmount(source.sevenDeuceBounty);
      var bountyFailure = null;
      if (amount === null) bountyFailure = 'bounty-config-unsupported';
      else if (!proof && amount > 0) bountyFailure = 'bounty-opening-unproved';
      else if (amount !== bounty) bountyFailure = 'bounty-config-drift';
      else if (!bountyResultClear(source) || hand.bountyPayout ||
          bounty > 0 && changedAfterPayout(previousState, currentState, proof.clockwise)) {
        bountyFailure = bounty ? bountyPayoutFailure(hand,input.previousState,source,input.patch || {}) : 'bounty-result-without-config';
      }
      if (bountyFailure) {
        hand.bountyConflict = true;
        hand.bountyConflictReason = bountyFailure;
      }
    }
    if (proof && hand.observations.length && (proof.collected > 0 || bounty > 0)) {
      if (input.orderedSocket !== proof.socket || input.patch.pre !== proof.clock ||
          source.hI !== handId || source.gN !== proof.gameNumber ||
          source.isDoublingBoard === true || source.executingBombPot === true) hand.historyComplete = false;
      proof.clock = input.patch.now;
    }
    if (hand.postedOpening) {
      var certified = hand.postedOpening;
      if (Array.isArray(currentState.iHPI) && currentState.iHPI.some(id => !certified.clockwise.includes(id))) hand.outsiderConflict = true;
      if (certified.inactiveOutsiders?.some(id => outsiderActivity(input.currentState,input.patch,id) ||
          (hand.observations.length && input.currentState.players?.[id]?.stack !== hand.observations[0].currentState.players?.[id]?.stack) ||
          ['fold','allIn'].includes(input.patch.pGS?.[id]) ||
          (input.patch.pGS?.[id] === 'inGame' && input.previousState?.pGS?.[id] !== 'inGame'))) hand.outsiderConflict = true;
      // Deal-local card visibility for the semantic ledger. Preserve the actual
      // merged source for transport and compare conflicts against the raw patch.
      var priorCards = hand.observations.at(-1)?.currentState.pC;
      if (previousState) previousState.pC = priorCards;
      for (var [id,cardRow] of Object.entries(currentState.pC || {})) {
        if (!certified.clockwise.includes(id)) delete currentState.pC[id];
        else if (isObject(cardRow) && !Object.hasOwn(input.patch.pC?.[id] || {},'cards') &&
            !Array.isArray(priorCards?.[id]?.cards)) delete cardRow.cards;
      }
    }
    state.observationSequence += 1;
    var sourceSequence = input.frameId === null || input.frameId === undefined ? state.observationSequence : input.frameId;
    hand.observations.push({
      sequence: state.observationSequence,
      sourceSequence: sourceSequence,
      timestamp: timestamp,
      eventName: input.eventName || null,
      previousState: previousState,
      currentState: currentState,
      patch: selectState(input.patch || {})
    });
    if (hand.observations.length > state.maxObservationsPerHand) {
      hand.observations.shift();
      hand.historyComplete = false;
      hand.observationLimitReached = true;
    }
    if (numeric(currentState.gN)) hand.gameNumber = currentState.gN;
    hand.updatedAt = timestamp;
    return { observed: true, handId: handId, observationCount: hand.observations.length };
  }

  function nonEmptyGameResult(value) {
    return isObject(value) && Object.keys(value).length > 0;
  }

  function terminalReadinessForHand(hand) {
    var observations = hand && Array.isArray(hand.observations) ? hand.observations : [];
    var latest = observations.length ? observations[observations.length - 1] : null;
    var terminalState = latest && latest.currentState || {};
    var settlementObservation = null;
    for (var index = observations.length - 1; index >= 0; index -= 1) {
      if (nonEmptyGameResult(observations[index] && observations[index].patch && observations[index].patch.gameResult)) {
        settlementObservation = observations[index];
        break;
      }
    }
    var terminalPhaseKnown = phaseToStreet(terminalState.gT) === 'terminal';
    var settlementRetained = nonEmptyGameResult(terminalState.gameResult);
    var settlementObserved = Boolean(settlementObservation);
    var revealPlayerIds = isObject(terminalState.pC) ? Object.keys(terminalState.pC).filter(function (playerId) {
      var cards = terminalState.pC[playerId] && terminalState.pC[playerId].cards;
      return Array.isArray(cards) && cards.some(function (card) { return card && card.showing !== false; });
    }).map(String) : [];
    var settlementPlayerIds = settlementRetained ? Object.keys(terminalState.gameResult).map(String) : [];
    var ready = terminalPhaseKnown && settlementObserved && settlementRetained;
    return {
      ready: ready,
      reason: ready
        ? 'terminal phase and retained settlement evidence are both available'
        : !settlementObserved
          ? 'no settlement patch has been observed for this hand'
          : !settlementRetained
            ? 'settlement evidence is not retained in the merged hand state'
            : 'settlement arrived before the merged hand reached terminal phase',
      terminalPhaseKnown: terminalPhaseKnown,
      settlementObserved: settlementObserved,
      settlementRetained: settlementRetained,
      settlementSourceSequence: settlementObservation ? settlementObservation.sourceSequence : null,
      latestSourceSequence: latest ? latest.sourceSequence : null,
      revealPlayerIds: revealPlayerIds,
      settlementPlayerIds: settlementPlayerIds
    };
  }

  function settledFoldoutWinner(first, terminal) {
    if (!Array.isArray(first?.iHPI) || phaseToStreet(terminal?.gT) !== 'terminal' || terminal.pot !== 0 ||
        !isObject(terminal.tB) || Object.values(terminal.tB).some(value => value !== 0 && value !== CLEANUP_SENTINEL) ||
        !isObject(terminal.gameResult) || currentActor(terminal)) return null;
    var live = first.iHPI.filter(id => terminal.pGS?.[id] !== 'fold');
    var awards = Object.entries(terminal.gameResult).filter(([,row]) => numeric(row?.gained) && row.gained > 0);
    return live.length === 1 && awards.length === 1 && awards[0][0] === live[0] ? live[0] : null;
  }

  function finalizationReadiness(state, handId) {
    if (!handId) return { ready: false, reason: 'hand identity is required' };
    handId = String(handId);
    if (state.finalizedHandIds.has(handId)) {
      return { ready: false, duplicate: true, previouslyFinalized: true, handId: handId, reason: 'hand identity was already finalized' };
    }
    var hand = state.activeHands[handId];
    if (!hand) return { ready: false, handId: handId, reason: 'no live semantic observations exist for this hand' };
    var result = Object.assign({ handId: handId, authoritativeHandId: hand.authoritativeHandId || null }, terminalReadinessForHand(hand));
    if (result.ready && hand.postedOpening?.bounty > 0 && !hand.bountyConflict && hand.historyComplete && !hand.outsiderConflict) {
      result.ready = false;
      result.awaitingBountyClose = true;
      result.bountyFoldoutCandidate = !hand.bountyPayout && Boolean(settledFoldoutWinner(
        hand.observations[0].currentState, hand.observations.at(-1).currentState));
      result.reason = 'waiting for the next ordered deal to close the configured bounty interval';
    }
    return result;
  }

  // A side payment can follow the ordinary gameResult. Close the interval
  // on the next consecutive deal, regardless of who won or revealed cards.
  function closesBountyInterval(hand, previous, next, socket) {
    var proof = hand?.postedOpening;
    return proof?.bounty > 0 && hand.historyComplete && !hand.bountyConflict && bountyResultClear(next) &&
      socket === proof.socket && previous?.hI === proof.handId && previous.gN === proof.gameNumber &&
      previous.now === proof.clock && next.pre === proof.clock && next.gN === proof.gameNumber + 1 &&
      terminalReadinessForHand(hand).ready;
  }

  function classifyRaise(actions, street) {
    var earlier = actions.filter(function (action) { return action.street === street && (action.type === 'raise' || action.type === 'bet'); });
    if (street !== 'preflop') return earlier.length === 0 ? 'street_opening_bet' : 'raise';
    if (earlier.length === 0) return 'open_raise';
    if (earlier.length === 1) {
      var coldCall = actions.some(function (action) { return action.street === 'preflop' && action.sequence > earlier[0].sequence && action.type === 'call'; });
      return coldCall ? 'squeeze' : 'three_bet';
    }
    return 'raise_after_three_bet';
  }

  function actionRecord(sequence, observation, values) {
    return Object.assign({
      sequence: sequence,
      sourceSequence: observation.sourceSequence,
      street: null,
      playerId: null,
      type: null,
      subtype: null,
      raiseContext: null,
      amountTo: null,
      amountBy: null,
      previousCommitment: null,
      resultingCommitment: null,
      currentHighestBet: null,
      minimumRaiseToBefore: null,
      minimumRaiseToAfter: null,
      raiseIncrease: null,
      previousFullRaiseSize: null,
      isAllIn: null,
      isFullRaise: null,
      isShortAllInRaise: null,
      reopeningStatus: null,
      reopeningEvidence: null,
      legalActionEvidence: null,
      confidence: 'proven',
      evidence: { sourceSequence: observation.sourceSequence, fields: [] }
    }, values || {});
  }

  function extractActions(observations, startState, fallbackEvents) {
    var actions = [];
    var actionSequence = 0;
    var street = phaseToStreet(startState && startState.gT) || 'preflop';
    var commitments = {};
    var lastFullRaiseSize = null;
    var folded = new Set();
    var observedKeys = new Set();
    var startObservation = observations[0] || { sourceSequence: null };

    [startState && startState.sBPI, startState && startState.bBPI].filter(Boolean).forEach(function (playerId) {
      var amount = startState.tB && startState.tB[playerId];
      if (!numeric(amount) || observedKeys.has('blind|' + playerId)) return;
      commitments[playerId] = amount;
      observedKeys.add('blind|' + playerId);
      actionSequence += 1;
      actions.push(actionRecord(actionSequence, startObservation, {
        street: 'preflop', playerId: playerId, type: 'post_blind',
        subtype: playerId === startState.sBPI ? 'small_blind' : 'big_blind',
        amountTo: amount, amountBy: amount, previousCommitment: 0, resultingCommitment: amount,
        currentHighestBet: Math.max.apply(null, Object.keys(commitments).map(function (id) { return commitments[id]; })),
        minimumRaiseToBefore: numeric(startState.mR) ? startState.mR : null,
        minimumRaiseToAfter: numeric(startState.mR) ? startState.mR : null,
        evidence: { sourceSequence: startObservation.sourceSequence, fields: ['tB'] }
      }));
    });
    var startingCommitments = Object.keys(commitments).map(function (id) { return commitments[id]; }).filter(numeric);
    var startingHigh = startingCommitments.length ? Math.max.apply(null, startingCommitments) : 0;
    if (numeric(startState && startState.mR) && startState.mR > startingHigh) lastFullRaiseSize = startState.mR - startingHigh;
    else if (numeric(startState && startState.bigBlind) && startState.bigBlind > 0) lastFullRaiseSize = startState.bigBlind;

    observations.slice(1).forEach(function (observation) {
      var before = observation.previousState || {};
      var after = observation.currentState || before;
      var patch = observation.patch || {};
      var nextStreet = phaseToStreet(after.gT);
      if (nextStreet && nextStreet !== street && nextStreet !== 'terminal') {
        street = nextStreet;
        commitments = {};
        lastFullRaiseSize = numeric(after.mR) && after.mR > 0
          ? after.mR
          : numeric(after.bigBlind) && after.bigBlind > 0 ? after.bigBlind : null;
      }
      if (isObject(patch.tB)) Object.keys(patch.tB).forEach(function (playerId) {
        var value = patch.tB[playerId];
        if (value === CLEANUP_SENTINEL) return;
        if (value === 'check') {
          var checkKey = [street, playerId, 'check'].join('|');
          if (observedKeys.has(checkKey)) return;
          observedKeys.add(checkKey);
          actionSequence += 1;
          actions.push(actionRecord(actionSequence, observation, {
            street: street, playerId: playerId, type: 'check',
            currentHighestBet: Math.max.apply(null, [0].concat(Object.keys(commitments).map(function (id) { return commitments[id]; }).filter(numeric))),
            minimumRaiseToBefore: numeric(before.mR) ? before.mR : null,
            minimumRaiseToAfter: numeric(after.mR) ? after.mR : null,
            evidence: { sourceSequence: observation.sourceSequence, fields: ['tB'] }
          }));
          return;
        }
        if (!numeric(value)) return;
        var priorCommitment = numeric(commitments[playerId]) ? commitments[playerId] : 0;
        var priorValues = Object.keys(commitments).map(function (id) { return commitments[id]; }).filter(numeric);
        var priorHigh = priorValues.length ? Math.max.apply(null, priorValues) : 0;
        if (value <= priorCommitment) { commitments[playerId] = value; return; }
        var type = value > priorHigh ? (street === 'preflop' ? 'raise' : priorHigh === 0 ? 'bet' : 'raise') : value === priorHigh ? 'call' : 'partial_call';
        var context = type === 'raise' || type === 'bet' ? classifyRaise(actions, street) : null;
        var minBefore = numeric(before.mR) ? before.mR : null;
        var minAfter = numeric(after.mR) ? after.mR : null;
        var derivedMinimumRaiseTo = type === 'raise' && numeric(lastFullRaiseSize) ? priorHigh + lastFullRaiseSize : null;
        var qualifyingMinimumRaiseTo = type === 'raise' && numeric(minBefore) ? minBefore : derivedMinimumRaiseTo;
        var isAllIn = after.pGS && after.pGS[playerId] === 'allIn' ? true : null;
        var isShort = type === 'raise' && isAllIn === true && numeric(qualifyingMinimumRaiseTo) && value < qualifyingMinimumRaiseTo ? true : null;
        var isFull = type === 'raise' && numeric(qualifyingMinimumRaiseTo) ? value >= qualifyingMinimumRaiseTo : null;
        var fields = ['tB'];
        if (patch.pGS && Object.prototype.hasOwnProperty.call(patch.pGS, playerId)) fields.push('pGS');
        if (Object.prototype.hasOwnProperty.call(patch, 'cHB')) fields.push('cHB');
        if (Object.prototype.hasOwnProperty.call(patch, 'mR')) fields.push('mR');
        commitments[playerId] = value;
        actionSequence += 1;
        actions.push(actionRecord(actionSequence, observation, {
          street: street, playerId: playerId, type: type, subtype: isShort ? 'short_all_in_raise' : context, raiseContext: context,
          amountTo: value, amountBy: value - priorCommitment, previousCommitment: priorCommitment, resultingCommitment: value,
          currentHighestBet: Math.max.apply(null, Object.keys(commitments).map(function (id) { return commitments[id]; }).filter(numeric)),
          minimumRaiseToBefore: minBefore, minimumRaiseToAfter: minAfter,
          raiseIncrease: type === 'raise' ? value - priorHigh : null,
          previousFullRaiseSize: type === 'raise' && numeric(lastFullRaiseSize) ? lastFullRaiseSize : null,
          isAllIn: isAllIn, isFullRaise: isFull, isShortAllInRaise: isShort,
          evidence: { sourceSequence: observation.sourceSequence, fields: fields }
        }));
        if (type === 'raise' && isFull === true) lastFullRaiseSize = value - priorHigh;
      });
      if (isObject(patch.pGS)) Object.keys(patch.pGS).forEach(function (playerId) {
        if (patch.pGS[playerId] !== 'fold' || folded.has(playerId)) return;
        folded.add(playerId);
        actionSequence += 1;
        actions.push(actionRecord(actionSequence, observation, {
          street: street, playerId: playerId, type: 'fold',
          previousCommitment: numeric(commitments[playerId]) ? commitments[playerId] : null,
          resultingCommitment: numeric(commitments[playerId]) ? commitments[playerId] : null,
          currentHighestBet: Math.max.apply(null, [0].concat(Object.keys(commitments).map(function (id) { return commitments[id]; }).filter(numeric))),
          minimumRaiseToBefore: numeric(before.mR) ? before.mR : null,
          minimumRaiseToAfter: numeric(after.mR) ? after.mR : null,
          evidence: { sourceSequence: observation.sourceSequence, fields: ['pGS'] }
        }));
      });
    });

    (fallbackEvents || []).forEach(function (event) {
      if (!event || !event.playerId || !event.action || event.action === 'dealt' || event.action === 'blind') return;
      var duplicate = actions.some(function (action) {
        var eventAmount = Number(event.amount || 0);
        var amountMatches = Number(action.amountTo || 0) === eventAmount ||
          Number(action.amountBy || 0) === eventAmount;
        return String(action.playerId) === String(event.playerId) &&
          action.street === event.street &&
          (action.type === event.action || action.type === 'partial_call' && action.isAllIn && event.action === 'call') &&
          amountMatches;
      });
      if (duplicate) return;
      actionSequence += 1;
      actions.push(actionRecord(actionSequence, { sourceSequence: null }, {
        street: event.street || null, playerId: String(event.playerId), type: event.action,
        amountTo: numeric(event.amount) ? event.amount : null,
        resultingCommitment: numeric(event.amount) ? event.amount : null,
        confidence: 'recovered_generic_event', evidence: { sourceSequence: null, fields: ['existing-active-hand-event'] }
      }));
    });
    actions.sort(function (left, right) {
      if (left.sourceSequence === null) return 1;
      if (right.sourceSequence === null) return -1;
      return Number(left.sourceSequence) - Number(right.sourceSequence);
    });
    actions.forEach(function (action, index) { action.sequence = index + 1; });
    return actions;
  }

  function buildPreflopRoles(actions, startState) {
    var voluntary = actions.filter(function (action) { return action.street === 'preflop' && action.type !== 'post_blind'; });
    var raises = voluntary.filter(function (action) { return action.type === 'raise'; });
    var opener = raises[0] || null;
    var secondRaise = raises[1] || null;
    var coldCallers = opener ? voluntary.filter(function (action) { return action.sequence > opener.sequence && (!secondRaise || action.sequence < secondRaise.sequence) && action.type === 'call'; }).map(function (action) { return action.playerId; }) : [];
    var shortSecondRaise = Boolean(secondRaise && secondRaise.isShortAllInRaise === true);
    var qualifyingFullRaises = raises.filter(function (action) { return action.isFullRaise === true; });
    return {
      dealer: startState.dealerID || null,
      smallBlind: startState.sBPI || null,
      bigBlind: startState.bBPI || null,
      openingAggressor: opener ? opener.playerId : null,
      threeBettor: secondRaise && !shortSecondRaise ? secondRaise.playerId : null,
      squeezer: secondRaise && !shortSecondRaise && secondRaise.raiseContext === 'squeeze' ? secondRaise.playerId : null,
      callers: Array.from(new Set(voluntary.filter(function (action) { return action.type === 'call'; }).map(function (action) { return action.playerId; }))),
      coldCallers: coldCallers,
      shortAllInRaiser: shortSecondRaise ? secondRaise.playerId : null,
      finalAggressor: qualifyingFullRaises.length ? qualifyingFullRaises[qualifyingFullRaises.length - 1].playerId : null,
      lastAggressiveActionPlayer: raises.length ? raises[raises.length - 1].playerId : null
    };
  }

  function buildStreets(observations, actions, startState, terminalKnown) {
    var starts = [];
    observations.forEach(function (observation, index) {
      var street = phaseToStreet(observation.currentState && observation.currentState.gT);
      var beforeStreet = phaseToStreet(observation.previousState && observation.previousState.gT);
      if (street && street !== 'terminal' && (index === 0 || street !== beforeStreet)) starts.push({ street: street, observation: observation });
    });
    var streetOrder = { preflop: 0, flop: 1, turn: 2, river: 3, terminal: 4 };
    var foldedOnStreet = {};
    actions.filter(function (action) { return action.type === 'fold'; }).forEach(function (action) {
      foldedOnStreet[action.playerId] = action.street;
    });
    var result = {};
    starts.forEach(function (start, index) {
      var streetActions = actions.filter(function (action) { return action.street === start.street && action.type !== 'post_blind'; });
      var firstBet = streetActions.find(function (action) { return action.type === 'bet' || action.type === 'raise'; }) || null;
      var state = start.observation.currentState || {};
      var entrants = (state.iHPI || Object.keys(startState.players || {})).filter(function (playerId) {
        var foldStreet = foldedOnStreet[playerId];
        return !foldStreet ||
          !Object.prototype.hasOwnProperty.call(streetOrder, foldStreet) ||
          streetOrder[foldStreet] >= streetOrder[start.street];
      });
      result[start.street] = {
        startedAtSequence: start.observation.sourceSequence,
        completedBySequence: starts[index + 1] ? starts[index + 1].observation.sourceSequence : terminalKnown ? observations[observations.length - 1].sourceSequence : null,
        board: clone(state.oTC && state.oTC['1'] || []),
        potAtStart: numeric(state.pot) ? state.pot : null,
        entrants: entrants,
        firstActor: currentActor(state),
        actionOrder: streetActions.map(function (action) { return action.playerId; }),
        firstBettor: firstBet ? firstBet.playerId : null,
        checksBeforeFirstBet: (firstBet ? streetActions.filter(function (action) { return action.sequence < firstBet.sequence && action.type === 'check'; }) : streetActions.filter(function (action) { return action.type === 'check'; })).map(function (action) { return action.playerId; })
      };
    });
    return result;
  }

  function revealedParticipants(state) {
    var cards = state && state.pC || {};
    return Object.keys(cards).filter(function (playerId) {
      var values = cards[playerId] && cards[playerId].cards;
      return Array.isArray(values) && values.length > 0 && values.every(function (card) { return card && card.showing === true && typeof card.value === 'string'; });
    });
  }

  function completeRiverCheckThroughParticipants(streets, actions, terminalState, terminalKnown, historyComplete) {
    var river = streets && streets.river;
    if (!terminalKnown || !historyComplete || !river || !Array.isArray(river.entrants)) return [];
    var entrants = Array.from(new Set(river.entrants.map(String)));
    if (entrants.length < 2) return [];
    var results = isObject(terminalState.gameResult) ? terminalState.gameResult : {};
    var settlementKnown = Object.keys(results).some(function (playerId) {
      return numeric(results[playerId] && results[playerId].gained) && Number(results[playerId].gained) > 0;
    });
    if (!settlementKnown) return [];
    var entrantSet = new Set(entrants);
    var riverActions = actions.filter(function (action) {
      return action.street === 'river';
    });
    if (!riverActions.length || riverActions.some(function (action) {
      return action.type !== 'check' || !entrantSet.has(String(action.playerId));
    })) return [];
    var checkers = new Set(riverActions.map(function (action) { return String(action.playerId); }));
    return entrants.every(function (playerId) { return checkers.has(playerId); }) ? entrants : [];
  }

  function terminalLiveShowdownEvidence(streets, actions, terminalState, terminalKnown, historyComplete, visibleParticipants) {
    var river = streets && streets.river;
    if (!terminalKnown || !historyComplete || !river || !Array.isArray(river.entrants)) return null;
    var folded = new Set(actions.filter(function (action) { return action.type === 'fold'; }).map(function (action) { return String(action.playerId); }));
    var live = Array.from(new Set(river.entrants.map(String))).filter(function (playerId) { return !folded.has(playerId); });
    if (live.length < 2) return null;
    var results = isObject(terminalState.gameResult) ? terminalState.gameResult : {};
    var awarded = Object.keys(results).filter(function (playerId) {
      return numeric(results[playerId] && results[playerId].gained) && Number(results[playerId].gained) > 0;
    }).map(String);
    if (!awarded.length || awarded.some(function (playerId) { return !live.includes(playerId); })) return null;

    var riverActions = actions.filter(function (action) { return action.street === 'river'; });
    var lastRiverAction = riverActions.length ? riverActions[riverActions.length - 1] : null;
    var checkThrough = completeRiverCheckThroughParticipants(streets, actions, terminalState, terminalKnown, historyComplete);
    var allInAction = actions.find(function (action) { return action.isAllIn === true; }) || null;
    var postflopActions = actions.filter(function (action) {
      return action.street === 'flop' || action.street === 'turn' || action.street === 'river';
    });
    var laterStreetActions = postflopActions.filter(function (action) { return action.street === 'turn' || action.street === 'river'; });
    var evidenceKind = visibleParticipants.some(function (playerId) { return live.includes(String(playerId)); })
      ? 'terminal-live-players-with-visible-comparison'
      : checkThrough.length === live.length
        ? 'complete-river-check-through-terminal-settlement'
        : lastRiverAction && (lastRiverAction.type === 'call' || lastRiverAction.type === 'partial_call')
          ? 'terminal-river-call-contested-settlement'
          : allInAction && laterStreetActions.length === 0
            ? 'terminal-all-in-automatic-runout'
            : null;
    if (!evidenceKind) return null;
    return {
      kind: evidenceKind,
      playerIds: live,
      visiblePlayerIds: visibleParticipants.slice(),
      lastRiverActionSequence: lastRiverAction ? lastRiverAction.sourceSequence : null,
      allInSequence: allInAction ? allInAction.sourceSequence : null,
      riverStartedAtSequence: river.startedAtSequence,
      riverCompletedBySequence: river.completedBySequence
    };
  }

  function buildShowdown(observations, terminalState, terminalKnown, startState, actions, streets, historyComplete) {
    var foldedPlayerIds = new Set(actions.filter(function (action) { return action.type === 'fold'; }).map(function (action) { return action.playerId; }));
    var dealtIds = Array.isArray(startState.iHPI) && startState.iHPI.length
      ? startState.iHPI : Object.keys(startState.players || {});
    var live = new Set((streets.flop?.entrants || dealtIds).filter(id => !foldedPlayerIds.has(id)));
    // Cards shown after a foldout are a reveal, not a showdown.
    var visibleParticipants = live.size >= 2 ? revealedParticipants(terminalState).filter(id => live.has(id)) : [];
    var terminalLiveEvidence = terminalLiveShowdownEvidence(streets, actions, terminalState, terminalKnown, historyComplete, visibleParticipants);
    var terminalLiveParticipants = terminalLiveEvidence ? terminalLiveEvidence.playerIds : [];
    var participants = Array.from(new Set(visibleParticipants.concat(terminalLiveParticipants)));
    var terminalLiveAddsMembership = terminalLiveParticipants.some(function (playerId) { return !visibleParticipants.includes(playerId); });
    var reveal = visibleParticipants.length ? observations.find(function (observation) {
      var visible = revealedParticipants(observation.currentState || {});
      return visibleParticipants.every(function (playerId) { return visible.includes(playerId); });
    }) : null;
    var results = isObject(terminalState.gameResult) ? terminalState.gameResult : {};
    var awarded = Object.keys(results).filter(function (playerId) { return numeric(results[playerId] && results[playerId].gained) && results[playerId].gained > 0; });
    var terminalFoldout = Boolean(
      terminalKnown &&
      historyComplete &&
      foldedPlayerIds.size > 0 &&
      live.size === 1 && awarded.length === 1 && live.has(awarded[0])
    );
    return {
      detected: participants.length ? true : terminalFoldout ? false : null,
      revealSequence: reveal ? reveal.sourceSequence : visibleParticipants.length ? observations[observations.length - 1].sourceSequence : null,
      participants: participants,
      winners: participants.filter(function (playerId) { return awarded.includes(playerId); }),
      losers: participants.filter(function (playerId) { return !awarded.includes(playerId); }),
      evidence: terminalLiveAddsMembership
        ? terminalLiveEvidence
        : visibleParticipants.length ? { kind: 'visible-hole-card-reveal', playerIds: visibleParticipants.slice() } : null
    };
  }

  function buildSettlement(startState, terminalObservation, actions, showdown, terminalKnown) {
    var terminalState = terminalObservation && terminalObservation.currentState || {};
    var results = isObject(terminalState.gameResult) ? terminalState.gameResult : {};
    var resultIds = Object.keys(results).filter(function (playerId) { return numeric(results[playerId] && results[playerId].gained); });
    if (!terminalKnown || !resultIds.length) return { status: 'unresolved', awards: [], totalsByPlayer: {}, totalAwardAmount: null, chopped: null, uncontested: null, sidePotStatus: null, finalStacks: {}, refunds: [], reconciliation: {} };
    var totals = {};
    resultIds.forEach(function (playerId) { totals[playerId] = Number(results[playerId].gained); });
    var awards = resultIds.filter(function (playerId) { return totals[playerId] > 0; }).map(function (playerId) { return { playerId: playerId, amount: totals[playerId], potId: null, boardIndex: null }; });
    var playerIds = Object.keys(startState.players || {});
    var finalStacks = {};
    playerIds.forEach(function (playerId) {
      var value = terminalState.players && terminalState.players[playerId] && terminalState.players[playerId].stack;
      finalStacks[playerId] = numeric(value) ? value : null;
    });
    var committed = {};
    actions.forEach(function (action) { if (numeric(action.amountBy)) committed[action.playerId] = Number(committed[action.playerId] || 0) + action.amountBy; });
    var refunds = [];
    var reconciliation = {};
    playerIds.forEach(function (playerId) {
      var starting = startState.players && startState.players[playerId] && startState.players[playerId].stack;
      var ending = finalStacks[playerId];
      var contribution = Number(committed[playerId] || 0);
      var award = Object.prototype.hasOwnProperty.call(totals, playerId) ? totals[playerId] : 0;
      if (!numeric(starting) || !numeric(ending)) {
        reconciliation[playerId] = { startingStack: numeric(starting) ? starting : null, committed: contribution, award: award, refund: null, endingStack: numeric(ending) ? ending : null, reconciled: null };
        return;
      }
      var withoutRefund = starting - contribution + award;
      var refund = ending - withoutRefund;
      if (Math.abs(refund) < 1e-9) refund = 0;
      if (refund > 0) refunds.push({ playerId: playerId, amount: refund, explicit: false, confidence: 'inferred_stack_reconciliation' });
      reconciliation[playerId] = { startingStack: starting, committed: contribution, award: award, refund: refund, endingStack: ending, reconciled: withoutRefund + refund === ending };
    });
    var winners = resultIds.filter(function (playerId) { return totals[playerId] > 0; });
    return {
      status: 'known', awards: awards, totalsByPlayer: totals,
      totalAwardAmount: awards.reduce(function (sum, award) { return sum + award.amount; }, 0),
      chopped: winners.length > 1,
      uncontested: showdown.detected === false && winners.length === 1 ? true : showdown.detected === true ? false : null,
      sidePotStatus: null,
      finalStacks: finalStacks,
      refunds: refunds,
      reconciliation: reconciliation
    };
  }

  function buildPlayers(startState, actions, streets, showdown, settlement, terminalKnown, historyComplete, fallbackParticipants) {
    var ids = new Set(Object.keys(startState.players || {}));
    (startState.iHPI || []).forEach(function (id) { ids.add(String(id)); });
    actions.forEach(function (action) { if (action.playerId) ids.add(String(action.playerId)); });
    (fallbackParticipants || []).forEach(function (participant) { if (participant.playerId) ids.add(String(participant.playerId)); });
    var folds = {};
    actions.filter(function (action) { return action.type === 'fold'; }).forEach(function (action) { folds[action.playerId] = action; });
    var allIn = new Set(actions.filter(function (action) { return action.isAllIn === true; }).map(function (action) { return action.playerId; }));
    return Array.from(ids).map(function (playerId) {
      var seatPair = (startState.seats || []).find(function (pair) { return Array.isArray(pair) && String(pair[1]) === playerId; });
      var starting = startState.players && startState.players[playerId] && startState.players[playerId].stack;
      var fold = folds[playerId] || null;
      return {
        playerId: playerId,
        seat: seatPair ? seatPair[0] : null,
        blindRole: playerId === String(startState.sBPI) ? 'small_blind' : playerId === String(startState.bBPI) ? 'big_blind' : null,
        startingStack: numeric(starting) ? starting : null,
        endingStack: Object.prototype.hasOwnProperty.call(settlement.finalStacks, playerId) ? settlement.finalStacks[playerId] : null,
        folded: fold ? true : terminalKnown && historyComplete ? false : null,
        allIn: allIn.has(playerId) ? true : null,
        sawFlop: streets.flop
          ? streets.flop.entrants.includes(playerId) ? true : historyComplete ? false : null
          : terminalKnown && historyComplete ? false : null,
        reachedShowdown: showdown.participants.includes(playerId) ? true : fold ? false : showdown.detected === false ? false : null,
        awardTotal: Object.prototype.hasOwnProperty.call(settlement.totalsByPlayer, playerId) ? settlement.totalsByPlayer[playerId] : settlement.status === 'known' ? 0 : null
      };
    });
  }

  function findLegalEvidence(observations) {
    var evidence = [];
    observations.forEach(function (observation) {
      LEGAL_ACTION_FIELDS.forEach(function (field) {
        if (observation.patch && Object.prototype.hasOwnProperty.call(observation.patch, field)) evidence.push({ sourceSequence: observation.sourceSequence, field: field, value: clone(observation.patch[field]) });
      });
    });
    return evidence;
  }

  function applyShortAllInEvidence(observations, actions) {
    var legalEvidence = findLegalEvidence(observations);
    var shortRaises = actions.filter(function (action) { return action.isShortAllInRaise === true; });
    shortRaises.forEach(function (action) {
      var index = observations.findIndex(function (observation) { return String(observation.sourceSequence) === String(action.sourceSequence); });
      var returned = observations.slice(index + 1).find(function (observation) {
        var patch = observation.patch || {};
        return (Object.prototype.hasOwnProperty.call(patch, 'pITT') && patch.pITT) || (Object.prototype.hasOwnProperty.call(patch, 'cPI') && patch.cPI);
      });
      action.reopeningStatus = null;
      action.legalActionEvidence = legalEvidence.length ? clone(legalEvidence) : null;
      action.reopeningEvidence = { actionReturned: Boolean(returned), actionReturnedTo: returned ? currentActor(returned.currentState) : null, actionReturnSequence: returned ? returned.sourceSequence : null, explicitLegalActionFieldObserved: legalEvidence.length > 0 };
      action.confidence = 'strongly_supported_short_all_in_raise_reopening_unknown';
    });
    return { shortRaises: shortRaises, legalEvidence: legalEvidence };
  }

  function buildAutomaticRunout(actions, streets, showdown, terminalKnown, historyComplete) {
    var allInAction = actions.find(function (action) { return action.isAllIn === true; }) || null;
    var postflop = actions.filter(function (action) { return action.street === 'flop' || action.street === 'turn' || action.street === 'river'; });
    var complete = Boolean(streets.flop && streets.turn && streets.river);
    var laterStreetActions = postflop.filter(function (action) { return action.street === 'turn' || action.street === 'river'; });
    var detected = Boolean(allInAction && complete && showdown.detected === true && laterStreetActions.length === 0);
    var absenceSupported = Boolean(terminalKnown && historyComplete);
    return {
      detected: detected ? true : absenceSupported ? false : null,
      allInSequence: allInAction ? allInAction.sourceSequence : null,
      revealSequence: showdown.revealSequence,
      streetTransitionSequences: ['flop', 'turn', 'river'].filter(function (street) { return streets[street]; }).map(function (street) { return streets[street].startedAtSequence; }),
      postflopActionCount: postflop.length,
      evidence: detected ? 'live all-in participants completed an action-free board runout to terminal contested settlement' : null
    };
  }

  function addAmbiguity(list, code, detail, evidence) {
    if (!list.some(function (entry) { return entry.code === code; })) list.push({ code: code, detail: detail, evidence: clone(evidence || null) });
  }

  function buildAmbiguities(hand, showdown, settlement, terminalObservation, shortEvidence) {
    var list = [];
    if (!hand.historyComplete || hand.recovered) addAmbiguity(list, AMBIGUITY_CODES.PARTIAL_HISTORY_AFTER_RECOVERY, 'Earlier live-hand history may be incomplete after recovery or bounded retention.', { recovered: hand.recovered });
    if (hand.observationLimitReached) addAmbiguity(list, AMBIGUITY_CODES.OBSERVATION_LIMIT_REACHED, 'The bounded active-hand observation limit was reached.', { retained: hand.observations.length });
    if (settlement.status !== 'known') addAmbiguity(list, AMBIGUITY_CODES.SETTLEMENT_UNRESOLVED, 'The accepted hand boundary lacked a complete supported settlement payload.', null);
    if (shortEvidence.shortRaises.length) addAmbiguity(list, AMBIGUITY_CODES.ALL_IN_REOPENING_UNSUPPORTED, 'A short all-in is supported, but legal reopening remains unknown.', { sourceSequences: shortEvidence.shortRaises.map(function (action) { return action.sourceSequence; }), legalActionEvidenceObserved: shortEvidence.legalEvidence.length > 0 });
    if (showdown.detected === true) {
      if (showdown.evidence && showdown.evidence.kind === 'complete-river-check-through-terminal-settlement') {
        addAmbiguity(list, AMBIGUITY_CODES.SHOWDOWN_INFERRED_FROM_COMPLETE_RIVER, 'Showdown membership is bounded to a complete river check-through by every live entrant plus retained terminal settlement.', { playerIds: showdown.participants, riverCompletedBySequence: showdown.evidence.riverCompletedBySequence });
      } else if (showdown.evidence && /^terminal-/.test(showdown.evidence.kind)) {
        addAmbiguity(list, AMBIGUITY_CODES.SHOWDOWN_INFERRED_FROM_TERMINAL_LIVE_PLAYERS, 'Showdown membership is bounded to terminal live players corroborated by a river call, visible comparison, or automatic all-in runout plus contested settlement.', { playerIds: showdown.participants, evidenceKind: showdown.evidence.kind, riverCompletedBySequence: showdown.evidence.riverCompletedBySequence });
      } else {
        addAmbiguity(list, AMBIGUITY_CODES.SHOWDOWN_INFERRED_FROM_REVEAL, 'Showdown membership is bounded to the visible reveal sequence.', { sourceSequence: showdown.revealSequence });
      }
      addAmbiguity(list, AMBIGUITY_CODES.SIDE_POT_UNSUPPORTED, 'Awards are preserved without inventing unsupported side-pot ownership.', null);
    }
    var terminalPatch = terminalObservation && terminalObservation.patch || {};
    if (settlement.status === 'known') {
      var retained = Object.keys(settlement.finalStacks).filter(function (playerId) { return !terminalPatch.players || !terminalPatch.players[playerId] || !Object.prototype.hasOwnProperty.call(terminalPatch.players[playerId], 'stack'); });
      if (retained.length) addAmbiguity(list, AMBIGUITY_CODES.SPARSE_TERMINAL_STACK_RETAINED, 'Final stacks for some players came from merged sparse state.', { playerIds: retained });
    }
    if (settlement.refunds.length) addAmbiguity(list, AMBIGUITY_CODES.REFUND_IMPLICIT, 'Returned chips are inferred only from exact stack reconciliation.', { playerIds: settlement.refunds.map(function (refund) { return refund.playerId; }) });
    return list;
  }

  // Publication quality for the existing mapped tB stream. Reuse the ledger's
  // source actions, never fallback/recovered events as proof of missing actions.
  // Unknown coverage withholds the whole contribution, including all opportunity
  // reducers; it must not turn an absent voluntary action into a negative result.
  function statisticalCoverage(state, handId, stagedEvents, checks, bountyIntervalClosed, bountyFoldoutOnly) {
    var hand=state.activeHands[String(handId)], obs=ordinaryObservations(hand);
    if (hand?.bountyPayout && !obs.length) return { applicable:true, supported:false, reasons:['INCOMPLETE_RETAINED_HISTORY'] };
    var first=obs[0] && obs[0].currentState, reasons=[];
    function missing(reason) { if (!reasons.includes(reason)) reasons.push(reason); }
    if (!first || !Object.prototype.hasOwnProperty.call(first,'hI') || !Array.isArray(first.gT)) return { applicable:false, supported:true, reasons:[] };
    // A mapped deal can be identified before any wager map arrives. Its absent
    // or malformed map cannot exempt it from the opening-blind coverage check.
    if (!isObject(first.tB)) {
      var mappedDeal = typeof first.hI === 'string' && first.hI.length > 0 && first.hI !== CLEANUP_SENTINEL &&
        Number.isSafeInteger(first.gN) && first.gN > 0 && first.gT[0] === 1;
      return mappedDeal ? { applicable:true, supported:false, reasons:['UNPROVEN_FORCED_BET_BASELINE'] } :
        { applicable:false, supported:true, reasons:[] };
    }
    if (!hand.historyComplete || hand.observationLimitReached) missing('INCOMPLETE_RETAINED_HISTORY');
    // The existing source ledger identifies forced posts by sBPI/bBPI and the
    // initial wager map. Some supported frames omit the redundant blind config;
    // when supplied it must agree. Never accept prior voluntary wagers as blinds.
    var small=first.tB[first.sBPI], big=first.tB[first.bBPI];
    var opening = hand.postedOpening;
    var fundedAnte = first.pot > 0 && opening && opening.handId === first.hI && opening.collected === first.pot;
    // The zero-pot fallback can reach either finalizer without an opening
    // certificate. Require the same roster for observed cards and actions.
    var explicitRoster = obs[0].patch?.iHPI;
    if (Array.isArray(explicitRoster) && explicitRoster.length >= 2 && obs.some(o => {
      var patch = o.patch || {};
      function outside(id) { return typeof id === 'string' && id && id !== CLEANUP_SENTINEL && !explicitRoster.includes(id); }
      return Object.entries((opening ? patch : o.currentState)?.pC || {}).some(([id,cards]) => outside(id) && suppliedCardEvidence(cards)) ||
        Object.entries(patch.pGS || {}).some(([id,status]) => outside(id) && ['fold','allIn'].includes(status)) ||
        Object.entries(patch.tB || {}).some(([id,v]) => outside(id) && (v === 'check' || numeric(v) && v > 0)) ||
        outside(patch.cPI) || outside(patch.pITT) || (Array.isArray(patch.cRPI) && patch.cRPI.some(outside));
    })) {
      missing('CONFLICTING_DEALT_PARTICIPATION');
    }
    if (hand.outsiderConflict) missing('CONFLICTING_DEALT_PARTICIPATION');
    var configuredBounty = opening?.bounty > 0;
    var positions=new Map();obs.forEach(function(o,i){if(!positions.has(o.sourceSequence))positions.set(o.sourceSequence,i);});
    var actions=extractActions(obs,first,[]), actor=currentActor(first), activated=0, street=phaseToStreet(first.gT);
    var terminal = obs[obs.length - 1].currentState;
    // An independently observed foldout has no showdown population. Once the
    // ordinary award and balances reconcile, a later side transfer cannot
    // supply a betting decision or change any of the ten counters.
    var winner = bountyFoldoutOnly && configuredBounty && !hand.bountyPayout &&
      terminalReadinessForHand(hand).ready && settledFoldoutWinner(first,terminal);
    var folds = winner && new Map(actions.filter(action => action.type === 'fold').map(action => [action.playerId, action.street]));
    // Staged folds are needed for the basic BB-walk classification. A
    // postflop foldout's membership comes from the complete semantic history.
    var preflopFoldout = folds && Array.from(folds.values()).every(street => street === 'preflop');
    var ordinaryFoldout = Boolean(folds && !folds.has(winner) && Array.isArray(stagedEvents) &&
      first.iHPI.every(id => id === winner || folds.has(id) && (!preflopFoldout ||
        stagedEvents.some(event => event.playerId === id && event.action === 'fold' && event.street === 'preflop'))));
    if (hand.bountyConflict || !ordinaryFoldout && (bountyFoldoutOnly || configuredBounty && bountyIntervalClosed !== true)) {
      missing('UNRESOLVED_BOUNTY_SETTLEMENT');
      if (checks) checks.push(hand.bountyConflict ? hand.bountyConflictReason || 'bounty-state-changed' : 'bounty-interval-unclosed');
    }
    if (hand.unsupportedGameConfiguration || first.deadButton === true || hasExtraBoard(first.oTC) ||
        phaseToStreet(first.gT)!=='preflop' ||
        (first.pot!==0 && !fundedAnte) || !numeric(small) || small<=0 || !numeric(big) || big<small ||
        first.smallBlind!==undefined && first.smallBlind!==small || first.bigBlind!==undefined && first.bigBlind!==big ||
        Object.keys(first.tB).some(function(p){return p!==first.sBPI && p!==first.bBPI && numeric(first.tB[p]) && first.tB[p]>0;})) missing('UNPROVEN_FORCED_BET_BASELINE');
    var turnFailure = opening && bettingRoundFailure(opening, first, obs, actions);
    if (turnFailure) {
      missing('UNOBSERVED_BETTING_TURN');
      if (checks) checks.push(turnFailure);
    }
    if (opening && Array.isArray(stagedEvents)) {
      // The basic VPIP, PFR and AF counters are written from staged events.
      // A decision seen only in the richer ledger cannot fill those counters.
      function voluntaryKeys(rows, typeField) {
        return rows.flatMap(function (row) {
          var type = row[typeField] === 'partial_call' ? 'call' : row[typeField];
          return ['bet','raise','call'].includes(type) ? [JSON.stringify([row.playerId,row.street,type])] : [];
        }).sort();
      }
      if (JSON.stringify(voluntaryKeys(actions,'type')) !== JSON.stringify(voluntaryKeys(stagedEvents,'action'))) {
        missing('UNCONFIRMED_VOLUNTARY_EVENT');
      }
    }
    var settlementFailure = (fundedAnte || configuredBounty) && postedSettlementFailure(first, terminal, actions);
    if (settlementFailure) {
      missing(fundedAnte ? 'UNRECONCILED_ANTE_SETTLEMENT' : 'UNRESOLVED_BOUNTY_SETTLEMENT');
      if (checks) checks.push(settlementFailure);
    }
    function alreadyClosed(player, at, snapshot) {
      return actions.some(function(a){return a.playerId===String(player) && positions.get(a.sourceSequence)<at &&
        (a.isAllIn===true && snapshot.pGS && snapshot.pGS[player]==='allIn' || a.type==='fold' && snapshot.pGS && snapshot.pGS[player]==='fold');});
    }
    var decisionGap = null;
    function missingDecision(end, exit) {
      missing('UNOBSERVED_'+String(street || 'UNKNOWN').toUpperCase()+'_DECISION');
      if (checks && !decisionGap) {
        var start = obs[activated].currentState;
        decisionGap = {street:street, from:activated, to:end, exit:exit, actorField:start.pITT === actor ? 'pITT' : 'cPI'};
      }
    }
    var total=numeric(first.pot)?first.pot:0;
    function bets(s) { return Object.keys(s && s.tB || {}).reduce(function(n,p){var v=s.tB[p];return n+(numeric(v)?v:0);},0); }
    total+=bets(first);
    for (var i=1;i<obs.length;i++) {
      var o=obs[i], before=obs[i-1].currentState || {}, after=o.currentState || {}, next=phaseToStreet(after.gT), nextActor=currentActor(after);
      if (fundedAnte && next !== 'terminal' && (!numeric(after.pot) || after.pot < first.pot)) {
        // A payout may clear the pool one update before the terminal marker.
        // Only a phase-only confirmation may follow this fully reconciled payout.
        var confirmation = (i === obs.length - 2 || opening.bounty > 0) && obs[i+1]?.patch;
        var paidBeforeTerminal = after.pot === 0 && isObject(o.patch.gameResult) &&
          Object.values(o.patch.gameResult).some(r => r && numeric(r.gained) && r.gained > 0) &&
          confirmation && phaseToStreet(confirmation.gT) === 'terminal' &&
          Object.keys(confirmation).every(key => key === 'gT');
        if (!paidBeforeTerminal) missing('UNRECONCILED_ANTE_POT');
      }
      if (hasExtraBoard(after.oTC)) {
        missing(fundedAnte ? 'UNSUPPORTED_ANTE_RUNOUT' : 'UNPROVEN_FORCED_BET_BASELINE');
      }
      Object.keys(after.tB || {}).forEach(function(p){var a=after.tB[p],b=before.tB && before.tB[p];if(numeric(a))total+=Math.max(0,a-(numeric(b)?b:0));});
      // Collected chips cannot exceed observed commitments. Wager deletion alone
      // is not a refund; lower pools at settlement are not a financial accusation.
      if (next!=='terminal' && numeric(after.pot) && after.pot+bets(after)>total+1e-7) missing('UNOBSERVED_CHIP_CONTRIBUTIONS');
      if (actor && actor!=='<D>' && (next!==street || nextActor!==actor)) {
        var explained=actions.some(function(a){var at=positions.get(a.sourceSequence);return a.playerId===String(actor) && a.street===street && a.type!=='post_blind' && at>=activated && at<=i;});
        if (!explained && !alreadyClosed(actor,activated,before)) missingDecision(i, next!==street ? 'street-change' : 'actor-change');
      }
      if (next!==street || nextActor!==actor) { actor=nextActor;activated=i;street=next; }
    }
    if (actor && actor!=='<D>' && street!=='terminal' && !alreadyClosed(actor,activated,obs[obs.length-1].currentState) && !actions.some(function(a){return a.playerId===String(actor) && a.street===street && a.type!=='post_blind' && positions.get(a.sourceSequence)>=activated;})) missingDecision(obs.length-1,'end-of-history');
    return {applicable:true,supported:reasons.length===0,reasons:reasons,decisionGap:decisionGap};
  }

  function buildRecord(hand, details) {
    var observations = ordinaryObservations(hand).slice();
    var startObservation = observations[0] || null;
    var terminalObservation = observations[observations.length - 1] || null;
    var startState = startObservation && startObservation.currentState || {};
    var terminalState = terminalObservation && terminalObservation.currentState || startState;
    if (hand.postedOpening) {
      // Settlement, showdown and Career player rows describe this hand's
      // certified participants. The source directory also contains spectators.
      startState = Object.assign({},startState,{players:Object.fromEntries(hand.postedOpening.clockwise.map(id =>
        [id,startState.players?.[id]]))});
    }
    // PokerNow may split gameResult, terminal phase, and card-reveal evidence
    // across sparse patches. The hand is terminal when settlement was observed
    // for this exact active hand and remains present after the sparse merge; it
    // does not need to be repeated in the final terminal-phase patch.
    var terminalKnown = terminalReadinessForHand(hand).ready;
    var actions = extractActions(observations, startState, hand.fallbackEvents);
    var shortEvidence = applyShortAllInEvidence(observations, actions);
    var roles = buildPreflopRoles(actions, startState);
    var streets = buildStreets(observations, actions, startState, terminalKnown);
    var showdown = buildShowdown(observations, terminalState, terminalKnown, startState, actions, streets, hand.historyComplete);
    var settlement = buildSettlement(startState, terminalObservation, actions, showdown, terminalKnown);
    if (settlement.uncontested === false && hand.postedOpening?.collected === 0 && !hand.postedOpening.bounty &&
        actions.some(action => action.type === 'partial_call') &&
        postedSettlementFailure(startState,terminalState,actions) === 'contested-refund') {
      settlement.contestedAwardsUncertain = true;
    }
    var positionProvenance = root.PokerPositionResolver && root.PokerPositionResolver.resolve({
      dealtPlayerIds: startState.iHPI || [],
      seats: startState.seats || [],
      buttonPlayerId: startState.dealerID,
      smallBlindPlayerId: startState.sBPI,
      bigBlindPlayerId: startState.bBPI,
      deadButton: startState.deadButton === true
    });
    if (!hand.historyComplete || hand.recovered) positionProvenance = {
      schemaVersion: 1, status: 'unsupported', reason: 'complete hand-start dealt provenance is unavailable',
      dealtPlayerCount: null, assignments: {}, evidence: {}
    };
    var fields = new Set();
    observations.forEach(function (observation) { Object.keys(observation.patch || {}).forEach(function (field) { fields.add(field); }); });
    return {
      schemaVersion: SCHEMA_VERSION,
      mode: 'production_shadow',
      status: 'finalized',
      handIdentity: { handId: hand.authoritativeHandId || hand.handId, lifecycleHandId: hand.handId, gameNumber: numeric(hand.gameNumber) ? hand.gameNumber : numeric(startState.gN) ? startState.gN : null, previousHandId: hand.previousHandId, nextHandId: details.nextAuthoritativeHandId || hand.nextHandId },
      players: buildPlayers(startState, actions, streets, showdown, settlement, terminalKnown, hand.historyComplete, hand.fallbackParticipants),
      actions: actions,
      streets: streets,
      preflopRoles: roles,
      positionProvenance: positionProvenance || { schemaVersion: 1, status: 'unsupported', reason: 'position resolver unavailable', dealtPlayerCount: null, assignments: {}, evidence: {} },
      automaticRunout: buildAutomaticRunout(actions, streets, showdown, terminalKnown, hand.historyComplete),
      showdown: showdown,
      settlement: settlement,
      ambiguities: buildAmbiguities(hand, showdown, settlement, terminalObservation, shortEvidence),
      provenance: {
        source: 'live-websocket-merged-state',
        finalizationReason: details.reason || 'accepted production hand commit',
        finalizedAt: Number(details.timestamp || Date.now()),
        firstSourceSequence: startObservation ? startObservation.sourceSequence : null,
        lastSourceSequence: terminalObservation ? terminalObservation.sourceSequence : null,
        observationCount: observations.length,
        historyComplete: hand.historyComplete,
        recovered: hand.recovered,
        terminalEvidence: terminalKnown,
        eventNames: Array.from(new Set(observations.map(function (observation) { return observation.eventName; }).filter(Boolean))),
        evidenceFields: Array.from(fields).sort()
      }
    };
  }

  function finalize(state, handId, details) {
    details = details || {};
    if (!handId) return { finalized: false, reason: 'hand identity is required' };
    handId = String(handId);
    if (state.finalizedHandIds.has(handId)) {
      delete state.activeHands[handId];
      recordAttempt(state, { type: 'finalize', handId: handId, accepted: false, duplicate: true, previouslyFinalized: true, reason: details.reason || 'duplicate accepted production commit' });
      return { finalized: false, duplicate: true, previouslyFinalized: true, handId: handId };
    }
    var hand = state.activeHands[handId];
    if (!hand) {
      recordAttempt(state, { type: 'finalize', handId: handId, accepted: false, duplicate: false, reason: 'no live semantic observations exist for this hand' });
      return { finalized: false, duplicate: false, reason: 'no live semantic observations exist for this hand' };
    }
    if (details.fallbackHand) {
      hand.fallbackEvents = clone(details.fallbackHand.events || hand.fallbackEvents);
      hand.fallbackParticipants = Object.keys(details.fallbackHand.participants || {}).map(function (name) { return clone(details.fallbackHand.participants[name]); });
      if (details.fallbackHand.recovered && hand.exactRecoverySnapshotRestored !== true) {
        hand.recovered = true;
        hand.historyComplete = false;
      }
    }
    var record = buildRecord(hand, details);
    state.finalizedHandIds.add(handId);
    delete state.activeHands[handId];
    pushBounded(state.finalizedRecords, record, state.maxRecords);
    recordAttempt(state, { type: 'finalize', handId: handId, accepted: true, duplicate: false, reason: details.reason || 'accepted production commit', terminalEvidence: record.provenance.terminalEvidence, ambiguityCodes: record.ambiguities.map(function (ambiguity) { return ambiguity.code; }) });
    return { finalized: true, duplicate: false, handId: handId, record: clone(record) };
  }

  function discard(state, handId, details) {
    details = details || {};
    if (!handId) return { discarded: false, reason: 'hand identity is required' };
    handId = String(handId);
    var existed = Boolean(state.activeHands[handId]);
    delete state.activeHands[handId];
    recordAttempt(state, {
      type: 'discard',
      handId: handId,
      accepted: existed,
      duplicate: state.finalizedHandIds.has(handId),
      previouslyFinalized: state.finalizedHandIds.has(handId),
      reason: details.reason || 'production lifecycle discarded an unowned or incomplete hand'
    });
    return { discarded: existed, handId: handId, previouslyFinalized: state.finalizedHandIds.has(handId) };
  }

  function inspect(state) {
    return {
      schemaVersion: SCHEMA_VERSION,
      mode: 'production_shadow',
      bounds: { maxFinalizedRecords: state.maxRecords, maxObservationsPerHand: state.maxObservationsPerHand, maxFinalizationAttempts: state.maxAttempts },
      activeHands: Object.keys(state.activeHands).map(function (handId) {
        var hand = state.activeHands[handId];
        return { handId: hand.authoritativeHandId || hand.handId, lifecycleHandId: hand.handId, gameNumber: hand.gameNumber, observationCount: hand.observations.length, historyComplete: hand.historyComplete, recovered: hand.recovered, previouslyFinalized: state.finalizedHandIds.has(handId) };
      }),
      finalizedHandIds: Array.from(state.finalizedHandIds),
      finalizedRecords: clone(state.finalizedRecords),
      finalizationAttempts: clone(state.finalizationAttempts)
    };
  }

  // cHB may remain at the last wager after terminal <D> cleanup. It is not
  // a live price then. This comparison supplies no contribution/identity proof.
  function highestBetMatches(snapshot) {
    snapshot = snapshot || {};
    var street = phaseToStreet(snapshot.gT), bets = snapshot.tB;
    function amount(v) { return numeric(v) && v >= 0 && !Object.is(v, -0); }
    if (!street || street === 'terminal' || !amount(snapshot.cHB) || !isObject(bets)) return null;
    var values = Object.keys(bets).map(function (id) { return bets[id]; });
    if (!values.every(function (v) { return amount(v) || v === 'check' || v === CLEANUP_SENTINEL; })) return null;
    return Math.abs(snapshot.cHB - Math.max.apply(null, [0].concat(values.filter(amount)))) < 1e-8;
  }

  function liveBettingState(state, handId) {
    handId = handId === null || handId === undefined ? null : String(handId);
    var hand = handId && state.activeHands[handId];
    if (!hand || !hand.observations.length) return null;
    var observations = hand.observations.slice();
    var first = observations[0];
    var latest = observations[observations.length - 1];
    var startState = first.currentState || {};
    var currentState = latest.currentState || {};
    var actions = extractActions(observations, startState, hand.fallbackEvents);
    var totalContributions = {};
    actions.forEach(function (action) {
      if (action.playerId && numeric(action.amountBy) && action.amountBy >= 0) totalContributions[action.playerId] = Number(totalContributions[action.playerId] || 0) + action.amountBy;
    });
    var street = phaseToStreet(currentState.gT) || actions.length && actions[actions.length - 1].street || 'preflop';
    var bettingActive = street !== 'terminal';
    var tB = isObject(currentState.tB) ? currentState.tB : {};
    // PokerNow's network pot is collected chips ONLY. The current merged tB
    // contains uncollected wagers (including blinds and folded dead money).
    // Normalize here exactly once; consumers receive an inclusive pre-call pot.
    // Action history must not resurrect bets after <D> collection or a refund.
    var streetCommitments = {};
    Object.keys(tB).forEach(function (playerId) { streetCommitments[playerId] = numeric(tB[playerId]) && tB[playerId] >= 0 ? tB[playerId] : tB[playerId] === 'check' || tB[playerId] === CLEANUP_SENTINEL ? 0 : null; });
    var pendingCollection = 0;
    var previous = null;
    var accountingUncertain = hand.observationLimitReached === true;
    observations.forEach(function (observation) {
      var snapshot = observation.currentState || {};
      var bets = isObject(snapshot.tB) ? snapshot.tB : {};
      var valid = isObject(snapshot.tB) && numeric(snapshot.pot) && snapshot.pot >= 0 && Object.keys(bets).every(function (id) { return numeric(bets[id]) && bets[id] >= 0 || bets[id] === 'check' || bets[id] === CLEANUP_SENTINEL; });
      if (previous && phaseToStreet(snapshot.gT) !== 'terminal') {
        var removed = Object.keys(previous.tB || {}).reduce(function (sum, id) { return sum + Math.max(0, (numeric(previous.tB[id]) ? previous.tB[id] : 0) - (numeric(bets[id]) ? bets[id] : 0)); }, 0);
        if (removed > 0 && numeric(previous.pot)) pendingCollection = Math.max(pendingCollection, previous.pot + removed);
        // A pot decrease or a refund cannot be reconstructed from action sums.
        if (numeric(previous.pot) && numeric(snapshot.pot) && snapshot.pot < previous.pot) accountingUncertain = true;
      }
      if (valid && snapshot.pot >= pendingCollection) pendingCollection = 0;
      previous = snapshot;
    });
    var liveWagerTotal = Object.keys(streetCommitments).reduce(function (sum, id) { return sum + (streetCommitments[id] || 0); }, 0);
    var currentAccountingKnown = isObject(currentState.tB) && numeric(currentState.pot) && currentState.pot >= 0 && Object.keys(streetCommitments).every(function (id) { return streetCommitments[id] !== null; });
    // A joined-mid-hand action list is not complete hand contribution proof.
    // Only a retained blind start whose entire sum reconciles with the current
    // inclusive pot may authorize the capped short-call fallback.
    var contributionTotal = Object.keys(totalContributions).reduce(function (sum, id) { return sum + totalContributions[id]; }, 0);
    var totalsComplete = bettingActive && hand.historyComplete && phaseToStreet(startState.gT) === 'preflop' && startState.pot === 0 && startState.sBPI && startState.bBPI && currentAccountingKnown && !pendingCollection && !accountingUncertain && Math.abs(contributionTotal - currentState.pot - liveWagerTotal) < 1e-8;
    var playerIds = Array.from(new Set(Object.keys(currentState.players || {}).concat(Object.keys(tB), Object.keys(streetCommitments), Object.keys(totalContributions), currentState.iHPI || [])));
    return clone({
      handId: hand.authoritativeHandId || hand.handId,
      lifecycleHandId: hand.handId,
      street: street,
      actingPlayerId: bettingActive ? currentActor(currentState) : null,
      currentPot: bettingActive && currentAccountingKnown && !pendingCollection && !accountingUncertain ? currentState.pot + liveWagerTotal : null,
      potAccounting: 'inclusive-before-call',
      collectedPot: numeric(currentState.pot) ? currentState.pot : null,
      liveWagerTotal: bettingActive ? liveWagerTotal : null,
      potStateUncertain: !bettingActive || !currentAccountingKnown || pendingCollection > 0 || accountingUncertain,
      totalContributionsComplete: !!totalsComplete,
      players: playerIds.map(function (playerId) {
        var player = currentState.players && currentState.players[playerId] || {};
        var status = currentState.pGS && currentState.pGS[playerId];
        return {
          playerId: String(playerId),
          streetContribution: !bettingActive ? null : Object.prototype.hasOwnProperty.call(streetCommitments, playerId) ? streetCommitments[playerId] : 0,
          totalContribution: hand.historyComplete && numeric(totalContributions[playerId]) ? totalContributions[playerId] : null,
          stack: numeric(player.stack) ? player.stack : null,
          folded: status === 'fold',
          allIn: status === 'allIn',
          active: status !== 'fold' && status !== 'out',
          inHand: !Array.isArray(currentState.iHPI) || currentState.iHPI.map(String).includes(String(playerId))
        };
      }),
      evidence: { source: 'semantic-hand-ledger live merged observations', observationCount: observations.length, latestSourceSequence: latest.sourceSequence, actionCount: actions.length, fields: ['pot (collected only)', 'tB (uncollected wagers)', 'pITT/cPI', 'pGS', 'players.stack'] }
    });
  }

  var api = Object.freeze({
    SCHEMA_VERSION: SCHEMA_VERSION,
    AMBIGUITY_CODES: AMBIGUITY_CODES,
    createState: createState,
    syncFinalizedHandIds: syncFinalizedHandIds,
    seedRecoveredHand: seedRecoveredHand,
    activeHandSnapshot: activeHandSnapshot,
    restoreActiveHandSnapshot: restoreActiveHandSnapshot,
    observe: observe,
    finalizationReadiness: finalizationReadiness,
    verifiedPostedOpening: verifiedPostedOpening,
    suppliedCardEvidence: suppliedCardEvidence,
    closesBountyInterval: closesBountyInterval,
    statisticalCoverage: statisticalCoverage,
    finalize: finalize,
    discard: discard,
    liveBettingState: liveBettingState,
    highestBetMatches: highestBetMatches,
    inspect: inspect
  });
  root.PokerSemanticHandLedger = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
