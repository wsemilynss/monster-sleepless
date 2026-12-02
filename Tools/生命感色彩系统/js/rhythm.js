/* 生境光谱场 · 节拍源：一个主时钟，三级嵌套的生命时间 —— 脉（瞬时回应）⊂ 息（体量呼吸）⊂ 潮（色彩漂移） */
(() => {
'use strict';
const LS = window.LS = window.LS || {};
const ad = (x, c, a, d) => { if (x < c) return 0; const y = x - c; return y < a ? (y / a) * (y / a) * (3 - 2 * y / a) : Math.exp(-(y - a) / d); };
const SOURCES = {
  heart: {name: '心跳', en: 'HEART', bpm: 66, min: 40, max: 130, unit: 'BPM', perBreath: 4, perTide: 8,
    note: '双峰脉搏（收缩 · 舒张）。每 4 拍一次呼吸，8 次呼吸一次潮。', pulse: (x) => Math.max(ad(x, 0, .04, .11), .55 * ad(x, .3, .04, .15))},
  breath: {name: '呼吸', en: 'BREATH', bpm: 14, min: 6, max: 24, unit: '次/分', perBreath: 1, perTide: 6,
    note: '吸气 40% · 呼气 60%。脉落在吸气起点，光体随之张开。', pulse: (x) => .8 * ad(x, 0, .22, .3)},
  tide: {name: '潮汐', en: 'TIDE', bpm: 7, min: 3, max: 12, unit: '浪/分', perBreath: 1, perTide: 4,
    note: '每一道浪是一次脉，涌与退构成息，四道浪推动一次色彩迁移。', pulse: (x) => ad(x, 0, .12, .42)},
  gait: {name: '步态', en: 'GAIT', bpm: 104, min: 60, max: 140, unit: '步/分', perBreath: 4, perTide: 4,
    note: '左右交替的强弱步，适合导向与通行空间。', pulse: (x, k) => ad(x, 0, .03, .11) * (k % 2 ? .68 : 1)},
  music: {name: '音乐', en: 'MUSIC', bpm: 96, min: 60, max: 170, unit: 'BPM', perBreath: 4, perTide: 4,
    note: '小节重拍 + 反拍，按 B 或「打拍」实时校准速度。', pulse: (x, k) => ad(x, 0, .015, .13) * (k % 4 === 0 ? 1 : .78) + .22 * ad(x, .5, .012, .06)},
  turrell: {name: '特瑞尔', en: 'TURRELL', bpm: 2.4, min: 1, max: 6, unit: '周期/分', perBreath: 1, perTide: 4,
    note: '感知阈下的慢变化：颜色在你意识到之前已经改变（Turrell 的光以分钟计）。', pulse: (x) => .28 * ad(x, 0, .3, .5)}
};
const SPEEDS = [{id: 'threshold', name: '阈下', value: .4}, {id: 'life', name: '生命', value: 1}, {id: 'respond', name: '回应', value: 1.8}];

class Rhythm {
  constructor() {
    this.source = 'heart'; this.bpm = SOURCES.heart.bpm; this.speed = 1; this.playing = true;
    this.phase = 0; this.time = 0; this.taps = []; this.onBeat = null;
    this.history = []; this.signals = this.compute();
  }
  setSource(id) { if (!SOURCES[id]) return; this.source = id; this.bpm = SOURCES[id].bpm; }
  setBpm(v) { const s = SOURCES[this.source]; this.bpm = Math.max(s.min, Math.min(s.max, v)); }
  beatSec() { return 60 / this.bpm; }
  compute() {
    const s = SOURCES[this.source], k = Math.floor(this.phase), x = this.phase - k;
    const b = this.phase / s.perBreath, bx = b - Math.floor(b), q = .4;
    const breath = bx < q ? Math.sin(bx / q * Math.PI / 2) : Math.cos((bx - q) / (1 - q) * Math.PI / 2);
    const t = b / s.perTide, tx = t - Math.floor(t);
    return {pulse: Math.min(1.2, s.pulse(x, k)), breath, tide: .5 - .5 * Math.cos(tx * Math.PI * 2), pulseAge: x * this.beatSec(),
      beat: k, beatPhase: x, breathPhase: bx, tidePhase: tx, breathSec: this.beatSec() * s.perBreath, tideSec: this.beatSec() * s.perBreath * s.perTide};
  }
  update(dt) {
    if (this.playing) {
      const sdt = dt * this.speed, prev = Math.floor(this.phase);
      this.time += sdt; this.phase += sdt * this.bpm / 60;
      const now = Math.floor(this.phase);
      if (now > prev) this.onBeat?.(now);
    }
    this.signals = this.compute();
    this.history.push([this.signals.pulse, this.signals.breath, this.signals.tide]);
    if (this.history.length > 240) this.history.shift();
    return this.signals;
  }
  nextBeatTime() { return this.time + (1 - (this.phase - Math.floor(this.phase))) * this.beatSec(); }
  tap() {
    const now = performance.now();
    this.taps = this.taps.filter(t => now - t < 2500); this.taps.push(now);
    if (this.taps.length >= 2) {
      const gaps = this.taps.slice(1).map((t, i) => t - this.taps[i]);
      this.setBpm(60000 / (gaps.reduce((a, b) => a + b, 0) / gaps.length));
    }
    this.phase = Math.ceil(this.phase - .5);
    this.onBeat?.(Math.floor(this.phase));
  }
}
LS.rhythm = {SOURCES, SPEEDS, Rhythm};
})();
