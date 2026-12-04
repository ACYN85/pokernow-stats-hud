/* MV3 extension-origin owner for the career IndexedDB database. */
'use strict';

importScripts('runtimeScope.js');
var PNHUD_BUILD_ID = globalThis.PokerNowRuntimeScope && globalThis.PokerNowRuntimeScope.buildId || 'unavailable';

importScripts('stats.js', 'careerStatsAggregator.js', 'filteredStats.js', 'statEvidence.js', 'careerContributionStore.js', 'playerIdentity.js', 'playerIdentityValidation.js', 'playerIdentityEligibility.js', 'careerIndexedStore.js', 'careerBackupPolicy.js', 'careerBackup.js');
importScripts('playerIdentityStore.js');
var compatibilityRoomWriter = typeof PokerSessionRuntime === 'undefined' ? null :
  PokerSessionRuntime.createRoomWriter(chrome.storage.local, PokerCareerIndexedStore.outboxKey);
var compatibilityNoteWriter = typeof PokerPlayerNotesStore === 'undefined' ? null :
  PokerPlayerNotesStore.createWriter(chrome.storage.local);

function compatibilityRoomScope(sender) {
  if (!compatibilityRoomWriter || !PokerNowRuntimeScope.compatibilityOnly || !sender || sender.id !== chrome.runtime.id ||
      sender.frameId !== 0 || !sender.documentId || sender.documentLifecycle !== 'active' || !sender.tab ||
      !PokerNowRuntimeScope.isPokerNowGamePage(sender.url)) throw new Error('SESSION_WRITER_UNAUTHORIZED');
  var page = new URL(sender.url);
  var gameId = decodeURIComponent(page.pathname.split('/')[2]);
  var sessionKey = page.hostname + ':' + gameId;
  return { host: page.hostname, gameId: gameId, sessionKey: sessionKey,
    namespace: 'game:' + encodeURIComponent(sessionKey), documentId: sender.documentId };
}

var careerServicePromise = null;
var assignedNameStorePromise = null;
// Optional private cold-start owner. No production import, route, gate or
// persistence is installed here. Binding after bootstrap/replay started is
// refused: an old native/Chrome ACK cannot be enrolled retrospectively.
var careerLegacyWriterOwner = null;
var careerLegacyWriterAttempts = 0, careerLegacyWriterPending = 0, careerLegacyWriterUnresolved = 0;
function bindCareerLegacyWriterOwner(owner) {
  if (globalThis.PokerNowRuntimeScope.compatibilityOnly) throw new Error('COMPATIBILITY_LEGACY_WRITER_REQUIRED');
  if (careerLegacyWriterOwner) throw new Error('LEGACY_WRITER_OWNER_REUSE');
  if (!owner || typeof owner.run !== 'function' || typeof owner.isCurrent !== 'function') throw new Error('LEGACY_WRITER_OWNER_REQUIRED');
  if (careerLegacyWriterAttempts || careerLegacyWriterPending || careerLegacyWriterUnresolved) throw new Error('LEGACY_WRITER_COLD_START_REQUIRED');
  careerLegacyWriterOwner = owner;
}
function inspectCareerLegacyWriter() {
  return { bound: Boolean(careerLegacyWriterOwner), attempts: careerLegacyWriterAttempts,
    pending: careerLegacyWriterPending, unresolved: careerLegacyWriterUnresolved };
}
function runCareerLegacyWriter(operation) {
  careerLegacyWriterAttempts++; careerLegacyWriterPending++;
  function check() {
    if (careerLegacyWriterOwner && careerLegacyWriterOwner.isCurrent() !== true)
      throw Object.assign(new Error('LEGACY_WRITE_FENCED'), { code: 'LEGACY_WRITE_FENCED' });
  }
  var pending, started = false;
  try {
    check();
    function dispatch() {
      if (started) throw new Error('LEGACY_WRITER_DISPATCH_REUSED');
      started = true; check(); return operation();
    }
    pending = careerLegacyWriterOwner ? careerLegacyWriterOwner.run('storage-write', dispatch) : dispatch();
  } catch (error) { pending = Promise.reject(error); }
  return Promise.resolve(pending).then(function (value) {
    careerLegacyWriterPending--;
    try { if (!started) throw new Error('LEGACY_WRITER_DISPATCH_UNKNOWN'); check(); }
    catch (error) { careerLegacyWriterUnresolved++; throw error; }
    return value;
  }, function (error) { careerLegacyWriterPending--; careerLegacyWriterUnresolved++; throw error; });
}
var sessionProducerProtocolEnabled = false;
var sessionProducerProtocolBoundary = null;
if (sessionProducerProtocolEnabled) {
importScripts('sessionPublication.js', 'sessionLegacyMigration.js', 'sessionParticipationWitness.js', 'sessionAuthorityStore.js', 'sessionProducerCoordination.js', 'sessionFinalizedIntention.js', 'sessionQueueAssociation.js', 'sessionCheckpoint.js', 'sessionProducerProtocol.js', 'sessionProducerCoordinationStore.js', 'positionResolver.js', 'walkDetection.js', 'handFinalization.js', 'browserSourceEffects.js', 'browserSourceObserver.js', 'nativeSourceIssuer.js', 'nativeWaitingEffects.js', 'nativeWaitingStore.js', 'nativeSourceWorker.js');
globalThis.nativeSourceWorker = PokerNativeSourceWorker.install(chrome, { enabled: true, indexedDB: indexedDB });
}

// UI-N5 activation preparation. This literal gate is independent of Session authority.
var personManagementEnabled = false;
if (personManagementEnabled) {
importScripts('personAuthorization.js', 'playerIdentityLinkStore.js', 'playerIdentityCareer.js', 'playerIdentityCareerStore.js', 'playerIdentityCatalog.js', 'personAuthorityObservation.js');
PokerPersonAuthorization.install({ runtime: chrome.runtime, enabled: function () { return personManagementEnabled; }, model: PokerPlayerIdentity,
  openOwners: async function () {
    var owners = {};
    try {
      owners.identity = await PokerPlayerIdentityStore.open(indexedDB);
      owners.links = await PokerPlayerIdentityLinkStore.open(indexedDB);
      owners.reader = await PokerPlayerIdentityCareerStore.open(indexedDB);
      owners.catalog = await PokerPlayerIdentityCatalog.open(indexedDB);
      owners.observer = await PokerPersonAuthorityObservation.open(indexedDB);
      return owners;
    } catch (e) { Object.values(owners).forEach(function (o) { o.close(); }); throw e; }
  }
});
}
function producerProtocolBoundary() {
  if (!sessionProducerProtocolBoundary) sessionProducerProtocolBoundary = PokerSessionProducerProtocolBoundary.create({ enabled: true, indexedDB: indexedDB, extensionId: chrome.runtime.id });
  return sessionProducerProtocolBoundary;
}
function protectedOutboxRecoverySelected() {
  return sessionProducerProtocolEnabled && producerProtocolBoundary().preAcceptanceSelected();
}
function assignedNameStore() {
  if (!assignedNameStorePromise) assignedNameStorePromise = PokerPlayerIdentityStore.open(indexedDB).catch(function (error) { assignedNameStorePromise = null; throw error; });
  return assignedNameStorePromise;
}
async function notifyAssignedNamesChanged(revision) {
  // Tab IDs are available without requesting access to tab URLs or titles.
  try {
    var tabs = await chrome.tabs.query({});
    await Promise.all(tabs.map(function (tab) { return chrome.tabs.sendMessage(tab.id,
      { type: 'PNHUD_ASSIGNED_NAMES_CHANGED', identityRevision: revision }).catch(function () {}); }));
  } catch (_unavailable) { /* Opening an editor or Players always rereads DB5. */ }
}
var careerMutationQueue = Promise.resolve();
var careerRuntimeDiagnostics = { initializationDurationMs: null, lastAppendDurationMs: null, lastReplaceDurationMs: null, lastMergeDurationMs: null, retainedOutboxConflictCount:0 };
var SESSION_PROJECTION_ALARM = 'pnhud-career-session-projections';
var sessionProjectionDriverWork = null;
var sessionProjectionScheduleWork = null;
// Measured short/medium/long bursts: docs/V1_5_DERIVED_BACKFILL_THROUGHPUT.md.
// Admission stops at the deadline; an already-started atomic chunk may finish.
var DERIVED_BACKFILL_BUDGET_MS = 7500;
var DERIVED_BACKFILL_MAX_CHUNKS = 16;
// Native key-delete probe: 128 keys/batch, four low-priority admissions.
var DERIVED_CLEANUP_BUDGET_MS = 250;
var DERIVED_CLEANUP_MAX_BATCHES = 4;

async function derivedCleanupPending(service) {
  return Boolean(service.careerDerivedCleanupState && (await service.careerDerivedCleanupState()).pending);
}

function sessionProjectionNeedsWork(state) {
  return state.needsBackfill === undefined ? !state.ready : state.needsBackfill;
}
async function ensureSessionProjectionAlarm() {
  if (!chrome.alarms) return;
  if (!await chrome.alarms.get(SESSION_PROJECTION_ALARM))
    await chrome.alarms.create(SESSION_PROJECTION_ALARM, { delayInMinutes: 1, periodInMinutes: 1 });
}
// Arm the durable continuation before opening/working. A terminated worker has
// no lease to expire; the next alarm/wake resumes the native checkpoint.
function scheduleSessionProjectionWork() {
  if (!chrome.alarms) return Promise.resolve();
  if (sessionProjectionScheduleWork) return sessionProjectionScheduleWork;
  sessionProjectionScheduleWork = queueCareerMutation(async function () {
    await ensureSessionProjectionAlarm();
    var service = await careerService(), state = await service.careerSessionProjectionState();
    var memberships = await service.careerHandMembershipState();
    if (!sessionProjectionNeedsWork(state) && !sessionProjectionNeedsWork(memberships) && !await derivedCleanupPending(service)) await chrome.alarms.clear(SESSION_PROJECTION_ALARM);
  }).finally(function () { sessionProjectionScheduleWork = null; });
  return sessionProjectionScheduleWork;
}
function driveCareerSessionProjections() {
  if (sessionProjectionDriverWork) return sessionProjectionDriverWork;
  sessionProjectionDriverWork = (async function () {
    var service;
    // Leave the periodic alarm armed before any work; never defer continuation
    // creation until an in-memory burst finishes. Bootstrap has its own cost.
    await queueCareerMutation(async function () { await ensureSessionProjectionAlarm(); service = await careerService(); });
    var started = monotonicNow(), chunks = 0;
    while (chunks < DERIVED_BACKFILL_MAX_CHUNKS && monotonicNow() - started < DERIVED_BACKFILL_BUDGET_MS) {
      var worked = await queueCareerMutation(async function () {
        // Re-read after queued appends/Restore/removal, never trust last iteration.
        var state = await service.careerSessionProjectionState(), memberships = await service.careerHandMembershipState();
        var sessionsNeedWork = sessionProjectionNeedsWork(state), membershipsNeedWork = sessionProjectionNeedsWork(memberships);
        if ((!sessionsNeedWork && !membershipsNeedWork) || monotonicNow() - started >= DERIVED_BACKFILL_BUDGET_MS) return false;
        // Least durable chunk progress goes first, Session wins ties. Restarted
        // generations start at zero. This survives worker loss, including wakes
        // that can afford only one chunk, without an in-memory turn or lease.
        var sessionChunks = state.status === 'building' && !state.restartRequired ? state.chunks || 0 : 0;
        var membershipChunks = memberships.status === 'building' && !memberships.restartRequired ? memberships.chunks || 0 : 0;
        if (sessionsNeedWork && (!membershipsNeedWork || sessionChunks <= membershipChunks))
          await service.backfillCareerSessionProjections({ maxChunks: 1, chunkGroups: 128,
            restart: Boolean(state.restartRequired || state.status === 'ready' || state.status === 'invalid') });
        else await service.backfillCareerHandMemberships({ maxChunks: 1, chunkGroups: 128, restart: Boolean(memberships.restartRequired) });
        return true;
      });
      if (!worked) break;
      chunks += 1;
      // Release queue ownership and give message/alarm tasks a turn each chunk.
      await new Promise(function (resolve) { setTimeout(resolve, 0); });
    }
    // A wake that rebuilt anything yields cleanup until another opportunity.
    // Each cleanup admission rechecks readiness after queued mutations.
    var cleanupStarted = monotonicNow(), cleanupBatches = 0, cleanupDeleted = 0;
    if (chunks === 0 && service.cleanupCareerDerivedNamespaces) {
      while (cleanupBatches < DERIVED_CLEANUP_MAX_BATCHES && monotonicNow() - cleanupStarted < DERIVED_CLEANUP_BUDGET_MS) {
        var cleanup = await queueCareerMutation(async function () {
          var state = await service.careerSessionProjectionState(), memberships = await service.careerHandMembershipState();
          if (sessionProjectionNeedsWork(state) || sessionProjectionNeedsWork(memberships) ||
              monotonicNow() - cleanupStarted >= DERIVED_CLEANUP_BUDGET_MS) return null;
          if (!await derivedCleanupPending(service) || monotonicNow() - cleanupStarted >= DERIVED_CLEANUP_BUDGET_MS) return null;
          return service.cleanupCareerDerivedNamespaces();
        });
        if (!cleanup) break;
        cleanupBatches += 1; cleanupDeleted += cleanup.deleted;
        await new Promise(function (resolve) { setTimeout(resolve, 0); });
        if (!cleanup.pending) break;
      }
    }
    // The readiness check and alarm cleanup serialize with mutations too.
    return queueCareerMutation(async function () {
      var state = await service.careerSessionProjectionState(), memberships = await service.careerHandMembershipState();
      var remaining = sessionProjectionNeedsWork(state) || sessionProjectionNeedsWork(memberships) || await derivedCleanupPending(service);
      if (chrome.alarms && !remaining) await chrome.alarms.clear(SESSION_PROJECTION_ALARM);
      return Object.assign({}, state, { handMemberships: memberships, cleanupBurst: { batches: cleanupBatches, deleted: cleanupDeleted, elapsedMs: monotonicNow() - cleanupStarted }, backfillBurst: {
        chunks: chunks, elapsedMs: monotonicNow() - started,
        stopReason: !remaining ? 'complete' : chunks >= DERIVED_BACKFILL_MAX_CHUNKS ? 'chunks' : 'deadline'
      } });
    });
  })().finally(function () { sessionProjectionDriverWork = null; });
  return sessionProjectionDriverWork;
}

function monotonicNow() { return typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now(); }
function queueCareerMutation(operation) {
  var pending = careerMutationQueue.then(operation);
  careerMutationQueue = pending.catch(function () {});
  return pending;
}

async function readCareerBootstrapStorage() {
  var databaseComplete = await PokerCareerIndexedStore.hasCompleteDatabase(indexedDB);
  var markerResult = await chrome.storage.local.get([PokerCareerIndexedStore.MIGRATION_MARKER_KEY]);
  if (!databaseComplete) {
    return chrome.storage.local.get(null);
  }
  if (typeof chrome.storage.local.getKeys !== 'function') return chrome.storage.local.get(null);
  var keys = await chrome.storage.local.getKeys();
  var outboxKeys = keys.filter(function (key) { return key.indexOf(PokerCareerIndexedStore.OUTBOX_PREFIX) === 0; });
  if (!outboxKeys.length) return markerResult;
  return Object.assign(markerResult, await chrome.storage.local.get(outboxKeys));
}

async function replayCareerOutbox(service) {
  return runCareerLegacyWriter(async function () {
  if (typeof chrome.storage.local.getKeys !== 'function') return;
  var keys = await chrome.storage.local.getKeys();
  var outboxKeys = keys.filter(function (key) { return key.indexOf(PokerCareerIndexedStore.OUTBOX_PREFIX) === 0; });
  if (!outboxKeys.length) return;
  var saved = await chrome.storage.local.get(outboxKeys);
  var pending = PokerCareerIndexedStore.outboxRecords(saved);
  if (pending.length && protectedOutboxRecoverySelected()) throw new Error('PRE_ACCEPTANCE_OUTBOX_RECOVERY_SUSPENDED');
  for (var index = 0; index < pending.length; index += 1) {
    var result = await service.append(pending[index].record);
    if (!result.accepted && !result.duplicate) throw new Error('Pending Career outbox record was rejected before data management: ' + result.reason);
    await chrome.storage.local.remove(pending[index].key);
  }
  if (pending.length) scheduleSessionProjectionWork().catch(function () {});
  });
}

async function initializeCareerService() {
  return runCareerLegacyWriter(async function () {
  var startedAt = monotonicNow();
  var saved = await readCareerBootstrapStorage();
  var service = await PokerCareerIndexedStore.createIndexedService(indexedDB, saved, {
    initializedAt: Date.now(),
    buildId: PNHUD_BUILD_ID
  });
  var pending = PokerCareerIndexedStore.outboxRecords(saved);
  // An explicitly selected protected producer may inspect old obligations, but
  // a worker restart never acquires its once-only first-delivery authorization.
  careerRuntimeDiagnostics.retainedOutboxConflictCount=0;
  for (var index = 0; index < pending.length && !protectedOutboxRecoverySelected(); index += 1) {
    var result = await service.append(pending[index].record);
    // Valid but contradictory originals remain in the original outbox. They
    // cannot overwrite Career or silently disappear, but need not block reads
    // and unrelated valid hands. Data export/publication keeps its strict drain.
    if(result.conflict===true && !result.accepted && !result.duplicate){careerRuntimeDiagnostics.retainedOutboxConflictCount++;continue;}
    if (!result.accepted && !result.duplicate) throw new Error('Pending career outbox record was rejected: ' + result.reason);
    await chrome.storage.local.remove(pending[index].key);
  }
  var markerUpdate = {};
  markerUpdate[PokerCareerIndexedStore.MIGRATION_MARKER_KEY] = {
    state: 'complete',
    storageSchemaVersion: PokerCareerIndexedStore.STORAGE_SCHEMA_VERSION,
    completedAt: Date.now(),
    backend: 'extension-service-worker-indexeddb'
  };
  await chrome.storage.local.set(markerUpdate);
  careerRuntimeDiagnostics.initializationDurationMs = Math.round((monotonicNow() - startedAt) * 100) / 100;
  return service;
  });
}

function careerService() {
  if (!careerServicePromise) {
    careerServicePromise = initializeCareerService().catch(function (error) {
      careerServicePromise = null;
      throw error;
    });
  }
  return careerServicePromise;
}

async function careerLedgerInfoWithBackupPolicy(service) {
  var info=PokerCareerBackupPolicy.withDiagnostics(await service.careerLedgerInfo());
  info.retainedOutboxConflictCount=careerRuntimeDiagnostics.retainedOutboxConflictCount;
  return info;
}

async function requireSupportedCareerExport(service) {
  var info = await careerLedgerInfoWithBackupPolicy(service);
  if (!info.backupSizePolicy.allowed) throw PokerCareerBackupPolicy.limitError('export', info.backupSizePolicy);
  return info;
}

function requireSupportedValidatedBackup(operation, validated) {
  var summary = validated && validated.summary || {};
  var preflight = PokerCareerBackupPolicy.exportPreflight({
    physicalRecordCount: summary.physicalRecordCount,
    activeRecordCount: summary.activeRecordCount
  });
  if (!preflight.allowed) throw PokerCareerBackupPolicy.limitError(operation, preflight);
  return preflight;
}

function requireSupportedBackupClaim(operation, backup) {
  var integrity = backup && backup.integrity;
  if (!integrity || !Number.isInteger(integrity.physicalRecordCount) || integrity.physicalRecordCount < 0) return null;
  var preflight = PokerCareerBackupPolicy.exportPreflight({
    physicalRecordCount: integrity.physicalRecordCount,
    activeRecordCount: integrity.activeRecordCount
  });
  if (!preflight.allowed) throw PokerCareerBackupPolicy.limitError(operation, preflight);
  return preflight;
}

async function exactMergedBackupPreflight(currentBackup, mergePlan) {
  var mergedBackup = await PokerCareerBackup.createBackup({
    careerStorageSchemaVersion: currentBackup.careerStorageSchemaVersion,
    recordSchemaVersion: currentBackup.recordSchemaVersion,
    aggregateSchemaVersion: currentBackup.aggregateSchemaVersion,
    metadata: mergePlan.careerMetadata,
    records: mergePlan.records
  }, crypto);
  var exact = PokerCareerBackupPolicy.serializedPreflight(mergedBackup);
  return Object.assign({}, exact, {
    physicalRecordCount: mergePlan.summary.mergedPhysicalRecordCount,
    activeRecordCount: mergedBackup.integrity.activeRecordCount
  });
}

async function careerSnapshotForRemoval(service, request) {
  var exported = await service.exportCareer();
  var currentDigest = await PokerCareerBackup.digestCareerExport(exported, crypto);
  var plan = PokerCareerIndexedStore.sessionRemovalPlan(exported.records, request);
  var token = JSON.stringify({
    currentDigest: currentDigest,
    namespace: plan.namespace,
    historicalSessionId: plan.historicalSessionId,
    sessionHandIds: plan.sessionHandIds,
    logicalHandKeys: plan.logicalHandKeys,
    physicalFingerprints: plan.physicalFingerprints
  });
  return { exported: exported, currentDigest: currentDigest, plan: plan, token: token };
}

function removalPreview(snapshot) {
  var plan = snapshot.plan;
  return {
    currentDigest: snapshot.currentDigest,
    confirmationToken: snapshot.token,
    sessionHandCount: plan.sessionHandCount,
    matchedSessionHandCount: plan.matchedSessionHandIds.length,
    unmatchedSessionHandCount: plan.unmatchedSessionHandIds.length,
    logicalHandCount: plan.logicalHandCount,
    physicalRecordCount: plan.physicalRecordCount,
    affectedPlayerCount: plan.affectedPlayerIds.length,
    affectedPlayerIds: plan.affectedPlayerIds
  };
}

async function careerSnapshotForHistoricalDeletion(service, sessionId) {
  var exported = await service.exportCareer();
  var currentDigest = await PokerCareerBackup.digestCareerExport(exported, crypto);
  var plan = PokerCareerIndexedStore.historicalSessionDeletionPlan(exported.records, sessionId);
  return { currentDigest: currentDigest, plan: plan, token: currentDigest + ':delete:' + plan.sessionId };
}

async function trustedHistoricalDeletionCurrentIds(plan) {
  var namespaces = plan.namespaces || [];
  if (!namespaces.length) throw new Error('Cannot establish the live Session identity for historical deletion');
  var keys = namespaces.map(function (entry) { return 'pokerNowHudSessionMeta:game:' + encodeURIComponent(entry.host + ':' + entry.gameId); });
  var saved = await chrome.storage.local.get(keys);
  return namespaces.map(function (entry, index) {
    var meta = saved[keys[index]]; var expectedKey = entry.host + ':' + entry.gameId;
    if (!meta || meta.gameId !== entry.gameId || meta.sessionKey !== expectedKey ||
        typeof meta.historicalSessionId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(meta.historicalSessionId))
      throw new Error('Cannot establish the live Session identity for historical deletion; open that game before retrying');
    return meta.historicalSessionId;
  });
}

function historicalDeletionPreview(snapshot, currentIds) {
  var plan = snapshot.plan;
  return {
    sessionId: plan.sessionId, startedAt: plan.startedAt, endedAt: plan.endedAt,
    provenanceStatus: plan.provenanceStatus, logicalHandCount: plan.logicalHandCount,
    physicalRecordCount: plan.physicalRecordCount, tableSizeHands: plan.tableSizeHands,
    affectedPlayers: plan.affectedPlayers, affectedPlayerCount: plan.affectedPlayers.length,
    isCurrentCanonicalSession: currentIds.indexOf(plan.sessionId) >= 0,
    blocked: currentIds.indexOf(plan.sessionId) >= 0,
    blockingReason: currentIds.indexOf(plan.sessionId) >= 0 ? 'Use Remove Current Session from Career & Reset for the live Session' : null,
    currentDigest: snapshot.currentDigest, confirmationToken: snapshot.token
  };
}

var allowedMethods = Object.freeze({
  careerStats: true,
  careerStatsFiltered: true,
  careerDashboardStats: true,
  careerTrendStats: true,
  careerHudStats: true,
  careerPlayers: true,
  careerPlayerSummaries: true,
  careerSessionProjectionState: true,
  careerHandMembershipState: true,
  backfillCareerHandMemberships: true,
  readCareerHandMemberships: true,
  backfillCareerSessionProjections: true,
  readCareerSessionProjections: true,
  getCareerSessionCsv: true,
  validateCareerSessionCsv: true,
  readCareerSessionProjectionPage: true,
  careerLedgerInfo: true,
  careerPlayerRecordInfo: true,
  recentCareerRecords: true,
  listCareerSessions: true,
  listCareerSessionsForPlayer: true,
  getCareerSession: true,
  getCareerSessionRecords: true,
  listCareerSessionPlayerSummaries: true,
  getCareerSessionPlayerStats: true,
  getCareerRecentPlayerStats: true,
  getCareerRecentVsCareer: true,
  getCareerRecentBatch: true,
  getCareerPlayerSessionTrend: true,
  rebuildCareerStats: true,
  exportCareer: true
});

async function measuredCareerQueries(service, playerId) {
  async function measured(name, operation) { var started = monotonicNow(); var value = await operation(); return { name: name, durationMs: Math.round((monotonicNow() - started) * 100) / 100, value: value }; }
  var ledger = await measured('careerLedgerInfo', function () { return service.careerLedgerInfo(); });
  var effectivePlayerId = playerId || null;
  if (!effectivePlayerId) {
    var playersForIdentity = await service.careerPlayers();
    effectivePlayerId = playersForIdentity[0] && playersForIdentity[0].playerId || null;
  }
  var diagnosticStats = typeof service.careerStatsDiagnostic === 'function' ? function () { return service.careerStatsDiagnostic(effectivePlayerId); } : function () { return service.careerStats(effectivePlayerId).then(function (player) { return { player: player, cacheHit: null, rebuiltFromPlayerIndex: null }; }); };
  var first = effectivePlayerId ? await measured('careerStatsFirstCall', diagnosticStats) : null;
  var second = effectivePlayerId ? await measured('careerStatsSecondCall', diagnosticStats) : null;
  var players = await measured('careerPlayers', function () { return service.careerPlayers(); });
  var recent = await measured('recentCareerRecords', function () { return service.recentCareerRecords(10); });
  return {
    environment: 'actual-extension-runtime',
    measuredAt: Date.now(),
    playerId: effectivePlayerId,
    databaseInitializationDurationMs: careerRuntimeDiagnostics.initializationDurationMs,
    lastIncrementalAppendDurationMs: careerRuntimeDiagnostics.lastAppendDurationMs,
    lastReplaceDurationMs: careerRuntimeDiagnostics.lastReplaceDurationMs,
    operations: [ledger, first, second, players, recent].filter(Boolean).map(function (entry) { return { name: entry.name, durationMs: entry.durationMs, resultCount: Array.isArray(entry.value) ? entry.value.length : null, cacheHit: entry.value && Object.prototype.hasOwnProperty.call(entry.value, 'cacheHit') ? entry.value.cacheHit : null, rebuiltFromPlayerIndex: entry.value && Object.prototype.hasOwnProperty.call(entry.value, 'rebuiltFromPlayerIndex') ? entry.value.rebuiltFromPlayerIndex : null }; })
  };
}

chrome.runtime.onMessage.addListener(function (message, sender, sendResponse) {
  if (message && message.type === 'PNHUD_COMPATIBILITY_NOTE_WRITE_V1') {
    Promise.resolve().then(function () {
      compatibilityRoomScope(sender);
      if (!compatibilityNoteWriter) throw Error('PLAYER_NOTE_WRITER_UNAVAILABLE');
      return compatibilityNoteWriter(message);
    }).then(function (value) { sendResponse({ ok: true, value: value }); },
      function (error) { sendResponse({ ok: false, code: error.code || null }); });
    return true;
  }
  if (message && message.type === 'PNHUD_COMPATIBILITY_SESSION_WRITE_V1') {
    Promise.resolve().then(function () {
      var scope = compatibilityRoomScope(sender);
      if (message.careerRecords && (!Array.isArray(message.careerRecords) ||
          message.careerRecords.some(function (record) { return Boolean(PokerCareerStatsAggregator.validateRecord(record)); })))
        throw new Error('SESSION_INVALID_CAREER_CONTRIBUTION');
      return compatibilityRoomWriter.submit(scope, message);
    }).then(function (value) { sendResponse({ ok: true, value: value }); },
      function (error) { sendResponse({ ok: false, error: String(error.message || error) }); });
    return true;
  }
  if (message && message.type === 'PNHUD_OPEN_PERSON_MANAGEMENT_V1') {
    if (!personManagementEnabled) { sendResponse({ ok: false, code: 'PERSON_FEATURE_DISABLED' }); return false; }
    if (!sender || sender.id !== chrome.runtime.id || sender.frameId !== 0 || sender.documentLifecycle !== 'active' || !sender.tab ||
        !globalThis.PokerNowRuntimeScope.isPokerNowGamePage(sender.url) || Object.keys(message).join(',') !== 'type') {
      sendResponse({ ok: false, code: 'PERSON_UNAUTHORIZED' }); return false;
    }
    // Opening the extension page grants no consent or mutation authority.
    chrome.tabs.create({ url: chrome.runtime.getURL('personManagement.html'), openerTabId: sender.tab.id }).then(function () { sendResponse({ ok: true }); }, function () { sendResponse({ ok: false, code: 'PERSON_OPEN_FAILED' }); });
    return true;
  }
  if (message && message.type === 'PNHUD_DORMANT_SESSION_PRODUCER_V1') {
    if (!sessionProducerProtocolEnabled) { sendResponse({ ok: false, error: 'PRODUCER_PROTOCOL_INACTIVE', code: 'PRODUCER_PROTOCOL_INACTIVE' }); return false; }
    producerProtocolBoundary().handle(message, sender).then(function (value) { sendResponse({ ok: true, value: value }); },
      function (error) { sendResponse({ ok: false, error: String(error.message || error), code: error.code || null }); });
    return true;
  }
  if (!message || message.type !== PokerCareerIndexedStore.MESSAGE_TYPE) return false;
  (async function () {
    if (['readAssignedNames', 'readPlayerAssignedName', 'setPlayerAssignedName'].indexOf(message.method) >= 0) {
      if (!sender || sender.id !== chrome.runtime.id || !sender.tab ||
          !globalThis.PokerNowRuntimeScope.isPokerNowGamePage(sender.url))
        throw new Error('Assigned names are available only to the PokerNow HUD');
      var args = message.args;
      var count = message.method === 'readAssignedNames' ? 0 : message.method === 'readPlayerAssignedName' ? 1 : 3;
      if (!Array.isArray(args) || args.length !== count) throw new Error('Invalid assigned-name request');
      if (count) PokerPlayerIdentity.rawId(args[0]);
      var names = await assignedNameStore();
      if (message.method === 'readAssignedNames') return names.readAssignedNames();
      if (message.method === 'readPlayerAssignedName') return names.readPlayerAssignedName(args[0]);
      return queueCareerMutation(async function () {
        var value = await names.setPlayerAssignedName(args[0], args[1], args[2]);
        await notifyAssignedNamesChanged(value.identityRevision);
        return value;
      });
    }
    if (message.method === 'openBackupV2Page') {
      var pages = { export: 'careerBackupV2Transfer.html', import: 'careerBackupV2Import.html' };
      var action = message.args && message.args[0];
      var page = Object.prototype.hasOwnProperty.call(pages, action) && pages[action];
      if (!page || !sender || sender.id !== chrome.runtime.id || !sender.tab ||
          !globalThis.PokerNowRuntimeScope.isPokerNowGamePage(sender.url))
        throw new Error('Backup v2 pages can only be opened from PokerNow Settings');
      await chrome.tabs.create({ url: chrome.runtime.getURL(page), openerTabId: sender.tab.id });
      return { opened: true };
    }
    if (['getCareerSessionCsv', 'validateCareerSessionCsv'].indexOf(message.method) >= 0) {
      if (!sender || sender.id !== chrome.runtime.id || !sender.tab || !globalThis.PokerNowRuntimeScope.isPokerNowGamePage(sender.url) ||
          !Array.isArray(message.args) || message.args.length !== 1)
        throw new Error('Session analysis export is available only from the PokerNow HUD with one selected saved Session.');
    }
    var service = await careerService();
    if (message.method === 'prepareBackupV2Publication') {
      if (!sender || sender.id !== chrome.runtime.id || !(sender.url === chrome.runtime.getURL('careerBackupV2Import.html') || globalThis.PokerNowRuntimeScope.compatibilityPersonPolicy === 'manual-opaque-ledger-v1' && sender.url === chrome.runtime.getURL('personManagement.html')))
        throw new Error('Backup v2 publication preparation is internal only');
      return queueCareerMutation(async function () { await replayCareerOutbox(service); await ensureSessionProjectionAlarm(); return { outboxReplayed: true }; });
    }
    if (message.method === 'driveCareerSessionProjections') return driveCareerSessionProjections();
    if (message.method === 'backfillCareerSessionProjections') return queueCareerMutation(function () { return service.backfillCareerSessionProjections(message.args && message.args[0]); });
    if (message.method === 'backfillCareerHandMemberships') return queueCareerMutation(function () { return service.backfillCareerHandMemberships(message.args && message.args[0]); });
    if (message.method === 'initialize' || message.method === 'careerLedgerInfo') return careerLedgerInfoWithBackupPolicy(service);
    if (message.method === 'append') return queueCareerMutation(async function () { var started = monotonicNow(); try { return await service.append(message.args && message.args[0]); } finally { careerRuntimeDiagnostics.lastAppendDurationMs = Math.round((monotonicNow() - started) * 100) / 100; } });
    if (message.method === 'exportCareerBackup') return queueCareerMutation(async function () {
      await replayCareerOutbox(service); await requireSupportedCareerExport(service);
      var backup = await PokerCareerBackup.createBackup(await service.exportCareer(), crypto);
      var serialized = PokerCareerBackupPolicy.serializedPreflight(backup);
      if (!serialized.allowed) throw PokerCareerBackupPolicy.limitError('export', serialized);
      return backup;
    });
    if (message.method === 'validateCareerBackup') return (await PokerCareerBackup.validateBackup(message.args && message.args[0], crypto)).summary;
    if (message.method === 'prepareCareerImport') return queueCareerMutation(async function () {
      await replayCareerOutbox(service);
      requireSupportedBackupClaim('import', message.args && message.args[0]);
      var imported = await PokerCareerBackup.validateBackup(message.args && message.args[0], crypto);
      await requireSupportedCareerExport(service);
      var currentBackup = await PokerCareerBackup.createBackup(await service.exportCareer(), crypto);
      var plan = PokerCareerBackup.mergeValidatedBackups({ records: currentBackup.records, careerMetadata: currentBackup.careerMetadata }, imported);
      var mergedPreflight = PokerCareerBackupPolicy.exportPreflight({ physicalRecordCount: plan.summary.mergedPhysicalRecordCount, activeRecordCount: plan.activeRecords && plan.activeRecords.length || 0 });
      if (plan.ok && !mergedPreflight.allowed) throw PokerCareerBackupPolicy.limitError('import', mergedPreflight);
      if (plan.ok) {
        mergedPreflight = await exactMergedBackupPreflight(currentBackup, plan);
        if (!mergedPreflight.allowed) throw PokerCareerBackupPolicy.limitError('import', mergedPreflight);
      }
      return {
        canImport: plan.ok,
        reason: plan.ok ? null : plan.reason,
        candidatePayloadDigest: imported.summary.payloadDigest,
        candidate: imported.summary,
        currentPayloadDigest: currentBackup.integrity.payloadDigest,
        summary: plan.summary,
        mergedSizePolicy: mergedPreflight
      };
    });
    if (message.method === 'mergeCareerBackup') return queueCareerMutation(async function () {
      await replayCareerOutbox(service);
      requireSupportedBackupClaim('import', message.args && message.args[0]);
      var importedPlan = await PokerCareerBackup.validateBackup(message.args && message.args[0], crypto);
      var confirmation = message.args && message.args[1];
      await requireSupportedCareerExport(service);
      var liveBackup = await PokerCareerBackup.createBackup(await service.exportCareer(), crypto);
      var mergePlan = PokerCareerBackup.mergeValidatedBackups({ records: liveBackup.records, careerMetadata: liveBackup.careerMetadata }, importedPlan);
      var combinedPreflight = PokerCareerBackupPolicy.exportPreflight({ physicalRecordCount: mergePlan.summary.mergedPhysicalRecordCount, activeRecordCount: mergePlan.activeRecords && mergePlan.activeRecords.length || 0 });
      if (!mergePlan.ok) throw new Error(mergePlan.reason);
      if (!combinedPreflight.allowed) throw PokerCareerBackupPolicy.limitError('import', combinedPreflight);
      combinedPreflight = await exactMergedBackupPreflight(liveBackup, mergePlan);
      if (!combinedPreflight.allowed) throw PokerCareerBackupPolicy.limitError('import', combinedPreflight);
      if (!confirmation || confirmation.mode !== 'merge' || confirmation.confirmed !== true || confirmation.expectedPayloadDigest !== importedPlan.summary.payloadDigest || confirmation.expectedCurrentPayloadDigest !== liveBackup.integrity.payloadDigest) throw new Error('Career import requires explicit candidate-and-current digest-bound confirmation');
      var mergeStarted = monotonicNow();
      try {
        await service.mergeCareerRecords(mergePlan.records, mergePlan.careerMetadata, { backupFormatVersion: importedPlan.summary.backupFormatVersion, payloadDigest: importedPlan.summary.payloadDigest, restoredAt: Date.now() });
        return { merged: true, summary: mergePlan.summary, ledgerInfo: await service.careerLedgerInfo() };
      } finally { careerRuntimeDiagnostics.lastMergeDurationMs = Math.round((monotonicNow() - mergeStarted) * 100) / 100; }
    });
    if (message.method === 'prepareCareerRestore') return queueCareerMutation(async function () {
      await replayCareerOutbox(service);
      requireSupportedBackupClaim('restore', message.args && message.args[0]);
      var candidatePlan = await PokerCareerBackup.validateBackup(message.args && message.args[0], crypto);
      requireSupportedValidatedBackup('restore', candidatePlan);
      await requireSupportedCareerExport(service);
      var currentBackup = await PokerCareerBackup.createBackup(await service.exportCareer(), crypto);
      return { candidate: candidatePlan.summary, current: {
        payloadDigest: currentBackup.integrity.payloadDigest,
        physicalRecordCount: currentBackup.integrity.physicalRecordCount,
        activeRecordCount: currentBackup.integrity.activeRecordCount,
        playerCount: currentBackup.integrity.playerCount,
        careerTrackingStartedAt: currentBackup.careerMetadata.careerTrackingStartedAt
      } };
    });
    if (message.method === 'replaceCareerBackup') {
      return queueCareerMutation(async function () {
        await replayCareerOutbox(service);
        requireSupportedBackupClaim('restore', message.args && message.args[0]);
        var plan = await PokerCareerBackup.validateBackup(message.args && message.args[0], crypto);
        requireSupportedValidatedBackup('restore', plan);
        var confirmation = message.args && message.args[1];
        await requireSupportedCareerExport(service);
        var currentBackup = await PokerCareerBackup.createBackup(await service.exportCareer(), crypto);
        if (!confirmation || confirmation.mode !== 'replace' || confirmation.confirmed !== true || confirmation.expectedPayloadDigest !== plan.summary.payloadDigest || confirmation.expectedCurrentPayloadDigest !== currentBackup.integrity.payloadDigest) throw new Error('Career replacement requires explicit candidate-and-current digest-bound confirmation');
        var started = monotonicNow();
        try {
          await service.replaceCareerRecords(plan.records, plan.careerMetadata, { backupFormatVersion: plan.summary.backupFormatVersion, payloadDigest: plan.summary.payloadDigest, restoredAt: Date.now() });
          return { replaced: true, summary: plan.summary, ledgerInfo: await service.careerLedgerInfo() };
        } finally { careerRuntimeDiagnostics.lastReplaceDurationMs = Math.round((monotonicNow() - started) * 100) / 100; }
      });
    }
    if (message.method === 'prepareCareerSessionRemoval') return queueCareerMutation(async function () {
      await replayCareerOutbox(service);
      return removalPreview(await careerSnapshotForRemoval(service, message.args && message.args[0]));
    });
    if (message.method === 'removeCareerSession') return queueCareerMutation(async function () {
      var request = message.args && message.args[0]; var confirmation = message.args && message.args[1];
      await replayCareerOutbox(service);
      var snapshot = await careerSnapshotForRemoval(service, request);
      if (!confirmation || confirmation.mode !== 'remove-current-session' || confirmation.confirmed !== true || confirmation.expectedCurrentDigest !== snapshot.currentDigest || confirmation.expectedConfirmationToken !== snapshot.token) throw new Error('Career Session removal requires explicit current-digest-bound confirmation');
      var result = snapshot.plan.logicalHandKeys.length
        ? await service.removeCareerHandKeys(snapshot.plan.logicalHandKeys)
        : { removed: false, logicalHandCount: 0, physicalRecordCount: 0, affectedPlayerIds: [] };
      return { removed: result.removed, preview: removalPreview(snapshot), result: result, ledgerInfo: await service.careerLedgerInfo() };
    });
    if (message.method === 'prepareCareerHistoricalSessionDeletion') return queueCareerMutation(async function () {
      await replayCareerOutbox(service);
      var args = message.args || [];
      var snapshot = await careerSnapshotForHistoricalDeletion(service, args[0]);
      return historicalDeletionPreview(snapshot, await trustedHistoricalDeletionCurrentIds(snapshot.plan));
    });
    if (message.method === 'deleteCareerHistoricalSession') return queueCareerMutation(async function () {
      await replayCareerOutbox(service);
      var args = message.args || []; var sessionId = args[0]; var confirmation = args[1];
      var snapshot = await careerSnapshotForHistoricalDeletion(service, sessionId);
      if ((await trustedHistoricalDeletionCurrentIds(snapshot.plan)).indexOf(snapshot.plan.sessionId) >= 0)
        throw new Error('Use Remove Current Session from Career & Reset for the live Session');
      if (!confirmation || confirmation.mode !== 'delete-historical-session' || confirmation.confirmed !== true ||
          confirmation.expectedCurrentDigest !== snapshot.currentDigest || confirmation.expectedConfirmationToken !== snapshot.token)
        throw new Error('Historical Session deletion requires explicit current-digest-bound confirmation');
      var result = await service.removeCareerHandKeys(snapshot.plan.logicalHandKeys, snapshot.plan.physicalFingerprints);
      if (!result.removed) throw new Error('Historical Session no longer has authoritative Career hands');
      return { deleted: true, sessionId: snapshot.plan.sessionId,
        deletedLogicalHands: result.logicalHandCount, deletedPhysicalRecords: result.physicalRecordCount,
        affectedPlayers: snapshot.plan.affectedPlayers, affectedPlayerIds: result.affectedPlayerIds,
        mutationRevision: snapshot.token };
    });
    if (message.method === 'careerRuntimeTimings') return measuredCareerQueries(service, message.args && message.args[0]);
    if (message.method === 'exportCareer') { await requireSupportedCareerExport(service); return service.exportCareer(); }
    if (!allowedMethods[message.method] || typeof service[message.method] !== 'function') throw new Error('Unsupported career service method: ' + String(message.method));
    return service[message.method].apply(service, Array.isArray(message.args) ? message.args : []);
  })().then(function (value) {
    if (['append', 'replaceCareerBackup', 'mergeCareerBackup', 'removeCareerSession', 'deleteCareerHistoricalSession', 'backfillCareerSessionProjections', 'backfillCareerHandMemberships'].indexOf(message.method) >= 0)
      scheduleSessionProjectionWork().catch(function () {});
    sendResponse({ ok: true, value: value });
  }).catch(function (error) {
    sendResponse({ ok: false, error: String(error && error.message || error), code: error && error.code || null });
  });
  return true;
});

if (chrome.alarms) chrome.alarms.onAlarm.addListener(function (alarm) {
  if (alarm.name === SESSION_PROJECTION_ALARM) driveCareerSessionProjections().catch(function () {});
});
if (chrome.runtime.onStartup) chrome.runtime.onStartup.addListener(function () { scheduleSessionProjectionWork().catch(function () {}); });
if (chrome.runtime.onInstalled) chrome.runtime.onInstalled.addListener(function () { scheduleSessionProjectionWork().catch(function () {}); });
// One wake check, no in-memory timer loop or startup backfill. Ready/invalid
// catalogs remove the alarm; successful mutations can schedule it again.
scheduleSessionProjectionWork().catch(function () {});
