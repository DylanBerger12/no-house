// NO HOUSE sound engine. Web Audio only, no dependencies. Bank: app/assets/audio (real CC0 recordings, built by tools/audio_build.py).
// Levels: every file in a set has the same loudness (bank.loud), sets are mixed to bank.mix, impacts follow contact speed.
const BASE = new URL('../assets/audio/', import.meta.url), BUSES = ['chips', 'cards', 'room', 'ui', 'music'];
const db = (v) => Math.pow(10, v / 20), clamp = (v, a, b) => Math.min(b, Math.max(a, v)), rnd = (a, b) => a + Math.random() * (b - a), good = (v, d = 0) => (Number.isFinite(v) ? v : d);
const ALIAS = { chip_chip: 'chip_chip_med', chip_felt: 'chip_felt_med', chip_wood: 'chip_wood_med', cash: 'cash_count', bill: 'cash_bill', click: 'ui_click', tap: 'knuckle_tap', card_felt: 'card_land' };
// at 1 m/s: ref = loudness in dB, lo..hi = low-pass opening with speed (Hz), gap = shortest time between two voices (s)
const KIND = {
  chip_chip: { layers: ['chip_chip_soft', 'chip_chip_med', 'chip_chip_hard'], ref: -21.5, slope: 17, lo: 3200, hi: 15000, gap: 0.006, wet: 0.16 },
  chip_felt: { layers: ['chip_felt_soft', 'chip_felt_med', 'chip_felt_hard'], ref: -24.5, slope: 18, lo: 1500, hi: 9000, gap: 0.009, wet: 0.1 },
  chip_wood: { layers: ['chip_wood_soft', 'chip_wood_med', 'chip_wood_hard'], ref: -21, slope: 18, lo: 2600, hi: 14000, gap: 0.008, wet: 0.2 },
  card_felt: { layers: ['card_land'], ref: -26, slope: 12, lo: 2200, hi: 12000, gap: 0.03, wet: 0.1 },
};
const X1 = 0.32, X2 = 1.35, XW = 0.55;   // layer borders (m/s) and half crossfade width in octaves
const ROOMS = [ // murmur dB, tone dB, murmur low-pass Hz, seconds between far glasses
  { m: 0, t: 1, f: 1000, g: [14, 34] }, { m: -1, t: 0, f: 900, g: [18, 42] }, { m: -3, t: 0, f: 750, g: [24, 55] }, { m: -5, t: -1, f: 620, g: [30, 70] }, { m: -9, t: -2, f: 480, g: [45, 100] }];
const MAXV = 40, WETS = { chips: 0.17, cards: 0.13, room: 0.35, ui: 0.05, music: 0 };

export class Sound {
  constructor() { this.ctx = null; this.ready = false; this.buf = {}; this.sets = {}; this.last = {}; this.vol = { master: 1, chips: 1, cards: 1, room: 1, ui: 1, music: 1 }; this.voices = []; this.lim = {}; this.clock = null; this.ear = [0, 0.45, 1.1]; this._drags = new Set(); }
  now() { return this.clock ? this.clock() : this.ctx.currentTime; }

  async init(ctx) {
    if (this._init) return this._init;
    return (this._init = (async () => {
      const c = this.ctx = ctx || new AudioContext({ latencyHint: 'interactive', sampleRate: 48000 });
      this._graph(c);
      const get = async (f) => { let r; for (let i = 0; i < 4; i++) { r = await fetch(new URL(f, BASE)); if (r.status < 500) break; await new Promise((k) => setTimeout(k, 300 * (i + 1))); } if (!r.ok) throw new Error(`audio ${f}: ${r.status}`); return r; };
      const bank = await (await get('bank.json')).json(); this.sets = bank.sets;
      const load = async (f) => { try { return await c.decodeAudioData(await (await get(f)).arrayBuffer()); } catch (e) { console.warn('[sound]', f, e.message); return null; } };
      const jobs = Object.entries(bank.sets).map(async ([k, s]) => { this.buf[k] = (await Promise.all(s.files.map(load))).filter(Boolean); });
      jobs.push(load(bank.ir).then((b) => { if (b) this.rev.buffer = b; }));
      await Promise.all(jobs); this.ready = true;
      if (this._amb) { const a = this._amb; this._amb = null; this.ambience(...a); }
      return this;
    })());
  }
  _graph(c) {
    const G = (v, to) => { const g = c.createGain(); g.gain.value = v; if (to) g.connect(to); return g; };
    // one compressor only: each one in a chain adds 6 ms of delay
    const limit = c.createDynamicsCompressor(); Object.entries({ threshold: -13, knee: 10, ratio: 5, attack: 0.002, release: 0.12 }).forEach(([k, v]) => (limit[k].value = v));
    // last safety: exactly linear up to 0.7, then bends to 0.97. Normal play never reaches the bend.
    const soft = c.createWaveShaper(), n = 4097, curve = new Float32Array(n); for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1, a = Math.abs(x); curve[i] = Math.sign(x) * (a < 0.7 ? a : 0.7 + 0.27 * Math.tanh((a - 0.7) / 0.27)); } soft.curve = curve; soft.oversample = '2x';
    this.master = G(1); this.master.connect(limit); const trim = G(db(0.5)); limit.connect(trim); trim.connect(soft); soft.connect(c.destination);
    this.bus = {}; this.send = {}; this.rev = c.createConvolver(); this.rev.normalize = true; const wet = G(3.2, this.master); this.rev.connect(wet);
    for (const b of BUSES) { this.bus[b] = G(1, this.master); this.send[b] = G(1, this.rev); }
    for (const b in this.vol) this.setVolume(b, this.vol[b]);
  }
  setVolume(bus, v) {
    if (!(bus in this.vol)) return; v = this.vol[bus] = clamp(good(+v, 1), 0, 1); if (!this.ctx) return;
    const t = this.ctx.currentTime, set = (p) => { if (t === 0) p.value = v * v; else p.setTargetAtTime(v * v, t, 0.02); };   // squared slider = even steps to the ear
    if (bus === 'master') set(this.master.gain); else { set(this.bus[bus].gain); set(this.send[bus].gain); }
  }
  listener(cam) {
    if (!this.ctx || !cam) return; const e = cam.matrixWorld.elements, L = this.ctx.listener, p = this.ear, t = this.ctx.currentTime;
    const v = [e[12], e[13], e[14], -e[8], -e[9], -e[10], e[4], e[5], e[6]]; if (!v.every(Number.isFinite)) return;
    if (this._lv && v.every((x, i) => Math.abs(x - this._lv[i]) < 2e-4)) return; const first = !this._lv; this._lv = v; p[0] = v[0]; p[1] = v[1]; p[2] = v[2];
    if (!L.positionX) { L.setPosition(v[0], v[1], v[2]); L.setOrientation(v[3], v[4], v[5], v[6], v[7], v[8]); return; }
    [L.positionX, L.positionY, L.positionZ, L.forwardX, L.forwardY, L.forwardZ, L.upX, L.upY, L.upZ].forEach((a, i) => (first ? (a.value = v[i]) : a.setTargetAtTime(v[i], t, 0.02)));
  }

  _pick(name) { const n = this.buf[name]?.length || 0; if (!n) return -1; let r = (this.last[name] ||= []), i; do i = (Math.random() * n) | 0; while (n > 1 && r.includes(i)); r.push(i); if (r.length > Math.min(3, n >> 1)) r.shift(); return i; }
  _panner(pos) {
    const c = this.ctx, p = c.createPanner(); p.panningModel = this.voices.length < 22 ? 'HRTF' : 'equalpower'; p.distanceModel = 'inverse'; p.refDistance = 0.7; p.rolloffFactor = 0.75; p.maxDistance = 12;
    p.positionX.value = good(pos[0]); p.positionY.value = good(pos[1]); p.positionZ.value = good(pos[2]); return p;
  }
  // one voice: source -> low-pass -> gain -> panner -> bus, plus a room send taken before the panner (far sounds get wetter by themselves)
  _voice(name, { pos, g, rate, at, lp = 0, bus, wet, prio = 1 }) {
    const i = this._pick(name); if (i < 0) return null; const c = this.ctx, t = Math.max(at, c.currentTime), now = this.now();
    this.voices = this.voices.filter((v) => v.end > now);
    if (this.voices.length >= MAXV) { let w = null; for (const v of this.voices) if (!w || v.score < w.score) w = v; if (w.score > g * prio) return null; w.g.gain.setTargetAtTime(0, t, 0.004); try { w.s.stop(t + 0.03); } catch {} this.voices.splice(this.voices.indexOf(w), 1); }
    const s = c.createBufferSource(); s.buffer = this.buf[name][i]; s.playbackRate.value = rate; const G = c.createGain(); G.gain.value = g; let h = s;
    if (lp && lp < 16000) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 0.4; f.frequency.value = lp; s.connect(f); h = f; } h.connect(G);
    const nodes = [G], w = c.createGain(); w.gain.value = wet; G.connect(w); w.connect(this.send[bus]); nodes.push(w);
    if (pos) { const p = this._panner(pos); G.connect(p); p.connect(this.bus[bus]); nodes.push(p); } else G.connect(this.bus[bus]);
    s.start(t); const v = { s, g: G, end: t + s.buffer.duration / rate, score: g * prio }; this.voices.push(v); s.onended = () => { s.disconnect(); nodes.forEach((n) => n.disconnect()); }; return v;
  }
  play(name, { pos = null, gain = 1, rate = 1, delay = 0 } = {}) {
    name = this.sets[name] ? name : ALIAS[name] || name; const S = this.sets[name]; if (!this.ready || !S || S.loop) { if (this.ready && !S && !(this._w ||= {})[name]) { this._w[name] = 1; console.warn('[sound] unknown:', name); } return null; }
    const g = good(gain, 1) * db(S.mix - S.loud + rnd(-S.vol, S.vol * 0.6)); if (g <= 0) return null;
    const v = this._voice(name, { pos, g, rate: clamp(good(rate, 1) * (1 + rnd(-S.pitch, S.pitch)), 0.4, 2.5), at: this.now() + Math.max(0, good(delay)), lp: rnd(9500, 17000), bus: S.bus, wet: WETS[S.bus], prio: 3 });
    return v && { stop: (f = 0.03) => { v.g.gain.setTargetAtTime(0, this.ctx.currentTime, f / 3); try { v.s.stop(this.ctx.currentTime + f * 2); } catch {} } };
  }

  impact(kind, speed, pos = null, massScale = 1) {
    const K = KIND[kind]; speed = good(speed); if (!this.ready || !K || speed < 0.03) return null; massScale = clamp(good(massScale, 1), 0.2, 6);
    const v = Math.min(speed, 4), now = this.now(), L = (this.lim[kind] ||= { t: -9, e: 0, et: now, debt: 0, frame: -9, n: 0 });
    let loud = K.ref + K.slope * Math.log10(v) + 6 * Math.log10(massScale); if (loud < -58) return null; loud = Math.min(loud, K.ref + 9);
    // physics reports a whole step of contacts at one instant: spread them over the step, otherwise a splash buzzes at the frame rate
    if (now - L.frame > 0.004) { L.frame = now; L.n = 0; } const at = now + (L.n++ ? rnd(0.001, 0.016) : 0);
    // leaky energy bucket: each extra hit in the same quarter second adds less, so 100 contacts swell like a real handful and never stack up
    L.e *= Math.exp(-(now - L.et) / 0.13); L.et = now; const e = Math.pow(10, loud / 10), room = Math.pow(10, (K.ref + 3.5) / 10);
    if (Math.abs(at - L.t) < K.gap || (L.e > room * 1.5 && Math.random() > (room * 1.5) / L.e)) { L.debt = Math.min(L.debt + e, e * 4); return null; }   // merged into the next audible hit
    loud = 10 * Math.log10(e + L.debt * 0.5) - 10 * Math.log10(1 + L.e / room); L.debt = 0; L.e += Math.pow(10, loud / 10); L.t = at;
    const o = Math.log2(v), n = K.layers.length, w = n === 1 ? [1] : [0, 0, 0];
    if (n > 1) { const a = clamp((o - Math.log2(X1)) / (2 * XW) + 0.5, 0, 1), b = clamp((o - Math.log2(X2)) / (2 * XW) + 0.5, 0, 1); w[0] = Math.cos((a * Math.PI) / 2); w[2] = Math.sin((b * Math.PI) / 2); w[1] = Math.sin((a * Math.PI) / 2) * Math.cos((b * Math.PI) / 2); }
    if (this.voices.length > 14 && n > 1) { let r = Math.random() * w.reduce((s, x) => s + x * x, 0), k = 0; while ((r -= w[k] * w[k]) > 0 && k < 2) k++; w.fill(0); w[k] = 1; }   // busy: one layer, chosen by weight
    const bright = clamp((o + 4) / 5.6, 0, 1), lp = K.lo * Math.pow(K.hi / K.lo, bright) * rnd(0.85, 1.15), rate = Math.pow(massScale, -0.18) * (1 + rnd(-0.045, 0.045)); let r = null;
    K.layers.forEach((name, i) => { if (w[i] > 0.12) r = this._voice(name, { pos, g: w[i] * db(loud - this.sets[name].loud + rnd(-1.2, 0.8)), rate, at, lp, bus: this.sets[name].bus, wet: K.wet }) || r; }); return r;
  }
  stack(n, pos = null, interval = 0.035) {   // returns the time (s) of the last click
    if (!this.ready) return 0; n = clamp(Math.round(good(n, 1)), 1, 40); let t = 0; const S = this.sets, big = n > 14 ? db(-2) : 1;
    for (let i = 0; i < n; i++) {
      const end = i === n - 1, name = end ? 'chip_chip_med' : Math.random() < 0.7 ? 'chip_chip_med' : 'chip_chip_soft', loud = end ? -21 : -24 + rnd(-3, 1);
      this._voice(name, { pos, g: big * db(loud - S[name].loud), rate: (0.93 + 0.17 * (1 - Math.exp(-i / 7))) * rnd(0.985, 1.015), at: this.now() + t, lp: rnd(7000, 12000), bus: 'chips', wet: 0.16, prio: 2 });
      if (end) break; t += interval * (1 + rnd(-0.28, 0.28)) * (Math.random() < 0.12 ? 1.45 : 1);
    } return t;
  }
  drag(kind = 'chips', pos = null) {   // 'pot' = many chips, 'chip' / 'chips' = a few, 'card' = cloth only
    const c = this.ctx, none = { update() {}, stop() {} }; if (!this.ready || !this.buf.drag_felt?.[0]) return none;
    const big = /pot|stack/.test(kind), card = /card/.test(kind), p = pos ? this._panner(pos) : c.createGain(), f = c.createBiquadFilter(), out = c.createGain(); f.type = 'lowpass'; f.Q.value = 0.3; f.frequency.value = 900; p.connect(this.bus.chips); out.connect(p); const w = c.createGain(); w.gain.value = 0.1; out.connect(w); w.connect(this.send.chips);
    const mk = (name, to) => { const s = c.createBufferSource(), g = c.createGain(), S = this.sets[name]; s.buffer = this.buf[name][0]; s.loop = true; [s.loopStart, s.loopEnd] = S.loop; g.gain.value = 0; s.connect(g); g.connect(to); s.start(Math.max(this.now(), c.currentTime), rnd(...S.loop)); return { s, g: g.gain, k: db(S.mix - S.loud) }; };
    f.connect(out); const a = mk('drag_felt', f), b = card ? null : mk('drag_rattle', out); let dead = false, self;
    const at = () => Math.max(this.now(), c.currentTime);
    const update = (speed, q) => { if (dead) return; const t = at(), s = clamp(Math.abs(good(speed)), 0, 2.5), x = Math.min(1, s / 0.9); if (q && p.positionX) [p.positionX, p.positionY, p.positionZ].forEach((P, i) => P.setTargetAtTime(good(q[i]), t, 0.03));
      const lv = s < 0.015 ? 0 : Math.pow(x, 0.7); a.g.setTargetAtTime(lv * a.k * (card ? 0.6 : big ? 1.25 : 0.8), t, 0.035); a.s.playbackRate.setTargetAtTime(0.8 + 0.35 * x, t, 0.05); f.frequency.setTargetAtTime(700 + 4200 * x, t, 0.05); if (b) { b.g.setTargetAtTime(lv * b.k * (big ? 1.3 : 0.45), t, 0.03); b.s.playbackRate.setTargetAtTime(0.9 + 0.2 * x, t, 0.08); } };
    const stop = () => { if (dead) return; dead = true; this._drags.delete(self); const t = at(); [a, b].forEach((l) => { if (l) { l.g.setTargetAtTime(0, t, 0.025); l.s.stop(t + 0.2); } }); a.s.onended = () => [out, w, p, f].forEach((n) => n.disconnect()); };
    self = { update, stop }; this._drags.add(self); return self;
  }

  ambience(roomId = 0, level = 1) {
    roomId = clamp(good(roomId) | 0, 0, 4); level = clamp(good(level, 1), 0, 2); if (!this.ready) { this._amb = [roomId, level]; return; }
    const c = this.ctx, R = ROOMS[roomId], t = c.currentTime;
    if (!this._bed) {
      const mk = (name) => { const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), S = this.sets[name]; f.type = 'lowpass'; f.Q.value = 0.3; s.buffer = this.buf[name][0]; s.loop = true; [s.loopStart, s.loopEnd] = S.loop; g.gain.value = 0; s.connect(f); f.connect(g); g.connect(this.bus.room); s.start(t, rnd(...S.loop)); return { s, f, g: g.gain, k: db(S.mix - S.loud) }; };
      if (!this.buf.amb_murmur?.[0] || !this.buf.amb_tone?.[0]) return; this._bed = { m: mk('amb_murmur'), t: mk('amb_tone') }; this._bed.t.f.frequency.value = 3000;
    }
    const b = this._bed; b.m.g.setTargetAtTime(b.m.k * db(R.m) * level, t, 0.9); b.t.g.setTargetAtTime(b.t.k * db(R.t) * level, t, 0.9); b.m.f.frequency.setTargetAtTime(R.f, t, 0.5);
    clearTimeout(this._far); const far = () => { this._far = setTimeout(() => { if (c.state === 'running') { const a = rnd(0.6, 2.5) * (Math.random() < 0.5 ? -1 : 1); this.play(Math.random() < 0.75 ? 'glass_down' : 'chair', { pos: [this.ear[0] + a * 1.6, this.ear[1] - 0.3, this.ear[2] + rnd(1.5, 3.5)], gain: 0.3 * level, rate: rnd(0.92, 1.05) }); } far(); }, rnd(...R.g) * 1000); }; if (level > 0) far();
  }
  stopAmbience() { this._amb = null; clearTimeout(this._far); const b = this._bed; if (!b) return; this._bed = null; const t = this.ctx.currentTime; for (const l of [b.m, b.t]) { l.g.cancelScheduledValues(t); l.g.setTargetAtTime(0, t, 0.35); l.s.stop(t + 2); } }
  async suspend() { if (this.ctx?.state === 'running') await this.ctx.suspend(); }
  async resume() { if (this.ctx && this.ctx.state !== 'running' && this.ctx.state !== 'closed') await this.ctx.resume(); }
}
