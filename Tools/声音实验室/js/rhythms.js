/* ============================================================
   声音实验室 · 节拍源
   与《生命感研究室》life-research.html 的节拍源算法同源（assets/research/atlas-labs.js）：
   心跳双峰 · 呼吸九态 · 二十八脉象 · 步态 · 潮汐 · 萤火双闪
   + 萤火虫脉冲同步（Mirollo–Strogatz）· Kuramoto 耦合振荡 · 周期振荡器 · 音乐拍
   每个节拍源输出同一组信号：wave(t) 波形、onsets 起音点（声音事件）与 pulse / breath / tide。
   ============================================================ */
(() => {
'use strict';
const SL = window.SL = window.SL || {};
const TAU = Math.PI * 2;
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));

const PULSES = [
  {n: '浮', rate: 72, amp: 1.12, sh: {rise: .07, decay: .42}}, {n: '沉', rate: 70, amp: .5, sh: {rise: .16, decay: .55}}, {n: '迟', rate: 46, amp: 1, sh: {}}, {n: '数', rate: 108, amp: .95, sh: {decay: .4}},
  {n: '滑', rate: 80, amp: 1.05, sh: {rise: .13, round: 1}}, {n: '涩', rate: 62, amp: .8, sh: {rough: .45, decay: .45}}, {n: '虚', rate: 68, amp: .38, sh: {round: 1}}, {n: '实', rate: 78, amp: 1.25, sh: {sustain: .08}},
  {n: '长', rate: 64, amp: 1.05, sh: {decay: .82}}, {n: '短', rate: 76, amp: .9, sh: {rise: .09, decay: .26}}, {n: '洪', rate: 88, amp: 1.35, sh: {rise: .06, decay: .38}}, {n: '微', rate: 60, amp: .2, sh: {}},
  {n: '紧', rate: 84, amp: 1.05, sh: {sustain: .1, tremor: .38, decay: .35}}, {n: '缓', rate: 58, amp: .95, sh: {round: 1}}, {n: '芤', rate: 74, amp: 1.1, sh: {hollow: 1}}, {n: '弦', rate: 76, amp: 1.1, sh: {rise: .1, sustain: .16, decay: .32}},
  {n: '革', rate: 72, amp: 1, sh: {hollow: 1, sustain: .08}}, {n: '牢', rate: 66, amp: 1.15, sh: {rise: .18, decay: .6, sustain: .06}}, {n: '濡', rate: 70, amp: .5, sh: {rise: .13, round: 1}}, {n: '弱', rate: 64, amp: .32, sh: {rise: .15}},
  {n: '散', rate: 68, amp: .8, scat: 1, sh: {}}, {n: '细', rate: 72, amp: .45, sh: {decay: .32}}, {n: '伏', rate: 58, amp: .12, sh: {}}, {n: '动', rate: 96, amp: 1, sh: {rise: .1, decay: .28, round: 1}},
  {n: '促', rate: 106, amp: 1, skip: {c: 8, s: [3, 6]}, sh: {}}, {n: '结', rate: 54, amp: 1, skip: {c: 8, s: [3, 6]}, sh: {}}, {n: '代', rate: 66, amp: 1, skip: {c: 4, s: [3]}, sh: {}}, {n: '疾', rate: 134, amp: .9, sh: {decay: .3}}
];
const BREATHS = [
  {n: '平', full: '平气', rate: 16, amp: 1, inh: .42}, {n: '深', full: '深息', rate: 8, amp: 1.26, inh: .46}, {n: '浅', full: '浅息', rate: 22, amp: .5, inh: .4},
  {n: '粗', full: '气粗', rate: 20, amp: 1.18, inh: .38}, {n: '微', full: '少气', rate: 12, amp: .3, inh: .42}, {n: '喘', full: '喘促', rate: 28, amp: .85, inh: .32, rough: .22},
  {n: '哮', full: '哮鸣', rate: 20, amp: .8, inh: .22}, {n: '短', full: '短气', rate: 32, amp: .55, inh: .3}, {n: '叹', full: '太息', rate: 14, amp: .95, inh: .4, sigh: {amp: 1.7, len: 1.45}}
];

function rhythmShape(x, sh = {}) {
  const rise = sh.rise || .11, sus = sh.sustain || 0, dec = sh.decay || .5; let v = 0;
  if (x < rise) { const u = x / rise; v = sh.round ? u * u * (3 - 2 * u) : Math.pow(u, .65); }
  else if (x < rise + sus) v = 1;
  else {
    const u = (x - rise - sus) / dec;
    if (u >= 0 && u < 1) { v = 1 - u; if (sh.hollow) v *= 1 - .8 * Math.exp(-Math.pow((u - .3) / .13, 2)); else v += .15 * Math.exp(-Math.pow((u - .42) / .15, 2)); v = Math.max(0, v); }
  }
  if (sh.tremor) v *= 1 - sh.tremor / 2 + sh.tremor * Math.abs(Math.sin(x * 44));
  if (sh.rough) v *= Math.max(.3, 1 + sh.rough * .6 * (Math.sin(x * 29) * .6 + Math.sin(x * 53 + 1.3) * .4));
  return v;
}
const eventWave = (ev, D, sh) => tm => { let v = 0; for (const e of ev) { const x = (tm - e.t) / (e.d || D); if (x >= 0 && x < 1) v += e.a * rhythmShape(x, sh); } return v; };

/* 脉象：节律、空拍（促 / 结 / 代）与散脉的不齐，起音点即声音事件 */
function pulseCycle(p, rate) {
  const D = 60 / rate, ev = [];
  if (p.scat) {
    const jit = [0, .35, -.2, .5, -.3, .25, -.15], amps = [.7, .3, .9, .2, .55, .35, .18]; let t = 0;
    for (let i = 0; i < 7; i++) { ev.push({t, a: p.amp * amps[i]}); t += D * (1 + jit[i]); }
    const C = t + D * .5;
    return {C, D, beats: C / D, wave: eventWave(ev, D, p.sh), onsets: ev.map(e => ({u: (e.t + D * (p.sh.rise || .11)) / C, a: e.a / p.amp, kind: 'main'}))};
  }
  const count = p.skip ? p.skip.c : 4;
  for (let i = 0; i < count; i++) if (!p.skip || !p.skip.s.includes(i)) ev.push({t: i * D, a: p.amp});
  const C = count * D;
  return {C, D, beats: count, wave: eventWave(ev, D, p.sh), onsets: ev.map(e => ({u: (e.t + D * (p.sh.rise || .11) * .9) / C, a: 1, kind: 'main'}))};
}
/* 呼吸九态：吸入 / 呼出共享一条张力曲线；太息在第四次呼吸被拉长 */
function breathCycle(b, rate) {
  const D = 60 / rate, ev = [], amps = b.sigh ? [1, 1, 1, b.sigh.amp] : [1, 1, 1, 1], lens = b.sigh ? [1, 1, 1, b.sigh.len] : [1, 1, 1, 1]; let t = 0;
  for (let i = 0; i < amps.length; i++) { ev.push({t, d: D * lens[i], a: b.amp * amps[i]}); t += D * lens[i]; }
  const C = t, q = b.inh || .4;
  const wave = tm => {
    let v = 0;
    for (const e of ev) {
      const x = (tm - e.t) / e.d;
      if (x >= 0 && x < 1) { let s = x < q ? Math.sin(x / q * Math.PI / 2) : Math.cos((x - q) / (1 - q) * Math.PI / 2); if (b.rough) s *= 1 - b.rough / 2 + b.rough * Math.abs(Math.sin(x * 26)); v += e.a * s; }
    }
    return v;
  };
  return {C, D, beats: amps.length, wave, onsets: ev.map(e => ({u: (e.t + e.d * q * .92) / C, a: e.a / b.amp, kind: 'main', breath: true}))};
}
function simpleRhythm(mode, rate) {
  const D = 60 / rate;
  if (mode === 'heart') return {C: D, D, beats: 1, wave: tm => { const x = tm / D; return Math.exp(-Math.pow((x - .1) / .045, 2)) + .58 * Math.exp(-Math.pow((x - .32) / .065, 2)); }, onsets: [{u: .1, a: 1, kind: 'main'}, {u: .32, a: .58, kind: 'sub'}]};
  if (mode === 'gait') {
    const amps = [1.1, .88, 1.1, .88], ev = amps.map((a, i) => ({t: i * D, a}));
    return {C: 4 * D, D, beats: 4, wave: eventWave(ev, D, {rise: .07, decay: .36}), onsets: ev.map((e, i) => ({u: (e.t + D * .07) / (4 * D), a: e.a / 1.1, kind: i % 2 ? 'sub' : 'main', pan: i % 2 ? .42 : -.42}))};
  }
  if (mode === 'tide') {
    const C = D, p = .3;
    return {C, D, beats: 1, wave(tm) { const x = tm / C; let v = x < p ? Math.sin(x / p * Math.PI / 2) : Math.cos((x - p) / (1 - p) * Math.PI / 2); if (x >= p) v += .1 * Math.sin((x - p) / (1 - p) * Math.PI * 3) * (1 - x); return Math.max(0, v * 1.2); }, onsets: [{u: p, a: 1, kind: 'main'}, {u: p + (1 - p) / 3, a: .22, kind: 'sub'}, {u: p + (1 - p) * 2 / 3, a: .12, kind: 'sub'}]};
  }
  if (mode === 'oscillator') {
    const C = D, h = .18;
    return {C, D, beats: 1, wave(tm) { const ph = tm / C * TAU; return clamp(.5 + .5 * (Math.sin(ph) + h * Math.sin(ph * 2.7)) / (1 + h), 0, 1.2); }, onsets: [{u: .25, a: 1, kind: 'main'}]};
  }
  if (mode === 'music') {
    const C = 4 * D;
    return {C, D, beats: 4, wave(tm) { const b = tm / D, k = Math.floor(b), x = b - k; return Math.exp(-x * 13) * (k % 4 === 0 ? 1 : .72) + .2 * Math.exp(-Math.abs(x - .5) * 35); }, onsets: [0, 1, 2, 3].flatMap(k => [{u: k / 4 + .005, a: k === 0 ? 1 : .72, kind: k === 0 ? 'main' : 'sub'}, {u: (k + .5) / 4, a: .2, kind: 'tick'}])};
  }
  /* 萤火 · 双闪：两次亮起成组，暗歇仍留余光 */
  const C = D, fd = Math.min(.55, C * .16), ev = [{t: 0, a: 1.3}, {t: fd * 1.5, a: .95}];
  return {C, D, beats: 1, wave: tm => { let v = 0; for (const e of ev) { const x = (tm - e.t) / fd; if (x >= 0 && x < 1) v += e.a * rhythmShape(x, {rise: .2, decay: .6, round: 1}); } return v; }, onsets: ev.map((e, i) => ({u: (e.t + fd * .2) / C, a: e.a / 1.3, kind: i ? 'sub' : 'main'}))};
}

const SOURCES = {
  heart: {name: '心跳', sub: '双峰', en: 'HEART', unit: 'BPM', rate: 66, min: 40, max: 130, color: '#d4706a', breathBeats: 4, tideBreaths: 8, hint: '主峰推开内层，次峰沿外缘回响'},
  breath: {name: '呼吸', sub: '九态', en: 'BREATH', unit: '次/分', rate: 16, min: 4, max: 36, color: '#6ad4c8', breathBeats: 1, tideBreaths: 4, hint: '吸入与呼出共享同一张力曲线', variants: BREATHS.map(b => `${b.n} · ${b.full}`)},
  pulse: {name: '脉象', sub: '二十八脉', en: 'PULSE', unit: '次/分', rate: 72, min: 30, max: 140, color: '#d4af6a', breathBeats: 4, tideBreaths: 6, hint: '起伏、空拍与迟数形成不同脉络', variants: PULSES.map(p => `${p.n}脉`)},
  gait: {name: '步态', sub: '交替', en: 'GAIT', unit: '步/分', rate: 104, min: 50, max: 150, color: '#9a8ad4', breathBeats: 4, tideBreaths: 4, hint: '左右落点交替，保留离地的空隙'},
  tide: {name: '潮汐', sub: '长波', en: 'TIDE', unit: '涌/分', rate: 7, min: 2, max: 16, color: '#6aaed4', breathBeats: 1, tideBreaths: 4, hint: '潮来急、潮退缓，余涟向外扩散'},
  fire: {name: '萤火', sub: '双闪', en: 'FIREFLY', unit: '组/分', rate: 14, min: 4, max: 40, color: '#f0cf8e', breathBeats: 2, tideBreaths: 4, hint: '两次亮起成组，暗歇仍留余光'},
  swarm: {name: '萤火同步', sub: '脉冲耦合', en: 'SYNC', unit: '次/分', rate: 21, min: 6, max: 72, color: '#e8c68c', breathBeats: 2, tideBreaths: 4, dynamic: true, coupling: [0, .3, .07], hint: '个体只回应邻近的光，群体节拍从相互推动中长出'},
  kuramoto: {name: '耦合振荡', sub: 'Kuramoto', en: 'KURAMOTO', unit: '次/分', rate: 39, min: 6, max: 120, color: '#7bd9d0', breathBeats: 4, tideBreaths: 4, dynamic: true, coupling: [0, 4, 1.35], hint: '保留自然频率差异，同时在耦合中靠近'},
  oscillator: {name: '振荡器', sub: '正弦 + 谐波', en: 'OSCILLATOR', unit: '次/分', rate: 48, min: 6, max: 180, color: '#8fb9d0', breathBeats: 2, tideBreaths: 4, hint: '周期函数让同一对象持续收缩与扩张'},
  music: {name: '音乐', sub: '4/4', en: 'MUSIC', unit: 'BPM', rate: 96, min: 50, max: 170, color: '#b49ac6', breathBeats: 4, tideBreaths: 4, hint: '强拍、弱拍与反拍共享一个小节'}
};

/* 萤火虫：Mirollo–Strogatz 脉冲耦合；Kuramoto：正弦相位耦合。两者都用固定种子初始化，可复现。 */
class Population {
  constructor(kind, seed) {
    this.kind = kind; this.rng = new SL.RNG(seed + (kind === 'swarm' ? 17 : 73));
    const n = kind === 'swarm' ? 36 : 16;
    this.agents = Array.from({length: n}, (_, i) => {
      const a = this.rng.next() * TAU, r = Math.sqrt(this.rng.next()) * .95;
      return {x: Math.cos(a) * r, y: Math.sin(a) * r, phase: this.rng.next(), theta: this.rng.next() * TAU, fz: this.rng.next(), flash: 0, omega: (i / Math.max(1, n - 1) - .5)};
    });
    this.order = 0; this.mean = 0; this.lastMean = 0; this.lastTick = -9; this.flashLevel = 0;
  }
  nudge(x, y, strength = .3) {
    for (const f of this.agents) {
      const d = Math.hypot(f.x - x, f.y - y);
      if (d < 1.1) { const k = strength * (1 - d / 1.1); f.phase = clamp(f.phase + k, 0, .999); f.theta += k * 2.2; }
    }
  }
  step(dt, rateHz, coupling, spread, time) {
    const out = [], A = this.agents, N = A.length;
    if (this.kind === 'swarm') {
      const queue = [], done = new Set(), radius = .9; let fired = 0;
      for (let k = 0; k < N; k++) { const f = A[k]; f.phase += dt * rateHz * (1 + (f.fz - .5) * 2 * spread); f.flash *= Math.exp(-dt * 4.2); if (f.phase >= 1) queue.push(k); }
      while (queue.length) {
        const k = queue.pop(); if (done.has(k)) continue; done.add(k);
        const f = A[k]; f.phase = 0; f.flash = 1; fired++;
        for (let j = 0; j < N; j++) {
          if (done.has(j)) continue;
          const g = A[j], d = Math.hypot(f.x - g.x, f.y - g.y);
          if (d < radius) { g.phase += coupling * (1 - d / radius) * (.35 + g.phase); if (g.phase >= 1) queue.push(j); }
        }
      }
      let sx = 0, sy = 0;
      for (const f of A) { sx += Math.cos(f.phase * TAU); sy += Math.sin(f.phase * TAU); }
      this.order = Math.hypot(sx, sy) / N;
      this.flashLevel = A.reduce((s, f) => s + f.flash, 0) / N;
      if (fired >= Math.max(2, N * .14)) out.push({a: clamp(.35 + fired / N * 1.6, .35, 1), kind: 'main', count: fired});
      else if (fired && time - this.lastTick > .11) { this.lastTick = time; out.push({a: .22, kind: 'tick', count: fired}); }
    } else {
      const K = coupling; let sx = 0, sy = 0;
      for (const o of A) { sx += Math.cos(o.theta); sy += Math.sin(o.theta); }
      this.order = Math.hypot(sx, sy) / N; this.mean = Math.atan2(sy, sx);
      for (const o of A) {
        const before = o.theta;
        o.theta += (TAU * rateHz * (1 + o.omega * spread * 1.6) + K * this.order * Math.sin(this.mean - o.theta)) * dt;
        o.flash *= Math.exp(-dt * 5);
        if (Math.floor(o.theta / TAU) !== Math.floor(before / TAU)) { o.flash = 1; if (this.order < .55 && time - this.lastTick > .14) { this.lastTick = time; out.push({a: .18, kind: 'tick'}); } }
      }
      const wrapped = ((this.mean % TAU) + TAU) % TAU, prev = ((this.lastMean % TAU) + TAU) % TAU;
      if (wrapped < prev && prev - wrapped > Math.PI) out.push({a: clamp(.3 + this.order * .75, .3, 1), kind: 'main'});
      this.lastMean = this.mean;
      this.flashLevel = A.reduce((s, o) => s + o.flash, 0) / N;
    }
    return out;
  }
}

/* 节拍时钟：以「周期数」为连续计数，改速不跳相位；静态节拍源预先给出 onsets，动态节拍源逐帧产生 */
class RhythmClock {
  constructor(config) { this.config = config; this.reset(); }
  reset() { this.cycles = 0; this.time = 0; this.key = ''; this.population = null; this.pending = []; this.build(); }
  get source() { return SOURCES[this.config.rhythm] || SOURCES.heart; }
  build() {
    const c = this.config, id = SOURCES[c.rhythm] ? c.rhythm : 'heart', rate = clamp(c.bpm, SOURCES[id].min, SOURCES[id].max), v = c.rhythmVariant || {};
    const key = `${id}|${rate}|${v.breath}|${v.pulse}`;
    if (key === this.key && this.cycle) return this.cycle;
    this.key = key;
    if (id === 'breath') this.cycle = breathCycle(BREATHS[clamp(v.breath | 0, 0, BREATHS.length - 1)], rate);
    else if (id === 'pulse') this.cycle = pulseCycle(PULSES[clamp(v.pulse | 0, 0, PULSES.length - 1)], rate);
    else if (id === 'swarm' || id === 'kuramoto') {
      const D = 60 / rate;
      this.cycle = {C: D, D, beats: 1, onsets: [], wave: () => this.population ? (id === 'swarm' ? clamp(this.population.flashLevel * 3.2) : clamp(this.population.order * Math.exp(-Math.pow(Math.atan2(Math.sin(this.population.mean), Math.cos(this.population.mean)) / .42, 2)) + this.population.flashLevel * .4)) : 0};
      if (!this.population || this.population.kind !== id) this.population = new Population(id, c.seed);
    } else this.cycle = simpleRhythm(id, rate);
    if (!SOURCES[id].dynamic) this.population = null;
    let peak = 0; for (let i = 0; i < 160; i++) peak = Math.max(peak, this.cycle.wave(i / 160 * this.cycle.C));
    this.cycle.peak = peak || 1;
    return this.cycle;
  }
  sampleRelative(u) { const cy = this.cycle; return clamp(cy.wave((((u % 1) + 1) % 1) * cy.C) / cy.peak, 0, 1.3); }
  update(dt) {
    const cy = this.build(), src = this.source;
    this.time += dt; this.cycles += dt / cy.C;
    if (src.dynamic && this.population) {
      const [min, max, def] = src.coupling, k = Number.isFinite(this.config.rhythmCoupling) ? this.config.rhythmCoupling : .5;
      const coupling = min + (max - min) * k * (def / (max - min)) * 2;
      const events = this.population.step(dt, 60 / cy.D / 60, coupling, clamp(this.config.rhythmSpread ?? .3, 0, 1) * .6, this.time);
      for (const e of events) this.pending.push(e);
    }
  }
  /* 节拍位置：beats 以 D 为单位，供鼓机、记忆召回与 tap 使用 */
  get beats() { return this.cycles * this.cycle.beats; }
  get beatPeriod() { return this.cycle.D; }
  signals() {
    const cy = this.cycle, src = this.source, u = ((this.cycles % 1) + 1) % 1, pulse = this.sampleRelative(u);
    const beats = this.beats, k = Math.floor(beats), x = beats - k;
    let breath, breathPhase;
    if (this.config.rhythm === 'breath') { breath = clamp(pulse); breathPhase = u; }
    else { const b = beats / src.breathBeats; breathPhase = b - Math.floor(b); const q = .4; breath = breathPhase < q ? Math.sin(breathPhase / q * Math.PI / 2) : Math.cos((breathPhase - q) / (1 - q) * Math.PI / 2); }
    const tidePhase = (beats / src.breathBeats / src.tideBreaths) % 1;
    return {pulse, breath, tide: .5 - .5 * Math.cos(tidePhase * TAU), beat: k, beatPhase: x, cyclePhase: u, breathPhase, tidePhase, order: this.population?.order ?? null};
  }
  /* 未来 lookahead 秒内的静态起音点（换算为引擎时间） */
  onsetsAhead(engineTime, horizonSec) {
    const cy = this.cycle, from = this.scheduledUntil ?? this.cycles, to = this.cycles + horizonSec / cy.C, out = [];
    if (to <= from) return out;
    for (let n = Math.floor(from); n <= Math.floor(to); n++) for (let i = 0; i < cy.onsets.length; i++) {
      const o = cy.onsets[i], pos = n + o.u;
      if (pos > from && pos <= to) out.push({at: engineTime + (pos - this.cycles) * cy.C, a: o.a, kind: o.kind, pan: o.pan ?? null, index: n * cy.onsets.length + i});
    }
    this.scheduledUntil = to;
    return out;
  }
  resync() { this.scheduledUntil = this.cycles; this.pending = []; }
  drainDynamic() { const out = this.pending; this.pending = []; return out; }
  tap() { this.cycles = Math.round(this.cycles); this.resync(); }
}

Object.assign(SL, {RHYTHM_SOURCES: SOURCES, PULSES, BREATHS, rhythmShape, pulseCycle, breathCycle, simpleRhythm, RhythmClock, Population});
})();
