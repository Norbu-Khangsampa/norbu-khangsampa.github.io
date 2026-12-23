// Watchdog simulator: the motor testbed's state machine (firmware/motor_fsm.ino),
// run in the browser. Same states, same rules:
//   MANUAL_OFF    --D2-->                 MANUAL_ON
//   any but FAULT_LOCKOUT --<1,speed>-->  WEB_OVERRIDE   (speed clamped to 0..255)
//   MANUAL_ON, WEB_OVERRIDE --<0> or D2-->  MANUAL_OFF
//   MANUAL_ON:    knob moved > 12 counts  -> speed follows the knob
//   WEB_OVERRIDE: no packet for > 2000 ms -> FAULT_LOCKOUT (PWM 0)
//   WEB_OVERRIDE: knob moved > 75 counts  -> MANUAL_ON
//   FAULT_LOCKOUT: web packets ignored;   D2 -> MANUAL_OFF
// The page plays the dashboard: a heartbeat <H> every 200 ms while the link
// is up. Timing constants and the frame-capped rotor come from the old hero
// demo (js/motor.js). The Pause button stops everything; using any other control
// starts it again. With reduced motion the rotor and pulse strip stay still, and
// the timer only counts while packets are missing, in 100 ms steps.
(function () {
  var panel = document.querySelector('[data-bench]');
  if (!panel) return;

  // Timing constants come from js/firmware.js, shared with the LED readout on index.html.
  var HEARTBEAT_MS = window.FIRMWARE.HEARTBEAT_MS;
  var TIMEOUT_MS = window.FIRMWARE.TIMEOUT_MS;
  var CUTOFF_MS = window.FIRMWARE.CUTOFF_MS;
  var KNOB_FOLLOW = 12;      // counts, MANUAL_ON
  var KNOB_TAKEOVER = 75;    // counts, WEB_OVERRIDE -> MANUAL_ON
  var MAX_DEG_PER_MS = 0.36; // drawn rotor at PWM 255: one turn a second, 60 RPM
  // Pulse strip: a 160 x 30 scope showing the last 3 s, one square pulse per packet.
  // 3 s holds the last pulses, the 2002 ms gap and the trip line together.
  var TRACE_MS = 3000;
  var TRACE_W = 160;
  var PULSE_MS = 60;
  var LOW = 22;
  var HIGH = 8;
  var HOLD_MS = 500;         // after a trip the trace runs on briefly, then holds like a single-shot capture

  var S = { OFF: 'MANUAL_OFF', ON: 'MANUAL_ON', WEB: 'WEB_OVERRIDE', LOCK: 'FAULT_LOCKOUT' };

  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  function q(sel) { return panel.querySelector(sel); }
  var out = {
    state: q('[data-out="state"]'),
    pwm: q('[data-out="pwm"]'),
    timerLabel: q('[data-out="timer-label"]'),
    since: q('[data-out="since"]'),
    led: q('[data-out="led"]'),
    hb: q('[data-out="hb"]'),
    rpm: q('[data-out="rpm"]'),
    trace: q('[data-out="trace"]'),
    trip: q('[data-out="trip"]'),
    dog: q('[data-out="dog"]'),
    lock: q('[data-out="lock"]'),
    knob: q('[data-out="knob"]'),
    band: q('[data-out="band"]'),
    pointer: q('[data-out="pointer"]'),
    log: q('[data-out="log"]'),
  };
  var nodes = panel.querySelectorAll('.fsm-node');
  var web = q('[data-in="web"]');
  var knob = q('[data-in="knob"]');
  var cut = q('[data-in="cut"]');
  var d2 = q('[data-in="d2"]');
  var pause = q('[data-in="pause"]');
  var rotor = q('.m-rotor');

  // Firmware variables
  var state = S.WEB;
  var speed = Number(web.value);
  var pot = Number(knob.getAttribute('aria-valuenow'));
  var baseline = pot;
  var lastPacket = performance.now();
  var tripMs = null;
  var tripAt = null;         // page time PWM went to 0
  var beats = [];            // arrival time of every packet, for the pulse strip

  // Page side
  var linkUp = true;
  var nextBeat = lastPacket + HEARTBEAT_MS;
  var angle = 0;
  var rotorSpeed = 0;        // deg per ms; lags PWM like a real rotor
  var lastFrame = null;
  var running = false;
  var pausedAt = null;
  var userPaused = false;

  function map(x) { return Math.round(x * 255 / 1023); }
  function pwm() { return state === S.ON || state === S.WEB ? speed : 0; }
  function say(text) { out.log.textContent = text; }
  // Only touch the DOM when a value changes
  function put(el, text) { if (el.textContent !== text) el.textContent = text; }

  function setState(next, why) {
    if (next === state) return;
    state = next;
    if (why) say(why);
    syncState();
  }

  // Everything that only changes with the state: no animation, an instrument snaps
  function syncState() {
    put(out.state, state);
    panel.classList.toggle('is-fault', state === S.LOCK);
    for (var i = 0; i < nodes.length; i++) {
      nodes[i].classList.toggle('is-active', nodes[i].getAttribute('data-state') === state);
    }
    // Disabling the focused slider would drop keyboard focus to the page and
    // strand the visitor; hand it to D2, the one control that clears the fault
    var locking = state === S.LOCK && !web.disabled;
    if (locking && document.activeElement === web) d2.focus();
    web.disabled = state === S.LOCK;
    out.lock.hidden = state !== S.LOCK;
    put(out.timerLabel, state === S.LOCK ? 'Cut-off after' : 'Since last packet');
    drawKnob();
  }

  // A complete packet arrives at the Uno
  function receive(packet, now) {
    lastPacket = now;
    beats.push(now);
    if (state === S.LOCK) return;                     // web is ignored while locked out
    if (packet.charAt(0) === '1') {
      if (packet.charAt(1) === ',') speed = Math.max(0, Math.min(255, parseInt(packet.slice(2), 10) || 0));
      baseline = pot;
      setState(S.WEB, 'Web override at PWM ' + speed + '.');
      drawKnob();
    } else if (packet === '0') {
      setState(S.OFF, 'Web turned the motor off.');
    }
  }

  // The page tries to send a packet; it only arrives if the link is up
  function send(packet) {
    if (linkUp) receive(packet, performance.now());
    else if (packet !== 'H') say('Link down: the command never reached the Uno.');
  }

  // One pass of the firmware's loop()
  function step(now) {
    if (state === S.ON) {
      if (Math.abs(pot - baseline) > KNOB_FOLLOW) {
        speed = map(pot);
        baseline = pot;
        drawKnob();
      }
    } else if (state === S.WEB) {
      if (now - lastPacket > TIMEOUT_MS) {
        tripMs = CUTOFF_MS;
        tripAt = lastPacket + CUTOFF_MS;
        setState(S.LOCK, 'FAULT_LOCKOUT: PWM 0 at ' + tripMs + ' ms after the last packet. Only the reset button (D2) clears it.');
      } else if (Math.abs(pot - baseline) > KNOB_TAKEOVER) {
        baseline = pot;
        setState(S.ON, 'The knob moved more than 75 counts and took control back from the web.');
      }
    }
  }

  // ---------- Knob: a 270 degree pot, 0..1023 ----------
  function knobAngle(v) { return -135 + v / 1023 * 270; }
  function polar(r, deg) {
    var a = deg * Math.PI / 180;
    return (50 + r * Math.sin(a)).toFixed(1) + ' ' + (50 - r * Math.cos(a)).toFixed(1);
  }
  function drawKnob() {
    out.pointer.setAttribute('transform', 'rotate(' + knobAngle(pot).toFixed(1) + ' 50 50)');
    knob.setAttribute('aria-valuenow', String(pot));
    // The arc marks how far the knob can turn before the firmware reacts
    var guard = state === S.WEB ? KNOB_TAKEOVER : state === S.ON ? KNOB_FOLLOW : 0;
    if (guard) {
      var a1 = knobAngle(Math.max(0, baseline - guard));
      var a2 = knobAngle(Math.min(1023, baseline + guard));
      out.band.setAttribute('d', 'M' + polar(46, a1) + 'A46 46 0 0 1 ' + polar(46, a2));
    } else {
      out.band.setAttribute('d', '');
    }
    var moved = Math.abs(pot - baseline);
    put(out.knob, state === S.WEB ? pot + ', moved ' + moved + ' of 75' : String(pot));
  }
  function setPot(v) {
    v = Math.max(0, Math.min(1023, Math.round(v)));
    if (v === pot) return;
    setPaused(false);
    pot = v;
    drawKnob();
  }

  knob.addEventListener('keydown', function (e) {
    var steps = { ArrowUp: 8, ArrowRight: 8, ArrowDown: -8, ArrowLeft: -8, PageUp: 64, PageDown: -64 };
    if (e.key in steps) setPot(pot + steps[e.key]);
    else if (e.key === 'Home') setPot(0);
    else if (e.key === 'End') setPot(1023);
    else return;
    e.preventDefault();
  });

  // Drag up or right to turn it up; the pointer stays captured past the edge
  var drag = null;
  knob.addEventListener('pointerdown', function (e) {
    drag = { x: e.clientX, y: e.clientY, v: pot };
    knob.setPointerCapture(e.pointerId);
    knob.classList.add('is-turning');
    e.preventDefault();
  });
  knob.addEventListener('pointermove', function (e) {
    if (!drag) return;
    setPot(drag.v + ((e.clientX - drag.x) - (e.clientY - drag.y)) * 2);
  });
  function endDrag() { drag = null; knob.classList.remove('is-turning'); }
  knob.addEventListener('pointerup', endDrag);
  knob.addEventListener('pointercancel', endDrag);

  // ---------- Pulse strip ----------
  // rel: packet times in ms from the left edge of the strip, oldest first
  function tracePath(rel) {
    var d = 'M0 ' + LOW;
    var lastX = 0;
    for (var i = 0; i < rel.length; i++) {
      var x1 = Math.max(lastX, rel[i] / TRACE_MS * TRACE_W);
      var x2 = Math.min(TRACE_W, (rel[i] + PULSE_MS) / TRACE_MS * TRACE_W);
      if (x2 <= x1) continue;
      d += 'H' + x1.toFixed(1) + 'V' + HIGH + 'H' + x2.toFixed(1) + 'V' + LOW;
      lastX = x2;
    }
    return d + 'H' + TRACE_W;
  }
  function tripPath(rel) {
    if (rel === null || rel < 0 || rel > TRACE_MS) return '';
    var x = (rel / TRACE_MS * TRACE_W).toFixed(1);
    return 'M' + x + ' 3V27';
  }
  var traceKey = '';
  function setTrace(d, trip, flat) {
    var key = d + '|' + trip + '|' + flat;
    if (key === traceKey) return;
    traceKey = key;
    out.trace.setAttribute('d', d);
    out.trip.setAttribute('d', trip);
    out.trace.classList.toggle('is-flat', flat);
  }
  function drawTrace(now, still) {
    var rel = [];
    var i;
    if (still) {
      // Reduced motion: a frozen status trace instead of a moving one
      if (state === S.LOCK) {
        rel = [0, 200];
        setTrace(tracePath(rel), tripPath(200 + CUTOFF_MS), true);
      } else if (!linkUp) {
        for (i = 0; i <= 800; i += 200) rel.push(i);
        setTrace(tracePath(rel), '', true);
      } else {
        for (i = 100; i < TRACE_MS; i += HEARTBEAT_MS) rel.push(i);
        setTrace(tracePath(rel), '', false);
      }
      return;
    }
    var end = state === S.LOCK && tripAt !== null ? Math.min(now, tripAt + HOLD_MS) : now;
    var start = end - TRACE_MS;
    while (beats.length && beats[0] < start - PULSE_MS) beats.shift();
    for (i = 0; i < beats.length; i++) {
      if (beats[i] <= end) rel.push(beats[i] - start);
    }
    setTrace(tracePath(rel), tripAt === null ? '' : tripPath(tripAt - start), !linkUp);
  }

  // ---------- Every frame ----------
  function render(now, dt) {
    var p = pwm();
    var still = reduceMotion.matches;
    put(out.pwm, String(p));
    // Digits only when they say something: while packets arrive the gap is always
    // under 200 ms, so the readout stays calm until one is missed
    if (state !== S.LOCK && linkUp) {
      put(out.since, 'under ' + HEARTBEAT_MS + ' ms');
    } else {
      var shown = state === S.LOCK ? tripMs : Math.min(9999, Math.max(0, Math.round(now - lastPacket)));
      if (still && state !== S.LOCK) shown = Math.floor(shown / 100) * 100;
      put(out.since, ('000' + shown).slice(-4) + ' ms');
    }
    put(out.dog, state === S.WEB ? 'armed, trips after 2000 ms'
      : state === S.LOCK ? 'tripped, PWM 0'
      : 'not armed (web not in control)');
    put(out.hb, linkUp ? '200 ms' : 'none, link cut');

    out.led.classList.toggle('is-dead', !linkUp);   // steady while packets arrive, dark when they stop
    drawTrace(now, still);

    // The rotor eases toward the PWM speed: quick to spin up, slower to coast down.
    // An exponential approach retargets smoothly if PWM changes mid-coast.
    var target = p / 255 * MAX_DEG_PER_MS;
    if (still) {
      rotorSpeed = target;
      rotor.removeAttribute('transform');
    } else {
      var tau = target > rotorSpeed ? 350 : 900;
      rotorSpeed += (target - rotorSpeed) * Math.min(1, dt / tau);
      if (target === 0 && rotorSpeed < 0.004) rotorSpeed = 0;   // under 1 RPM: stopped
      angle = (angle + rotorSpeed * dt) % 360;
      rotor.setAttribute('transform', 'rotate(' + angle.toFixed(2) + ' 60 60)');
    }
    put(out.rpm, Math.round(rotorSpeed * 60000 / 360) + ' RPM');
  }

  function frame(now) {
    if (!running) return;
    var dt = lastFrame === null ? 16 : Math.min(now - lastFrame, 50);   // a slow frame can't jump the rotor
    lastFrame = now;
    while (linkUp && now >= nextBeat) {      // the dashboard's 200 ms heartbeat
      receive('H', nextBeat);
      nextBeat += HEARTBEAT_MS;
    }
    step(now);
    render(now, dt);
    requestAnimationFrame(frame);
  }

  function start() {
    if (running) return;
    running = true;
    // Time doesn't pass for the simulator while it is paused, so a hidden tab
    // can't trip it (the real dashboard had exactly that bug)
    var now = performance.now();
    if (pausedAt !== null) {
      var shift = now - pausedAt;
      lastPacket += shift;
      nextBeat += shift;
      for (var i = 0; i < beats.length; i++) beats[i] += shift;
      if (tripAt !== null) tripAt += shift;
      pausedAt = null;
    }
    lastFrame = null;
    requestAnimationFrame(frame);
  }
  function stop() {
    if (!running) return;
    running = false;
    pausedAt = performance.now();
  }

  // ---------- Controls ----------
  web.addEventListener('input', function () { setPaused(false); send('1,' + web.value); });
  cut.addEventListener('click', function () {
    setPaused(false);
    linkUp = !linkUp;
    cut.setAttribute('aria-checked', String(!linkUp));
    if (linkUp) {
      nextBeat = performance.now();
      say(state === S.LOCK
        ? 'Link restored. Still in FAULT_LOCKOUT: web packets are ignored until the reset button (D2) is pressed.'
        : 'Link restored. Heartbeat every 200 ms.');
    } else {
      say(state === S.WEB
        ? 'Link cut. No heartbeat: the 2000 ms timer is running.'
        : 'Link cut. The watchdog is only armed in WEB_OVERRIDE.');
    }
  });
  d2.addEventListener('click', function () {
    setPaused(false);
    if (state === S.OFF) {
      baseline = pot;
      setState(S.ON, 'D2: MANUAL_ON, the knob sets the speed.');
    } else if (state === S.LOCK) {
      tripAt = null;
      setState(S.OFF, 'D2: fault cleared, MANUAL_OFF. Move the web slider to take control again.');
    } else {
      setState(S.OFF, 'D2: MANUAL_OFF, motor off.');
    }
  });

  // Pause freezes the simulated clock too, so a cut can be stopped half way and looked at
  function setPaused(on) {
    if (on === userPaused) return;
    userPaused = on;
    pause.textContent = on ? 'Play' : 'Pause';
    update();
  }
  pause.addEventListener('click', function () {
    setPaused(!userPaused);
    say(userPaused ? 'Paused. Press Play or use any control to continue.' : 'Running. State: ' + state + '.');
  });

  // Keyboard shortcuts, live only while focus is inside the simulator, so a
  // single letter never fires from elsewhere on the page (WCAG 2.1.4).
  // Space is left alone: it scrolls the page and presses the focused control.
  var KEYS = { c: cut, r: d2 };
  panel.addEventListener('keydown', function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    var target = KEYS[e.key.toLowerCase()];
    if (!target) return;
    e.preventDefault();
    target.click();
  });

  // Run only while the simulator is on screen, the tab is visible and nobody paused it
  var onScreen = false;
  function update() {
    if (onScreen && !userPaused && document.visibilityState === 'visible') start();
    else stop();
  }
  document.addEventListener('visibilitychange', update);
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (entries) {
      onScreen = entries[0].isIntersecting;
      update();
    }).observe(panel.parentElement);
  } else {
    onScreen = true;
  }

  panel.hidden = false;
  syncState();
  render(performance.now(), 0);
  update();
})();
