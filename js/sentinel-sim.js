// Pi Sentinel tracking rule, run in the browser (projects/pi-sentinel.html).
//
// The rule is the one in pi_sentinel/src/sentinel.py with the defaults in
// src/config.py: in a 640 px frame the offset is cx - 320; if |offset| is more
// than 20 px the servo angle changes by SERVO_DIRECTION * 0.05 * offset degrees
// that frame (SERVO_DIRECTION = -1), otherwise it holds still.
//
// The visitor places the target and the page shows what the controller would
// command for that one frame. It does not simulate the camera panning, because
// the camera's field of view and the loop's frame rate were never measured.
// Nothing moves on its own: the target follows the visitor's pointer, drag,
// arrow keys or buttons, with no easing.
(function () {
  var view = document.querySelector('[data-track]');
  if (!view) return;

  var CENTER = 320;       // FRAME_WIDTH / 2
  var MIN_OFF = -320;     // cx = 0
  var MAX_OFF = 319;      // cx = 639
  var DEADBAND = 20;      // DEADBAND_PX
  var KP = 0.05;          // degrees per pixel
  var DIRECTION = -1;     // SERVO_DIRECTION
  var ROW = 176;          // the target's row in the drawing
  var PIVOT = ' 320 340'; // servo horn pivot in the drawing
  var START = 48;         // the first position shown

  var panel = view.closest('.trk-panel');
  function q(name) { return panel.querySelector('[data-out="' + name + '"]'); }
  var out = {
    off: q('off'), cmd: q('cmd'), state: q('state'), target: q('target'),
    ring: q('ring'), errline: q('errline'), horn: q('horn'), announce: q('announce')
  };

  var offset = START;
  var holding = null;
  var dragging = false;

  // Signed, zero-padded readouts; a figure space keeps zero aligned with the signs
  function sign(v) { return v > 0 ? '+' : v < 0 ? '−' : ' '; }
  function px(v) { return sign(v) + ('00' + Math.abs(v)).slice(-3); }
  function deg(v) { return sign(v) + Math.abs(v).toFixed(2) + '°'; }

  function set(e, speak) {
    offset = Math.max(MIN_OFF, Math.min(MAX_OFF, Math.round(e)));
    var inside = Math.abs(offset) <= DEADBAND;
    // Rounded to the readout's two decimals so the sign never disagrees with the value
    var cmd = inside ? 0 : Math.round(DIRECTION * KP * offset * 100) / 100;
    var x = CENTER + offset;

    out.off.textContent = px(offset) + ' px';
    out.cmd.textContent = deg(cmd);
    out.target.setAttribute('cx', x);
    out.ring.setAttribute('cx', x);
    out.errline.setAttribute('d', 'M320 ' + ROW + 'H' + x);
    // The servo angle falls as the camera pans right, so the horn turns by -cmd: toward the target
    out.horn.setAttribute('transform', 'rotate(' + (-cmd).toFixed(2) + PIVOT + ')');

    var text = px(offset).replace(' ', '') + ' px from center, ' +
      (inside ? 'holding still inside the 20 px zone, servo step 0 degrees'
              : 'tracking, servo step ' + deg(cmd).replace('−', 'minus ').replace('°', ' degrees') + ' this frame');
    view.setAttribute('aria-valuenow', offset);
    view.setAttribute('aria-valuetext', text);

    if (inside !== holding) {
      holding = inside;
      out.state.textContent = inside
        ? 'Holding still: the target is inside the ±20 px zone.'
        : 'Tracking: the servo steps toward the target.';
      out.state.classList.toggle('is-holding', inside);
      if (speak) out.announce.textContent = inside ? 'Holding still' : 'Tracking';
    }
  }

  // ---- Input ----
  function fromPointer(ev) {
    var r = view.getBoundingClientRect();
    return (ev.clientX - r.left) / r.width * 640 - CENTER;
  }
  view.addEventListener('pointermove', function (ev) {
    // A mouse moves the target just by hovering; touch and pen drag it
    if (ev.pointerType !== 'mouse' && !dragging) return;
    set(fromPointer(ev), true);
  });
  view.addEventListener('pointerdown', function (ev) {
    dragging = true;
    set(fromPointer(ev), true);
    // Capture can be refused for a pointer that is already gone; the drag still works inside the frame
    try { view.setPointerCapture(ev.pointerId); } catch (e) { /* ignore */ }
  });
  function endDrag() { dragging = false; }
  view.addEventListener('pointerup', endDrag);
  view.addEventListener('pointercancel', endDrag);

  view.addEventListener('keydown', function (ev) {
    var step = ev.shiftKey ? 20 : 4;
    var next = null;
    if (ev.key === 'ArrowLeft' || ev.key === 'ArrowDown') next = offset - step;
    else if (ev.key === 'ArrowRight' || ev.key === 'ArrowUp') next = offset + step;
    else if (ev.key === 'PageDown') next = offset - 40;
    else if (ev.key === 'PageUp') next = offset + 40;
    else if (ev.key === 'Home') next = MIN_OFF;
    else if (ev.key === 'End') next = MAX_OFF;
    if (next === null) return;
    ev.preventDefault();
    set(next, true);
  });

  // Buttons: a way to move the target without dragging (WCAG 2.5.7)
  panel.addEventListener('click', function (ev) {
    var btn = ev.target.closest('[data-step]');
    if (!btn) return;
    var s = btn.getAttribute('data-step');
    set(s === 'center' ? 0 : offset + Number(s), true);
  });

  set(START, false);
})();
