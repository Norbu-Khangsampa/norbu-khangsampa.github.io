// The hero is the motor watchdog, running. The phone is the dashboard. It sends a heartbeat
// over Wi-Fi to the Pi, which passes it down the USB cable to the Arduino.
// Move the phone away and heartbeats come late, then not at all. The Arduino cuts motor
// power 2002 ms after the last one landed and stays locked until reset (js/firmware.js).
(function () {
  var F = window.FIRMWARE;
  function el(id) { return document.getElementById(id); }
  var canvas = el('led'), rotor = el('rotor'), phone = el('phone');
  if (!F || !canvas || !rotor || !phone) return;
  var svg = rotor.ownerSVGElement, box = el('ledbox'), statusText = el('ledst'), slider = el('dist');
  var cutBtn = el('cut'), resetBtn = el('rst'), startBtn = el('go'), pauseBtn = el('hold');
  var cable = el('cable'), wifi = el('wifi'), stub = el('wifistub');
  var css = getComputedStyle(document.documentElement);
  function col(name) { return css.getPropertyValue(name).trim(); }
  var on = col('--orange'), off = col('--led-off');
  var reduce = matchMedia('(prefers-reduced-motion: reduce)');

  // ---- the simulation: one clock, one tick per millisecond, like millis() ----
  var LATE = 0.4, OUT = 0.85;           // distances where the link gets worse, then drops
  var WIFI_MS = 200, TRAVEL_MS = 700;   // drawn time for a heartbeat: phone to Pi, phone to Arduino
  var SPEED = 260;                      // drawn motor speed in degrees per second, slow enough to follow
  var clock = 0;                        // ms, only moves while the simulation is running
  var distance = 0;                     // 0 is beside the Pi, 1 is far away
  var state = 'run';                    // 'run', 'locked' (after a timeout) or 'off' (after reset)
  var beats = [{ sent: -600 }, { sent: -400 }, { sent: -200 }];   // heartbeats on their way
  var nextSend = 0, lastSent = -200, lastLanding = -100, lockedAt = 0;
  var speed = SPEED, angle = 0;

  function linked() { return distance <= OUT; }

  // Made-up link delays: on time when near, uneven when far, always under the 2000 ms limit.
  function gap() {
    if (distance < LATE) return F.HEARTBEAT_MS;
    var worse = (distance - LATE) / (OUT - LATE);                      // 0 to 1
    return F.HEARTBEAT_MS + worse * (200 + Math.random() * 1100);      // 1500 ms at most
  }

  function land(beat) {
    if (beat.start && state === 'off') state = 'run';                  // the start command got through
    else if (state === 'run' && clock - lastLanding > F.TIMEOUT_MS) return;   // too late, already timed out
    lastLanding = clock;
  }

  function tick() {
    clock++;
    if (linked() && clock >= nextSend) {
      beats.push({ sent: clock });
      lastSent = clock; nextSend = clock + Math.round(gap());
    }
    beats = beats.filter(function (beat) {
      var age = clock - beat.sent;
      if (age < WIFI_MS && !linked()) return false;    // lost in the air
      if (age < TRAVEL_MS) return true;
      land(beat); return false;
    });
    // the watchdog
    if (state === 'run' && clock - lastLanding >= F.CUTOFF_MS) { state = 'locked'; lockedAt = clock; }
    // the motor eases up to speed; with no power, friction brings it to a stop (chosen by eye)
    var dt = 0.001;
    if (state === 'run') speed += (SPEED - speed) * (1 - Math.exp(-dt / 0.4));
    else speed = Math.max(0, speed - (speed / 0.9 + 60) * dt);
    angle = (angle + speed * dt) % 360;
  }

  // ---- the panel ----
  // 5 x 7 dot-matrix characters
  var font = {'0':['01110','10001','10011','10101','11001','10001','01110'],'1':['00100','01100','00100','00100','00100','00100','01110'],'2':['01110','10001','00001','00110','01000','10000','11111'],'3':['11110','00001','00001','01110','00001','00001','11110'],'4':['00010','00110','01010','10010','11111','00010','00010'],'5':['11111','10000','11110','00001','00001','10001','01110'],'6':['00110','01000','10000','11110','10001','10001','01110'],'7':['11111','00001','00010','00100','01000','01000','01000'],'8':['01110','10001','10001','01110','10001','10001','01110'],'9':['01110','10001','10001','01111','00001','00010','01100'],'<':['00010','00100','01000','10000','01000','00100','00010'],'-':['00000','00000','00000','11111','00000','00000','00000']};
  var x = canvas.getContext('2d'), shown = '';
  x.scale(2, 2);   // drawn at twice the size so it stays sharp
  function show(text) {
    if (text === shown) return;
    shown = canvas.dataset.ms = text;
    x.clearRect(0, 0, 208, 48);
    text.split('').forEach(function (ch, k) {
      font[ch].forEach(function (row, r) {
        row.split('').forEach(function (bit, i) {
          x.beginPath(); x.arc(8 + k * 52 + i * 8, 6 + r * 6, 2.4, 0, 7);
          x.fillStyle = bit === '1' ? on : off; x.fill();
        });
      });
    });
  }
  function count() {
    if (state === 'locked') return String(F.CUTOFF_MS);
    if (state === 'off') return '----';                // the watchdog only runs under web control
    if (reduce.matches) return distance < LATE ? '<200' : '0900';
    var since = clock - lastLanding;
    return since <= F.HEARTBEAT_MS ? '<200' : String(since).padStart(4, '0');
  }
  function message() {
    if (beats.some(function (b) { return b.start; })) return 'Start command sent.';
    if (state === 'run') {
      if (!linked()) return 'Out of range.\nMotor still on.';
      if (distance < LATE && clock - lastLanding > F.HEARTBEAT_MS) return 'Heartbeat on its way.\nMotor on.';
      return distance < LATE ? 'Heartbeats on time.\nMotor on.' : 'Late, but under 2000 ms.\nMotor on.';
    }
    if (state === 'locked') {
      if (linked()) return 'Link is back.\nPower off until reset.';
      return speed > 0 ? 'Power cut at ' + F.CUTOFF_MS + ' ms.\nMotor coasting.' : 'Motor stopped.\nLocked until reset.';
    }
    return linked() ? 'Reset done.\nStart it when ready.' : 'Reset done.\nStart needs the link.';
  }
  var lastMessage = '';
  function say(text) { statusText.textContent = text; }
  // Unavailable buttons keep keyboard focus, so they use aria-disabled, not disabled.
  function available(btn, yes) { set(btn, 'aria-disabled', String(!yes)); }

  // ---- the drawing ----
  var NEAR_X = 766, FAR_X = 1075, PHONE_Y = 318, REST_TILT = 4;
  var phoneAt = 0, tilt = REST_TILT, lift = 0, dy = 0, broken = 0;   // what is drawn, eased toward the truth
  var held = null;
  var dots = [], arcs = [1, 2, 3].map(function (n) { return el('arc' + n); });
  for (var i = 0; i < 6; i++) {
    var dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    dot.setAttribute('r', 8); dot.setAttribute('fill', on);
    dots.push(dot);
  }
  // Write to the page only when a value changed, so slower computers do less work.
  function set(node, name, value) {
    var old = node.drawn || (node.drawn = {});
    if (old[name] !== value) { old[name] = value; node.setAttribute(name, value); }
  }
  // Points along the cable, measured once instead of on every frame.
  var cablePoints = [];
  for (var c = 0; c <= 200; c++) cablePoints.push(cable.getPointAtLength(cable.getTotalLength() * c / 200));
  function lerp(a, b, t) { return a + (b - a) * t; }

  function drawBeat(dot, age) {
    var air = age < WIFI_MS;
    var part = air ? age / WIFI_MS : (age - WIFI_MS) / (TRAVEL_MS - WIFI_MS);
    var p = air ? wifi.getPointAtLength(wifi.getTotalLength() * (1 - part)) : cablePoints[Math.round(200 * (1 - part))];
    var layer = el(air ? 'airbeats' : 'beats');       // cable beats pass under the boards
    if (dot.parentNode !== layer) layer.appendChild(dot);
    set(dot, 'cx', p.x.toFixed(1)); set(dot, 'cy', p.y.toFixed(1));
  }

  function draw(dt) {
    var still = reduce.matches;
    function ease(from, to, tau) { return still ? to : lerp(from, to, 1 - Math.exp(-dt / tau)); }
    var before = phoneAt;
    phoneAt = held ? distance : ease(phoneAt, distance, 0.09);
    var pace = dt > 0 ? (phoneAt - before) / dt : 0;    // the phone leans into the way it moves
    tilt = ease(tilt, still ? REST_TILT : REST_TILT + Math.max(-8, Math.min(8, pace * 4)), 0.09);
    lift = ease(lift, held ? 1 : 0, 0.05);
    dy = ease(dy, held ? held.dy : 0, held ? 0.02 : 0.09);
    broken = ease(broken, linked() ? 0 : 1, 0.045);

    var px = lerp(NEAR_X, FAR_X, phoneAt), edge = px - 40;
    set(phone, 'transform', 'translate(' + px.toFixed(1) + ' ' + (PHONE_Y + dy).toFixed(1) + ') rotate(' + tilt.toFixed(2) + ') scale(' + (1 + lift * 0.05).toFixed(3) + ')');
    set(el('phoneshadow'), 'transform', 'translate(' + (5 + lift * 7).toFixed(1) + ' ' + (9 + lift * 13).toFixed(1) + ')');
    // the Wi-Fi line thins with distance, then snaps back toward each end
    set(wifi, 'd', 'M536 486 V392 Q536 368 560 368 H' + lerp(edge, 604, broken).toFixed(1));
    set(stub, 'd', 'M' + (edge - 4).toFixed(1) + ' 368 h' + (-44 * broken).toFixed(1));
    set(stub, 'opacity', broken > 0.05 ? 1 : 0);
    var width = lerp(6, 3, Math.min(1, phoneAt / OUT)).toFixed(1);
    set(wifi, 'stroke-width', width); set(stub, 'stroke-width', width);
    arcs.forEach(function (arc, n) {
      set(arc, 'opacity', linked() && distance < [2, 0.65, LATE][n] ? 1 : 0.22);
    });
    set(el('nolink'), 'opacity', linked() ? 0 : 1);

    set(rotor, 'transform', 'rotate(' + angle.toFixed(2) + ')');
    var ages = beats.map(function (b) { return clock - b.sent; });
    if (still) ages = !linked() ? [] : distance < LATE ? [100, 300, 500] : [400];
    dots.forEach(function (dot, n) {
      var live = ages[n] !== undefined;
      set(dot, 'opacity', live ? 1 : 0);
      if (live) {
        set(dot, 'r', beats[n] && beats[n].start ? 13 : 8);
        drawBeat(dot, ages[n]);
      }
    });
    // the phone blinks when it sends, and the Arduino's light blinks when one lands
    set(el('pulse'), 'opacity', !linked() ? 0.3 : still || clock - lastSent < 90 ? 1 : 0.55);
    set(el('rx'), 'opacity', still || clock - lastLanding < 90 ? 1 : 0.35);
    // the drawn reset button pulses after a lockout, then stays lit
    var since = clock - lockedAt, glow = still || since > 2500 ? 1 : 0.6 - 0.4 * Math.cos(since / 1000 * 2 * Math.PI);
    set(el('btnring'), 'opacity', state === 'locked' ? glow.toFixed(2) : 0);
    svg.classList.toggle('is-locked', state === 'locked');

    show(count());
    var unit = state === 'locked' ? 'ms at power cut' : 'ms since last heartbeat';
    if (el('unit').textContent !== unit) el('unit').textContent = unit;
    var text = message();
    if (text !== lastMessage) { lastMessage = text; say(text); }
    box.classList.toggle('is-cut', !linked() || state === 'locked');
    available(resetBtn, state === 'locked');
    available(startBtn, state === 'off' && linked() && !beats.some(function (b) { return b.start; }));
    var label = linked() ? 'Cut the link' : 'Restore link';
    if (cutBtn.textContent !== label) cutBtn.textContent = label;
  }

  // ---- running and pausing ----
  var raf = null, last = 0, owed = 0, visible = true, paused = false;
  function frame(now) {
    raf = null;
    var dt = last ? Math.min(100, now - last) : 0;      // a hidden tab or a pause adds no time
    last = now; owed += dt;
    while (owed >= 1) { tick(); owed--; }
    draw(dt / 1000);
    kick();
  }
  function kick() {
    if (reduce.matches) return;
    if (!visible || paused) { last = 0; return; }
    if (!raf) raf = requestAnimationFrame(frame);
  }
  function pause(p) {
    paused = p; pauseBtn.textContent = p ? 'Play' : 'Pause';
    if (p && raf) { cancelAnimationFrame(raf); raf = null; }
    kick();
  }
  // Reduced motion has no clock: every action jumps straight to its result.
  function settle() {
    if (beats.some(function (b) { return b.start; })) state = 'run';
    beats = [];
    if (state === 'run' && !linked()) { state = 'locked'; lockedAt = clock; }
    speed = state === 'run' ? SPEED : 0;
    lastLanding = lastSent = nextSend = clock;
    draw(0);
  }
  function act() {                                      // any control starts a paused simulation again
    if (reduce.matches) settle(); else if (paused) pause(false);
  }

  // ---- controls ----
  function move(d) {
    var was = distance;
    distance = Math.max(0, Math.min(1, d));
    // back in range, or back to a good link: send the next heartbeat straight away
    if ((was > OUT && linked()) || (was >= LATE && distance < LATE)) nextSend = Math.max(clock + 1, lastSent + F.HEARTBEAT_MS);
    svg.classList.add('is-used');                       // the hint has done its job
    slider.setAttribute('aria-valuetext', !linked() ? 'Out of range' : distance < LATE ? 'Near' : 'Far, heartbeats late');
    act();
  }
  function setBoth(d) { slider.value = d * 100; move(d); }
  slider.addEventListener('input', function () { move(slider.value / 100); });
  cutBtn.addEventListener('click', function () { setBoth(linked() ? 1 : 0); });
  pauseBtn.addEventListener('click', function () { pause(!paused); });

  function reset() {                                    // like the D2 button: only clears a lockout
    var cap = el('btncap');
    cap.classList.add('is-down'); setTimeout(function () { cap.classList.remove('is-down'); }, 90);
    if (state !== 'locked') return;
    state = 'off'; act();
  }
  resetBtn.addEventListener('click', reset);
  el('btnhit').addEventListener('click', reset);
  startBtn.addEventListener('click', function () {      // the dashboard's start command, sent over Wi-Fi
    if (startBtn.getAttribute('aria-disabled') === 'true') {
      if (state === 'locked') say('Locked.\nPress Reset first.');
      return;
    }
    beats.push({ sent: clock, start: true }); act();
  });

  // Drag sideways, by mouse or finger.
  function pointer(e) { return new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse()); }
  phone.addEventListener('pointerdown', function (e) {
    if (e.button !== 0 || held) return;
    var p = pointer(e);
    held = { id: e.pointerId, grab: p.x - lerp(NEAR_X, FAR_X, phoneAt), y: p.y, dy: 0 };
    phone.setPointerCapture(e.pointerId); phone.classList.add('is-held');
    e.preventDefault(); setBoth(phoneAt);
  });
  phone.addEventListener('pointermove', function (e) {
    if (!held || e.pointerId !== held.id) return;
    var p = pointer(e);
    held.dy = Math.max(-16, Math.min(16, (p.y - held.y) * 0.3));
    setBoth((p.x - held.grab - NEAR_X) / (FAR_X - NEAR_X));
  });
  function drop() { held = null; phone.classList.remove('is-held'); if (reduce.matches) draw(0); }
  phone.addEventListener('lostpointercapture', drop);
  // On touch screens, a sideways swipe moves the phone and an up or down swipe still scrolls the page.
  var finger = null;
  phone.addEventListener('touchstart', function (e) {
    finger = { x: e.touches[0].clientX, y: e.touches[0].clientY, sideways: null };
  }, { passive: true });
  phone.addEventListener('touchmove', function (e) {
    var t = e.touches[0];
    if (finger.sideways === null) finger.sideways = Math.abs(t.clientX - finger.x) > Math.abs(t.clientY - finger.y);
    if (finger.sideways && e.cancelable) e.preventDefault();
  }, { passive: false });

  reduce.addEventListener('change', function () { if (reduce.matches) settle(); else kick(); });
  new IntersectionObserver(function (es) {
    visible = es[es.length - 1].isIntersecting; kick();
  }).observe(box.parentNode);
  slider.value = 0;
  if (reduce.matches) settle(); else { draw(0); kick(); }
})();
