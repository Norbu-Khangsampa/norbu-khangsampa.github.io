// Timing constants from firmware/motor_fsm.ino, shared by the LED readout
// (js/hero.js) and the watchdog simulator (js/bench.js).
// The firmware checks millis() - last > 2000, so it trips at 2001 ms and sets
// PWM to 0 on the next loop() pass, about 1 ms later (docs/stop_time_test.md).
window.FIRMWARE = Object.freeze({
  HEARTBEAT_MS: 200,
  TIMEOUT_MS: 2000,
  CUTOFF_MS: 2000 + 1 + 1
});
