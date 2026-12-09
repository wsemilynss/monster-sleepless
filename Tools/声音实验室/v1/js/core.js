(() => {
'use strict';
const SL = window.SL = window.SL || {};
const TAU = Math.PI * 2;
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const mod = (v, n) => ((v % n) + n) % n;
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a || 1)); return t * t * (3 - 2 * t); };
const clone = value => JSON.parse(JSON.stringify(value));
const midiHz = (midi, cents = 0) => 440 * 2 ** ((midi - 69) / 12 + cents / 1200);
const formatTime = seconds => `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
const escapeHtml = value => String(value).replace(/[&<>'"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'}[c]));

function hash32(...values) {
  let h = 2166136261 >>> 0;
  for (const value of values) {
    const text = String(value);
    for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  }
  h += h << 13; h ^= h >>> 7; h += h << 3; h ^= h >>> 17; h += h << 5;
  return h >>> 0;
}
class RNG {
  constructor(seed = 1) { this.state = hash32(seed) || 1; }
  next() {
    let a = this.state = this.state + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  }
  range(a, b) { return lerp(a, b, this.next()); }
  gaussian() {
    const u = Math.max(1e-9, this.next()), v = this.next();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * v);
  }
}
const randomEvent = (seed, index, channel = 'event') => hash32(seed, index, channel) / 4294967296;
const stable = value => Array.isArray(value) ? value.map(stable) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(k => [k, stable(value[k])])) : value;
const configHash = config => hash32(JSON.stringify(stable(config))).toString(16).padStart(8, '0');

function parseHex(hex) {
  const m = /^#?([\da-f]{6})$/i.exec(hex);
  return m ? [0, 2, 4].map(o => parseInt(m[1].slice(o, o + 2), 16) / 255) : [0, 0, 0];
}
const toHex = rgb => '#' + rgb.map(v => Math.round(clamp(v) * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
const linear = v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
const delinear = v => v <= .0031308 ? 12.92 * v : 1.055 * Math.max(0, v) ** (1 / 2.4) - .055;
function rgbToOklch(rgb) {
  const [r, g, b] = rgb.map(linear);
  const l = Math.cbrt(.4122214708 * r + .5363325363 * g + .0514459929 * b);
  const m = Math.cbrt(.2119034982 * r + .6806995451 * g + .1073969566 * b);
  const s = Math.cbrt(.0883024619 * r + .2817188376 * g + .6299787005 * b);
  const L = .2104542553 * l + .793617785 * m - .0040720468 * s;
  const a = 1.9779984951 * l - 2.428592205 * m + .4505937099 * s;
  const bb = .0259040371 * l + .7827717662 * m - .808675766 * s;
  return {L, C: Math.hypot(a, bb), h: mod(Math.atan2(bb, a) * 180 / Math.PI, 360)};
}
function oklchToHex({L, C, h}) {
  const a = C * Math.cos(h * Math.PI / 180), b = C * Math.sin(h * Math.PI / 180);
  const convert = C0 => {
    const aa = C0 * Math.cos(h * Math.PI / 180), bb = C0 * Math.sin(h * Math.PI / 180);
    const l = (L + .3963377774 * aa + .2158037573 * bb) ** 3;
    const m = (L - .1055613458 * aa - .0638541728 * bb) ** 3;
    const s = (L - .0894841775 * aa - 1.291485548 * bb) ** 3;
    return [4.0767416621 * l - 3.3077115913 * m + .2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - .3413193965 * s, -.0041960863 * l - .7034186147 * m + 1.707614701 * s];
  };
  let chroma = Math.max(0, C), rgb = convert(chroma);
  if (rgb.some(v => v < 0 || v > 1)) {
    let lo = 0, hi = chroma;
    for (let i = 0; i < 18; i++) { const mid = (lo + hi) / 2; if (convert(mid).some(v => v < 0 || v > 1)) hi = mid; else lo = mid; }
    chroma = lo; rgb = convert(chroma);
  }
  return toHex(rgb.map(v => delinear(clamp(v))));
}
const mixColor = (a, b, t) => ({L: lerp(a.L, b.L, t), C: lerp(a.C, b.C, t), h: a.h + mod(b.h - a.h + 180, 360) - 180});
const rgba = (hex, alpha = 1) => { const c = parseHex(hex).map(v => Math.round(v * 255)); return `rgba(${c[0]},${c[1]},${c[2]},${alpha})`; };

const SCENES = {
  breath: {name: '呼吸主体', label: '自主呼吸', en: 'BREATH', hue: 174, chord: 'sus2', material: 'frost', rhythm: 'heart', bpm: 66, root: 48, note: '轻触让它回应，按住积累张力，释放后观察它如何回到自己的节律。', description: '同一个呼吸状态，化作体量的张合，也化作声音包络的起伏。'},
  growth: {name: '生长主体', label: '结构生长', en: 'GROWTH', hue: 264, chord: 'add9', material: 'glaze', rhythm: 'breath', bpm: 16, root: 50, note: '按住画面播种，停留让结构继续分化；声部与枝杈来自同一个生长变量。', description: '生长不是单纯变响或变大，而是枝杈、谐波、声部与关系层次一起展开。'},
  memory: {name: '记忆主体', label: '痕迹延续', en: 'MEMORY', hue: 35, chord: 'minor9', material: 'ink', rhythm: 'music', bpm: 72, root: 45, note: '反复轻触并绘制轨迹。过去的动机会在之后重现，每次召回都保留来源。', description: '触达留下路径与动机，旧事件以原样或变形返回，让此刻拥有可以追溯的过去。'}
};
const RHYTHMS = {
  heart: {name: '心跳', bpm: 66, min: 40, max: 130, unit: 'BPM', breath: 4, tide: 8, pulse(x) { const ad = (x, c, a, d) => x < c ? 0 : x - c < a ? smooth(0, 1, (x - c) / a) : Math.exp(-(x - c - a) / d); return Math.max(ad(x, 0, .04, .11), .55 * ad(x, .3, .04, .15)); }},
  breath: {name: '呼吸', bpm: 14, min: 6, max: 28, unit: '次/分', breath: 1, tide: 6, pulse(x) { return Math.sin(Math.PI * clamp(x / .42)) ** 2 * (x < .42 ? 1 : Math.exp(-(x - .42) * 4)); }},
  gait: {name: '步态', bpm: 104, min: 60, max: 140, unit: '步/分', breath: 4, tide: 4, pulse(x, k) { return Math.exp(-x * 10) * (k % 2 ? .66 : 1); }},
  tide: {name: '潮汐', bpm: 7, min: 3, max: 14, unit: '浪/分', breath: 1, tide: 4, pulse(x) { return Math.sin(Math.PI * x) ** 2 * Math.exp(-x * 1.8); }},
  music: {name: '音乐', bpm: 96, min: 60, max: 170, unit: 'BPM', breath: 4, tide: 4, pulse(x, k) { return Math.exp(-x * 13) * (k % 4 === 0 ? 1 : .72) + .2 * Math.exp(-Math.abs(x - .5) * 35); }}
};
const CHORDS = {
  open: {name: '开放五度', notes: [0, 7, 12]},
  sus2: {name: 'Sus2', notes: [0, 2, 7, 14]},
  add9: {name: 'Add9', notes: [0, 4, 7, 14]},
  maj7: {name: 'Maj7', notes: [0, 4, 7, 11]},
  minor9: {name: 'Minor9', notes: [0, 3, 7, 10, 14]},
  sus4: {name: 'Sus4', notes: [0, 5, 7, 12]},
  minor7: {name: 'Minor7', notes: [0, 3, 7, 10]},
  dominant9: {name: 'Dominant9', notes: [0, 4, 7, 10, 14]},
  six9: {name: '6/9', notes: [0, 4, 7, 9, 14]},
  minor11: {name: 'Minor11', notes: [0, 3, 7, 10, 14, 17]},
  lydian: {name: 'Lydian 色彩', notes: [0, 2, 6, 7, 11]},
  pentatonic: {name: '五声音集', notes: [0, 2, 4, 7, 9]},
  quartal: {name: '四度叠置', notes: [0, 5, 10, 15]},
  cluster: {name: '约束音簇', notes: [0, 1, 3, 6]},
  pitchset: {name: '非功能音集', notes: [0, 2, 6, 9]}
};
const MATERIALS = {
  glass: {name: '清光玻璃', en: 'CLEAR GLASS', family: '光学透明', note: '薄壁透射、清晰高光与少量色散；声音保留透明谐波、较快起音和长尾释放。', brightness: .2, noise: -.09, attack: .025, release: 1.3, wave: 'sine', roughness: .1, harmonics: .85, space: 1.2, transmission: .74, dispersion: .12, lens: .08, elasticity: .08, absorption: 0, desaturate: .1, partialSkew: 1.004, air: 1.15, body: .9, noiseCenter: 2800, visual: {rim: 1, sheen: .94, strata: 0, flow: .12, speckle: .05, wobble: .65, haze: .28, fiber: .7, dots: 0, band: .5, dent: .35}},
  frost: {name: '磨砂玻璃', en: 'FROSTED GLASS', note: '半透明散射、柔边与细碎霜粒；低通滤波、柔和起音和近距离气息同步。', brightness: -.12, noise: .12, attack: .12, release: 1.05, wave: 'sine', roughness: .62, harmonics: .85, space: .85, transmission: .38, dispersion: .04, lens: .03, elasticity: .12, absorption: .04, desaturate: .22, partialSkew: .998, air: .74, body: 1.05, noiseCenter: 1050, visual: {rim: .38, sheen: .3, strata: 0, flow: .12, speckle: .34, wobble: .85, haze: 1, fiber: .12, dots: .28, band: .78, dent: .8}},
  prism: {name: '色散棱镜', en: 'PRISM', note: '边缘分解为彩色光谱；左右声部产生微小频率差，谐波更清晰但不增加尖锐瞬态。', brightness: .22, noise: -.04, attack: .035, release: 1.45, wave: 'sine', roughness: .2, harmonics: 1.2, space: 1.25, transmission: .58, dispersion: 1, lens: .12, elasticity: .15, absorption: 0, desaturate: .12, partialSkew: 1.018, air: 1.12, body: .94, noiseCenter: 4200, visual: {rim: 1, sheen: 1, strata: .06, flow: .22, speckle: .08, wobble: .8, haze: .45, fiber: .75, dots: 0, band: .55, dent: .4}},
  fisheye: {name: '鱼眼透镜', en: 'FISHEYE LENS', note: '中心隆起、边缘压缩和明显的透镜色散；音高随捏压弯曲，释放带弹性回返。', brightness: .1, noise: -.01, attack: .035, release: 1.05, wave: 'triangle', roughness: .22, harmonics: 1, space: 1.05, transmission: .5, dispersion: .26, lens: 1, elasticity: .7, absorption: 0, desaturate: .16, partialSkew: 1.006, air: 1, body: 1.05, noiseCenter: 1900, visual: {rim: .96, sheen: .88, strata: 0, flow: .18, speckle: .06, wobble: 1.15, haze: .4, fiber: .4, dots: 0, band: .62, dent: .75}},
  water: {name: '水波薄膜', en: 'WATER FILM', note: '连续折射、缓慢水纹与柔软边缘；滤波和声像随流动产生小幅连续变化。', brightness: .06, noise: .08, attack: .05, release: .95, wave: 'sine', roughness: .36, harmonics: 1.05, space: 1.2, transmission: .52, dispersion: .18, lens: .22, elasticity: .35, absorption: .03, desaturate: .16, partialSkew: 1.003, air: .96, body: 1.02, noiseCenter: 1600, visual: {rim: .7, sheen: .72, strata: .12, flow: 1, speckle: .14, wobble: 1.4, haze: .6, fiber: .45, dots: .06, band: .85, dent: .7}},
  glaze: {name: '青瓷釉光', en: 'CELADON GLAZE', note: '釉层透光、柔和高光与温润深度；三角波基底、少量暖色谐波和圆润共振。', brightness: -.02, noise: .02, attack: .065, release: 1.35, wave: 'triangle', roughness: .3, harmonics: 1.1, space: 1, transmission: .28, dispersion: .14, lens: .04, elasticity: .3, absorption: .06, desaturate: .2, partialSkew: 1.002, air: .9, body: 1.08, noiseCenter: 2200, visual: {rim: .68, sheen: 1, strata: .2, flow: .16, speckle: .08, wobble: .75, haze: .45, fiber: .3, dots: .05, band: .65, dent: .55}},
  ink: {name: '晕染墨层', en: 'INK DIFFUSION', note: '墨色渗化、浓淡与旧痕；低明度呼吸噪声、较长释放和变形动机记忆。', brightness: -.2, noise: .18, attack: .16, release: 1.8, wave: 'triangle', roughness: .55, harmonics: 1.15, space: 1.15, transmission: .08, dispersion: .03, lens: .02, elasticity: .06, absorption: .72, desaturate: .32, partialSkew: 1.008, air: .68, body: 1.12, noiseCenter: 720, visual: {rim: .3, sheen: .22, strata: .55, flow: .55, speckle: .25, wobble: 1.1, haze: .72, fiber: .1, dots: .18, band: .35, dent: .65}},
  mineral: {name: '颗粒矿物', en: 'MINERAL', note: '孔隙、矿物颗粒和沉积层；低频体感、少量非谐波分音与粗糙材料纹理对应。', brightness: -.06, noise: .12, attack: .055, release: 1.5, wave: 'triangle', roughness: .7, harmonics: 1.25, space: .9, transmission: .04, dispersion: .08, lens: .02, elasticity: .08, absorption: .35, desaturate: .28, partialSkew: 1.035, air: .78, body: 1.08, noiseCenter: 1150, visual: {rim: .5, sheen: .42, strata: 1, flow: .2, speckle: .42, wobble: .85, haze: .48, fiber: .15, dots: .58, band: .4, dent: .6}},
  silk: {name: '柔光丝缎', en: 'SILK FIBER', note: '方向性纤维和柔光高光；细密高频纹理、温和声像移动与较长空气感尾音。', brightness: .1, noise: .02, attack: .07, release: 1.35, wave: 'sine', roughness: .28, harmonics: 1.05, space: 1.25, transmission: .18, dispersion: .2, lens: .06, elasticity: .18, absorption: .04, desaturate: .22, partialSkew: 1.004, air: 1.05, body: .9, noiseCenter: 3600, visual: {rim: .7, sheen: .78, strata: .08, flow: .65, speckle: .08, wobble: .65, haze: .48, fiber: 1, dots: .04, band: .7, dent: .45}},
  jelly: {name: '糖果胶质', en: 'Q JELLY', note: '半透明果胶、柔软回弹和圆润高光；弹性音高包络、饱满低中频与少量甜亮谐波。', brightness: .05, noise: .02, attack: .035, release: .95, wave: 'sine', roughness: .22, harmonics: 1.05, space: 1.05, transmission: .52, dispersion: .16, lens: .16, elasticity: 1, absorption: 0, desaturate: .12, partialSkew: 1, air: 1, body: 1.15, noiseCenter: 1400, visual: {rim: .8, sheen: .85, strata: 0, flow: .28, speckle: .05, wobble: 1.25, haze: .45, fiber: .2, dots: 0, band: .75, dent: 1}}
};
const CONDITIONS = {
  shared: {name: '共享状态', code: 'AV-shared'},
  onset: {name: '机械同步', code: 'AV-onset'},
  lag: {name: '延迟对位', code: 'AV-lag'},
  independent: {name: '独立生成', code: 'AV-independent'},
  visual: {name: '无声视觉', code: 'V-motion'},
  audio: {name: '纯声音', code: 'A-only'}
};
const DEFAULT_CONFIG = {
  schemaVersion: '1.3.0', engineVersion: '1.3.0', scene: 'breath', condition: 'shared', source: 'synth',
  musicMode: 'tonal', chord: 'sus2', material: 'frost', rootMidi: 48, brightness: .46, noise: .18, reverb: .3, distance: .24,
  volume: .42, rhythm: 'heart', bpm: 66, response: 'next', soaMs: 0, noiseModel: 'ou', noiseLevel: .22,
  memoryMode: 'transform', traceDecay: 24, hue: 174, lightness: .68, chroma: .12, linkStrength: 1, intensity: 'natural', seed: 20261208,
  mappings: {centroid: 'normal', activity: 'normal', space: 'normal', material: 'normal', chromatic: 'normal', deformation: 'normal', memory: 'normal'},
  synth: {osc1: 'sine', osc2: 'triangle', detune: 7, oscMix: .42, harmonics: 4, harmonicDecay: .62, fmRatio: 2, fmIndex: .25, filterType: 'lowpass', cutoff: 1800, resonance: .8, filterEnv: .25, attack: .08, decay: .32, sustain: .62, release: 1.1, drive: .08, limiter: -14, sub: .65, pulse: .65, breath: .65, harmonic: .75, texture: .55, memory: .6, width: .55, voicing: 'close', fullChord: false},
  drums: {enabled: false, swing: .08, density: .9, kickTune: 52, kickDecay: .42, snareTune: 190, snareDecay: .16, hatTune: 7200, hatDecay: .05, percTune: 330, percDecay: .16, level: .55, steps: {kick: [1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0], snare: [0,0,0,0,1,0,0,0,0,0,0,0,1,0,0,0], hat: [1,0,1,0,1,0,1,0,1,0,1,0,1,0,1,0], perc: [0,0,0,1,0,0,1,0,0,0,0,1,0,1,0,0]}},
  space: {enabled: true, selected: 'body', spread: .55, direct: .72, reverb: .28, early: .12, roomSize: .38, rotation: 0, linkBody: true, sources: {body: {azimuth: 0, elevation: 0, distance: .65}, harmonic: {azimuth: -25, elevation: 8, distance: .85}, texture: {azimuth: 55, elevation: 18, distance: 1.1}, memory: {azimuth: 145, elevation: -8, distance: 1.3}, drums: {azimuth: 0, elevation: -12, distance: .55}}}
};
const MAPPING_OPTIONS = {normal: '一致', reverse: '反向', fixed: '固定', off: '关闭', decoupled: '解耦'};
function sanitizeConfig(input = {}) {
  const aliases = {transparent: 'glass', diffused: 'frost', accumulative: 'mineral', fluid: 'water'};
  if (aliases[input.material]) input = {...input, material: aliases[input.material]};
  const c = clone(DEFAULT_CONFIG), out = {...c};
  const pick = (key, values) => { if (values.includes(input[key])) out[key] = input[key]; };
  ['scene', 'condition', 'source', 'musicMode', 'material', 'rhythm', 'response', 'noiseModel', 'memoryMode', 'intensity'].forEach(key => {
    const allowed = {scene: Object.keys(SCENES), condition: Object.keys(CONDITIONS), source: ['synth', 'mic', 'file'], musicMode: ['tonal', 'atonal'], material: Object.keys(MATERIALS), rhythm: Object.keys(RHYTHMS), response: ['next', 'immediate'], noiseModel: ['fixed', 'white', 'ou'], memoryMode: ['transform', 'repeat', 'none', 'random'], intensity: ['quiet', 'natural', 'vivid', 'static']}[key];
    pick(key, allowed);
  });
  if (CHORDS[input.chord]) out.chord = input.chord;
  const ranges = {rootMidi: [36, 72], brightness: [0, 1], noise: [0, 1], reverb: [0, .85], distance: [0, 1], volume: [0, .8], bpm: [3, 170], soaMs: [-600, 600], noiseLevel: [0, 1], traceDecay: [4, 60], hue: [0, 360], lightness: [.35, .9], chroma: [0, .3], linkStrength: [0, 1], seed: [1, 2147483646]};
  for (const [key, [min, max]] of Object.entries(ranges)) if (Number.isFinite(Number(input[key]))) out[key] = clamp(Number(input[key]), min, max);
  out.rootMidi = Math.round(out.rootMidi); out.seed = Math.round(out.seed);
  out.mappings = {...c.mappings};
  for (const key of Object.keys(c.mappings)) if (Object.keys(MAPPING_OPTIONS).includes(input.mappings?.[key])) out.mappings[key] = input.mappings[key];
  out.synth = {...c.synth};
  const synthRanges = {detune: [-50, 50], oscMix: [0, 1], harmonics: [1, 8], harmonicDecay: [.15, .95], fmRatio: [.25, 8], fmIndex: [0, 4], cutoff: [120, 12000], resonance: [.1, 16], filterEnv: [0, 1], attack: [.005, 2], decay: [.02, 2], sustain: [0, 1], release: [.05, 6], drive: [0, 1], limiter: [-36, 0], sub: [0, 1], pulse: [0, 1], breath: [0, 1], harmonic: [0, 1], texture: [0, 1], memory: [0, 1], width: [0, 1]};
  for (const [key, [min, max]] of Object.entries(synthRanges)) if (Number.isFinite(Number(input.synth?.[key]))) out.synth[key] = clamp(Number(input.synth[key]), min, max);
  out.synth.harmonics = Math.round(out.synth.harmonics);
  if (['sine', 'triangle', 'square', 'sawtooth'].includes(input.synth?.osc1)) out.synth.osc1 = input.synth.osc1;
  if (['sine', 'triangle', 'square', 'sawtooth'].includes(input.synth?.osc2)) out.synth.osc2 = input.synth.osc2;
  if (['lowpass', 'highpass', 'bandpass', 'notch'].includes(input.synth?.filterType)) out.synth.filterType = input.synth.filterType;
  if (['close', 'open', 'invert', 'drop2'].includes(input.synth?.voicing)) out.synth.voicing = input.synth.voicing;
  if (typeof input.synth?.fullChord === 'boolean') out.synth.fullChord = input.synth.fullChord;
  out.drums = {...c.drums, steps: clone(c.drums.steps)};
  const drumRanges = {swing: [0, .65], density: [0, 1], kickTune: [35, 110], kickDecay: [.08, 1.4], snareTune: [90, 420], snareDecay: [.04, .8], hatTune: [2800, 12000], hatDecay: [.015, .5], percTune: [90, 1200], percDecay: [.04, 1], level: [0, 1]};
  for (const [key, [min, max]] of Object.entries(drumRanges)) if (Number.isFinite(Number(input.drums?.[key]))) out.drums[key] = clamp(Number(input.drums[key]), min, max);
  if (typeof input.drums?.enabled === 'boolean') out.drums.enabled = input.drums.enabled;
  for (const track of Object.keys(out.drums.steps)) if (Array.isArray(input.drums?.steps?.[track])) out.drums.steps[track] = Array.from({length: 16}, (_, i) => input.drums.steps[track][i] ? 1 : 0);
  out.space = {...c.space, sources: clone(c.space.sources)};
  const spaceRanges = {spread: [0, 1], direct: [0, 1], reverb: [0, 1], early: [0, .6], roomSize: [.1, 1], rotation: [-180, 180]};
  for (const [key, [min, max]] of Object.entries(spaceRanges)) if (Number.isFinite(Number(input.space?.[key]))) out.space[key] = clamp(Number(input.space[key]), min, max);
  if (typeof input.space?.enabled === 'boolean') out.space.enabled = input.space.enabled;
  if (typeof input.space?.linkBody === 'boolean') out.space.linkBody = input.space.linkBody;
  if (Object.keys(out.space.sources).includes(input.space?.selected)) out.space.selected = input.space.selected;
  for (const [id, source] of Object.entries(out.space.sources)) {
    const candidate = input.space?.sources?.[id];
    if (!candidate) continue;
    for (const [key, range] of Object.entries({azimuth: [-180, 180], elevation: [-60, 60], distance: [.15, 4]})) if (Number.isFinite(Number(candidate[key]))) source[key] = clamp(Number(candidate[key]), ...range);
  }
  return out;
}

class LivingEngine {
  constructor(config) { this.config = config; this.reset(); }
  reset() {
    this.time = 0; this.phase = 0; this.rng = new RNG(this.config.seed);
    this.state = {activity: .28, tension: .12, growth: .24, stability: .86, memory: .08, relation: .5, position: {x: 0, y: 0}, phase: 0, noise: 0, independentNoise: 0, compression: 0, compressionV: 0, impulse: 0, releaseImpulse: 0, breath: .5, pulse: 0, tide: .5};
    this.pointer = {x: 0, y: 0, hover: 0, down: false, started: 0, moved: false, velocity: 0};
    this.external = {activity: 0, centroid: .4, flatness: 0, rms: 0, pitch: 0, confidence: 0};
    this.memories = []; this.lastInteraction = 0; this.visualTime = 0;
  }
  setExternalFeatures(features) {
    if (!features) { this.external.activity *= .9; return; }
    const calibrate = (v, low, high) => clamp((v - low) / (high - low));
    const rms = calibrate(features.rms || 0, .005, .16), centroid = calibrate(features.centroid || 0, 250, 4800), flatness = calibrate(features.flatness || 0, .02, .65);
    const a = .16;
    this.external.activity += a * (rms - this.external.activity);
    this.external.centroid += a * (centroid - this.external.centroid);
    this.external.flatness += a * (flatness - this.external.flatness);
    this.external.rms = features.rms || 0; this.external.pitch = features.pitch || 0; this.external.confidence = features.confidence || 0;
  }
  touch(x = 0, y = 0, velocity = 0) {
    const s = this.state;
    s.impulse = 1; s.releaseImpulse = 0; s.compressionV -= 1.8 + clamp(velocity, 0, 2) * .3;
    s.activity = clamp(s.activity + .09); s.tension = clamp(s.tension + .12);
    this.lastInteraction = this.time;
    const motif = CHORDS[this.config.chord].notes[Math.floor(randomEvent(this.config.seed, this.memories.length, 'motif') * CHORDS[this.config.chord].notes.length)];
    const memory = {id: `m_${this.memories.length + 1}`, eventId: null, at: this.time, x: clamp(x, -1, 1), y: clamp(y, -1, 1), midi: this.config.rootMidi + 12 + motif, weight: 1, recalled: 0};
    this.memories.push(memory);
    if (this.memories.length > 48) this.memories.splice(0, this.memories.length - 48);
    return memory;
  }
  press(x, y) { this.pointer.down = true; this.pointer.started = this.time; this.pointer.moved = false; this.pointer.x = x; this.pointer.y = y; this.lastInteraction = this.time; }
  move(x, y, velocity = 0, down = this.pointer.down) {
    this.pointer.x = clamp(x, -1, 1); this.pointer.y = clamp(y, -1, 1); this.pointer.velocity = velocity;
    this.pointer.hover = 1; this.pointer.moved ||= down && velocity > .03;
    if (down) { this.state.position.x = clamp(this.state.position.x + x * .08, -1, 1); this.state.position.y = clamp(this.state.position.y + y * .06, -1, 1); }
  }
  release() { this.pointer.down = false; this.state.compressionV += .9; this.state.releaseImpulse = 1; this.lastInteraction = this.time; }
  leave() { this.pointer.hover = 0; this.pointer.down = false; }
  recall(beatIndex) {
    if (this.config.memoryMode === 'none' || !this.memories.length) return null;
    const r = randomEvent(this.config.seed, beatIndex, 'recall');
    const index = this.config.memoryMode === 'random' ? Math.floor(r * this.memories.length) : Math.floor((1 - r * .35) * (this.memories.length - 1));
    const memory = this.memories[clamp(index, 0, this.memories.length - 1)];
    const transform = this.config.memoryMode === 'repeat' ? 'original' : this.config.memoryMode === 'random' ? 'shuffled_history' : ['transpose_2', 'invert', 'thin', 'age'][Math.floor(randomEvent(this.config.seed, beatIndex, 'transform') * 4)];
    const shift = transform === 'transpose_2' ? 2 : transform === 'invert' ? -2 : 0;
    memory.recalled++;
    return {memory, transform, midi: memory.midi + shift, gain: transform === 'thin' ? .55 : 1, parentEventId: memory.eventId};
  }
  rhythmSignals() {
    const def = RHYTHMS[this.config.rhythm], k = Math.floor(this.phase), x = this.phase - k;
    const b = this.phase / def.breath, bx = b - Math.floor(b), q = .4;
    const breath = bx < q ? Math.sin(bx / q * Math.PI / 2) : Math.cos((bx - q) / (1 - q) * Math.PI / 2);
    const tidePhase = b / def.tide / 1 % 1;
    return {pulse: clamp(def.pulse(x, k), 0, 1.2), breath, tide: .5 - .5 * Math.cos(tidePhase * TAU), beat: k, beatPhase: x, breathPhase: bx, tidePhase};
  }
  update(dt) {
    const c = this.config, s = this.state, intensity = {quiet: .48, natural: 1, vivid: 1.5, static: 0}[c.intensity] ?? 1;
    this.time += dt; this.phase += dt * c.bpm / 60;
    const rho = Math.exp(-dt / 1.8), noiseStep = Math.sqrt(1 - rho * rho) * this.rng.gaussian();
    s.noise = clamp((s.noise * rho + noiseStep) * .82, -2.4, 2.4);
    const independentRho = Math.exp(-dt / 2.7);
    s.independentNoise = clamp((s.independentNoise * independentRho + Math.sqrt(1 - independentRho * independentRho) * this.rng.gaussian()) * .75, -2.4, 2.4);
    const r = this.rhythmSignals(); s.phase = this.phase; s.pulse = r.pulse * intensity; s.breath = .5 + (r.breath - .5) * intensity; s.tide = .5 + (r.tide - .5) * intensity;
    const idle = this.time - this.lastInteraction;
    const externalActivity = c.source === 'synth' ? 0 : this.external.activity * .55;
    const activityTarget = clamp(.25 + externalActivity + this.pointer.hover * .055 + (this.pointer.down ? .24 : 0) + (r.pulse * .06 + s.noise * c.noiseLevel * .045) * intensity, .04, .95);
    s.activity += (activityTarget - s.activity) * (1 - Math.exp(-dt * 1.25));
    const tensionTarget = this.pointer.down ? clamp(.62 + this.pointer.velocity * .08, .5, .95) : clamp(.1 + (c.source === 'synth' ? 0 : this.external.flatness * .28) + Math.abs(s.noise) * c.noiseLevel * .035 * intensity, .05, .6);
    s.tension += (tensionTarget - s.tension) * (1 - Math.exp(-dt * (this.pointer.down ? 2.3 : .65)));
    const spring = 10.5, damping = 4.8;
    s.compressionV += (-spring * s.compression - damping * s.compressionV) * dt;
    s.compression = clamp(s.compression + s.compressionV * dt, -.32, .32);
    s.impulse *= Math.exp(-dt * 2.7);
    s.releaseImpulse *= Math.exp(-dt * 2.2);
    if (c.scene === 'growth') {
      const growthTarget = this.pointer.down ? .96 : clamp(.28 + Math.min(.24, this.memories.length * .018) + r.tide * .08, .2, .64);
      s.growth += (growthTarget - s.growth) * (1 - Math.exp(-dt * (this.pointer.down ? .38 : .09)));
    } else s.growth += (.3 - s.growth) * (1 - Math.exp(-dt * .12));
    const memoryWeight = c.memoryMode === 'none' ? 0 : this.memories.reduce((sum, m) => sum + Math.exp(-(this.time - m.at) / c.traceDecay) * m.weight, 0);
    s.memory += (clamp(memoryWeight / 5) - s.memory) * (1 - Math.exp(-dt * 1.1));
    s.stability = clamp(1 - Math.abs(s.noise) * c.noiseLevel * .16 - s.tension * .24 + (idle > 8 ? .08 : 0));
    if (!this.pointer.down && idle > 3) {
      const returnRate = 1 - Math.exp(-dt * .12);
      s.position.x += (s.noise * .055 * intensity - s.position.x) * returnRate;
      s.position.y += (Math.cos(this.time * .11) * .025 * intensity - s.position.y) * returnRate;
    }
    this.pointer.hover *= Math.exp(-dt * .5);
    this.pointer.velocity *= Math.exp(-dt * 3);
    return s;
  }
  map(name, shared, independent) {
    let mode = this.config.mappings[name] || 'normal';
    if (this.config.condition === 'independent') mode = 'decoupled';
    if (mode === 'off' || mode === 'fixed') return .5;
    if (mode === 'reverse') return 1 - shared;
    if (mode === 'decoupled') return independent;
    return shared;
  }
  renderers() {
    const c = this.config, s = this.state, p = c.synth, material = MATERIALS[c.material];
    const independent = clamp(.5 + s.independentNoise * .23 + Math.sin(this.time * .37 + c.seed % 17) * .13);
    const activity = c.condition === 'onset' ? .5 : this.map('activity', s.activity, independent);
    const controlTension = c.condition === 'independent' ? independent * .65 : c.condition === 'onset' ? 0 : s.tension;
    const controlGrowth = c.condition === 'independent' ? independent : s.growth;
    const centroid = clamp(c.brightness * .45 + c.lightness * .55 + material.brightness + controlTension * .17 + (c.source === 'synth' || c.condition === 'onset' ? 0 : this.external.centroid * .22));
    const mappedCentroid = this.map('centroid', centroid, independent);
    const mappedChroma = this.map('chromatic', c.chroma, independent);
    const roughness = this.map('material', material.roughness, independent);
    const deformation = this.map('deformation', clamp(Math.abs(s.compression) * 1.8 + s.tension * .32 + this.pointer.velocity * .025), independent);
    const memoryMapped = this.map('memory', s.memory, independent);
    const pan = clamp(this.map('space', (s.position.x + 1) / 2, independent)) * 2 - 1;
    const blend = (base, linked) => lerp(base, linked, c.linkStrength);
    const cutoffHz = blend(p.cutoff * (.55 + c.brightness * .9), p.cutoff * (.55 + centroid * .9) * (.86 + s.breath * .28) * (1 + deformation * .15));
    const noise = blend(clamp(c.noise + material.noise + controlTension * .15), clamp(c.noise + roughness * .26 + controlTension * .16 + deformation * .18));
    const fmIndex = blend(p.fmIndex, p.fmIndex * (.55 + roughness * .75 + mappedChroma * 1.6 + deformation * 1.2));
    const harmonics = Math.round(blend(p.harmonics, clamp(Math.round(p.harmonics * material.harmonics * (.85 + mappedChroma * 1.5)), 1, 8)));
    const attack = blend(p.attack, p.attack * (material.attack / .12) * (1 - deformation * .22));
    const release = blend(p.release, p.release * (material.release / 1.05) * (1 + memoryMapped * .25 + s.releaseImpulse * .3));
    const resonance = blend(p.resonance, p.resonance * (1.15 - roughness * .4));
    const reverb = blend(clamp(c.reverb + c.distance * .38), clamp((c.reverb + c.distance * .38) * material.space * (1 + memoryMapped * .3 + s.releaseImpulse * .25), 0, 1));
    const pitchBendCents = blend(0, ['off', 'fixed'].includes(c.mappings.deformation) ? 0 : (-s.compression * 32 + this.pointer.velocity * 3 + s.releaseImpulse * 8) * (1 + material.lens * .7));
    const motionRate = blend(1, .65 + activity * .85);
    const chord = CHORDS[c.chord];
    const voices = p.fullChord ? chord.notes.length : c.scene === 'growth' ? clamp(1 + Math.floor(controlGrowth * chord.notes.length), 1, chord.notes.length) : Math.min(chord.notes.length, c.scene === 'breath' ? Math.min(3, chord.notes.length) : chord.notes.length);
    const intervals = chord.notes.slice(0, voices).map(n => c.rootMidi + n);
    if (p.voicing === 'open') for (let i = 1; i < intervals.length; i += 2) intervals[i] += 12;
    if (p.voicing === 'invert' && intervals.length > 1) intervals[0] += 12;
    if (p.voicing === 'drop2' && intervals.length > 2) intervals[intervals.length - 2] -= 12;
    const sound = {
      rootHz: midiHz(c.rootMidi), chord: intervals.map(n => midiHz(n)), intervals, voiceCount: voices,
      centroidNorm: centroid, cutoffHz: clamp(cutoffHz, 100, 12000), pan, distance: c.distance,
      reverb, noise, fmIndex, harmonics, attack, release, resonance, pitchBendCents, motionRate, roughness, deformation, memory: memoryMapped,
      dispersion: material.dispersion, elasticity: material.elasticity, partialSkew: material.partialSkew, air: material.air, body: material.body, noiseCenter: material.noiseCenter, wave: material.wave, transmission: material.transmission, desaturate: material.desaturate, lens: material.lens,
      pulseDensity: .12 + activity * .88, activity, gain: c.condition === 'onset' ? .42 : 1,
      layers: {
        Sub: clamp(.3 + (1 - s.tension) * .24), Pulse: clamp(activity * (c.condition === 'onset' ? 1 : .62)),
        Breath: clamp(.18 + s.breath * .52 + s.activity * .15), Harmonic: clamp(voices / chord.notes.length * .7),
        Texture: clamp(noise + s.tension * .25), Memory: clamp(memoryMapped * .9)
      }
    };
    const visual = {
      L: clamp(c.lightness + (mappedCentroid - centroid) * .28 * c.linkStrength + (s.breath - .5) * .035, .35, .9),
      C: clamp(c.chroma + (mappedChroma - c.chroma) * .35 * c.linkStrength + s.activity * .025 + (c.scene === 'growth' ? .025 : 0), .01, .3), h: c.hue,
      radius: clamp(1 + (s.breath - .5) * .14 + s.activity * .045 + s.compression * .32, .7, 1.25),
      grain: clamp(noise * .75 + deformation * .15), diffusion: clamp(c.distance * .55 + memoryMapped * .2),
      tension: s.tension, growth: s.growth, memory: memoryMapped, position: {...s.position}, pulse: s.pulse,
      compression: c.condition === 'independent' ? (independent - .5) * .5 : s.compression,
      motionRate: sound.motionRate, roughness, noise, deformation, pitchBendCents,
      transmission: material.transmission, dispersion: material.dispersion, lens: material.lens, elasticity: material.elasticity, absorption: material.absorption, desaturate: material.desaturate,
      independent: c.condition === 'independent', visible: c.condition !== 'audio'
    };
    const crossmodal = {material: c.material, roughness, lightness: c.lightness, chroma: mappedChroma, deformation, memory: memoryMapped, linkStrength: c.linkStrength};
    return {sound, visual, crossmodal, independent, rhythm: this.rhythmSignals()};
  }
}

function anonymousId(prefix) {
  const values = new Uint32Array(2);
  if (window.crypto?.getRandomValues) window.crypto.getRandomValues(values); else {values[0] = Date.now(); values[1] = Math.random() * 1e9;}
  return `${prefix}_${[...values].map(v => v.toString(36)).join('')}`;
}
class EventStore {
  constructor(config) {
    this.config = config; this.sessionId = anonymousId('s_local'); this.events = []; this.trials = []; this.responses = []; this.trial = null; this.counter = 0;
    try {
      const saved = JSON.parse(localStorage.getItem('living-sound-records-v1') || 'null');
      if (saved && Array.isArray(saved.trials)) this.trials = saved.trials.slice(-10);
      if (saved && Array.isArray(saved.responses)) this.responses = saved.responses.slice(-40);
    } catch {}
  }
  persist() {
    try { localStorage.setItem('living-sound-records-v1', JSON.stringify({trials: this.trials.slice(-10), responses: this.responses.slice(-40)})); } catch {}
  }
  log(track, type, at, details = {}) {
    const event = {eventId: `e_${String(++this.counter).padStart(6, '0')}`, sessionId: this.sessionId, trialId: this.trial?.id || null, track, type, origin: details.origin || (track === 'input' ? 'user' : 'internal'), engineTime: +at.toFixed(6), performanceTimeMs: +performance.now().toFixed(3), conditionId: CONDITIONS[this.config.condition].code, seed: this.config.seed, parentEventId: details.parentEventId || null, plannedAudioTime: details.plannedAudioTime ?? null, scheduledAudioTime: details.scheduledAudioTime ?? null, audible: details.audible ?? null, payload: details.payload || {}};
    this.events.push(event); if (this.events.length > 1200) this.events.splice(0, this.events.length - 1200);
    if (this.trial) this.trial.events.push(event);
    return event;
  }
  startTrial(id, device) {
    const clean = String(id || 'TRIAL').trim().replace(/[^\w\-\u4e00-\u9fff]/g, '_').slice(0, 40) || 'TRIAL';
    this.trial = {id: clean, startedAt: new Date().toISOString(), startPerformanceMs: performance.now(), device, config: clone(this.config), configHash: configHash(this.config), events: [], states: [], responses: []};
    return this.trial;
  }
  sampleState(engine) {
    if (!this.trial || engine.time - (this.lastSample || 0) < .1) return;
    this.lastSample = engine.time;
    const render = engine.renderers();
    this.trial.states.push({time: +engine.time.toFixed(3), ...clone(engine.state), memories: undefined, rendered: {cutoffHz: render.sound.cutoffHz, noise: render.sound.noise, fmIndex: render.sound.fmIndex, harmonics: render.sound.harmonics, pitchBendCents: render.sound.pitchBendCents, attack: render.sound.attack, release: render.sound.release, reverb: render.sound.reverb, L: render.visual.L, C: render.visual.C, grain: render.visual.grain, motionRate: render.visual.motionRate}});
    if (this.trial.states.length > 18000) this.trial.states.shift();
  }
  stopTrial() {
    if (!this.trial) return null;
    const finished = this.trial;
    finished.endedAt = new Date().toISOString(); finished.durationSec = +((performance.now() - finished.startPerformanceMs) / 1000).toFixed(3);
    this.trials.push(finished); this.trials = this.trials.slice(-10); this.trial = null; this.persist();
    return finished;
  }
  saveResponse(ratings, note) {
    const response = {responseId: anonymousId('r'), trialId: this.trial?.id || null, createdAt: new Date().toISOString(), conditionId: CONDITIONS[this.config.condition].code, scene: this.config.scene, seed: this.config.seed, configHash: configHash(this.config), config: clone(this.config), ratings: {...ratings}, note: String(note || '').slice(0, 600)};
    this.responses.push(response); this.responses = this.responses.slice(-40);
    if (this.trial) this.trial.responses.push(response);
    this.persist(); return response;
  }
  clear() { this.events = []; this.trials = []; this.responses = []; this.trial = null; this.persist(); }
  package() {
    return {schemaVersion: this.config.schemaVersion, engineVersion: this.config.engineVersion, exportedAt: new Date().toISOString(), session: {sessionId: this.sessionId, rawAudioIncluded: false, identityIncluded: false}, current: {config: clone(this.config), configHash: configHash(this.config)}, recentEvents: this.events, trials: this.trials, activeTrial: this.trial, responses: this.responses, analysis: {fftSize: 2048, smoothingTimeConstant: .78, featureCalibration: {rms: [.005, .16], spectralCentroidHz: [250, 4800], spectralFlatness: [.02, .65]}, limitations: '浏览器内部事件与声学描述符，不代表耳旁声压级、真实端到端延迟或已验证的心理测量。'}};
  }
}

Object.assign(SL, {TAU, clamp, lerp, mod, smooth, clone, midiHz, formatTime, escapeHtml, hash32, RNG, randomEvent, configHash, parseHex, toHex, rgbToOklch, oklchToHex, mixColor, rgba,
  SCENES, RHYTHMS, CHORDS, MATERIALS, CONDITIONS, DEFAULT_CONFIG, MAPPING_OPTIONS, sanitizeConfig, LivingEngine, EventStore});
})();
