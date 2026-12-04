/* Pure presentation and stat-shape adapter for the stable-ID Player Dashboard. */
(function (root, factory) {
  'use strict';
  var evidence = root.PokerStatEvidence;
  var insights = root.PokerPlayerInsights;
  var personal = root.PokerPersonalLeakAnalysis;
  var strategic = root.PokerStrategicImplications;
  if (typeof module !== 'undefined' && module.exports) evidence = require('./statEvidence.js');
  if (typeof module !== 'undefined' && module.exports) insights = require('./playerInsights.js');
  if (typeof module !== 'undefined' && module.exports) personal = require('./personalLeakAnalysis.js');
  if (typeof module !== 'undefined' && module.exports) strategic = require('./strategicImplications.js');
  var aggregator = typeof module !== 'undefined' && module.exports ? require('./careerStatsAggregator.js') : root.PokerCareerStatsAggregator;
  var api = factory(evidence, insights, personal, strategic, aggregator);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.PokerPlayerDashboard = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Evidence, Insights, Personal, Strategic, Aggregator) {
  'use strict';
  var PROFILE_ORDER = Object.freeze(['Nit', 'TAG', 'LAG', 'Tight Passive', 'Loose Passive', 'Calling Station', 'Maniac']);
  // Forty exact observations retain the Career table-context maturity gate.
  var CAREER_CONTEXT_POLICY = Object.freeze({ enabled: true, minimumOpportunities: 40, minimumCoverageRatio: 0.10 });
  var POSITION_OPTIONS = Object.freeze(['BTN', 'CO', 'HJ', 'LJ', 'UTG', 'UTG+1', 'UTG+2', 'SB', 'BB']);
  var SITUATION_OPTIONS = Object.freeze([
    Object.freeze({ value: 'overall', label: 'Overall' }),
    Object.freeze({ value: 'ip', label: 'In position' }),
    Object.freeze({ value: 'oop', label: 'Out of position' })
  ]);
  var TABLE_SIZE_OPTIONS = Object.freeze([{ value: 'all', label: 'All' }, { value: 'HU', label: 'HU' }, { value: '3_TO_5', label: '3–5' }, { value: 'SIX_PLUS', label: '6+' }]);
  var CORE_IDS = Object.freeze(['hands', 'vpip', 'pfr', 'af', 'flopCBet', 'wtsd', 'wsd']);
  var RELATIONAL_IDS = Object.freeze(['threeBet', 'foldToThreeBet', 'foldToFlopCBet']);
  var TREND_IDS = Object.freeze(['vpip', 'pfr', 'af', 'threeBet', 'foldToThreeBet', 'flopCBet', 'foldToFlopCBet', 'wtsd', 'wsd']);
  var RECENT_WINDOW_OPTIONS = Object.freeze([
    Object.freeze({ value: 'sessions:3', type: 'sessions', count: 3, label: '3 Sessions' }),
    Object.freeze({ value: 'sessions:5', type: 'sessions', count: 5, label: '5 Sessions' }),
    Object.freeze({ value: 'sessions:10', type: 'sessions', count: 10, label: '10 Sessions' }),
    Object.freeze({ value: 'hands:100', type: 'hands', count: 100, label: '100 Hands' }),
    Object.freeze({ value: 'hands:250', type: 'hands', count: 250, label: '250 Hands' }),
    Object.freeze({ value: 'hands:500', type: 'hands', count: 500, label: '500 Hands' })
  ]);
  var TREND_LABELS = Object.freeze({ vpip: 'VPIP', pfr: 'PFR', af: 'AF', threeBet: '3Bet', foldToThreeBet: 'F3B', flopCBet: 'CBet', foldToFlopCBet: 'FCB', wtsd: 'WTSD', wsd: 'W$SD' });
  function esc(value) { return String(value === undefined || value === null ? '' : value).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }
  function integer(value) { return Math.max(0, Number(value || 0)); }
  function percent(numerator, denominator) { return denominator > 0 ? Math.round((numerator / denominator) * 1000) / 10 : null; }
  function percentageText(value) { return value === null || value === undefined ? '---' : (Math.round(Number(value) * 10) / 10) + '%'; }
  function preflopPercentageText(value) { return value === null || value === undefined ? '---' : (Math.round(Number(value) * 10) / 10).toFixed(1) + '%'; }
  function afValueText(value) { return value === Infinity ? '\u221e' : (Math.round(value * 100) / 100).toFixed(2).replace(/0$/, ''); }
  function afText(aggressive, calls) { return afValueText(!calls ? aggressive > 0 ? Infinity : 0 : aggressive / calls); }
  // Format an already-derived Career value; never aggregate or replace missing data.
  function careerMetricText(id, value) {
    if (id === 'hands') return Number.isSafeInteger(value) && value >= 0 ? String(value) : '---';
    if (id === 'af' && value === Infinity) return afValueText(value);
    if (!Number.isFinite(value) || value < 0) return '---';
    return id === 'af' ? afValueText(value) : id === 'vpip' || id === 'pfr' ? preflopPercentageText(value) : percentageText(value);
  }
  function owns(value, field) { return Boolean(value) && Object.prototype.hasOwnProperty.call(value, field); }
  function exactCounter(value) { return Number.isSafeInteger(value) && value >= 0; }
  function fieldsAvailable(value, fields) { return fields.every(function (field) { return owns(value, field) && exactCounter(value[field]); }); }
  function evidenceInput(id, numerator, denominator, options) {
    options = options || {};
    return {
      statKey: id, numerator: numerator, denominator: denominator,
      opportunities: options.opportunities === undefined ? denominator : options.opportunities,
      hands: options.hands === undefined ? numerator : options.hands,
      aggressiveActions: options.aggressiveActions === undefined ? numerator : options.aggressiveActions,
      calls: options.calls === undefined ? denominator : options.calls,
      available: options.available !== false, source: options.source || null, context: options.context || null
    };
  }
  function card(id, label, value, numerator, denominator, sampleLabel, options) {
    return { id: id, label: label, value: value, numerator: numerator, denominator: denominator,
      sample: sampleLabel || (numerator + ' / ' + denominator), evidence: Evidence.evaluateStatEvidence(evidenceInput(id, numerator, denominator, options)) };
  }
  function fromSession(stats, context) {
    stats = stats || {}; var af = stats.afDetails || {};
    var common = { source: 'session', context: context || null };
    return [
      card('hands', 'Hands', String(integer(stats.handsPlayed)), integer(stats.handsPlayed), null, 'Finalized hands', Object.assign({}, common, { available: fieldsAvailable(stats, ['handsPlayed']) })),
      card('vpip', 'VPIP', preflopPercentageText(percent(integer(stats.vpipHands), integer(stats.vpipOpportunities))), integer(stats.vpipHands), integer(stats.vpipOpportunities), null, Object.assign({}, common, { available: fieldsAvailable(stats, ['vpipHands', 'vpipOpportunities']) })),
      card('pfr', 'PFR', preflopPercentageText(percent(integer(stats.pfrHands), integer(stats.pfrOpportunities))), integer(stats.pfrHands), integer(stats.pfrOpportunities), null, Object.assign({}, common, { available: fieldsAvailable(stats, ['pfrHands', 'pfrOpportunities']) })),
      card('af', 'AF', afText(integer(af.bets) + integer(af.raises), integer(af.calls)), integer(af.bets) + integer(af.raises), integer(af.calls), (integer(af.bets) + integer(af.raises)) + ' aggressive / ' + integer(af.calls) + ' calls', Object.assign({}, common, { available: fieldsAvailable(af, ['bets', 'raises', 'calls']), aggressiveActions: integer(af.bets) + integer(af.raises), calls: integer(af.calls) })),
      card('threeBet', '3Bet', percentageText(percent(integer(stats.threeBetMade), integer(stats.threeBetOpportunities))), integer(stats.threeBetMade), integer(stats.threeBetOpportunities), null, Object.assign({}, common, { available: fieldsAvailable(stats, ['threeBetMade', 'threeBetOpportunities']) })),
      card('foldToThreeBet', 'F3B', percentageText(percent(integer(stats.foldToThreeBet), integer(stats.foldToThreeBetOpportunities))), integer(stats.foldToThreeBet), integer(stats.foldToThreeBetOpportunities), null, Object.assign({}, common, { available: fieldsAvailable(stats, ['foldToThreeBet', 'foldToThreeBetOpportunities']) })),
      card('flopCBet', 'CBet', percentageText(percent(integer(stats.flopCBetMade), integer(stats.flopCBetOpportunities))), integer(stats.flopCBetMade), integer(stats.flopCBetOpportunities), null, Object.assign({}, common, { available: fieldsAvailable(stats, ['flopCBetMade', 'flopCBetOpportunities']) })),
      card('foldToFlopCBet', 'FCB', percentageText(percent(integer(stats.foldToFlopCBet), integer(stats.foldToFlopCBetOpportunities))), integer(stats.foldToFlopCBet), integer(stats.foldToFlopCBetOpportunities), null, Object.assign({}, common, { available: fieldsAvailable(stats, ['foldToFlopCBet', 'foldToFlopCBetOpportunities']) })),
      card('wtsd', 'WTSD', percentageText(percent(integer(stats.wentToShowdown), integer(stats.sawFlopForWTSD))), integer(stats.wentToShowdown), integer(stats.sawFlopForWTSD), null, Object.assign({}, common, { available: fieldsAvailable(stats, ['wentToShowdown', 'sawFlopForWTSD']) })),
      card('wsd', 'W$SD', percentageText(percent(integer(stats.wonMoneyAtShowdown), integer(stats.showdownsForWSD))), integer(stats.wonMoneyAtShowdown), integer(stats.showdownsForWSD), null, Object.assign({}, common, { available: fieldsAvailable(stats, ['wonMoneyAtShowdown', 'showdownsForWSD']) }))
    ];
  }
  function fromCounterResult(stats, source, context) {
    if (!stats || !stats.counters) return [];
    var c = stats.counters; var common = { source: source, context: context || null };
    return [
      card('hands', 'Hands', String(integer(c.hands)), integer(c.hands), null, 'Finalized hands', Object.assign({}, common, { available: fieldsAvailable(c, ['hands']) })),
      card('vpip', 'VPIP', preflopPercentageText(percent(integer(c.vpipMade), integer(c.vpipOpportunities))), integer(c.vpipMade), integer(c.vpipOpportunities), null, Object.assign({}, common, { available: fieldsAvailable(c, ['vpipMade', 'vpipOpportunities']) })),
      card('pfr', 'PFR', preflopPercentageText(percent(integer(c.pfrMade), integer(c.pfrOpportunities))), integer(c.pfrMade), integer(c.pfrOpportunities), null, Object.assign({}, common, { available: fieldsAvailable(c, ['pfrMade', 'pfrOpportunities']) })),
      card('af', 'AF', afText(integer(c.postflopAggressiveActions), integer(c.postflopCalls)), integer(c.postflopAggressiveActions), integer(c.postflopCalls), integer(c.postflopAggressiveActions) + ' aggressive / ' + integer(c.postflopCalls) + ' calls', Object.assign({}, common, { available: fieldsAvailable(c, ['postflopAggressiveActions', 'postflopCalls']), aggressiveActions: integer(c.postflopAggressiveActions), calls: integer(c.postflopCalls) })),
      card('threeBet', '3Bet', percentageText(percent(integer(c.threeBetMade), integer(c.threeBetOpportunities))), integer(c.threeBetMade), integer(c.threeBetOpportunities), null, Object.assign({}, common, { available: fieldsAvailable(c, ['threeBetMade', 'threeBetOpportunities']) })),
      card('foldToThreeBet', 'F3B', percentageText(percent(integer(c.foldToThreeBet), integer(c.foldToThreeBetOpportunities))), integer(c.foldToThreeBet), integer(c.foldToThreeBetOpportunities), null, Object.assign({}, common, { available: fieldsAvailable(c, ['foldToThreeBet', 'foldToThreeBetOpportunities']) })),
      card('flopCBet', 'CBet', percentageText(percent(integer(c.flopCBetMade), integer(c.flopCBetOpportunities))), integer(c.flopCBetMade), integer(c.flopCBetOpportunities), null, Object.assign({}, common, { available: fieldsAvailable(c, ['flopCBetMade', 'flopCBetOpportunities']) })),
      card('foldToFlopCBet', 'FCB', percentageText(percent(integer(c.foldToFlopCBet), integer(c.foldToFlopCBetOpportunities))), integer(c.foldToFlopCBet), integer(c.foldToFlopCBetOpportunities), null, Object.assign({}, common, { available: fieldsAvailable(c, ['foldToFlopCBet', 'foldToFlopCBetOpportunities']) })),
      card('wtsd', 'WTSD', percentageText(percent(integer(c.wtsdMade), integer(c.wtsdOpportunities))), integer(c.wtsdMade), integer(c.wtsdOpportunities), null, Object.assign({}, common, { available: fieldsAvailable(c, ['wtsdMade', 'wtsdOpportunities']) })),
      card('wsd', 'W$SD', percentageText(percent(integer(c.wsdMade), integer(c.wsdOpportunities))), integer(c.wsdMade), integer(c.wsdOpportunities), null, Object.assign({}, common, { available: fieldsAvailable(c, ['wsdMade', 'wsdOpportunities']) }))
    ];
  }
  function fromCareer(stats, context) { return fromCounterResult(stats, 'career', context); }
  function cardsFor(value, mode, context) { return mode === 'career' || value && value.counters ? fromCounterResult(value, mode === 'career' ? 'career' : 'session', context) : fromSession(value, context); }
  function analysisBucket(value, state) {
    if (!value || !value.counters || !Number.isSafeInteger(value.counters.hands) || value.counters.hands < 1) return null;
    var selected = state.tableSize || 'all';
    if (selected !== 'all') return value.filters && value.filters.tableSize === selected ? selected : null;
    var counts = value.coverage && value.coverage.tableSizeHands || {};
    var matching = ['HU', '3_TO_5', 'SIX_PLUS'].filter(function (bucket) { return counts[bucket] === value.counters.hands; });
    return matching.length === 1 ? matching[0] : null;
  }
  function cardsByIds(cards, ids) { return ids.map(function (id) { return cards.find(function (item) { return item.id === id; }); }).filter(Boolean); }
  function cardsHtml(cards) { return cards.map(function (item) { var evidence = item.evidence; var title = evidence.explanation + ' Observed result: ' + item.sample + '.'; var strength = evidence.status === 'insufficient' ? '' : '<em> · ' + esc(evidence.label) + '</em>'; return '<article class="pnhud-dashboard-stat pnhud-dashboard-stat-' + esc(item.id) + '"><span>' + esc(item.label) + '</span><strong>' + esc(item.value) + '</strong><small class="pnhud-dashboard-evidence pnhud-dashboard-evidence-' + esc(evidence.status) + '" title="' + esc(title) + '"><span>' + esc(evidence.compactSupportText) + '</span>' + strength + '</small></article>'; }).join(''); }
  function analysisStatLabel(key) { return ({ vpip: 'VPIP', pfr: 'PFR', threeBet: '3Bet', foldToThreeBet: 'F3B', flopCBet: 'CBet', foldToFlopCBet: 'FCB', wtsd: 'WTSD', wsd: 'W$SD' })[key] || key; }
  function analysisEvidence(stat, contextLabel) {
    var unit = stat.supportType === 'supported_showdowns' ? 'showdowns' : 'opportunities';
    return (contextLabel ? contextLabel + ' ' : '') + analysisStatLabel(stat.statKey) + ' ' + percentageText(stat.rate * 100) +
      ' · ' + stat.supportCount + ' ' + unit + ' · ' + stat.evidenceLabel;
  }
  function insightsHtml(state, cards, relationCards, mode, context, bucket, observationsOnly) {
    if (state.loading || state.error || (state.selfPlayerId && String(state.playerId) === String(state.selfPlayerId)) || !Insights) return '';
    var scopedRelations = context.opponentMode !== 'overall';
    var selected = scopedRelations ? relationCards : cards;
    var observations = Insights.derive({ cards: selected, source: mode, context: context, tableSize: bucket, tableSizeSupported: Boolean(bucket) });
    if (!observations.length) return '';
    var implications = Strategic && !observationsOnly ? Strategic.derive({ observations: observations, source: mode, context: context, tableSizeSupported: Boolean(bucket) }) : [];
    var actionable = implications.filter(function (item) { return item.type === 'composite' || item.adjustment; });
    var shownSingles = new Set(actionable.filter(function (item) { return item.type === 'single'; }).map(function (item) { return item.sourceInsightIds[0]; }));
    var rows = actionable.map(function (item) {
      var insightId = item.type === 'single' ? ' data-insight-id="' + esc(item.sourceInsightIds[0]) + '"' : '';
      var evidence = item.supportingStats.map(function (stat) { return '<small class="pnhud-dashboard-analysis-evidence">' + esc(analysisEvidence(stat)) + '</small>'; }).join('');
      return '<li class="pnhud-dashboard-insight pnhud-dashboard-action" data-implication-id="' + esc(item.id) + '"' + insightId +
        '><strong>' + esc(item.actionTitle) + '</strong><span class="pnhud-dashboard-analysis-reason">' + esc(item.reason) + '</span>' + evidence + '</li>';
    }).join('');
    var remaining = observations.filter(function (item) { return !shownSingles.has(item.id); });
    var rawRows = remaining.map(function (item) {
      return '<li class="pnhud-dashboard-insight" data-insight-id="' + esc(item.id) + '"><strong>' + esc(item.title) + '</strong>' +
        item.stats.map(function (stat) { return '<small class="pnhud-dashboard-analysis-evidence">' + esc(analysisEvidence(stat)) + '</small>'; }).join('') + '</li>';
    }).join('');
    var raw = !rawRows ? '' : rows
      ? '<details class="pnhud-dashboard-observations"><summary>Supporting observations (' + remaining.length + ')</summary><ul>' + rawRows + '</ul></details>'
      : '<ul>' + rawRows + '</ul>';
    var scope = context.situation !== 'overall' ? situationLabel(context.situation) : context.position || 'Overall';
    if (scopedRelations) scope += context.opponentMode === 'self' ? ' · Vs You' : ' · Vs Everyone Else';
    return '<section class="pnhud-dashboard-section pnhud-dashboard-insights"><div class="pnhud-dashboard-section-heading"><h3>Insights</h3><small>' + esc(scope) + '</small></div>' + (rows ? '<ul>' + rows + '</ul>' : '') + raw + '<p class="pnhud-dashboard-help">' + (rows ? 'Broad adjustments from observed tendencies · not hand-specific advice' : 'Observed tendencies · not a prediction') + '</p></section>';
  }
  function reviewSignalsHtml(state, cards, mode, context, bucket) {
    if (!Personal || state.loading || state.error || !state.selfPlayerId || String(state.playerId) !== String(state.selfPlayerId)) return '';
    var bundle = state.comparisonContexts;
    var comparisons = [];
    var selectedUnavailable = !state.coreStats && Boolean(context.position || context.situation !== 'overall');
    var comparisonBucket = bucket;
    if (bundle && String(bundle.playerId) === String(state.playerId) && bundle.source === mode &&
        (mode === 'career'
          ? Number.isSafeInteger(state.careerRevision) && bundle.playerRevision === state.careerRevision
          : Number.isSafeInteger(state.sessionRevision) && bundle.sessionRevision === state.sessionRevision)) {
      function add(value, exactContext) {
        if (!value || String(value.playerId) !== String(state.playerId) || !value.filters || value.filters.position !== exactContext.position || value.filters.situation !== (exactContext.situation === 'overall' ? null : exactContext.situation) || value.filters.statId !== null || value.filters.counterpartMode !== null || (value.filters.tableSize || null) !== (state.tableSize && state.tableSize !== 'all' ? state.tableSize : null)) return;
        exactContext.tableSize = state.tableSize || 'all';
        var sliceBucket = analysisBucket(value, state);
        if (selectedUnavailable && !comparisonBucket) comparisonBucket = sliceBucket;
        comparisons.push({ source: mode, context: exactContext, cards: cardsFor(value, mode, exactContext), tableSizeSupported: Boolean(sliceBucket && sliceBucket === comparisonBucket) });
      }
      add(bundle.situations && bundle.situations.ip, { position: null, situation: 'ip', opponentMode: 'overall' });
      add(bundle.situations && bundle.situations.oop, { position: null, situation: 'oop', opponentMode: 'overall' });
      POSITION_OPTIONS.forEach(function (position) {
        add(bundle.positions && bundle.positions[position], { position: position, situation: 'overall', opponentMode: 'overall' });
      });
    }
    var observations = Personal.derive({ cards: cards, source: mode, context: context, comparisons: comparisons, tableSize: bucket, tableSizeSupported: Boolean(bucket), selectedUnavailable: selectedUnavailable });
    if (!observations.length) return '';
    function statScope(stat) { return stat.context.situation !== 'overall' ? stat.context.situation.toUpperCase() : stat.context.position; }
    var rows = observations.map(function (item) {
      var evidence = item.stats.map(function (stat) { return '<small class="pnhud-dashboard-analysis-evidence">' + esc(analysisEvidence(stat, statScope(stat))) + '</small>'; }).join('');
      return '<li class="pnhud-dashboard-insight pnhud-dashboard-review-action" data-review-signal-id="' + esc(item.id) + '"><strong>' + esc(item.reviewTitle) +
        '</strong><span class="pnhud-dashboard-analysis-reason">' + esc(item.reason) + '</span>' + evidence + '</li>';
    }).join('');
    var scope = context.situation !== 'overall' ? situationLabel(context.situation) : context.position || 'Overall';
    return '<section class="pnhud-dashboard-section pnhud-dashboard-review-signals"><div class="pnhud-dashboard-section-heading"><h3>Review Signals</h3><small>' + esc(scope) + '</small></div><ul>' + rows + '</ul><p class="pnhud-dashboard-help">Current filter signals and exact context comparisons · not strategy advice</p></section>';
  }
  function relationalCards(state, mode, overallCards) {
    if (!state.opponentMode || state.opponentMode === 'overall') return cardsByIds(overallCards, RELATIONAL_IDS);
    var sources = state.relationalStats || {}; var context = { position: state.position || null, situation: state.situation || 'overall', opponentMode: state.opponentMode || 'overall', tableSize: state.tableSize || 'all' };
    return RELATIONAL_IDS.map(function (id) { var cards = cardsFor(sources[id], mode, context); return cards.find(function (item) { return item.id === id; }) || card(id, id === 'threeBet' ? '3Bet' : id === 'foldToThreeBet' ? 'F3B' : 'FCB', '---', 0, 0, 'Unavailable', { available: false, source: mode, context: context }); });
  }
  function fitText(value) { var number = Number(value); return Number.isFinite(number) ? (Math.round(number * 1000) / 10) + '%' : '\u2014'; }
  function profileEvidenceHtml(explanation) {
    var supporting = Array.isArray(explanation.supportingEvidence) ? explanation.supportingEvidence : (Array.isArray(explanation.evidence) ? explanation.evidence.filter(function (item) { return item.kind !== 'mixed'; }) : []);
    var mixed = Array.isArray(explanation.counterEvidence) ? explanation.counterEvidence : (Array.isArray(explanation.evidence) ? explanation.evidence.filter(function (item) { return item.kind === 'mixed'; }) : []);
    function rows(title, className, values) {
      if (!values.length) return '';
      return '<h6>' + title + '</h6><ul class="pnhud-dashboard-profile-evidence ' + className + '">' + values.slice(0, 6).map(function (item) {
        return '<li><span><strong>' + esc(item.label) + ': ' + esc(item.valueText) + '</strong><em>' + esc(item.dimension || 'Observed tendency') + (item.strength ? ' · ' + esc(item.strength) : '') + '</em>' + (item.sample ? '<small>Sample: ' + esc(item.sample) + '</small>' : '') + '</span><p>' + esc(item.summary) + '</p></li>';
      }).join('') + '</ul>';
    }
    if (!supporting.length && !mixed.length) return '';
    return '<h5>Why it fits</h5>' + rows('Supporting evidence', 'pnhud-dashboard-profile-supporting', supporting) + rows('Mixed / counterevidence', 'pnhud-dashboard-profile-counter', mixed);
  }
  function profileGateHtml(explanation) {
    var reasons = Array.isArray(explanation.gatingReasons) ? explanation.gatingReasons : [];
    if (!reasons.length) return '';
    return '<h5>' + (explanation.displayedArchetype ? 'Current presentation state' : 'Why no profile is shown') + '</h5><ul class="pnhud-dashboard-profile-gates">' + reasons.map(function (reason) { return '<li>' + esc(reason.message) + '</li>'; }).join('') + '</ul>';
  }
  function profileGuideHtml(explanation) {
    var guide = Array.isArray(explanation.guide) ? explanation.guide : [];
    return '<details class="pnhud-dashboard-profile-guide"><summary>Profile Guide</summary><div>' + guide.map(function (entry) {
      var title = entry.archetype + (entry.fullName && entry.fullName !== entry.archetype ? ' \u2014 ' + entry.fullName : '');
      return '<article><h5>' + esc(title) + '</h5><p>' + esc(entry.description) + '</p>' + (entry.majorTendencies && entry.majorTendencies.length ? '<small>Major classifier tendencies: ' + esc(entry.majorTendencies.join(', ')) + '.</small>' : '') + '</article>';
    }).join('') + '</div></details>';
  }
  function profileAdvancedHtml(explanation) {
    var advanced = explanation.advanced || {};
    var table = explanation.tableSize || {};
    var fits = Array.isArray(explanation.fitScores) ? explanation.fitScores : [];
    return '<details class="pnhud-dashboard-profile-advanced"><summary>Advanced details</summary><dl><div><dt>Top candidate</dt><dd>' + esc(explanation.topCandidateArchetype || explanation.winningArchetype || '\u2014') + ' ' + esc(fitText(explanation.topCandidateFit === undefined ? explanation.winningFit : explanation.topCandidateFit)) + '</dd></div><div><dt>Second-best fit</dt><dd>' + esc(explanation.secondBestArchetype || explanation.runnerUpArchetype || '\u2014') + ' ' + esc(fitText(explanation.secondBestFit === undefined ? explanation.runnerUpFit : explanation.secondBestFit)) + '</dd></div><div><dt>Fit margin</dt><dd>' + esc(fitText(explanation.fitMargin)) + '</dd></div><div><dt>Raw classifier result</dt><dd>' + esc(advanced.rawClassification || '\u2014') + '</dd></div><div><dt>Displayed profile</dt><dd>' + esc(advanced.displayedProfile || 'None') + '</dd></div><div><dt>Presentation state</dt><dd>' + esc(advanced.presentationStatus || '\u2014') + '</dd></div><div><dt>Effective table size</dt><dd>' + esc(table.effectiveTableSize === null || table.effectiveTableSize === undefined ? '\u2014' : table.effectiveTableSize) + '</dd></div></dl><h5>All independent fit scores</h5><div class="pnhud-dashboard-profile-advanced-fits">' + fits.map(function (entry) { return '<span>' + esc(entry.archetype) + '<strong>' + esc(fitText(entry.score)) + '</strong></span>'; }).join('') + '</div><p>' + esc(explanation.confidenceExplanation || '') + '</p><p>' + esc(table.message || '') + '</p></details>';
  }
  function profileExplanationHtml(explanation) {
    if (!explanation) return '<p class="pnhud-dashboard-help">Profile explanation is not available for this player yet.</p>';
    var fits = Array.isArray(explanation.fitScores) ? explanation.fitScores : [];
    var explainedFit = fits.find(function (entry) { return entry.archetype === explanation.explainedArchetype; });
    var currentFit = explainedFit ? explainedFit.score : explanation.winningFit;
    var tableMessage = explanation.tableSize && explanation.tableSize.applied ? '<p class="pnhud-dashboard-profile-table-note">' + esc(explanation.tableSize.message) + '</p>' : '';
    return '<details class="pnhud-dashboard-profile-explanation"><summary><span aria-hidden="true">\u24d8</span> Why this profile?</summary><div class="pnhud-dashboard-profile-explanation-body"><h4>' + esc(explanation.title) + '</h4><p>' + esc(explanation.description) + '</p><dl class="pnhud-dashboard-profile-metrics"><div><dt>Current fit</dt><dd>' + esc(fitText(currentFit)) + '</dd></div><div><dt>Confidence</dt><dd>' + esc(fitText(explanation.confidence)) + '</dd></div><div><dt>Sample</dt><dd>' + esc(explanation.hands) + ' hands</dd></div></dl><p class="pnhud-dashboard-profile-summary">' + esc(explanation.summary) + '</p>' + (explanation.fitCompetition ? '<p class="pnhud-dashboard-profile-competition">' + esc(explanation.fitCompetition) + '</p>' : '') + profileEvidenceHtml(explanation) + profileGateHtml(explanation) + tableMessage + '<p class="pnhud-dashboard-profile-fit-note">' + esc(explanation.fitExplanation) + '</p>' + profileAdvancedHtml(explanation) + '</div></details>' + profileGuideHtml(explanation);
  }
  function profileHtml(profile, mode, bucket) {
    var bucketLabel = ({ HU: 'HU', '3_TO_5': '3–5 handed', SIX_PLUS: '6+ handed' })[bucket];
    var title = (mode === 'career' ? 'Career profile' : mode === 'recent' ? 'Recent profile' : mode === 'historical' ? 'Session profile' : 'Current profile') + (bucketLabel ? ' · ' + bucketLabel : '');
    var unavailable = (mode === 'career' || mode === 'recent' || mode === 'historical') && profile && profile.availability && profile.availability.message
      ? profile.availability.message
      : mode === 'career' ? 'Career profile inputs are unavailable.' : mode === 'recent' ? 'Recent profile inputs are unavailable.' : mode === 'historical' ? 'Session profile inputs are unavailable.' : 'No current profile available.';
    if (!profile) return '<section class="pnhud-dashboard-section"><h3>' + title + '</h3><p class="pnhud-dashboard-empty">' + unavailable + '</p></section>';
    var displayed = profile.displayedArchetype || null; var raw = profile.rawArchetype || null; var scores = profile.rawScores || {};
    var showFit = mode !== 'career' && mode !== 'recent' && mode !== 'historical' || !profile.availability || profile.availability.available === true;
    var rows = PROFILE_ORDER.map(function (name) { var score = Number(scores[name]); var value = Number.isFinite(score) && score >= 0 ? Math.round(score * 1000) / 10 : 0; return '<div><span>' + esc(name) + '</span><strong>' + value + '%</strong></div>'; }).join('');
    var sample = (mode === 'career' || mode === 'recent' || mode === 'historical') && profile ? '<span>Based on ' + integer(profile.hands) + ' ' + (mode === 'career' ? 'Career' : mode === 'recent' ? 'Recent' : 'Session') + ' ' + (integer(profile.hands) === 1 ? 'hand' : 'hands') + ' in this table-size segment</span>' : '';
    var labels = ((mode === 'career' || mode === 'recent' || mode === 'historical') && !displayed ? '<p class="pnhud-dashboard-empty">' + unavailable + '</p>' : '') + '<p class="pnhud-dashboard-profile-labels">' + (displayed ? 'Displayed profile: <strong>' + esc(displayed) + '</strong>' : 'Displayed profile unavailable') + (raw && raw !== displayed ? '<span>Current raw classification: <strong>' + esc(raw) + '</strong></span>' : '') + sample + '</p>';
    return '<section class="pnhud-dashboard-section"><h3>' + title + '</h3>' + labels + profileExplanationHtml(profile.explanation) + (showFit ? '<h4>Profile fit</h4><div class="pnhud-dashboard-profile-fit">' + rows + '</div>' : '') + '<p class="pnhud-dashboard-help">Profile uses the selected table-size and context population. Compatibility scores are independent and are not probabilities.</p></section>';
  }
  function unavailableCareerProfile(reason, message, diagnostics) {
    return { displayedArchetype: null, rawArchetype: null, rawScores: {}, hands: diagnostics && diagnostics.careerHands || 0,
      explanation: null, availability: { available: false, reason: reason, message: message, diagnostics: diagnostics || {} } };
  }
  // Thin exact-counter adapter; all classification rules remain in the shared engine.
  function careerProfile(stats, classifier, presentation, explanation) {
    if (!stats || stats.version !== 1 || !stats.counters || !stats.profileContext || stats.profileContext.version !== 2) {
      return unavailableCareerProfile('malformed_or_unavailable_aggregate_inputs', 'Career profile inputs are unavailable.', {});
    }
    var c = stats.counters; var context = stats.profileContext;
    var mapping = { handsPlayed: 'hands', vpipHands: 'vpipMade', vpipOpportunities: 'vpipOpportunities', pfrHands: 'pfrMade', pfrOpportunities: 'pfrOpportunities', threeBetMade: 'threeBetMade', threeBetOpportunities: 'threeBetOpportunities', foldToThreeBet: 'foldToThreeBet', foldToThreeBetOpportunities: 'foldToThreeBetOpportunities', flopCBetMade: 'flopCBetMade', flopCBetOpportunities: 'flopCBetOpportunities', foldToFlopCBet: 'foldToFlopCBet', foldToFlopCBetOpportunities: 'foldToFlopCBetOpportunities', wentToShowdown: 'wtsdMade', sawFlopForWTSD: 'wtsdOpportunities', wonMoneyAtShowdown: 'wsdMade', showdownsForWSD: 'wsdOpportunities' };
    var fields = Object.values(mapping).concat(['postflopAggressiveActions', 'postflopCalls']);
    var malformed = !stats.playerId || fields.some(function (key) { return !Number.isInteger(c[key]) || c[key] < 0; }) ||
      [['vpipMade','vpipOpportunities'],['pfrMade','pfrOpportunities'],['threeBetMade','threeBetOpportunities'],['foldToThreeBet','foldToThreeBetOpportunities'],['flopCBetMade','flopCBetOpportunities'],['foldToFlopCBet','foldToFlopCBetOpportunities'],['wtsdMade','wtsdOpportunities'],['wsdMade','wsdOpportunities']].some(function (pair) { return c[pair[0]] > c[pair[1]]; });
    if (!Number.isInteger(context.preflopTableSizeSum) || !Number.isInteger(context.preflopTableSizeOpportunities) || context.preflopTableSizeOpportunities < 0 || context.preflopTableSizeOpportunities > c.vpipOpportunities ||
        context.preflopTableSizeSum < 2 * context.preflopTableSizeOpportunities || context.preflopTableSizeSum > 9 * context.preflopTableSizeOpportunities) malformed = true;
    var diagnostics = { careerHands: Number.isInteger(c.hands) ? c.hands : 0,
      vpipOpportunities: Number.isInteger(c.vpipOpportunities) ? c.vpipOpportunities : 0,
      pfrOpportunities: Number.isInteger(c.pfrOpportunities) ? c.pfrOpportunities : 0,
      exactTableContextOpportunities: Number.isInteger(context.preflopTableSizeOpportunities) ? context.preflopTableSizeOpportunities : 0,
      tableContextCoverageRatio: c.vpipOpportunities > 0 ? Math.round(context.preflopTableSizeOpportunities / c.vpipOpportunities * 10000) / 10000 : 0,
      effectiveTableSize: context.preflopTableSizeOpportunities > 0 ? Math.round(context.preflopTableSizeSum / context.preflopTableSizeOpportunities * 10000) / 10000 : null,
      minimumTableContextOpportunities: CAREER_CONTEXT_POLICY.minimumOpportunities,
      minimumTableContextCoverageRatio: CAREER_CONTEXT_POLICY.minimumCoverageRatio };
    if (malformed) return unavailableCareerProfile('malformed_or_unavailable_aggregate_inputs', 'Career profile inputs are unavailable.', diagnostics);
    var input = { playerId: String(stats.playerId), player: stats.latestDisplayName,
      preflopTableSizeSum: context.preflopTableSizeSum, preflopTableSizeOpportunities: context.preflopTableSizeOpportunities,
      afDetails: { aggressiveActions: c.postflopAggressiveActions, calls: c.postflopCalls } };
    Object.keys(mapping).forEach(function (key) { input[key] = c[mapping[key]]; });
    var bucket = stats.tableSize || 'SIX_PLUS';
    var calibrated = Insights.thresholdsFor(bucket);
    var classifierOptions = { config: { tableContext: Object.assign({ partialCoverage: CAREER_CONTEXT_POLICY }, Insights.profileTableContextFor(bucket) || {}) } };
    if (calibrated && classifier.DEFAULT_CONFIG && Array.isArray(classifier.DEFAULT_CONFIG.tagRules)) {
      var familyByFeature = { threeBetRate: 'threeBet', foldToThreeBetRate: 'foldToThreeBet', flopCBetRate: 'flopCBet', foldToFlopCBetRate: 'foldToFlopCBet', wtsdRate: 'wtsd' };
      classifierOptions.config.tagRules = classifier.DEFAULT_CONFIG.tagRules.map(function (rule) {
        var family = familyByFeature[rule.feature];
        return family && calibrated[family] ? Object.assign({}, rule, { threshold: calibrated[family][rule.direction] }) : rule;
      });
    }
    var record = classifier.classify(input, classifierOptions); record.hands = input.handsPlayed;
    var displayed = presentation.resolveSnapshotProfile(record);
    diagnostics.tableContextStatus = record.tableContext.status;
    diagnostics.tableContextReason = record.tableContext.unsupportedReason;
    diagnostics.exactTableContextCoverageComplete = record.tableContext.exactCoverageComplete;
    diagnostics.classifierStatus = record.primary.classificationStatus;
    diagnostics.classifierReason = record.primary.unsupportedReason;
    diagnostics.bestCandidate = record.primary.bestCandidate;
    diagnostics.bestScore = record.primary.scores && record.primary.bestCandidate ? record.primary.scores[record.primary.bestCandidate] : null;
    diagnostics.fitMargin = record.primary.scoreMargin;
    diagnostics.presentationStatus = displayed.status;
    diagnostics.presentationReason = displayed.reason;
    var reason = null; var message = null;
    if (c.hands === 0) { reason = 'no_supported_table_size_sample'; message = 'No supported table-size sample is available for profiling.'; }
    else if (c.hands < presentation.DEFAULT_POLICY.minimumVisibleHands) { reason = 'insufficient_table_size_hands'; message = 'Not enough hands in this table-size segment for a reliable profile.'; }
    else if (!record.features.vpipRate.supported || !record.features.pfrRate.supported || !record.features.vpipPfrGap.supported || !record.features.pfrVpipRatio.supported) { reason = 'insufficient_core_stat_support'; message = 'Not enough supported VPIP/PFR history in this table-size segment for a reliable profile.'; }
    else if (!record.tableContext.supported) {
      reason = 'insufficient_table_context_coverage';
      message = 'Not enough exact table-size history for a reliable profile.';
    } else if (record.primary.classificationStatus === 'ambiguous') { reason = 'ambiguous_archetype_fit'; message = 'This table-size sample does not fit one archetype strongly enough yet.'; }
    else if (record.primary.classificationStatus !== 'supported') { reason = 'insufficient_core_stat_support'; message = 'Not enough supported statistical evidence in this table-size segment for a reliable profile.'; }
    else if (!displayed.visible) { reason = 'profile_maturity_or_strength_gate'; message = 'This table-size sample has not yet met the maturity and strength requirements.'; }
    return { displayedArchetype: reason ? null : displayed.archetype, rawArchetype: record.primary.archetype,
      rawScores: record.primary.scores, hands: record.hands,
      availability: { available: !reason, reason: reason, message: message, diagnostics: diagnostics },
      explanation: reason ? null : explanation.explain({ record: record, presentation: displayed, decomposition: classifier.scoreDecomposition(input, classifierOptions) }) };
  }
  function situationLabel(situation) { var option = SITUATION_OPTIONS.find(function (candidate) { return candidate.value === situation; }); return option ? option.label : 'Overall'; }
  function situationControl(situation) {
    var options = SITUATION_OPTIONS.map(function (option) { return '<option value="' + option.value + '"' + (situation === option.value ? ' selected' : '') + '>' + option.label + '</option>'; });
    return '<label class="pnhud-dashboard-situation"><span>Situation</span><select data-dashboard-situation aria-label="Situation filter">' + options.join('') + '</select></label>';
  }
  function positionControl(position, disabled) {
    var options = ['<option value="">All positions</option>'].concat(POSITION_OPTIONS.map(function (label) { return '<option value="' + label + '"' + (position === label ? ' selected' : '') + '>' + label + '</option>'; }));
    return '<label class="pnhud-dashboard-position"><span>Position</span><select data-dashboard-position aria-label="Position filter"' + (disabled ? ' disabled title="Position is available for Overall only"' : '') + '>' + options.join('') + '</select></label>';
  }
  function opponentControl(state) {
    var mode = state.opponentMode || 'overall'; var unavailable = !state.selfPlayerId; var selfDashboard = Boolean(state.selfPlayerId && String(state.selfPlayerId) === String(state.playerId));
    function button(value, text, disabled, title) { return '<button type="button" data-dashboard-opponent="' + value + '" aria-pressed="' + (mode === value) + '" class="' + (mode === value ? 'active' : '') + '"' + (disabled ? ' disabled' : '') + (title ? ' title="' + esc(title) + '"' : '') + '>' + text + '</button>'; }
    return '<div class="pnhud-dashboard-opponent" role="group" aria-label="Relational opponent context"><span>Opponent</span><div>' + button('overall', 'Overall', false) + button('self', 'Vs You', unavailable || selfDashboard, selfDashboard ? 'Self-vs-self comparisons are not meaningful' : unavailable ? 'Canonical self identity is unavailable' : '') + button('others', 'Vs Everyone Else', unavailable, unavailable ? 'Canonical self identity is unavailable' : '') + '</div></div>';
  }
  function coverageHtml(state, coverage, mode, position, situation) {
    coverage = coverage || {}; var total = integer(mode !== 'session' || state.mode === 'history-detail' ? coverage.totalCareerHands : coverage.totalSessionHands); var tracked = integer(coverage.positionTrackedHands); var matched = integer(coverage.matchedPositionHands); var situationTracked = integer(coverage.situationTrackedHands); var situationMatched = integer(coverage.matchedSituationHands);
    if (situation !== 'overall') return '<p class="pnhud-dashboard-coverage"><strong>' + esc(situationLabel(situation)) + '</strong> · ' + situationMatched + ' exact ' + (situationMatched === 1 ? 'hand' : 'hands') + '<span>' + total + ' total ' + (mode === 'career' ? 'career' : mode === 'recent' ? 'recent' : 'session') + ' hands · ' + situationTracked + ' exact heads-up postflop</span></p>';
    if (position) return '<p class="pnhud-dashboard-coverage"><strong>' + esc(position) + '</strong> · ' + matched + ' tracked ' + (matched === 1 ? 'hand' : 'hands') + '<span>' + total + ' total ' + (mode === 'career' ? 'career' : mode === 'recent' ? 'recent' : 'session') + ' hands · ' + tracked + ' position-tracked</span></p>';
    return '<p class="pnhud-dashboard-coverage"><strong>All positions</strong> · ' + total + ' total ' + (total === 1 ? 'hand' : 'hands') + '<span>Position-tracked: ' + tracked + ' hands</span></p>';
  }
  function selectTrendWindow(trends, requested) {
    var available = trends && Array.isArray(trends.availableWindows) ? trends.availableWindows.map(Number).filter(function (size) { return [25, 50, 100, 250].indexOf(size) >= 0; }) : [];
    var hasRequested = requested !== null && requested !== undefined && requested !== ''; requested = Number(requested);
    if (hasRequested && available.indexOf(requested) >= 0) return requested;
    if (hasRequested && Number.isFinite(requested) && available.length) return available.slice().sort(function (left, right) { return Math.abs(left - requested) - Math.abs(right - requested) || right - left; })[0];
    return available.indexOf(100) >= 0 ? 100 : available.indexOf(50) >= 0 ? 50 : available.indexOf(25) >= 0 ? 25 : null;
  }
  function signedDelta(value, suffix) { var rounded = Math.round(value * 10) / 10; return (rounded > 0 ? '+' : '') + rounded.toFixed(1) + suffix; }
  function trendDelta(id, recent, baseline) {
    if (!recent || !baseline || !recent.derived || !baseline.derived) return null;
    if (id === 'af') return Number.isFinite(recent.derived.af) && Number.isFinite(baseline.derived.af) ? signedDelta(recent.derived.af - baseline.derived.af, '') : null;
    var value = recent.derived[id]; var base = baseline.derived[id];
    return value !== null && value !== undefined && base !== null && base !== undefined ? signedDelta(value - base, ' pp') : null;
  }
  function careerRevisionsMatch(dashboardResult, trends) {
    var dashboardRevision = Number(dashboardResult && dashboardResult.query && dashboardResult.query.playerRevision);
    var trendRevision = Number(trends && trends.query && trends.query.playerRevision);
    return Number.isSafeInteger(dashboardRevision) && Number.isSafeInteger(trendRevision) && dashboardRevision === trendRevision;
  }
  function trendsHtml(state, mode) {
    if (mode !== 'career') return '';
    if (state.loading) return '<section class="pnhud-dashboard-section pnhud-dashboard-trends"><h3>Recent trends</h3><p class="pnhud-dashboard-empty">Loading overall Career trends...</p></section>';
    if (state.trendError) return '<section class="pnhud-dashboard-section pnhud-dashboard-trends"><h3>Recent trends</h3><p class="pnhud-dashboard-empty">' + esc(state.trendError) + '</p></section>';
    var trends = state.trends; var selected = selectTrendWindow(trends, state.trendWindow);
    if (!trends || !selected || !trends.windows || !trends.windows[String(selected)]) {
      var dated = integer(trends && trends.datedHands); var undated = integer(trends && trends.undatedHands);
      return '<section class="pnhud-dashboard-section pnhud-dashboard-trends"><h3>Recent trends</h3><p class="pnhud-dashboard-empty">Not enough dated Career history for recent trends.</p>' + (undated ? '<p class="pnhud-dashboard-help">' + undated + ' Career ' + (undated === 1 ? 'hand has' : 'hands have') + ' unavailable chronology.</p>' : '') + '<p class="pnhud-dashboard-help">' + dated + ' dated Career ' + (dated === 1 ? 'hand' : 'hands') + '. Recent trends use overall Career hands and are not recalculated by Dashboard filters.</p></section>';
    }
    var buttons = trends.availableWindows.map(function (size) { return '<button type="button" data-dashboard-trend-window="' + size + '" aria-pressed="' + (size === selected) + '" class="' + (size === selected ? 'active' : '') + '">Last ' + size + '</button>'; }).join('');
    var recent = trends.windows[String(selected)].stats; var baseline = trends.baseline; var recentCards = cardsByIds(fromCareer(recent), TREND_IDS); var baselineById = {};
    cardsByIds(fromCareer(baseline), TREND_IDS).forEach(function (item) { baselineById[item.id] = item; });
    var rows = recentCards.map(function (item) { var comparison = baselineById[item.id]; var delta = trendDelta(item.id, recent, baseline); return '<article class="pnhud-dashboard-trend-stat"><span>' + esc(item.label) + '</span><strong>' + esc(item.value) + '</strong><small>' + esc(item.sample) + '</small><em>Career ' + esc(comparison ? comparison.value : '---') + ' · ' + esc(delta || 'No supported delta') + '</em></article>'; }).join('');
    var undatedHelp = trends.undatedHands ? ' ' + integer(trends.undatedHands) + ' Career ' + (integer(trends.undatedHands) === 1 ? 'hand has' : 'hands have') + ' unavailable chronology.' : '';
    return '<section class="pnhud-dashboard-section pnhud-dashboard-trends"><div class="pnhud-dashboard-section-heading"><div><h3>Recent trends</h3><small>Last ' + selected + ' of ' + integer(trends.totalCareerHands) + ' Career hands</small></div><div class="pnhud-dashboard-trend-windows" role="group" aria-label="Recent Career hand window">' + buttons + '</div></div><div class="pnhud-dashboard-trend-grid">' + rows + '</div><p class="pnhud-dashboard-help">Recent trends use overall Career hands and are not recalculated by Dashboard filters.' + undatedHelp + '</p></section>';
  }
  // Presentation-only, page-lifetime floating geometry. The root keeps its original
  // CSS until a pointer actually moves; no stats, storage or table owners are called.
  function createGeometryController(panel, viewport, memory) {
    var doc = panel.ownerDocument; var gesture = null;
    if (memory.positionCustomized !== true) memory.positionCustomized = false;
    function clamp(value) {
      var margin = Math.min(8, viewport.innerWidth / 4, viewport.innerHeight / 4);
      var availableWidth = Math.max(1, viewport.innerWidth - margin * 2);
      var availableHeight = Math.max(1, viewport.innerHeight - margin * 2);
      var width = Math.min(availableWidth, Math.max(Math.min(320, availableWidth), value.width));
      var height = Math.min(availableHeight, Math.max(Math.min(240, availableHeight), value.height));
      return { left: Math.max(margin, Math.min(viewport.innerWidth - margin - width, value.left)),
        top: Math.max(margin, Math.min(viewport.innerHeight - margin - height, value.top)), width: width, height: height };
    }
    function paint() {
      if (!memory.geometry) {
        if (!memory.positionCustomized) { panel.style.left = ''; panel.style.top = ''; panel.style.right = ''; panel.style.transform = ''; }
        return;
      }
      var rect = memory.geometry = clamp(memory.geometry);
      panel.style.width = rect.width + 'px'; panel.style.height = rect.height + 'px';
      if (memory.positionCustomized) {
        panel.style.left = rect.left + 'px'; panel.style.top = rect.top + 'px';
        panel.style.right = 'auto'; panel.style.transform = 'none';
      } else {
        // Empty inline values restore the canonical responsive CSS right/center
        // placement without discarding a separately adjusted current size.
        panel.style.left = ''; panel.style.top = ''; panel.style.right = ''; panel.style.transform = '';
      }
    }
    function finish(event) {
      if (!gesture || event && event.pointerId !== undefined && event.pointerId !== gesture.id) return;
      var id = gesture.id; gesture = null;
      doc.removeEventListener('pointermove', move, true);
      doc.removeEventListener('pointerup', finish, true);
      doc.removeEventListener('pointercancel', finish, true);
      viewport.removeEventListener('blur', finish);
      panel.classList.remove('pnhud-dashboard-manipulating');
      if (panel.hasPointerCapture && panel.hasPointerCapture(id)) panel.releasePointerCapture(id);
    }
    function move(event) {
      if (!gesture || event.pointerId !== gesture.id) return;
      if (event.buttons === 0 || panel.hidden || !panel.isConnected) return finish();
      var dx = event.clientX - gesture.x; var dy = event.clientY - gesture.y;
      if (!dx && !dy && !gesture.moved) return;
      gesture.moved = true;
      var start = gesture.rect;
      var next = { left: start.left, top: start.top, width: start.width, height: start.height };
      if (gesture.resize) {
        next.width = Math.min(start.width + dx, viewport.innerWidth - 8 - start.left);
        next.height = Math.min(start.height + dy, viewport.innerHeight - 8 - start.top);
      } else { next.left += dx; next.top += dy; }
      memory.geometry = next; memory.positionCustomized = true; paint(); event.preventDefault(); event.stopPropagation();
    }
    function begin(event) {
      if (gesture || panel.hidden || event.button !== 0 || event.isPrimary === false) return;
      var target = event.target; if (!target || !target.closest) return;
      var resize = Boolean(target.closest('.pnhud-dashboard-resize'));
      if (!resize && (!target.closest('.pnhud-dashboard-drag-handle') || target.closest('button, input, select, textarea, a, summary, [contenteditable], [role="button"]'))) return;
      var rect = panel.getBoundingClientRect();
      gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, resize: resize, rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height } };
      doc.addEventListener('pointermove', move, true);
      doc.addEventListener('pointerup', finish, true);
      doc.addEventListener('pointercancel', finish, true);
      viewport.addEventListener('blur', finish);
      if (panel.setPointerCapture) { try { panel.setPointerCapture(event.pointerId); } catch (_) {} }
      panel.classList.add('pnhud-dashboard-manipulating');
      event.preventDefault(); event.stopPropagation();
    }
    function recover() { finish(); paint(); }
    function resizeKey(event) {
      if (!event.target.closest || !event.target.closest('.pnhud-dashboard-resize') || !['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)) return;
      var rect = panel.getBoundingClientRect(); var step = event.shiftKey ? 40 : 10;
      memory.geometry = { left: rect.left, top: rect.top, width: rect.width + (event.key === 'ArrowRight' ? step : event.key === 'ArrowLeft' ? -step : 0), height: rect.height + (event.key === 'ArrowDown' ? step : event.key === 'ArrowUp' ? -step : 0) };
      memory.positionCustomized = true;
      paint(); event.preventDefault(); event.stopPropagation();
    }
    panel.addEventListener('pointerdown', begin);
    panel.addEventListener('lostpointercapture', finish);
    panel.addEventListener('keydown', resizeKey);
    viewport.addEventListener('resize', recover);
    return { sync: paint, cancel: finish, resetPosition: function () { finish(); memory.positionCustomized = false; paint(); }, dispose: function () {
      finish(); panel.removeEventListener('pointerdown', begin); panel.removeEventListener('lostpointercapture', finish);
      panel.removeEventListener('keydown', resizeKey); viewport.removeEventListener('resize', recover);
    } };
  }
  function requestMatches(state, snapshot) {
    return Boolean(state && snapshot && state.open && String(state.playerId) === String(snapshot.playerId) && state.mode === snapshot.mode && (state.position || null) === (snapshot.position || null) && (state.situation || 'overall') === (snapshot.situation || 'overall') && (state.tableSize || 'all') === (snapshot.tableSize || 'all') && (state.opponentMode || 'overall') === (snapshot.opponentMode || 'overall') && state.requestToken === snapshot.requestToken);
  }
  function tableSizeControl(selected) {
    return '<label class="pnhud-dashboard-table-size"><span>Table</span><select data-dashboard-table-size aria-label="Table size filter">' + TABLE_SIZE_OPTIONS.map(function (option) { return '<option value="' + option.value + '"' + (selected === option.value ? ' selected' : '') + '>' + option.label + '</option>'; }).join('') + '</select></label>';
  }
  function historyDate(value) {
    if (value === null || value === undefined || value === '') return 'Historical Session';
    var date = new Date(value);
    return Number.isFinite(date.getTime()) ? date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : 'Historical Session';
  }
  function historyComposition(counts) {
    counts = counts || {};
    return [['HU', 'HU'], ['3_TO_5', '3–5'], ['SIX_PLUS', '6+'], ['UNKNOWN', 'Unknown']]
      .filter(function (part) { return integer(counts[part[0]]) > 0; })
      .map(function (part) { return part[1] + ' ' + integer(counts[part[0]]); }).join(' · ') || 'Table size unavailable';
  }
  function historyTabs(mode) {
    return '<div class="pnhud-dashboard-tabs" role="tablist" aria-label="Statistics window">' +
      [['session', 'Session'], ['recent', 'Recent'], ['career', 'Career'], ['history', 'History']].map(function (tab) {
        var active = tab[0] === 'history' ? mode === 'history-list' || mode === 'history-trends' || mode === 'history-detail' : tab[0] === mode;
        return '<button type="button" role="tab" data-dashboard-mode="' + tab[0] + '" aria-selected="' + active + '" class="' + (active ? 'active' : '') + '">' + tab[1] + '</button>';
      }).join('') + '</div>';
  }
  function historyViews(mode) {
    return '<div class="pnhud-dashboard-history-views" role="group" aria-label="History view">' +
      [['sessions', 'Sessions'], ['trends', 'Trends']].map(function (item) {
        var active = item[0] === 'sessions' ? mode === 'history-list' : mode === 'history-trends';
        return '<button type="button" data-dashboard-history-view="' + item[0] + '" aria-pressed="' + active + '" class="' + (active ? 'active' : '') + '">' + item[1] + '</button>';
      }).join('') + '</div>';
  }
  function recentWindowControl(window) {
    var selected = (window && window.type || 'sessions') + ':' + (window && window.count || 5);
    return '<label class="pnhud-dashboard-recent-window"><span>Recent window</span><select data-dashboard-recent-window aria-label="Recent window">' +
      RECENT_WINDOW_OPTIONS.map(function (option) { return '<option value="' + option.value + '"' + (selected === option.value ? ' selected' : '') + '>' + option.label + '</option>'; }).join('') + '</select></label>';
  }
  function recentPopulationHtml(state) {
    var result = state.recentComparison && state.recentComparison.recent;
    if (!result) return '';
    var count = integer(result.selectedPlayerHandCount);
    var sessionCount = integer(result.selectedSessionCount);
    var window = result.window || state.recentWindow || { type: 'sessions', count: 5 };
    var summary = window.type === 'sessions'
      ? sessionCount + ' ' + (sessionCount === 1 ? 'Session' : 'Sessions') + (sessionCount < window.count ? ' available' : '') + ' · ' + count + ' player ' + (count === 1 ? 'hand' : 'hands')
      : count + ' selected ' + (count === 1 ? 'hand' : 'hands') + ' of last ' + window.count;
    var unassigned = result.unassigned || {};
    var legacy = integer(unassigned.legacyHandCount) + integer(unassigned.unsupportedHandCount);
    var note = window.type === 'hands' && legacy ? '<small>' + legacy + ' selected ' + (legacy === 1 ? 'hand lacks' : 'hands lack') + ' explicit Session provenance.</small>' : '';
    var filtered = state.tableSize !== 'all' || state.position || state.situation !== 'overall' ? '<small>Statistics below use the active filters inside this fixed window.</small>' : '';
    return '<p class="pnhud-dashboard-recent-population"><strong>' + esc(summary) + '</strong>' + note + filtered + '</p>';
  }
  function comparisonValue(stat, side) {
    var value = stat && stat[side + 'Value'];
    if (value === null || value === undefined) return stat && stat[side + 'NonFinite'] && stat.unit === 'ratio' ? '∞' : '—';
    return stat.unit === 'ratio' ? String(Math.round(value * 100) / 100) : Number(value).toFixed(1) + '%';
  }
  function comparisonSupport(stat, side) {
    var proof = stat && stat[side + 'Support'] || {};
    var count = Number.isSafeInteger(proof.count) ? proof.count : 0;
    var sample = stat.unit === 'ratio' ? integer(stat[side + 'Numerator']) + ' aggressive / ' + integer(stat[side + 'Calls']) + ' calls'
      : count + ' ' + (count === 1 ? 'opportunity' : 'opportunities');
    var status = proof.status ? proof.status.charAt(0).toUpperCase() + proof.status.slice(1) : 'Unavailable';
    return sample + ' · ' + status + ' evidence';
  }
  function recentComparisonHtml(state) {
    if(state.mode==='recent'&&state.nativeRecentOnly&&!state.loading&&!state.error)return '<section class="pnhud-dashboard-section"><p>Career comparison is unavailable for this retained Recent response. Select Career for an independently fenced total.</p></section>';
    if (state.mode !== 'recent' || state.loading || state.error || !state.recentComparison ||
        !integer(state.recentComparison.recent && state.recentComparison.recent.selectedPlayerHandCount)) return '';
    var comparison = state.recentComparison.comparison || {};
    var rows = TREND_IDS.map(function (id) {
      var stat = comparison[id]; if (!stat) return '';
      var delta = stat.delta === null || stat.delta === undefined ? '—' :
        (stat.delta > 0 ? '+' : '') + Number(stat.delta).toFixed(stat.unit === 'ratio' ? 2 : 1) + (stat.unit === 'ratio' ? ' ratio' : ' pp');
      return '<tr><th scope="row">' + esc(TREND_LABELS[id]) + '</th><td><strong>' + esc(comparisonValue(stat, 'recent')) + '</strong><small>' + esc(comparisonSupport(stat, 'recent')) + '</small></td>' +
        '<td><strong>' + esc(comparisonValue(stat, 'career')) + '</strong><small>' + esc(comparisonSupport(stat, 'career')) + '</small></td><td>' + esc(delta) + '</td></tr>';
    }).join('');
    return '<section class="pnhud-dashboard-section pnhud-dashboard-comparison"><h3>Recent vs Career</h3><p class="pnhud-dashboard-help">' +
      integer(state.recentComparison.recent && state.recentComparison.recent.selectedPlayerHandCount) + ' selected Recent hands · ' +
      integer(state.recentComparison.career && state.recentComparison.career.playerHandCount) + ' Career hands. Differences are observations, not targets.</p>' +
      '<div class="pnhud-dashboard-comparison-scroll"><table><thead><tr><th scope="col">Stat</th><th scope="col">Recent</th><th scope="col">Career</th><th scope="col">Δ</th></tr></thead><tbody>' + rows + '</tbody></table></div></section>';
  }
  function shortTrendDate(value) {
    if (value === null || value === undefined || value === '') return 'Session';
    var date = new Date(value);
    return Number.isFinite(date.getTime()) ? date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : 'Session';
  }
  function trendDisplayValue(metric, stat) {
    if (metric === 'af' && stat && stat.nonFinite) return '∞';
    return stat && Number.isFinite(stat.value) ? (metric === 'af' ? String(Math.round(stat.value * 100) / 100) : Number(stat.value).toFixed(1) + '%') : '—';
  }
  function trendSupportText(metric, stat) {
    if (!stat) return 'Support unavailable';
    return metric === 'af' ? integer(stat.numerator) + ' aggressive / ' + integer(stat.denominator) + ' calls'
      : integer(stat.numerator) + ' / ' + integer(stat.denominator) + ' opportunities';
  }
  function sessionTrendChart(points, metric) {
    var supported = points.map(function (point) { var stat = point.stats && point.stats[metric]; return stat && Number.isFinite(stat.value) ? stat.value : null; });
    var maximum = metric === 'af' ? Math.max(2, Math.ceil(Math.max.apply(null, supported.filter(function (value) { return value !== null; }).concat([0])))) : 100;
    var x = function (index) { return points.length === 1 ? 300 : 34 + index * 532 / (points.length - 1); };
    var y = function (value) { return 126 - Math.max(0, Math.min(maximum, value)) * 105 / maximum; };
    var segments = []; var current = [];
    supported.forEach(function (value, index) {
      if (value === null) { if (current.length > 1) segments.push(current); current = []; }
      else current.push(x(index).toFixed(1) + ',' + y(value).toFixed(1));
    });
    if (current.length > 1) segments.push(current);
    var lines = segments.map(function (segment) { return '<polyline points="' + segment.join(' ') + '" fill="none" stroke="currentColor" stroke-width="2"/>'; }).join('');
    var dots = supported.map(function (value, index) {
      if (value === null) return '';
      var stat = points[index].stats[metric]; var weak = stat.evidenceStatus === 'weak' || stat.evidenceStatus === 'insufficient';
      return '<circle cx="' + x(index).toFixed(1) + '" cy="' + y(value).toFixed(1) + '" r="' + (weak ? 5 : 4) + '"' +
        (weak ? ' fill="none" stroke="currentColor" stroke-width="2"' : ' fill="currentColor"') + '/>';
    }).join('');
    var sparse = Math.max(1, Math.ceil(points.length / 6));
    var labels = points.map(function (point, index) {
      if (index !== 0 && index !== points.length - 1 && index % sparse !== 0) return '';
      return '<text x="' + x(index).toFixed(1) + '" y="158" text-anchor="middle">' + esc(shortTrendDate(point.endedAt || point.startedAt)) + '</text>';
    }).join('');
    return '<svg class="pnhud-dashboard-session-trend-chart" viewBox="0 0 600 170" role="img" aria-label="' + esc(TREND_LABELS[metric]) +
      ' by Session, oldest to newest. Session details are available in pages below the chart."><line x1="34" y1="126" x2="566" y2="126" stroke="currentColor" stroke-opacity=".45"/>' +
      lines + dots + labels + '</svg>';
  }
  function trendVisiblePoints(state) {
    var points = state.historyTrend && Array.isArray(state.historyTrend.points) ? state.historyTrend.points : [];
    return state.historyTrendRange === 'all' ? points : points.slice(-([10, 25].indexOf(state.historyTrendRange) >= 0 ? state.historyTrendRange : 10));
  }
  function trendDetailPage(state) {
    var points = trendVisiblePoints(state), pages = Math.max(1, Math.ceil(points.length / 50));
    var requested = Number.isInteger(state.historyTrendDetailPage) ? state.historyTrendDetailPage : 1;
    var page = Math.max(1, Math.min(pages, requested));
    return { page: page, pages: pages, start: (page - 1) * 50, total: points.length, points: points.slice((page - 1) * 50, page * 50) };
  }
  function sessionTrendDetails(state, metric) {
    var details = trendDetailPage(state);
    return '<nav class="pnhud-dashboard-history-pagination" aria-label="Session trend detail pages">' +
      '<button type="button" data-dashboard-trend-page="previous"' + (details.page <= 1 ? ' disabled' : '') + '>Previous</button>' +
      '<p data-dashboard-trend-page-status tabindex="-1" role="status">Detail Sessions ' + (details.total ? details.start + 1 : 0) + '–' +
      Math.min(details.total, details.start + 50) + ' of ' + details.total + ' · Page ' + details.page + ' of ' + details.pages + '</p>' +
      '<button type="button" data-dashboard-trend-page="next"' + (details.page >= details.pages ? ' disabled' : '') + '>Next</button></nav>' +
      '<ol class="pnhud-dashboard-session-trend-points" start="' + (details.start + 1) + '" aria-label="Session trend details">' + details.points.map(function (point) {
        var stat = point.stats && point.stats[metric]; var date = historyDate(point.endedAt || point.startedAt);
        var value = trendDisplayValue(metric, stat); var proof = stat && stat.evidenceStatus ? stat.evidenceStatus : 'unavailable';
        var support = trendSupportText(metric, stat); var weak = proof === 'weak' || proof === 'insufficient';
        var detail = date + ', ' + TREND_LABELS[metric] + ' ' + (value === '—' ? 'unsupported' : value) + ', ' + support + ', ' + integer(point.playerHandCount) + ' player hands, ' + proof + ' evidence';
        return '<li><button type="button" data-dashboard-trend-session="' + esc(point.sessionId) + '" aria-label="Open ' + esc(detail) + '" class="' + (weak ? 'pnhud-dashboard-session-trend-weak' : '') + '"><strong>' + esc(shortTrendDate(point.endedAt || point.startedAt)) + '</strong><span>' + esc(value) + '</span><small>' + esc(support) + ' · ' + integer(point.playerHandCount) + ' hands · ' + esc(proof) + ' evidence</small></button></li>';
      }).join('') + '</ol>';
  }
  function historyTrendHtml(state) {
    var series = state.historyTrend;
    var metric = TREND_IDS.indexOf(state.historyTrendMetric) >= 0 ? state.historyTrendMetric : 'vpip';
    var range = [10, 25, 'all'].indexOf(state.historyTrendRange) >= 0 ? state.historyTrendRange : 10;
    var controls = '<div class="pnhud-dashboard-filter-row">' + historyTabs('history-trends') + historyViews('history-trends') + tableSizeControl(state.tableSize || 'all') +
      situationControl(state.situation || 'overall') + positionControl(state.position || null, state.situation !== 'overall') +
      '<label class="pnhud-dashboard-trend-metric"><span>Metric</span><select data-dashboard-session-trend-metric aria-label="Session trend metric">' + TREND_IDS.map(function (id) {
        return '<option value="' + id + '"' + (id === metric ? ' selected' : '') + '>' + TREND_LABELS[id] + '</option>';
      }).join('') + '</select></label><label class="pnhud-dashboard-trend-range"><span>Show</span><select data-dashboard-session-trend-range aria-label="Session trend range">' +
      [[10, 'Last 10'], [25, 'Last 25'], ['all', 'All']].map(function (item) { return '<option value="' + item[0] + '"' + (item[0] === range ? ' selected' : '') + '>' + item[1] + '</option>'; }).join('') + '</select></label></div>';
    var points = series && Array.isArray(series.points) ? series.points : [];
    var visible = trendVisiblePoints(state);
    var supported = visible.filter(function (point) { return point.stats && point.stats[metric] && Number.isFinite(point.stats[metric].value); });
    var nonfinite = metric === 'af' ? visible.filter(function (point) { return point.stats && point.stats.af && point.stats.af.nonFinite; }) : [];
    var body = state.historyTrendLoading ? '<p class="pnhud-dashboard-empty" role="status">Loading Session trends...</p>'
      : state.historyTrendError ? '<p class="pnhud-dashboard-error" role="status">' + esc(state.historyTrendError) + '</p>'
      : !points.length ? '<p class="pnhud-dashboard-empty">No Session trend data yet.</p>'
      : '<p class="pnhud-dashboard-help">' + visible.length + ' of ' + (series.totalSessionCount === undefined ? points.length : series.totalSessionCount) + ' canonical Sessions · oldest to newest' + (points.length === 1 ? ' · one Session recorded' : '') + '.</p>' +
        (!supported.length ? '<p class="pnhud-dashboard-empty">' + (nonfinite.length ? 'No finite AF values in these Sessions.' : 'No supported ' + esc(TREND_LABELS[metric]) + ' observations in these Sessions.') + '</p>' : '') +
        (nonfinite.length ? '<p class="pnhud-dashboard-help">∞ AF observations have recorded aggression and zero calls; their action/call counts appear below. They remain gaps in the chart.</p>' : '') +
        sessionTrendChart(visible, metric) + sessionTrendDetails(state, metric);
    return '<div class="pnhud-dashboard-window" role="document"><header class="pnhud-dashboard-drag-handle"><div><h2>' + esc(state.displayName || 'Tracked player') + '</h2><p>Session History · Trends</p></div><button type="button" class="pnhud-dashboard-close" aria-label="Close player dashboard">×</button></header><div class="pnhud-dashboard-body">' + controls + '<section class="pnhud-dashboard-section pnhud-dashboard-session-trends"><h3>' + esc(TREND_LABELS[metric]) + ' by Session</h3>' + body + '</section></div><button type="button" class="pnhud-dashboard-resize" aria-label="Resize player dashboard" title="Drag to resize; arrow keys resize"></button></div>';
  }
  function historyDeletionHtml(state) {
    if (state.mode !== 'history-detail' || !state.selectedHistorySessionId) return '';
    if (state.selectedHistorySessionId === state.currentHistoricalSessionId) return '<section class="pnhud-dashboard-section pnhud-dashboard-history-deletion"><h3>Career data</h3><p class="pnhud-dashboard-help">This is the current live Session. Use Settings → Data → Remove Current Session from Career &amp; Reset so live Session identity rotates safely.</p></section>';
    var preview = state.historyDeletionPreview && state.historyDeletionPreview.sessionId === state.selectedHistorySessionId ? state.historyDeletionPreview : null;
    var error = state.historyDeletionError ? '<p class="pnhud-dashboard-error" role="status">' + esc(state.historyDeletionError) + '</p>' : '';
    var status = state.historyDeletionLoading ? '<p class="pnhud-dashboard-help" role="status">Loading authoritative whole-Session preview...</p>' :
      state.historyDeletionBusy ? '<p class="pnhud-dashboard-help" role="status">Deleting this Session from Career...</p>' : '';
    var action = '<button type="button" class="pnhud-dashboard-delete-session pnhud-destructive" data-dashboard-delete-session' +
      (state.loading || state.error || state.historyDeletionLoading || state.historyDeletionBusy ? ' disabled' : '') + '>Delete Session from Career</button>';
    if (!preview) return '<section class="pnhud-dashboard-section pnhud-dashboard-history-deletion"><h3>Career data</h3>' +
      '<p class="pnhud-dashboard-help">Remove this entire canonical Session from Career for every player in it.</p>' + action + status + error + '</section>';
    var players = Array.isArray(preview.affectedPlayers) ? preview.affectedPlayers : [];
    var selected = players.find(function (row) { return String(row.playerId) === String(state.playerId); });
    var rows = players.map(function (row) { return '<li>' + esc(row.displayName || row.playerId) + ' · ' + integer(row.handCount) + ' ' +
      (integer(row.handCount) === 1 ? 'hand' : 'hands') + '</li>'; }).join('');
    return '<section class="pnhud-dashboard-section pnhud-dashboard-history-deletion" role="group" aria-labelledby="pnhud-dashboard-delete-title">' +
      '<h3 id="pnhud-dashboard-delete-title">Delete this Session from Career?</h3><p><strong>' + esc(historyDate(preview.endedAt || preview.startedAt)) +
      '</strong> · ' + integer(preview.logicalHandCount) + ' total Session ' + (integer(preview.logicalHandCount) === 1 ? 'hand' : 'hands') +
      ' · ' + integer(preview.physicalRecordCount) + ' stored physical ' + (integer(preview.physicalRecordCount) === 1 ? 'version' : 'versions') +
      ' · ' + integer(preview.affectedPlayerCount) + ' affected ' + (integer(preview.affectedPlayerCount) === 1 ? 'player' : 'players') + '</p>' +
      (selected ? '<p>' + integer(selected.handCount) + ' hands for ' + esc(selected.displayName || selected.playerId) + ' in this Session.</p>' : '') +
      '<ul class="pnhud-dashboard-deletion-players">' + rows + '</ul>' +
      '<p class="pnhud-dashboard-help">This removes the whole Session for every affected player, regardless of the filters above. Career, Recent, and Trends recalculate. There is no in-app Undo; a prior Career backup can restore its records.</p>' +
      status + error + '<div class="pnhud-dashboard-deletion-actions"><button type="button" data-dashboard-cancel-session-deletion' +
      (state.historyDeletionBusy ? ' disabled' : '') + '>Cancel</button><button type="button" class="pnhud-destructive" data-dashboard-confirm-session-deletion' +
      (state.historyDeletionBusy ? ' disabled' : '') + '>Delete Session</button></div></section>';
  }
  function historyListHtml(state) {
    var history = state.historyList;
    var rows = history && Array.isArray(history.sessions) ? history.sessions.slice(0, 50) : [];
    var paging = state.historyPaging;
    var pageStatus = '<p role="status" tabindex="-1" data-dashboard-history-page-status>' +
      (state.historyLoading ? 'Loading Session history...' : 'Page ' + integer(paging && paging.page || 1) + ' · Newest Sessions first') + '</p>';
    var body = state.historyLoading || state.historyError && !history ? ''
      : !rows.length ? '<p class="pnhud-dashboard-empty">' + (paging && paging.next ? 'No participating Sessions in this portion of history. Continue to older Sessions.' : paging && paging.page > 1 ? 'End of Session history.' : 'No historical Sessions recorded yet.') + '</p>'
      : '<div class="pnhud-dashboard-history-rows">' + rows.map(function (row) {
          var cards = fromCounterResult(row.stats, 'session');
          var byId = function (id) { var item = cards.find(function (card) { return card.id === id; }); return item ? item.value : '---'; };
          var current = row.sessionId === state.currentHistoricalSessionId;
          return '<button type="button" class="pnhud-dashboard-history-row" data-dashboard-history-session="' + esc(row.sessionId) + '" aria-label="Open ' + esc(historyDate(row.endedAt || row.startedAt)) + ', ' + integer(row.playerHandCount) + ' hands played' + (current ? ', current Session' : '') + '"><span class="pnhud-dashboard-history-heading"><strong>' + esc(historyDate(row.endedAt || row.startedAt)) + '</strong>' + (current ? '<em>Current Session</em>' : '') + '</span><span>' + integer(row.playerHandCount) + ' hands played' + (integer(row.sessionHandCount) !== integer(row.playerHandCount) ? ' · Session total: ' + integer(row.sessionHandCount) : '') + '</span><small>' + esc(historyComposition(row.playerTableSizeHands)) + '</small><span class="pnhud-dashboard-history-stats">VPIP ' + esc(byId('vpip')) + ' · PFR ' + esc(byId('pfr')) + ' · 3Bet ' + esc(byId('threeBet')) + '</span></button>';
        }).join('') + '</div>';
    var error = state.historyError ? '<p class="pnhud-dashboard-error" role="status">' + esc(state.historyError) + '</p><button type="button" data-dashboard-history-page="retry">Retry</button>' : '';
    var navigation = paging ? '<div class="pnhud-dashboard-history-pages" role="group" aria-label="Session history pages">' +
      '<button type="button" data-dashboard-history-page="start"' + (state.historyLoading ? ' disabled' : '') + '>Newest</button>' +
      '<button type="button" data-dashboard-history-page="previous"' + (state.historyLoading || !paging.trail.length ? ' disabled' : '') + '>Previous</button>' +
      '<button type="button" data-dashboard-history-page="next"' + (state.historyLoading || !paging.next ? ' disabled' : '') + '>Next · Older</button></div>' : '';
    var notice = state.historyNotice ? '<p role="status">' + esc(state.historyNotice) + '</p>' : '';
    var unassigned = history && history.unassigned || {};
    var legacy = integer(unassigned.legacyHandCount) + integer(unassigned.unsupportedHandCount);
    var note = legacy ? '<p class="pnhud-dashboard-help">' + legacy + ' Career ' + (legacy === 1 ? 'hand lacks' : 'hands lack') + ' explicit Session provenance and ' + (legacy === 1 ? 'is' : 'are') + ' not grouped into Sessions.</p>' : '';
    return '<div class="pnhud-dashboard-window" role="document"><header class="pnhud-dashboard-drag-handle"><div><h2>' + esc(state.displayName || 'Tracked player') + '</h2><p>Session History</p></div><button type="button" class="pnhud-dashboard-close" aria-label="Close player dashboard">×</button></header><div class="pnhud-dashboard-body"><div class="pnhud-dashboard-filter-row">' + historyTabs('history-list') + historyViews('history-list') + '</div><section class="pnhud-dashboard-section pnhud-dashboard-history"><h3>Sessions</h3>' + notice + pageStatus + error + body + navigation + note + '</section></div><button type="button" class="pnhud-dashboard-resize" aria-label="Resize player dashboard" title="Drag to resize; arrow keys resize when focused"></button></div>';
  }
  function assignedNameEditorHtml(state) {
    if (!Object.prototype.hasOwnProperty.call(state, 'assignedNameReady')) return '';
    var disabled = !state.assignedNameReady || state.assignedNameBusy ? ' disabled' : '';
    var nativeIdentity = 'PokerNow nickname: ' + (state.nativeName || 'Unavailable') + ' · PokerNow player ID: ' + state.playerId;
    return '<details class="pnhud-dashboard-section pnhud-assigned-name-editor" data-assigned-name-player-id="' + esc(state.playerId) + '"' + (state.assignedNameEditorOpen ? ' open' : '') + '><summary class="pnhud-assigned-name-toggle" title="' + esc(nativeIdentity) + '">Edit assigned name</summary><div><small>' + esc(nativeIdentity) + '</small></div>' +
      '<div class="pnhud-assigned-name-controls"><label class="pnhud-assigned-name-field">Assigned name<input class="pnhud-assigned-name-input" type="text" maxlength="200" autocomplete="off" aria-label="Assigned name" placeholder="Use PokerNow nickname" value="' + esc(state.assignedNameDraft || '') + '"' + disabled + '></label>' +
      '<button type="button" class="pnhud-assigned-name-save"' + disabled + '>Save assigned name</button><button type="button" class="pnhud-assigned-name-clear"' + disabled + '>Remove assigned name</button></div>' +
      '<span role="status" aria-live="polite">' + esc(state.assignedNameStatus || '') + '</span><p class="pnhud-dashboard-help">Only changes names shown in this HUD, not PokerNow itself. Does not verify identity or link accounts. Remove the assigned name to use the PokerNow nickname again.</p></details>';
  }
  function sessionCsvHtml(state) {
    if(state.mode!=='history-detail'||state.sessionCsvEnabled!==true)return '';
    var current=Boolean(state.selectedHistorySessionId&&state.selectedHistorySessionId===state.currentHistoricalSessionId);
    return '<section class="pnhud-dashboard-section pnhud-career-csv pnhud-session-csv" aria-label="Session analysis export"><button type="button" data-session-csv'+(state.sessionCsvBusy||state.loading||state.error||!state.selectedHistorySessionId?' disabled':'')+'>Export Session CSV — all players</button><p class="pnhud-dashboard-help">All recorded participants in this saved Session, across all filters; not just this player. '+(current?'Current Session: saved hands so far. ':'')+'Retained captured hands may omit hands actually played. Analysis CSV — cannot restore extension data. Import ID columns as Text.</p><p role="status" aria-live="polite" tabindex="-1" data-session-csv-status>'+esc(state.sessionCsvStatus||'')+'</p></section>';
  }
  function careerCsvHtml(state) {
    if(state.mode!=='career'||state.nativeTarget||state.careerCsvEnabled!==true)return '';
    return '<section class="pnhud-dashboard-section pnhud-career-csv" aria-label="Career analysis export"><button type="button" data-career-csv="individual"'+(state.careerCsvBusy||state.loading||state.error?' disabled':'')+'>Export Career CSV</button><p class="pnhud-dashboard-help">This account’s full saved Career. CSV files cannot restore data.</p><p role="status" aria-live="polite" tabindex="-1" data-career-csv-status>'+esc(state.careerCsvStatus||'')+'</p></section>';
  }
  function render(state) {
    state = state || {};
    // Notes ends the ordinary body; History list/Trends have no Notes, so use
    // their body footer without adding or rearranging unrelated sections.
    var bodyEnd = '</div><button type="button" class="pnhud-dashboard-resize"';
    return renderStats(state).replace(bodyEnd, sessionCsvHtml(state) + careerCsvHtml(state) + assignedNameEditorHtml(state) + bodyEnd);
  }
  function renderStats(state) {
    state = state || {}; if (state.mode === 'history-list') return historyListHtml(state); if (state.mode === 'history-trends') return historyTrendHtml(state);
    var historical = state.mode === 'history-detail'; var mode = state.mode === 'career' ? 'career' : state.mode === 'recent' ? 'recent' : 'session'; var situation = SITUATION_OPTIONS.some(function (option) { return option.value === state.situation; }) ? state.situation : 'overall'; var position = situation === 'overall' && POSITION_OPTIONS.indexOf(state.position) >= 0 ? state.position : null; var modeLabel = historical ? 'Historical Session' : mode === 'career' ? 'Career' : mode === 'recent' ? 'Recent' : 'Current session';
    var tableSize = TABLE_SIZE_OPTIONS.some(function (option) { return option.value === state.tableSize; }) ? state.tableSize : 'all'; var scoped = Boolean(position || situation !== 'overall' || tableSize !== 'all'); var source = historical || mode === 'recent' ? state.coreStats : scoped ? state.coreStats : state.coreStats || (mode === 'career' ? state.careerStats : state.sessionStats); var missingScopedSource = Boolean(scoped && !source && !state.loading && !state.error); var evidenceContext = { position: position, situation: situation, opponentMode: 'overall', tableSize: tableSize }; var cards = (historical || mode === 'recent') && (!source || state.error || state.loading) ? [] : cardsFor(source, mode === 'recent' ? 'career' : mode, evidenceContext); var hands = cards.length ? cards[0].numerator : 0; var coverage = source && source.coverage || {};
    if (mode === 'recent') {
      var requestedRecentCount = integer(state.recentWindow && state.recentWindow.count || 5);
      var availableRecentCount = state.recentComparison && state.recentComparison.recent &&
        integer(state.recentWindow.type === 'hands' ? state.recentComparison.recent.selectedPlayerHandCount : state.recentComparison.recent.selectedSessionCount);
      modeLabel += ' · ' + (availableRecentCount === null || availableRecentCount === undefined ? requestedRecentCount : availableRecentCount) +
        ' ' + (state.recentWindow && state.recentWindow.type === 'hands' ? 'Hands' : 'Sessions') +
        (availableRecentCount !== null && availableRecentCount !== undefined && availableRecentCount < requestedRecentCount ? ' available' : '');
    }
    if(state.nativeUnsupportedStats)cards=cards.map(function(c){return state.nativeUnsupportedStats.includes(c.id)?Object.assign({},c,{value:'---',numerator:null,denominator:null,sample:'Unavailable in retained Session counters'}):c;});
    var name = state.displayName || 'Tracked player'; var noteValue = Object.prototype.hasOwnProperty.call(state, 'noteDraft') ? state.noteDraft : state.note; var headerProfile = analysisBucket(source, state) && state.profile && (state.profile.displayedArchetype || state.profile.rawArchetype); var tableLabel = ({ all: 'All table sizes', HU: 'HU', '3_TO_5': '3–5 handed', SIX_PLUS: '6+ handed' })[tableSize]; var context = modeLabel + (historical ? ' · ' + historyDate(state.selectedHistorySummary && (state.selectedHistorySummary.endedAt || state.selectedHistorySummary.startedAt)) : '') + ' · ' + tableLabel + (situation !== 'overall' ? ' · ' + situationLabel(situation) : position ? ' · ' + position : '') + ' · ' + hands + ' ' + (hands === 1 ? 'hand' : 'hands');
    if (mode === 'career' && state.careerTrackingStartedAt) context += ' · Tracked since ' + new Date(state.careerTrackingStartedAt).toLocaleDateString();
    var coreCards = cardsByIds(cards, CORE_IDS); var relationCards = relationalCards(state, mode, cards); var bucket = analysisBucket(source, state); var exactCoverageAvailable = Boolean(source && source.coverage); var noPositionSample = Boolean(position && !state.loading && exactCoverageAvailable && integer(coverage.matchedPositionHands) === 0); var noSituationSample = Boolean(situation !== 'overall' && !state.loading && exactCoverageAvailable && integer(coverage.matchedSituationHands) === 0); var tracked = coverage.tableSizeHands && ['HU', '3_TO_5', 'SIX_PLUS'].reduce(function (sum, key) { return sum + integer(coverage.tableSizeHands[key]); }, 0); var analysisHelp = !state.loading && !state.error && hands > 0 && !bucket ? '<p class="pnhud-dashboard-help">Select a table-size segment for calibrated player analysis.</p>' : ''; var coverageHelp = tableSize === 'all' && tracked !== undefined ? '<p class="pnhud-dashboard-help">Table-size tracked: ' + tracked + ' / ' + hands + ' hands</p>' : '';
    var noRecentPopulation = mode === 'recent' && state.recentComparison && state.recentComparison.recent && !integer(state.recentComparison.recent.selectedPlayerHandCount);
    var coreBody = state.loading ? '<p class="pnhud-dashboard-empty" role="status">Loading ' + (historical ? 'historical Session' : mode === 'recent' ? 'Recent' : 'career') + ' statistics and filters...</p>' : state.error ? '<p class="pnhud-dashboard-error" role="status">' + esc(state.error) + '</p>' : noRecentPopulation ? '<p class="pnhud-dashboard-empty">' + (state.recentWindow && state.recentWindow.type === 'hands' ? 'No ordered Career hands are available for this hand window.' : 'No explicit recent Session history exists for this player. A hand window may include dated unassigned Career hands.') + '</p>' : missingScopedSource ? '<p class="pnhud-dashboard-empty">Filtered statistics and evidence are unavailable for this context.</p>' : noPositionSample ? '<p class="pnhud-dashboard-empty">No position-tracked hands for ' + esc(position) + ' yet.</p>' : noSituationSample ? '<p class="pnhud-dashboard-empty">No exact heads-up postflop hands for ' + esc(situationLabel(situation).toLowerCase()) + ' yet.</p>' : !cards.length ? '<p class="pnhud-dashboard-empty">No ' + (mode === 'career' ? 'career' : mode === 'recent' ? 'recent' : 'session') + ' hands tracked yet.</p>' : '<div class="pnhud-dashboard-stat-grid pnhud-dashboard-core-grid">' + cardsHtml(coreCards) + '</div>';
    var relationContext = tableLabel + ' · ' + (situation !== 'overall' ? situationLabel(situation) + ' · ' : position ? position + ' · ' : ''); relationContext += state.opponentMode === 'self' ? 'Vs You' : state.opponentMode === 'others' ? 'Vs Everyone Else' : 'Overall';
    var relationBody = state.loading ? '<p class="pnhud-dashboard-empty">Loading relational samples...</p>' : state.error ? '' : missingScopedSource ? '<p class="pnhud-dashboard-empty">Filtered relational evidence is unavailable for this context.</p>' : noPositionSample ? '<p class="pnhud-dashboard-empty">No supported relational sample for this position.</p>' : noSituationSample ? '<p class="pnhud-dashboard-empty">No supported relational sample for this situation.</p>' : '<div class="pnhud-dashboard-stat-grid pnhud-dashboard-relational-grid">' + cardsHtml(relationCards) + '</div>';
    var relationalCoverage = state.opponentMode && state.opponentMode !== 'overall' ? relationCards.reduce(function (sum, item) { return sum + integer(item.denominator); }, 0) : null;
    var profileBucket = bucket || (tableSize !== 'all' && !state.loading && !state.error && source && hands === 0 ? tableSize : null);
    var historyHeader = historical ? '<button type="button" class="pnhud-dashboard-history-back">← Back to ' + (state.historyReturnMode === 'history-trends' ? 'Trends' : 'Sessions') + '</button><p class="pnhud-dashboard-help">' + esc(historyComposition(state.selectedHistorySummary && state.selectedHistorySummary.playerTableSizeHands)) + ' · ' + integer(state.selectedHistorySummary && state.selectedHistorySummary.playerHandCount) + ' hands played</p>' : '';
    return '<div class="pnhud-dashboard-window" role="document"><header class="pnhud-dashboard-drag-handle"><div><div class="pnhud-dashboard-title"><h2>' + esc(name) + '</h2>' + (headerProfile ? '<span class="pnhud-dashboard-header-profile">' + esc(headerProfile) + '</span>' : '') + '</div><p>' + esc(context) + '</p><small title="Canonical stable player ID">ID ' + esc(state.playerId) + '</small></div><button type="button" class="pnhud-dashboard-close" aria-label="Close player dashboard">×</button></header><div class="pnhud-dashboard-body"><div class="pnhud-dashboard-filter-row">' + historyTabs(state.mode) + (historical ? historyHeader : '') + (mode === 'recent' ? recentWindowControl(state.recentWindow) : '') + tableSizeControl(tableSize) + situationControl(situation) + positionControl(position, situation !== 'overall') + '</div>' + (mode === 'recent' ? recentPopulationHtml(state) : '') + '<section class="pnhud-dashboard-section"><h3>Core stats</h3>' + coverageHtml(state, coverage, mode, position, situation) + coverageHelp + analysisHelp + coreBody + '</section>' + historyDeletionHtml(state) + (mode === 'recent' ? recentComparisonHtml(state) : trendsHtml(state, mode)) + '<section class="pnhud-dashboard-section pnhud-dashboard-relational"><div class="pnhud-dashboard-section-heading"><div><h3>Relational stats</h3><small>' + esc(relationContext) + '</small></div>' + opponentControl(state) + '</div>' + relationBody + (relationalCoverage !== null ? '<p class="pnhud-dashboard-help">' + relationalCoverage + ' supported relational ' + (relationalCoverage === 1 ? 'opportunity' : 'opportunities') + ' across 3Bet, F3B, and FCB. Missing counterpart history is excluded.</p>' : '<p class="pnhud-dashboard-help">Opponent context applies only to 3Bet, F3B, and FCB.</p>') + '</section>' + (missingScopedSource || noPositionSample || noSituationSample ? '' : insightsHtml(state, cards, relationCards, mode === 'recent' ? 'career' : mode, { position: position, situation: situation, opponentMode: state.opponentMode || 'overall', tableSize: tableSize }, bucket, mode === 'recent')) + (historical || mode === 'recent' ? '' : reviewSignalsHtml(state, cards, mode, evidenceContext, bucket)) + (profileBucket ? profileHtml(state.profile, historical ? 'historical' : mode, profileBucket) : '') + '<section class="pnhud-dashboard-section"><div class="pnhud-dashboard-notes-heading"><h3>Notes</h3><span class="pnhud-dashboard-note-status" role="status" aria-live="polite">' + esc(state.noteStatus || '') + '</span></div><textarea class="pnhud-dashboard-note" maxlength="5000" aria-label="Notes for ' + esc(name) + '" placeholder="Add a private note about this player...">' + esc(noteValue || '') + '</textarea>' + (typeof state.noteConflict === 'string' ? '<details><summary>Current saved note</summary><p>' + esc(state.noteConflict || '(empty)') + '</p></details>' : '') + '<div class="pnhud-dashboard-note-actions"><button type="button" class="pnhud-dashboard-save-note">Save Note</button><button type="button" class="pnhud-dashboard-clear-note"' + (!noteValue ? ' disabled' : '') + '>Clear Note</button></div><p class="pnhud-dashboard-help">Notes are keyed only by stable player ID and are unaffected by dashboard filters.</p></section></div><button type="button" class="pnhud-dashboard-resize" aria-label="Resize player dashboard" title="Drag to resize; arrow keys resize when focused"></button></div>';
  }
  function renderNative(input) {
    var result=input.result||{},stats=result.statistics||{},scope=input.scope||'career';
    var state={displayName:input.displayName||'Selected identity',playerId:input.identityLabel||'',mode:scope==='live'?'session':scope==='session'?'history-detail':scope,
      position:input.filters?.position||null,situation:input.filters?.situation||'overall',tableSize:input.filters?.tableSize||'all',opponentMode:'overall',noteDraft:input.noteDraft||'',noteStatus:input.noteStatus||'',
      profile:input.profile||null,loading:Boolean(input.loading),error:input.error||(!result.available&&!input.loading?(result.reason||result.status||'No supported retained statistics available.'):null)};
    if(scope==='trends'){
      state.mode='history-trends';state.historyTrendLoading=state.loading;state.historyTrendError=state.error;state.historyTrendMetric=input.trendMetric||'vpip';state.historyTrendRange='all';state.historyTrendDetailPage=input.trendPage||1;
      state.historyTrend={totalSessionCount:stats.recent?.totalSessions,points:(stats.sessions||[]).slice().reverse().map(function(row){var metrics={};fromCounterResult({counters:row.counters},'career').filter(function(c){return TREND_IDS.includes(c.id);}).forEach(function(c){metrics[c.id]={numerator:c.numerator,denominator:c.denominator,value:c.denominator>0?(c.id==='af'?c.numerator/c.denominator:c.numerator/c.denominator*100):null,nonFinite:c.id==='af'&&c.denominator===0&&c.numerator>0,evidenceStatus:c.evidence.status};});return{sessionId:row.sessionId,playerHandCount:row.hands,stats:metrics};})};
      return render(state).replace('<h3>','<p role="note">Retained selected-member contributions ordered by last retained contribution. Whole-Session dates and completeness are unknown.</p><h3>');
    }
    if(scope==='history'){
      state.mode='history-list';state.historyError=state.error;state.historyLoading=state.loading;
      state.historyList={sessions:(stats.sessions||[]).map(function(row){return {sessionId:row.sessionId,playerHandCount:row.hands,sessionHandCount:row.hands,startedAt:row.firstRetainedAt,endedAt:row.lastRetainedAt,stats:row.counters?{counters:row.counters}:null};}),unassigned:{legacyHandCount:stats.unassignedHands||stats.recent?.unassignedHands||0}};
      state.historyNotice='Retained selected-member contributions only. Ordering follows retained contributions; whole-Session completeness and missing identities are not inferred.'+(stats.limited?' Showing '+(stats.sessions||[]).length+' of '+stats.totalSessions+' retained Sessions. Enter an exact UUID for older contributions.':'');
      return render(state).replace('Session History',scope==='trends'?'Historical Trends':'Session History');
    }
    state.coreStats=stats.filtered||stats.player||stats.playerCounters||null;
    if(scope==='live')state.nativeUnsupportedStats=['af'];
    if(scope==='recent'){state.nativeRecentOnly=true;state.recentWindow={type:'sessions',count:5};state.recentComparison={recent:{selectedPlayerHandCount:stats.player?.counters?.hands||0,selectedSessionCount:stats.recent?.selectedSessionIds?.length||0}};}
    var html=render(state);if(scope==='career'&&result.available&&result.grouped===false)html=html.replace('<div class="pnhud-dashboard-body">','<div class="pnhud-dashboard-body"><p role="note">Raw V1.5 Career uses normalized ID keys. Original historical typed participation is not established by this view.</p>');return state.error||state.loading?html.replace(' · 0 hands</p>',' · Data unavailable</p>'):html;
  }

  // Analysis CSV stays on the existing Dashboard load path. No persistence or backup codec.
  var CSV_METRICS = Object.freeze([
    ['VPIP (%)','vpip','vpipMade','vpipOpportunities'], ['PFR (%)','pfr','pfrMade','pfrOpportunities'],
    ['AF','af','postflopAggressiveActions','postflopCalls'], ['3Bet (%)','threeBet','threeBetMade','threeBetOpportunities'],
    ['F3B (%)','foldToThreeBet','foldToThreeBet','foldToThreeBetOpportunities'],
    ['Flop CBet (%)','flopCBet','flopCBetMade','flopCBetOpportunities'],
    ['FCB (%)','foldToFlopCBet','foldToFlopCBet','foldToFlopCBetOpportunities'],
    ['WTSD (%)','wtsd','wtsdMade','wtsdOpportunities'], ['W$SD (%)','wsd','wsdMade','wsdOpportunities']
  ]);
  var CSV_HEADERS = Object.freeze(['Exported at UTC','Dataset','Career view','Data scope','Capture scope',
    'PokerNow player ID','Original ID type','Assigned name','PokerNow nickname','Nickname source',
    'Linked group ID','Linked group name','Source accounts (typed JSON)','Hands'].concat(
      CSV_METRICS.reduce(function(columns,m){return columns.concat([m[0],m[2],m[3]]);},[])));
  function csvCell(value) {
    var text=String(value===null||value===undefined?'':value);
    // Visible prefix; never use an executable formula to force text formatting.
    // Cover whitespace, controls/format characters and fullwidth formula prefixes.
    if (/^[\s\p{Cc}\p{Cf}]*[=+\-@＝＋－＠]/u.test(text)||/^[\p{Cc}\p{Cf}]/u.test(text)) text='text: '+text;
    return '"'+text.replace(/"/g,'""')+'"';
  }
  function csvMetricValues(stats) {
    var c=stats.counters,d=stats.derived,values=[];
    var derived=Aggregator.deriveCounters(c);
    CSV_METRICS.forEach(function(m){
      var n=c[m[2]],denominator=c[m[3]],af=m[1]==='af';
      var supported=exactCounter(n)&&exactCounter(denominator)&&(af||n<=denominator);
      var value='N/A',actual=d[m[1]],expected=derived[m[1]];
      if(supported&&Object.prototype.hasOwnProperty.call(d,m[1])){
        // Chrome JSON messaging changes Infinity to null; exact AF counters
        // disambiguate it using the original aggregator derivation.
        if(expected===Infinity&&(actual===Infinity||actual===null))value='Infinity';
        else if(expected!==null&&Number.isFinite(actual)){
          if(actual!==expected)throw new Error('Career rates do not match their counters. Reload Career and try again.');
          value=actual.toFixed(af?2:1);
        }
      }
      values.push(value,supported?n:'N/A',supported?denominator:'N/A');
    });
    return values;
  }
  function csvSerialize(data,at) {
    if(!data||!['Individual','Combined'].includes(data.view)||!data.stats||!data.stats.counters||!data.stats.derived)
      throw new Error('Career counters are unavailable. Reload Career and try again.');
    var c=data.stats.counters;
    if(!exactCounter(c.hands))throw new Error('Career hand count is unavailable. Reload Career and try again.');
    var id=data.view==='Individual'?data.playerId:data.groupId;
    if(typeof id!=='string'||!id)throw new Error('The selected identity is unavailable. Select it again.');
    if(data.view==='Combined'&&(!Array.isArray(data.members)||!data.members.length||data.members.some(function(member){
      return typeof member!=='string'&&!(typeof member==='number'&&Number.isSafeInteger(member));
    })))throw new Error('Linked source IDs are unavailable. Review linked accounts again.');
    var stamp=new Date(at===undefined?Date.now():at).toISOString();
    var values=[stamp,'Career statistics',data.view,'Overall cumulative Career; unfiltered',
      'Captured accepted hands only; uncaptured and pending hands not implied',
      data.view==='Individual'?data.playerId:'',data.view==='Individual'?typeof data.playerId:'',
      data.view==='Individual'?data.assignedName||'':'',data.view==='Individual'?data.nickname||'':'',
      data.view==='Individual'&&data.nickname?'Latest recorded Career nickname':'',
      data.view==='Combined'?data.groupId:'',data.view==='Combined'?data.groupName||'':'',
      JSON.stringify((data.view==='Combined'?data.members:[data.playerId]).map(function(member){return {type:typeof member,id:member};})),c.hands];
    values=values.concat(csvMetricValues(data.stats));
    var safeId=id.replace(/[^a-zA-Z0-9_-]/g,'_').slice(0,64)||'identity';
    return {fileName:'pokernow-'+data.view.toLowerCase()+'-career-'+safeId+'-'+stamp.replace(/[:.]/g,'-')+'.csv',
      text:'\ufeff'+CSV_HEADERS.map(csvCell).join(',')+'\r\n'+values.map(csvCell).join(',')+'\r\n'};
  }

  var SESSION_CSV_HEADERS=Object.freeze(['Exported at UTC','Dataset','Data source','Capture scope','Canonical Session UUID',
    'Provider','Host','Game/room ID','First captured hand UTC','Last captured hand UTC','Captured Session hand count',
    'PokerNow player ID','Original ID type','Assigned name','PokerNow nickname','Nickname source','Source account (typed JSON)','Hands'].concat(
      CSV_METRICS.reduce(function(columns,m){return columns.concat([m[0],m[2],m[3]]);},[])));
  function csvSession(data,at) {
    if(!data||!data.session||typeof data.session.sessionId!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(data.session.sessionId)||
        !Array.isArray(data.players)||!data.players.length||!exactCounter(data.session.capturedHandCount)||data.session.capturedHandCount<1)
      throw new Error('Select an available canonical saved Session, then retry the export.');
    var session=data.session,stamp=new Date(at===undefined?Date.now():at).toISOString(),seen=new Set();
    function time(value){if(value===null)return '';if(!exactCounter(value))throw new Error('Saved Session timestamps are unavailable. Reload History and retry.');return new Date(value).toISOString();}
    var prefix=[stamp,'Session statistics','READY canonical Session projections',data.knownCurrent
      ?'Known current Session — saved accepted hands so far; complete observation not implied'
      :'Selected saved Session — retained accepted hands only; complete observation not implied',
      session.sessionId,session.provider||'',session.host||'',session.gameId||'',time(session.firstCapturedAt),time(session.lastCapturedAt),session.capturedHandCount];
    var lines=[SESSION_CSV_HEADERS.map(csvCell).join(',')];
    data.players.forEach(function(player){
      if(typeof player.playerId!=='string'||!player.playerId||seen.has(player.playerId)||player.originalIdType!=='string'||
          !player.counters||!player.derived||!exactCounter(player.counters.hands))
        throw new Error('A complete unambiguous saved Session participant population is unavailable. Reload History and retry.');
      seen.add(player.playerId);
      var values=prefix.concat([player.playerId,'string',player.assignedName||'',player.nickname||'',
        player.nickname?'Latest recorded Career nickname':'',JSON.stringify({type:'string',id:player.playerId}),player.counters.hands],csvMetricValues(player));
      lines.push(values.map(csvCell).join(','));
    });
    return {fileName:'pokernow-session-'+session.sessionId+'-'+stamp.replace(/[:.]/g,'-')+'.csv',text:'\ufeff'+lines.join('\r\n')+'\r\n'};
  }

  async function csvIndividual(service,id) {
    if(typeof id!=='string'||!id||!service)throw new Error('Select a PokerNow player with saved Career data.');
    if(['careerDashboardStats','careerStats','readPlayerAssignedName'].some(function(method){return typeof service[method]!=='function';}))
      throw new Error('Career export service is unavailable. Reload the table and try again.');
    var values=await Promise.all([
      service.careerDashboardStats(id,{position:null,situation:'overall',tableSize:'all',opponentMode:'overall',selfPlayerId:null}),
      service.careerStats(id),service.readPlayerAssignedName(id)
    ]);
    var dashboard=values[0],player=values[1],names=values[2];
    if(!dashboard||!dashboard.core||!dashboard.core.counters||dashboard.core.playerId!==id||!player||!player.counters||player.playerId!==id||
       !names||!Number.isSafeInteger(names.identityRevision)||!Array.isArray(names.players))
      throw new Error('Current Career data is unavailable. Reload Career and try again.');
    if(Aggregator.COUNTER_FIELDS.some(function(key){return dashboard.core.counters[key]!==player.counters[key];}))
      throw new Error('Career changed while preparing the export. Try again.');
    var assigned=names.players.find(function(row){return row.playerId===id;});
    return {view:'Individual',playerId:id,assignedName:assigned&&assigned.assignedName||'',nickname:player.latestDisplayName||'',stats:dashboard.core};
  }
  async function csvAllIndividuals(service) {
    if (!service) throw new Error('Saved Career accounts are unavailable.');
    async function revision() {
      var state = await service.careerSessionProjectionState();
      if (!state || typeof state.ledgerRevision !== 'string' || !state.ledgerRevision ||
          typeof state.careerGeneration !== 'string' || !state.careerGeneration)
        throw new Error('A stable Career revision is unavailable. Try again after history loads.');
      return JSON.stringify([state.careerGeneration, state.ledgerRevision]);
    }
    var baseline = await revision();
    var summaries = await service.careerPlayerSummaries();
    if (!Array.isArray(summaries)) throw new Error('Saved account list unavailable.');
    var ids = summaries.filter(function (row) { return row && row.handsAvailable !== false && exactCounter(row.hands) && row.hands > 0; })
      .map(function (row) { return row.playerId; });
    if (!ids.length || ids.some(function (id) { return typeof id !== 'string' || !id; }) || new Set(ids).size !== ids.length)
      throw new Error('No valid, distinct saved accounts to export.');
    var names = await service.readPlayerAssignedName(ids[0]);
    if (!names || !Number.isSafeInteger(names.identityRevision)) throw new Error('Account names are unavailable.');
    var rows = [];
    for (var id of ids) rows.push(await csvIndividual(service, id));
    return { rows: rows, verify: async function () {
      var currentNames = await service.readPlayerAssignedName(ids[0]);
      if (!currentNames || currentNames.identityRevision !== names.identityRevision || await revision() !== baseline)
        throw new Error('Career or account names changed during export. Try again.');
    } };
  }

  function csvSerializeIndividuals(rows, at) {
    var header = '\ufeff' + CSV_HEADERS.map(csvCell).join(',') + '\r\n';
    var body = rows.map(function (row) { return csvSerialize(row, at).text.slice(header.length); }).join('');
    return { fileName: 'pokernow-all-individual-career-' + new Date(at).toISOString().replace(/[:.]/g, '-') + '.csv', text: header + body };
  }

  function csvDownload(file,env) {
    var anchor,href;
    try {
      href=env.URL.createObjectURL(new env.Blob([file.text],{type:'text/csv;charset=utf-8'}));
      anchor=env.document.createElement('a');anchor.href=href;anchor.download=file.fileName;anchor.style.display='none';
      env.document.documentElement.appendChild(anchor);anchor.click();
    } finally { if(anchor)anchor.remove();if(href)env.URL.revokeObjectURL(href); }
  }
  function csvAction(options) {
    var busy=false;
    return Object.freeze({get busy(){return busy;},run:async function(selection){
      if(busy)return false;
      busy=true;options.report(true,options.preparing||'Preparing overall cumulative Career CSV…',selection);
      try {
        var data=await options.prepare(selection);
        if(!options.current(selection))throw new Error(options.selectionError||'Selection changed. Select Career and export again.');
        var file=(options.serialize||csvSerialize)(data,options.now?options.now():Date.now());
        if(options.validate)await options.validate(data,selection);
        // No await between the final fence/selection check and download.
        if(!options.current(selection))throw new Error('Selection changed. Select Career and export again.');
        options.commit(file);
        options.report(false,'CSV download requested. Analysis CSV — cannot restore extension data.',selection);
        return true;
      } catch(error){options.report(false,error.message||'Career CSV unavailable. Reload Career and try again.',selection);return false;}
      finally{busy=false;}
    }});
  }
  var careerCsv=Object.freeze({sessionHeaders:SESSION_CSV_HEADERS,serializeSession:csvSession,headers:CSV_HEADERS,serialize:csvSerialize,individual:csvIndividual,allIndividuals:csvAllIndividuals,serializeIndividuals:csvSerializeIndividuals,download:csvDownload,createAction:csvAction});

  return Object.freeze({ careerCsv:careerCsv, renderNative:renderNative,PROFILE_ORDER: PROFILE_ORDER, POSITION_OPTIONS: POSITION_OPTIONS, SITUATION_OPTIONS: SITUATION_OPTIONS, TABLE_SIZE_OPTIONS: TABLE_SIZE_OPTIONS, RECENT_WINDOW_OPTIONS: RECENT_WINDOW_OPTIONS, CORE_IDS: CORE_IDS, RELATIONAL_IDS: RELATIONAL_IDS, TREND_IDS: TREND_IDS, CAREER_CONTEXT_POLICY: CAREER_CONTEXT_POLICY, createGeometryController: createGeometryController, careerProfile: careerProfile, fromSession: fromSession, fromCareer: fromCareer, fromCounterResult: fromCounterResult, selectTrendWindow: selectTrendWindow, trendDelta: trendDelta, careerRevisionsMatch: careerRevisionsMatch, requestMatches: requestMatches, trendDetailPage: trendDetailPage, sessionTrendChart: sessionTrendChart, sessionTrendDetails: sessionTrendDetails, render: render, percentageText: percentageText, afText: afText, careerMetricText: careerMetricText });
});
