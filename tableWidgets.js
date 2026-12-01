/* Optional table tools. UI-only state; no Session, Career or identity access. */
(function (root) {
  'use strict';
  var IDS = ['dice', 'random', 'counter', 'roulette'];
  var LABELS = { dice: 'Dice', random: 'Random number', counter: 'Click counter', roulette: 'Mini Roulette' };
  var WHEEL = [0,32,15,19,4,21,2,25,17,34,6,27,13,36,11,30,8,23,10,5,24,16,33,1,20,14,31,9,22,18,29,7,28,12,35,3,26];
  var PIPS = { 1: [5], 2: [1, 9], 3: [1, 5, 9], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9] };
  function normalize(input) {
    var value = input && input.version === 1 ? input : {};
    var state = { version: 1, counterValue: Number.isSafeInteger(value.counterValue) && value.counterValue >= 0 ? value.counterValue : 0 };
    state.randomMaximum = Number.isInteger(value.randomMaximum) && value.randomMaximum >= 1 && value.randomMaximum <= 100 ? value.randomMaximum : 100;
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
    var columns = Math.max(1, Math.min(4, Math.floor((width - 16) / 136)));
    var index = IDS.indexOf(id), column = index % columns, row = Math.floor(index / columns);
    var x = state[id].x === null ? width - 12 - 128 - column * 136 : state[id].x;
    // Leave the lower action band free by default; narrow windows stack upward.
    var rows = Math.ceil(IDS.length / columns);
    var reserve = Math.min(136, Math.max(80, height - 8 - rows * 140));
    var y = state[id].y === null ? height - reserve - 132 - row * 140 : state[id].y;
    return { x: Math.round(Math.max(8, Math.min(Math.max(8, width - w - 8), x))),
      y: Math.round(Math.max(8, Math.min(Math.max(8, height - h - 8), y))) };
  }
  function create(options) {
    var doc = options.document, win = options.window, state = normalize(options.state), disposed = false;
    var skipRoll = false, animations = [], nodes = {}, drag = null, announceTimer = null, writing = false, queued = null, echoes = [];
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
    function viewport() {
      return { width: win.visualViewport ? win.visualViewport.width : win.innerWidth,
        height: win.visualViewport ? win.visualViewport.height : win.innerHeight };
    }
    function layout() {
      IDS.forEach(function (id) {
        var node = nodes[id], rect = node.box.getBoundingClientRect();
        var point = position(state, id, viewport(), { width: rect.width || 128, height: rect.height || 120 });
        node.box.style.left = point.x + 'px'; node.box.style.top = point.y + 'px';
      });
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
    var icons = { dice: '⚄', random: '#', counter: '+1', roulette: '◉' };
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

    function render() {
      renderMenu();
      IDS.forEach(function (id) {
        var node = nodes[id]; node.box.hidden = !state[id].enabled;
        node.handle.setAttribute('aria-label', (id === 'dice' ? 'Roll six-sided die' : LABELS[id]) + (state[id].locked ? ' position locked' : ' drag or use arrow keys to move'));
        if (id !== 'dice') node.handle.setAttribute('aria-disabled', String(state[id].locked));
        node.box.classList.toggle('pnhud-widget-unlocked', !state[id].locked);
      });
      nodes.counter.result.textContent = String(state.counterValue); var maximum=nodes.random.box.querySelector('input');if(maximum)maximum.value=String(state.randomMaximum); layout();
    }
    function finish(event, cancel) {
      if (!drag || event && event.pointerId !== undefined && event.pointerId !== drag.pointerId) return;
      var active = drag; drag = null;
      doc.removeEventListener('pointermove', move); doc.removeEventListener('pointerup', pointerUp); doc.removeEventListener('pointercancel', pointerCancel);
      doc.removeEventListener('keydown', escapeDrag);
      if (cancel) { state[active.id].x = active.oldX; state[active.id].y = active.oldY; layout(); }
      else if (active.moved) { skipRoll = active.id === 'dice'; save(); }
      try { active.handle.releasePointerCapture(active.pointerId); } catch (_error) { /* Already released. */ }
    }
    function move(event) {
      if (!drag || event.pointerId !== drag.pointerId) return;
      if (!drag.moved && Math.abs(event.clientX-drag.clientX)+Math.abs(event.clientY-drag.clientY)<5) return;
      drag.moved = true; event.preventDefault(); state[drag.id].x = drag.x + event.clientX - drag.clientX;
      state[drag.id].y = drag.y + event.clientY - drag.clientY; layout();
    }
    function button(text, label, parent, action) {
      var node = doc.createElement('button'); node.type = 'button'; node.textContent = text;
      node.setAttribute('aria-label', label); node.addEventListener('click', function (event) { if (!disposed) action(event); }); parent.appendChild(node); return node;
    }
    IDS.forEach(function (id) {
      var box = doc.createElement('section'); box.className = 'pnhud-table-widget'; box.setAttribute('aria-label', LABELS[id]);
      box.setAttribute('data-widget', id);
      var handle = button(LABELS[id], LABELS[id], box, function () {}); handle.className = 'pnhud-widget-handle';
      var spinToken=0, resultColor; var result = doc.createElement(id === 'dice' ? 'button' : 'output'); result.className = id === 'dice' ? 'pnhud-widget-die' : 'pnhud-widget-result';
      if(id === 'dice') { result.type='button'; handle.remove(); handle=result; result.addEventListener('click',function(event){if(disposed)return;if(skipRoll&&event.detail){skipRoll=false;return;}generate(6);}); }
      result.setAttribute('aria-label', LABELS[id] + ' result'); result.textContent = id === 'counter' ? '0' : '—'; box.appendChild(result);
      function generate(maximum) {
        try {
          var value = randomInteger(maximum, options.crypto);
          if (id === 'dice') {
            result.classList.remove('pnhud-die-unrolled'); result.textContent = ''; result.setAttribute('aria-label', 'Die roll: ' + value);
            for (var i = 1; i <= 9; i += 1) {
              var pip = doc.createElement('span'); pip.className = PIPS[value].indexOf(i) >= 0 ? 'pnhud-die-pip' : 'pnhud-die-space';
              pip.setAttribute('aria-hidden', 'true'); result.appendChild(pip);
            }
          } else result.textContent = String(value);
          animate(result, id === 'dice');
          announce(LABELS[id] + ': ' + value + '.');
        } catch (_error) { announce(LABELS[id] + ' unavailable. Try again.'); }
      }
      var actions = doc.createElement('div'); actions.className = 'pnhud-widget-actions'; box.appendChild(actions);
      if (id === 'dice') { result.classList.add('pnhud-die-unrolled');result.textContent='⚄'; result.setAttribute('aria-label','Roll six-sided die'); }
      if (id === 'random') {
        var maximum=doc.createElement('input');maximum.type='number';maximum.min='1';maximum.max='100';maximum.value=String(state.randomMaximum);maximum.setAttribute('aria-label','Random upper bound, 1 to 100');maximum.className='pnhud-widget-maximum';box.insertBefore(maximum,actions);var caption=doc.createElement('span');caption.textContent='Max ';box.insertBefore(caption,maximum);
        maximum.addEventListener('change',function(){if(disposed)return;var value=Number(maximum.value);if(Number.isInteger(value)&&value>=1&&value<=100){state.randomMaximum=value;save();}maximum.value=String(state.randomMaximum);});
        button('Generate', 'Generate random integer', actions, function () { generate(state.randomMaximum); });
      }
      if(id === 'roulette') { resultColor=doc.createElement('span');resultColor.className='pnhud-roulette-color';resultColor.textContent='Ready';box.insertBefore(resultColor,actions);result.classList.add('pnhud-roulette-wheel');result.style.backgroundImage='radial-gradient(circle,var(--pnhud-roulette-center,#10251c) 48%,transparent 50%),conic-gradient('+WHEEL.map(function(n,i){return ({red:'#9f1239',black:'#171717',green:'#166534'})[rouletteColor(n)]+' '+(i*360/37)+'deg '+((i+1)*360/37)+'deg';}).join(',')+')'; result.setAttribute('aria-label','Roulette not spun'); button('Spin','Spin European single-zero roulette',actions,function(){try{var n=WHEEL[randomInteger(37,options.crypto)-1];var token=++spinToken;result.textContent='…';result.setAttribute('aria-label','Roulette spinning');var animation=animate(result,true);function reveal(){if(disposed||token!==spinToken)return;result.textContent=String(n);result.dataset.color=rouletteColor(n);resultColor.textContent=rouletteColor(n);result.style.setProperty('--pnhud-roulette-center',({red:'#9f1239',black:'#171717',green:'#166534'})[rouletteColor(n)]);result.setAttribute('aria-label','Roulette '+n+', '+rouletteColor(n));announce('Roulette: '+n+', '+rouletteColor(n)+'.');}if(animation&&animation.finished)animation.finished.then(reveal,function(){});else reveal();}catch(_error){announce('Roulette unavailable. Try again.');}}); }
      if (id === 'counter') {
        button('+1', 'Increment click counter', actions, function () {
          if (state.counterValue === Number.MAX_SAFE_INTEGER) return announce('Counter at maximum. Reset to continue.');
          state.counterValue += 1; render(); animate(result,false); save(); announce('Click counter: ' + state.counterValue + '.');
        });
        button('Reset', 'Reset click counter to zero', actions, function () { state.counterValue = 0; render(); save(); announce('Counter reset to zero.'); });
      }
      var close=button('×','Hide '+LABELS[id],box,function(){configure(id,'enabled',false);});close.className='pnhud-widget-close';
      nodes[id] = { box: box, handle: handle, result: result }; rootNode.appendChild(box);
      handle.addEventListener('pointerdown', function (event) {
        if (disposed || event.button !== 0 || drag) return;
        if (id === 'dice') skipRoll = false;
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
        state[id].x = rect.left + direction[0] * step; state[id].y = rect.top + direction[1] * step; layout(); save();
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
    win.addEventListener('blur', cancel); win.addEventListener('resize', layout);
    if (win.visualViewport) win.visualViewport.addEventListener('resize', layout);
    doc.documentElement.appendChild(rootNode); render();
    return {
      configure: configure,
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
        finish(null, true); state = next; render();
      },
      inspect: function () { return normalize(state); },
      settingsHtml: function () {
        return '<p class="pnhud-settings-note">Drag the die or an unlocked widget title. Use arrow keys when focused.</p><button type="button" data-unlock-widget-positions>Unlock all widget positions</button>' + IDS.map(function (id) {
          return '<fieldset class="pnhud-widget-setting"><legend>' + LABELS[id] + '</legend><label><input type="checkbox" data-table-widget="' + id + '" data-widget-field="enabled"' + (state[id].enabled ? ' checked' : '') + '> Show ' + LABELS[id] + '</label> <label><input type="checkbox" data-table-widget="' + id + '" data-widget-field="locked"' + (state[id].locked ? ' checked' : '') + '> Lock position</label> <button type="button" data-widget-reset="' + id + '">Reset position</button></fieldset>';
        }).join('') + '<p class="pnhud-settings-note">Preferences and counter are saved for this table, separately from poker data. Reset the counter on its widget.</p>';
      },
      dispose: function () {
        if (disposed) return; finish(null, true); disposed = true; animations.forEach(function(a){a.cancel();}); win.clearTimeout(announceTimer);
        doc.removeEventListener('pointermove', move); doc.removeEventListener('pointerup', pointerUp); doc.removeEventListener('pointercancel', pointerCancel);
        win.removeEventListener('blur', cancel); win.removeEventListener('resize', layout);
        if (win.visualViewport) win.visualViewport.removeEventListener('resize', layout); rootNode.remove();
      }
    };
  }
  function rouletteColor(number) { if(!Number.isInteger(number)||number<0||number>36)throw new Error('Invalid roulette number');return number===0?'green':[1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36].indexOf(number)>=0?'red':'black'; }
  var api = Object.freeze({ rouletteColor:rouletteColor, wheel:WHEEL.slice(), normalize: normalize, randomInteger: randomInteger, position: position, create: create });
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.PokerTableWidgets = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
