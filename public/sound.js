/* Subtle UI sound effects, synthesized with the Web Audio API (no audio files). */
(function () {
  let ctx = null, enabled = true;
  const getCtx = () => {
    if (!ctx) { const C = window.AudioContext || window.webkitAudioContext; if (!C) return null; ctx = new C(); }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  };
  // tone(freq, start offset s, duration s, type, volume, glide-to freq)
  function tone(c, freq, at, dur, type = 'sine', vol = 0.08, to) {
    const o = c.createOscillator(), g = c.createGain(), t = c.currentTime + at;
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(c.destination);
    o.start(t); o.stop(t + dur + 0.02);
  }
  const sounds = {
    tap: c => tone(c, 1200, 0, 0.04, 'sine', 0.035, 900),
    nav: c => tone(c, 520, 0, 0.07, 'sine', 0.04, 680),
    toggle: c => { tone(c, 660, 0, 0.05, 'triangle', 0.05); tone(c, 990, 0.05, 0.06, 'triangle', 0.04); },
    success: c => { tone(c, 660, 0, 0.12, 'sine', 0.07); tone(c, 880, 0.09, 0.14, 'sine', 0.07); tone(c, 1320, 0.18, 0.22, 'sine', 0.06); },
    celebrate: c => [523, 659, 784, 1047].forEach((f, i) => tone(c, f, i * 0.07, 0.25, 'triangle', 0.06)),
    error: c => { tone(c, 300, 0, 0.12, 'square', 0.035, 220); tone(c, 220, 0.12, 0.16, 'square', 0.03, 180); },
    open: c => tone(c, 400, 0, 0.12, 'sine', 0.045, 800),
    close: c => tone(c, 700, 0, 0.1, 'sine', 0.04, 380),
  };
  window.Sound = {
    play(name) {
      if (!enabled || !sounds[name]) return;
      try { const c = getCtx(); if (c) sounds[name](c); } catch { /* audio unavailable */ }
    },
    setEnabled(v) { enabled = !!v; },
    get enabled() { return enabled; },
  };
})();
