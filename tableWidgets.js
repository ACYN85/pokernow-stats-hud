/* Optional table tools. UI-only state; no Session, Career or identity access. */
(function (root) {
  'use strict';
  var COUNTER_MAX = 999;
  var IDS = ['dice', 'random', 'counter', 'roulette', 'clock'];
  var LABELS = { dice: 'Dice', random: 'Random number', counter: 'Click counter', roulette: 'Mini Roulette', clock: 'Clock' };
  var WHEEL = [0,32,15,19,4,21,2,25,17,34,6,27,13,36,11,30,8,23,10,5,24,16,33,1,20,14,31,9,22,18,29,7,28,12,35,3,26];
  var PIPS = { 1: [5], 2: [1, 9], 3: [1, 5, 9], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9] };
  var MAX_DURATION_MS = 359999999;
  function clockRun(value) {
    return { elapsedMs: Number.isSafeInteger(value?.elapsedMs) && value.elapsedMs >= 0 ? value.elapsedMs : 0,
      startedAt: Number.isSafeInteger(value?.startedAt) && value.startedAt >= 0 ? value.startedAt : null };
  }
  function clockState(value) {
    var duration = value?.durationMs;
    if (!Number.isInteger(duration) || duration < 1 || duration > MAX_DURATION_MS) {
      var seconds = value?.durationSeconds;
      duration = Number.isInteger(seconds) && seconds >= 1 && seconds <= 359999 ? seconds * 1000 : 300000;
    }
    return { mode: value?.mode === 'timer' ? 'timer' : 'stopwatch',
      durationMs: duration, durationSeconds: Math.min(359999, Math.ceil(duration / 1000)),
      stopwatch: clockRun(value?.stopwatch), timer: clockRun(value?.timer) };
  }
  function clockView(clock, now) {
    var run = clock[clock.mode], duration = clock.durationMs;
    var elapsed = run.elapsedMs + (run.startedAt === null ? 0 : Math.max(0, now - run.startedAt));
    var timer = clock.mode === 'timer', complete = timer && elapsed >= duration;
    return { elapsedMs: elapsed, complete: complete, running: !complete && run.startedAt !== null,
      displayMs: timer ? Math.max(0, duration - elapsed) : elapsed };
  }
  function timeText(ms) {
    return String(Math.floor(ms / 60000)).padStart(2, '0') + ':' +
      String(Math.floor(ms / 1000) % 60).padStart(2, '0') + '.' + String(ms % 1000).padStart(3, '0');
  }
  function parseDuration(text) {
    var parts = /^(?:(\d{1,4}):([0-5]\d)|(\d{1,6}))(?:\.(\d{1,3}))?$/.exec(String(text).trim());
    if (!parts) return null;
    var ms = (Number(parts[1] || 0) * 60 + Number(parts[2] || parts[3])) * 1000 + Number((parts[4] || '').padEnd(3, '0'));
    return ms >= 1 && ms <= MAX_DURATION_MS ? ms : null;
  }
  function normalize(input) {
    var value = input && input.version === 1 ? input : {};
    var state = { version: 1, counterValue: Number.isSafeInteger(value.counterValue) && value.counterValue >= 0 ? Math.min(value.counterValue, COUNTER_MAX) : 0 };
    state.randomMaximum = Number.isInteger(value.randomMaximum) && value.randomMaximum >= 1 && value.randomMaximum <= 100 ? value.randomMaximum : 100;
    state.clockTime = clockState(value.clockTime);
    if (Number.isFinite(value.positionScale) && value.positionScale > 0) state.positionScale = value.positionScale;
    IDS.forEach(function (id) {
      var item = value[id] || {};
      state[id] = { enabled: item.enabled === true, locked: item.locked === true,
        x: Number.isFinite(item.x) ? Math.max(0, Math.min(100000, item.x)) : null,
        y: Number.isFinite(item.y) ? Math.max(0, Math.min(100000, item.y)) : null };
    });
    return state;
  }
  function randomInteger(maximum, crypto) {
    if (!Number.isInteger(maximum) || maximum < 1 || maximum > 100) throw new Error('Unsupported random range');
    var sample = new Uint32Array(1), range = 4294967296, limit = range - range % maximum;
    // Complete equal buckets only. Bounded retries also cover a broken provider.
    for (var attempt = 0; attempt < 32; attempt += 1) {
      crypto.getRandomValues(sample);
      if (sample[0] < limit) return sample[0] % maximum + 1;
    }
    throw new Error('Random source unavailable');
  }
  function position(state, id, viewport, size) {
    var width = Math.max(1, viewport.width), height = Math.max(1, viewport.height);
    var w = Math.min(size.width, Math.max(1, width - 16)), h = size.height;
    var units = viewport.units || 1;
    var columns = Math.max(1, Math.min(IDS.length, Math.floor((width - 16) / 144)));
    var index = IDS.indexOf(id), column = index % columns, row = Math.floor(index / columns);
    var x = state[id].x === null ? width - 12 - w - column * 144 : state[id].x * units;
    // Leave the lower action band free by default; narrow windows stack upward.
    var rows = Math.ceil(IDS.length / columns);
    var reserve = Math.min(136, Math.max(80, height - 8 - rows * 140));
    var y = state[id].y === null ? height - reserve - 132 - row * 140 : state[id].y * units;
    return { x: Math.round(Math.max(8, Math.min(Math.max(8, width - w - 8), x))),
      y: Math.round(Math.max(8, Math.min(Math.max(8, height - h - 8), y))) };
  }
  function create(options) {
    var doc = options.document, win = options.window, state = normalize(options.state), disposed = false;
    var animations = [], nodes = {}, order = IDS.slice(), drag = null, announceTimer = null, clockFrame = null;
    var writing = false, queued = null, echoes = [], protectedRects = [];
    var rootNode = doc.createElement('div'); rootNode.id = 'pnhud-table-widgets'; rootNode.setAttribute('data-pnhud-owned', 'true');
    var announcement = doc.createElement('div'); announcement.className = 'pnhud-widget-announcement';
    announcement.setAttribute('role', 'status'); announcement.setAttribute('aria-live', 'polite'); announcement.setAttribute('aria-atomic', 'true');
    rootNode.appendChild(announcement);
    function animate(node, rolling) {
      if (!node.animate || win.matchMedia && win.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      var animation = node.animate(rolling ? [{transform:'rotate(0deg)'},{transform:'rotate(540deg)'},{transform:'rotate(720deg)'}] : [{opacity:.35,transform:'scale(.94)'},{opacity:1,transform:'scale(1)'}], {duration:rolling ? 360 : 160,easing:'ease-out'});
      animations.push(animation); if(animations.length>12) animations.shift().cancel(); return animation;
    }
    function announce(text) {
      win.clearTimeout(announceTimer); announcement.textContent = '';
      announceTimer = win.setTimeout(function () { announcement.textContent = text; }, 20);
    }
    function save() {
      if (disposed) return;
      queued = normalize(state); drain();
    }
    function drain() {
      if (disposed || writing || !queued) return;
      var value = queued, signature = JSON.stringify(value); queued = null; writing = true;
      echoes.push(signature); if (echoes.length > 32) echoes.shift();
      options.save(value, function (error) {
        writing = false;
        if (error && !disposed) {
          var index = echoes.indexOf(signature); if (index >= 0) echoes.splice(index, 1);
          announce('Widget preference could not be saved.');
        }
        drain();
      });
    }
    function pixelRatio() { return win.devicePixelRatio || 1; }
    var initialScale = pixelRatio();
    function migratePositionScale() {
      if (state.positionScale || !IDS.some(function (id) { return state[id].x !== null || state[id].y !== null; })) return false;
      // Legacy coordinates were layout CSS pixels at the zoom in use when first loaded.
      state.positionScale = initialScale;
      return true;
    }
    function viewport() {
      var visual = win.visualViewport;
      return { width: visual ? visual.width : win.innerWidth, height: visual ? visual.height : win.innerHeight,
        left: visual?.offsetLeft || 0, top: visual?.offsetTop || 0,
        units: (state.positionScale || initialScale) / (pixelRatio() * (visual?.scale || 1)) };
    }
    function placeAt(id, left, top) {
      if (!state.positionScale) state.positionScale = initialScale;
      var frame = viewport();
      state[id].x = Math.max(0, (left - frame.left) / frame.units);
      state[id].y = Math.max(0, (top - frame.top) / frame.units);
      layout();
    }
    function layout() {
      var frame = viewport();
      var points = IDS.map(function (id) {
        var rect = nodes[id].box.getBoundingClientRect();
        return position(state, id, frame, { width: rect.width || 132, height: rect.height || 120 });
      });
      IDS.forEach(function (id, index) {
        var box = nodes[id].box, point = points[index];
        box.style.left = (frame.left + point.x) + 'px';
        box.style.top = (frame.top + point.y) + 'px';
      });
      clipNativeControls();
    }
    function onViewportChange() { cancel(); layout(); }
    function clipNativeControls() {
      if (!options.clipNativeControls) return;
      IDS.forEach(function (id) {
        if (!nodes[id].box.hidden) options.clipNativeControls(nodes[id].box, protectedRects);
      });
      options.clipNativeControls(opener, protectedRects);
      if (!menu.hidden) options.clipNativeControls(menu, protectedRects);
    }
    function bringForward(id) {
      if (order[order.length - 1] === id) return;
      order.splice(order.indexOf(id), 1);
      order.push(id);
      order.forEach(function (item, index) { nodes[item].box.style.zIndex = String(index + 1); });
    }
    var launcher = doc.createElement('div');
    launcher.className = 'pnhud-widget-launcher';
    var menu = doc.createElement('div');
    menu.id = 'pnhud-widget-menu';
    menu.className = 'pnhud-widget-menu';
    menu.setAttribute('role', 'group');
    menu.setAttribute('aria-label', 'Table widgets');
    var pinned = false, hovered = false, dismissed = false;
    function renderMenu() {
      var visible = pinned || hovered && !dismissed;
      menu.hidden = !visible;
      opener.setAttribute('aria-expanded', String(visible));
      IDS.forEach(function (id) { choices[id].setAttribute('aria-pressed', String(state[id].enabled)); });
    }
    function closeMenu() {
      pinned = false;
      dismissed = true;
      renderMenu();
      opener.focus({ preventScroll: true });
    }
    var opener = button('◈', 'Table widgets', launcher, function () {
      if (pinned) return closeMenu();
      pinned = true;
      dismissed = false;
      renderMenu();
    });
    opener.className = 'pnhud-widget-launcher-button';
    opener.setAttribute('aria-controls', menu.id);
    var choices = {};
    var icons = { dice: '⚄', random: '#', counter: '+1', roulette: '◉', clock: '◷' };
    IDS.forEach(function (id) {
      choices[id] = button(icons[id] + ' ' + LABELS[id], 'Toggle ' + LABELS[id], menu, function () {
        configure(id, 'enabled', !state[id].enabled);
        closeMenu();
      });
    });
    launcher.appendChild(menu);
    rootNode.appendChild(launcher);
    launcher.addEventListener('pointerenter', function (event) {
      if (event.pointerType === 'mouse') { hovered = true; renderMenu(); }
    });
    launcher.addEventListener('pointerleave', function () { hovered = false; dismissed = false; renderMenu(); });
    launcher.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && !menu.hidden) { event.preventDefault(); closeMenu(); }
    });
    launcher.addEventListener('pointerenter', clipNativeControls);
    opener.addEventListener('click', clipNativeControls);

    function render() {
      renderMenu();
      IDS.forEach(function (id) {
        var node = nodes[id]; node.box.hidden = !state[id].enabled;
        node.handle.setAttribute('aria-label', LABELS[id] + (state[id].locked ? ', position locked' : ', use arrow keys to move'));
        node.box.classList.toggle('pnhud-widget-unlocked', !state[id].locked);
      });
      var counterText = String(state.counterValue);
      if (nodes.counter.result.textContent !== counterText) nodes.counter.result.textContent = counterText;
      nodes.counter.primary.setAttribute('aria-label', 'Increment click counter, current count ' + state.counterValue);
      var maximum=nodes.random.box.querySelector('input');if(maximum)maximum.value=String(state.randomMaximum);
      renderClock();
      layout();
    }
    function finish(event, cancel) {
      if (!drag || event && event.pointerId !== undefined && event.pointerId !== drag.pointerId) return;
      var active = drag; drag = null;
      doc.removeEventListener('pointermove', move); doc.removeEventListener('pointerup', pointerUp); doc.removeEventListener('pointercancel', pointerCancel);
      doc.removeEventListener('keydown', escapeDrag);
      if (cancel && active.moved) { state[active.id].x = active.oldX; state[active.id].y = active.oldY; layout(); }
      else if (!cancel && active.moved) save();
      try { active.handle.releasePointerCapture(active.pointerId); } catch (_error) { /* Already released. */ }
    }
    function move(event) {
      if (!drag || event.pointerId !== drag.pointerId) return;
      if (!drag.moved && Math.abs(event.clientX-drag.clientX)+Math.abs(event.clientY-drag.clientY)<5) return;
      drag.moved = true; event.preventDefault();
      placeAt(drag.id, drag.x + event.clientX - drag.clientX, drag.y + event.clientY - drag.clientY);
    }
    function button(text, label, parent, action) {
      var node = doc.createElement('button'); node.type = 'button'; node.textContent = text;
      if (label) node.setAttribute('aria-label', label);
      node.addEventListener('click', function (event) { if (!disposed) action(event); }); parent.appendChild(node); return node;
    }
    var now = options.now || Date.now;
    var clockUi, announcedCompletion = false, editingTime = false;
    function stopClockFrame() {
      if (clockFrame !== null) win.cancelAnimationFrame(clockFrame);
      clockFrame = null;
    }
    function clockVisible() { return !disposed && !nodes.clock.box.hidden && !doc.hidden; }
    function paintClockTime(ms) {
      var text = timeText(ms);
      if (clockUi.value.value !== text) clockUi.value.value = text;
    }
    function paintClockFrame() {
      clockFrame = null;
      if (!clockVisible()) return;
      var view = clockView(state.clockTime, now());
      if (!view.running) return renderClock(view);
      paintClockTime(view.displayMs);
      clockFrame = win.requestAnimationFrame(paintClockFrame);
    }
    function renderClock(view) {
      stopClockFrame();
      view = view || clockView(state.clockTime, now());
      var timer = state.clockTime.mode === 'timer';
      var editable = timer && !view.running;
      if (clockUi.stopwatch.getAttribute('aria-pressed') !== String(!timer)) {
        clockUi.stopwatch.setAttribute('aria-pressed', String(!timer));
        clockUi.timer.setAttribute('aria-pressed', String(timer));
      }
      var label = editable ? 'Countdown time. Edit minutes, seconds and milliseconds' : 'Clock time';
      if (clockUi.value.getAttribute('aria-label') !== label) {
        clockUi.value.readOnly = !editable;
        clockUi.value.tabIndex = editable ? 0 : -1;
        clockUi.value.setAttribute('aria-label', label);
      }
      if (!editable) editingTime = false;
      if (!editingTime) paintClockTime(view.displayMs);
      clockUi.value.classList.toggle('pnhud-clock-complete', view.complete);
      var action = view.running ? 'Pause' : view.elapsedMs && !view.complete ? 'Resume' : 'Start';
      clockUi.bell.hidden = !view.complete;
      if (clockUi.toggle.textContent !== action) clockUi.toggle.textContent = action;
      if (!clockVisible()) return;
      if (view.complete && !announcedCompletion) announce('Timer complete.');
      announcedCompletion = view.complete;
      if (view.running) clockFrame = win.requestAnimationFrame(paintClockFrame);
    }
    function updateClock() { renderClock(); save(); }
    function buildClock(body) {
      var tabs = doc.createElement('div'); tabs.className = 'pnhud-widget-actions'; body.appendChild(tabs);
      function mode(id) { editingTime = false; state.clockTime.mode = id; updateClock(); }
      var stopwatch = button('Stopwatch', 'Stopwatch', tabs, function () { mode('stopwatch'); });
      var timer = button('Timer', 'Timer', tabs, function () { mode('timer'); });
      var value = doc.createElement('input'); value.type = 'text'; value.className = 'pnhud-widget-result pnhud-clock-value';
      value.spellcheck = false; value.maxLength = 11; value.autocomplete = 'off';
      value.title = 'Minutes:seconds.milliseconds. Enter to save or Escape to cancel.';
      body.appendChild(value);
      function finishEdit(commit) {
        if (!editingTime) return;
        editingTime = false;
        var clock = state.clockTime, view = clockView(clock, now());
        if (commit && clock.mode === 'timer' && !view.running && value.value !== timeText(view.displayMs)) {
          var duration = parseDuration(value.value);
          if (duration === null) announce('Enter a positive time up to 5999:59.999.');
          else {
            clock.durationMs = duration;
            clock.durationSeconds = Math.min(359999, Math.ceil(duration / 1000));
            clock.timer = clockRun();
            updateClock();
            return;
          }
        }
        renderClock();
      }
      value.addEventListener('focus', function () {
        if (!value.readOnly) { editingTime = true; value.select(); }
      });
      value.addEventListener('input', function () { if (!value.readOnly) editingTime = true; });
      value.addEventListener('blur', function () { finishEdit(true); });
      value.addEventListener('keydown', function (event) {
        if (!value.readOnly && (event.key === 'Enter' || event.key === 'Escape')) {
          event.preventDefault();
          finishEdit(event.key === 'Enter');
          if (event.key === 'Enter') value.select();
        }
      });
      var status = doc.createElement('span'); status.className = 'pnhud-clock-status'; body.appendChild(status);
      status.setAttribute('aria-hidden', 'true');
      var bell = doc.createElement('span');
      bell.className = 'pnhud-clock-bell'; bell.hidden = true; status.appendChild(bell);
      var svgNamespace = 'http://www.w3.org/2000/svg';
      var icon = doc.createElementNS(svgNamespace, 'svg');
      icon.setAttribute('viewBox', '0 0 16 16'); bell.appendChild(icon);
      var shape = doc.createElementNS(svgNamespace, 'path');
      shape.setAttribute('d', 'M8 1a4 4 0 0 0-4 4v2.4c0 1.3-.6 2.3-1.7 3.2-.4.3-.2 1.4.4 1.4h10.6c.6 0 .8-1.1.4-1.4-1.1-.9-1.7-1.9-1.7-3.2V5a4 4 0 0 0-4-4Zm-2 12a2 2 0 0 0 4 0Z');
      icon.appendChild(shape);
      var controls = doc.createElement('div'); controls.className = 'pnhud-widget-actions'; body.appendChild(controls);
      var toggle = button('Start', null, controls, function () {
        var clock = state.clockTime, time = now(), view = clockView(clock, time);
        clock[clock.mode] = view.running ? { elapsedMs: view.elapsedMs, startedAt: null } :
          { elapsedMs: view.complete ? 0 : view.elapsedMs, startedAt: time };
        updateClock();
      });
      button('Reset', 'Reset clock', controls, function () { state.clockTime[state.clockTime.mode] = clockRun(); updateClock(); });
      clockUi = { stopwatch: stopwatch, timer: timer, value: value, bell: bell, toggle: toggle };
    }
    IDS.forEach(function (id, index) {
      var box = doc.createElement('section');
      box.className = 'pnhud-table-widget'; box.setAttribute('aria-label', LABELS[id]);
      box.setAttribute('data-widget', id); box.style.zIndex = String(index + 1);
      var header = doc.createElement('header'); header.className = 'pnhud-widget-header'; box.appendChild(header);
      var handle = button(id === 'random' ? 'Random' : LABELS[id], LABELS[id], header, function () { bringForward(id); }); handle.className = 'pnhud-widget-handle';
      var close=button('×','Hide '+LABELS[id],header,function(){ configure(id,'enabled',false); opener.focus({preventScroll:true}); });
      close.className='pnhud-widget-close';
      var body = doc.createElement('div'); body.className = 'pnhud-widget-body'; box.appendChild(body);
      var result, primary, spinning = false;
      function generate(maximum) {
        try {
          var value = randomInteger(maximum, options.crypto);
          if (id === 'dice') {
            primary.classList.remove('pnhud-die-unrolled'); primary.textContent = '';
            primary.setAttribute('aria-label', 'Roll six-sided die, last roll ' + value);
            for (var i = 1; i <= 9; i += 1) {
              var pip = doc.createElement('span'); pip.className = PIPS[value].indexOf(i) >= 0 ? 'pnhud-die-pip' : 'pnhud-die-space';
              pip.setAttribute('aria-hidden', 'true'); primary.appendChild(pip);
            }
          } else {
            result.textContent = String(value);
            primary.setAttribute('aria-label','Generate random integer, last number ' + value);
          }
          animate(primary, id === 'dice');
          announce(LABELS[id] + ': ' + value + '.');
        } catch (_error) { announce(LABELS[id] + ' unavailable. Try again.'); }
      }
      function valueButton(label, action, parent) {
        primary = button('', label, parent || body, action); primary.className = 'pnhud-widget-primary';
        result = doc.createElement('output'); result.className = 'pnhud-widget-result';
        result.setAttribute('aria-hidden','true'); result.textContent='—'; primary.appendChild(result);
      }
      if (id === 'dice') {
        var stage = doc.createElement('div'); stage.className = 'pnhud-dice-stage'; body.appendChild(stage);
        primary = button('⚄','Roll six-sided die',stage,function () { generate(6); });
        primary.className = 'pnhud-widget-die pnhud-die-unrolled';
      }
      if (id === 'random') {
        valueButton('Generate random integer',function () { generate(state.randomMaximum); });
        var caption=doc.createElement('label'); caption.textContent='Max';
        var maximum=doc.createElement('input'); maximum.type='number'; maximum.min='1'; maximum.max='100';
        maximum.setAttribute('aria-label','Random upper bound, 1 to 100'); maximum.className='pnhud-widget-maximum';
        caption.appendChild(maximum); body.appendChild(caption);
        maximum.addEventListener('change',function () {
          var value=Number(maximum.value);
          if (Number.isInteger(value) && value>=1 && value<=100) { state.randomMaximum=value; save(); }
          maximum.value=String(state.randomMaximum);
        });
      }
      if (id === 'roulette') {
        var colors = {red:'#9f1239',black:'#171717',green:'#166534'};
        valueButton('Spin European single-zero roulette',function () {
          if (spinning) return;
          try {
            var n=WHEEL[randomInteger(37,options.crypto)-1], color=rouletteColor(n);
            spinning=true; result.textContent='…'; primary.setAttribute('aria-busy','true');
            var animation=animate(primary,true);
            function reveal() {
              if (disposed) return;
              spinning=false; primary.removeAttribute('aria-busy');
              result.textContent=String(n); primary.dataset.color=color; outcome.textContent=color;
              primary.style.setProperty('--pnhud-roulette-center',colors[color]);
              primary.setAttribute('aria-label','Spin European single-zero roulette, last result '+n+', '+color);
              announce('Roulette: '+n+', '+color+'.');
            }
            if (animation?.finished) animation.finished.then(reveal,reveal);
            else reveal();
          } catch (_error) { spinning=false; primary.removeAttribute('aria-busy'); announce('Roulette unavailable. Try again.'); }
        });
        primary.classList.add('pnhud-roulette-wheel');
        primary.style.backgroundImage='radial-gradient(circle,var(--pnhud-roulette-center,#10251c) 48%,transparent 50%),conic-gradient('+
          WHEEL.map(function (n,i) { return colors[rouletteColor(n)]+' '+(i*360/37)+'deg '+((i+1)*360/37)+'deg'; }).join(',')+')';
        var outcome=doc.createElement('span'); outcome.className='pnhud-roulette-color'; outcome.textContent='Ready'; body.appendChild(outcome);
      }
      if (id === 'counter') {
        var row = doc.createElement('div'); row.className = 'pnhud-widget-counter-row'; body.appendChild(row);
        valueButton('Increment click counter',function () {
          if (state.counterValue === COUNTER_MAX) return announce('Counter at maximum. Reset to continue.');
          state.counterValue += 1; render(); animate(primary,false); save();
          announce('Click counter: ' + state.counterValue + '.');
        },row);
        var reset=button('↺', 'Reset click counter to zero', row, function () {
          state.counterValue = 0; render(); save(); announce('Counter reset to zero.');
        });
        reset.className='pnhud-widget-counter-reset';
      }
      if (id === 'clock') buildClock(body);
      nodes[id] = { box: box, handle: handle, result: result, primary: primary }; rootNode.appendChild(box);
      box.addEventListener('pointerdown',function () { bringForward(id); },true);
      box.addEventListener('focusin',function () { bringForward(id); });
      handle.addEventListener('pointerdown', function (event) {
        if (disposed || event.button !== 0 || drag) return;
        if (state[id].locked) return;
        var rect = box.getBoundingClientRect();
        drag = { id: id, handle: handle, pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY,
          x: rect.left, y: rect.top, oldX: state[id].x, oldY: state[id].y };
        doc.addEventListener('pointermove', move); doc.addEventListener('pointerup', pointerUp); doc.addEventListener('pointercancel', pointerCancel);
        doc.addEventListener('keydown', escapeDrag);
        try { handle.setPointerCapture(event.pointerId); } catch (_error) { /* Document listeners remain. */ }
      });
      handle.addEventListener('lostpointercapture', function (event) { finish(event, true); });
      handle.addEventListener('keydown', function (event) {
        if (event.key === 'Escape') { finish(null, true); return; }
        var direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
        if (!direction || state[id].locked || disposed) return;
        event.preventDefault(); var rect = box.getBoundingClientRect(), step = event.shiftKey ? 20 : 5;
        placeAt(id, rect.left + direction[0] * step, rect.top + direction[1] * step); save();
      });
    });
    function configure(id, field, value) {
      if (disposed || IDS.indexOf(id) < 0 || ['enabled', 'locked', 'reset'].indexOf(field) < 0) return false;
      finish(null, true);
      if (field === 'reset') { state[id].x = null; state[id].y = null; }
      else state[id][field] = value === true;
      render(); save(); if (options.onChange) options.onChange(); return true;
    }
    function pointerUp(event) { finish(event, false); }
    function pointerCancel(event) { finish(event, true); }
    function cancel() { finish(null, true); }
    function escapeDrag(event) { if (event.key === 'Escape') cancel(); }
    function refreshClock() { renderClock(); }
    win.addEventListener('focus', refreshClock); doc.addEventListener('visibilitychange', refreshClock);
    win.addEventListener('blur', cancel); win.addEventListener('resize', onViewportChange);
    if (win.visualViewport) {
      win.visualViewport.addEventListener('resize', onViewportChange);
      win.visualViewport.addEventListener('scroll', onViewportChange);
    }
    var migrated = migratePositionScale();
    doc.documentElement.appendChild(rootNode); render();
    if (migrated) save();
    return {
      configure: configure,
      setProtectedRects: function (rects) { protectedRects = rects; clipNativeControls(); },
      unlockAll: function () {
        if (disposed) return;
        finish(null, true);
        IDS.forEach(function (id) { state[id].locked = false; });
        render(); save();
        if (options.onChange) options.onChange();
      },
      apply: function (value) {
        var next = normalize(value), index = echoes.indexOf(JSON.stringify(next));
        // A delayed echo of our earlier write cannot undo a newer local click.
        if (index >= 0) { echoes.splice(index, 1); return; }
        finish(null, true); state = next;
        var migrated = migratePositionScale();
        render(); if (migrated) save();
      },
      inspect: function () { return normalize(state); },
      settingsHtml: function () {
        return '<p class="pnhud-settings-note">Drag an unlocked widget by its title, or focus the title and use the arrow keys.</p><button type="button" data-unlock-widget-positions>Unlock all widget positions</button>' + IDS.map(function (id) {
          return '<fieldset class="pnhud-widget-setting"><legend>' + LABELS[id] + '</legend><label><input type="checkbox" data-table-widget="' + id + '" data-widget-field="enabled"' + (state[id].enabled ? ' checked' : '') + '> Show ' + LABELS[id] + '</label> <label><input type="checkbox" data-table-widget="' + id + '" data-widget-field="locked"' + (state[id].locked ? ' checked' : '') + '> Lock position</label> <button type="button" data-widget-reset="' + id + '">Reset position</button></fieldset>';
        }).join('') + '<p class="pnhud-settings-note">Preferences and counter are saved for this table, separately from poker data. Reset the counter on its widget.</p>';
      },
      dispose: function () {
        if (disposed) return; finish(null, true); disposed = true; animations.forEach(function(a){a.cancel();});
        win.clearTimeout(announceTimer); stopClockFrame();
        doc.removeEventListener('pointermove', move); doc.removeEventListener('pointerup', pointerUp); doc.removeEventListener('pointercancel', pointerCancel);
        doc.removeEventListener('visibilitychange', refreshClock); win.removeEventListener('focus', refreshClock);
        win.removeEventListener('blur', cancel); win.removeEventListener('resize', onViewportChange);
        if (win.visualViewport) {
          win.visualViewport.removeEventListener('resize', onViewportChange);
          win.visualViewport.removeEventListener('scroll', onViewportChange);
        }
        rootNode.remove();
      }
    };
  }
  function rouletteColor(number) { if(!Number.isInteger(number)||number<0||number>36)throw new Error('Invalid roulette number');return number===0?'green':[1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36].indexOf(number)>=0?'red':'black'; }
  var api = Object.freeze({ rouletteColor:rouletteColor, wheel:WHEEL.slice(), normalize: normalize, randomInteger: randomInteger, position: position,
    clockView: clockView, parseDuration: parseDuration, timeText: timeText, create: create });
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.PokerTableWidgets = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
