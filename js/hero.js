// The hero is the watchdog project, running. Heartbeats leave the Pi every 200 ms.
// Cut the link and the timer counts real milliseconds to the firmware's stop time,
// then the motor coasts down and stays locked until reset (rules in js/firmware.js).
(function () {
  var F = window.FIRMWARE;
  function el(id) { return document.getElementById(id); }
  var c = el('led'), rotor = el('rotor'), cable = el('cable');
  if (!F || !c || !rotor) return;
  var box = el('ledbox'), beats = el('beats'), plug = el('plug'), ring = el('btnring'), st = el('ledst');
  var css = getComputedStyle(document.documentElement);
  function col(n) { return css.getPropertyValue(n).trim(); }
  var on = col('--orange'), off = col('--led-off'), x = c.getContext('2d');

  // 5 x 7 dot-matrix digits
  var font = {'0':['01110','10001','10011','10101','11001','10001','01110'],'1':['00100','01100','00100','00100','00100','00100','01110'],'2':['01110','10001','00001','00110','01000','10000','11111'],'3':['11110','00001','00001','01110','00001','00001','11110'],'4':['00010','00110','01010','10010','11111','00010','00010'],'5':['11111','10000','11110','00001','00001','10001','01110'],'6':['00110','01000','10000','11110','10001','10001','01110'],'7':['11111','00001','00010','00100','01000','01000','01000'],'8':['01110','10001','10001','01110','10001','10001','01110'],'9':['01110','10001','10001','01111','00001','00010','01100']};
  function show(n) {
    x.clearRect(0, 0, 232, 48);
    String(n).padStart(4, '0').split('').forEach(function (ch, k) {
      font[ch].forEach(function (row, r) {
        row.split('').forEach(function (bit, i) {
          x.beginPath(); x.arc(8 + k * 52 + i * 8, 6 + r * 6, 2.4, 0, 7);
          x.fillStyle = bit === '1' ? on : off; x.fill();
        });
      });
    });
    x.fillStyle = col('--led-note'); x.font = '14px Archivo'; x.fillText('ms', 208, 46);
  }

  var SPEED = 260;    // drawn speed in degrees per second, slow enough to follow
  var TRAVEL = 900;   // ms for a heartbeat to run along the cable
  var len = cable.getTotalLength(), dots = [];
  for (var i = 0; i < 5; i++) {
    var dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    dot.setAttribute('r', 8); dot.setAttribute('fill', on);
    beats.appendChild(dot); dots.push(dot);
  }
  var state = 'ok', cutAt = 0, lockedAt = 0, angle = 0, speed = 0, last = 0, raf = null, visible = true, paused = false;
  var reduce = matchMedia('(prefers-reduced-motion: reduce)');

  function lock(now) {
    state = 'locked'; lockedAt = now;
    show(F.CUTOFF_MS); st.textContent = 'Motor stopped. Locked until reset';
  }
  function frame(now) {
    raf = null;
    var dt = last ? Math.min(0.05, (now - last) / 1000) : 0; last = now;
    if (state === 'cut') {
      var ms = Math.max(0, Math.round(now - cutAt));
      if (ms >= F.CUTOFF_MS) lock(now); else show(ms);
    }
    // the motor eases up to speed, and coasts down after the stop
    var goal = state === 'locked' ? 0 : SPEED;
    speed += (goal - speed) * Math.min(1, dt * (goal ? 2.5 : 3.5));
    if (!goal && speed < 2) speed = 0;
    if (!reduce.matches) angle = (angle + speed * dt) % 360;
    rotor.setAttribute('transform', 'rotate(' + angle.toFixed(2) + ')');
    dots.forEach(function (d, i) {
      // one dot per heartbeat; dots already sent finish the trip after a cut
      var sent = (Math.floor(now / F.HEARTBEAT_MS) - i) * F.HEARTBEAT_MS, age = now - sent;
      if (reduce.matches) { sent = 0; age = TRAVEL * (i + 0.5) / 5; }
      var live = age < TRAVEL && (state === 'ok' || (!reduce.matches && sent < cutAt));
      d.setAttribute('opacity', live ? 1 : 0);
      if (live) {
        var p = cable.getPointAtLength(len * (1 - age / TRAVEL));
        d.setAttribute('cx', p.x); d.setAttribute('cy', p.y);
      }
    });
    var out = state === 'ok' ? 0 : 1;
    plug.setAttribute('transform', 'translate(' + 34 * out + ' ' + 10 * out + ') rotate(' + 14 * out + ' 840 489)');
    // the reset button pulses three times after a lockout, then stays lit
    var since = now - lockedAt, pulse = reduce.matches || since > 3000 ? 1 : 0.6 - 0.4 * Math.cos(since / 1000 * 2 * Math.PI);
    ring.setAttribute('opacity', state === 'locked' ? pulse.toFixed(2) : 0);
    box.classList.toggle('is-cut', state !== 'ok');
    var still = state === 'locked' && speed === 0 && since > 3000;
    if (visible && !paused && !still && !reduce.matches) raf = requestAnimationFrame(frame);
  }
  var hold = el('hold');
  function pause(p) { paused = p; hold.textContent = p ? 'Play' : 'Pause'; }
  hold.addEventListener('click', function () {
    if (state === 'cut') return;   // the stop count always runs to the end
    pause(!paused); if (!paused) kick();
  });
  function kick() { if (!raf) { last = 0; raf = requestAnimationFrame(frame); } }

  el('cut').addEventListener('click', function () {
    if (state !== 'ok') return;
    pause(false); state = 'cut'; cutAt = performance.now();
    st.textContent = 'Link cut. Motor still on';
    if (reduce.matches) lock(cutAt);
    kick();
  });
  function reset() {
    if (state !== 'locked') return;   // like the firmware, reset only clears a lockout
    pause(false); state = 'ok'; show(0); st.textContent = 'Link OK'; kick();
  }
  el('rst').addEventListener('click', reset);
  el('btnhit').addEventListener('click', reset);
  reduce.addEventListener('change', kick);
  new IntersectionObserver(function (es) {
    visible = es[es.length - 1].isIntersecting; if (visible && !paused) kick();
  }).observe(rotor.ownerSVGElement);
  show(0); kick();
})();
