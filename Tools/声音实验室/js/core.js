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
  const m = /^#?([\da-f]{6})$/i.exec(String(hex || '').trim());
  return m ? [0, 2, 4].map(o => parseInt(m[1].slice(o, o + 2), 16) / 255) : [0, 0, 0];
}
const isHex = hex => /^#?([\da-f]{6}|[\da-f]{3})$/i.test(String(hex || '').trim());
const normHex = hex => { let s = String(hex).trim().replace('#', ''); if (s.length === 3) s = s.split('').map(c => c + c).join(''); return `#${s.toUpperCase()}`; };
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
const hexToOklch = hex => rgbToOklch(parseHex(normHex(hex)));
function oklchToHex({L, C, h}) {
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

/* 三个场景：默认色系偏向年轻、温润、偏粉紫 / 薄荷 / 蜜桃的低饱和光感 */
const SCENES = {
  breath: {name: '呼吸主体', label: '自主呼吸', en: 'BREATH', hue: 318, lightness: .74, chroma: .11, chord: 'sus2', material: 'jelly', rhythm: 'breath', bpm: 16, root: 60, morph: .78, shape: 'squircle', note: '轻触让它回应，按住积累张力，释放后它会弹回自己的节律。', description: '同一个呼吸状态，化作体量的张合，也化作声音包络的起伏。'},
  growth: {name: '生长主体', label: '结构生长', en: 'GROWTH', hue: 168, lightness: .76, chroma: .1, chord: 'add9', material: 'water', rhythm: 'kuramoto', bpm: 39, root: 62, morph: .9, shape: 'circle', note: '按住画面播种，停留让结构继续分化；声部、细胞与芽体来自同一个生长变量。', description: '生长不是单纯变响或变大，而是细胞、芽体、谐波与声部一起展开。'},
  memory: {name: '记忆主体', label: '痕迹延续', en: 'MEMORY', hue: 42, lightness: .78, chroma: .1, chord: 'minor9', material: 'ink', rhythm: 'music', bpm: 84, root: 57, morph: .7, shape: 'pill', note: '反复轻触留下印痕。过去的动机会在之后重现，每次召回都从印痕处回流。', description: '触达留下凹痕与色迹，旧事件以原样或变形返回，让此刻拥有可以追溯的过去。'}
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
  glass: {name: '清光玻璃', en: 'CLEAR GLASS', family: '光学透明', note: '高透射、清晰折射与锐利高光 → 纯净正弦、玻璃非谐波分音（1 : 2.32 : 4.25）、快速起音与长尾。'},
  frost: {name: '磨砂玻璃', en: 'FROSTED GLASS', family: '光学透明', note: '半透明散射、柔边与霜粒 → 低通闷化的玻璃声、柔和起音与细碎气息噪声。'},
  prism: {name: '色散棱镜', en: 'PRISM', family: '光学透明', note: '边缘分解为彩虹光谱 → 钟形分音（1 : 2.76 : 5.4）、左右微失谐的声像色散。'},
  fisheye: {name: '鱼眼透镜', en: 'FISHEYE LENS', family: '光学透明', note: '中心隆起放大背景 → 音高随捏压弯曲的「啵」声，释放有弹性回返。'},
  water: {name: '水波薄膜', en: 'WATER FILM', family: '光学透明', note: '连续折射与涟漪 → 气泡式上扬音高（Minnaert 共振）、流动声像与湿润混响。'},
  glaze: {name: '青瓷釉光', en: 'CELADON GLAZE', family: '触感与沉积', note: '厚釉层透光、冰裂纹与双层高光 → 瓷器般略非谐的叩击（1 : 2 : 3.01 : 4.53）与圆润共振。'},
  ink: {name: '晕染墨层', en: 'INK DIFFUSION', family: '触感与沉积', note: '墨云渗化、吸光与旧痕 → 毛毡般柔软的低明度音色、长释放与变形回声。'},
  mineral: {name: '颗粒矿物', en: 'MINERAL', family: '触感与沉积', note: '不透明、粗糙颗粒与沉积层 → 短促石质叩击、颗粒噪声与低频体感。'},
  silk: {name: '柔光丝缎', en: 'SILK FIBER', family: '触感与沉积', note: '各向异性纤维高光 → 柔和拨弦、气声与缓慢声像游移。'},
  jelly: {name: '糖果胶质', en: 'Q JELLY', family: '触感与沉积', note: '半透明果胶、内部气泡与次表面辉光 → Q弹下滑音高（啵）、与视觉同频的果冻颤音与饱满低中频。'}
};
const SHAPES = {
  square: {name: '方形', en: 'SQUARE', half: [1, 1], corner: .14},
  squircle: {name: '圆角方', en: 'SQUIRCLE', half: [1, 1], corner: .42},
  circle: {name: '圆形', en: 'CIRCLE', half: [1, 1], corner: 1},
  ellipse: {name: '椭圆', en: 'ELLIPSE', half: [1.22, .84], corner: 1},
  rect: {name: '长方', en: 'RECT', half: [1.3, .78], corner: .16},
  pill: {name: '胶囊', en: 'PILL', half: [1.34, .72], corner: 1}
};
const CONDITIONS = {
  shared: {name: '共享状态', code: 'AV-shared'},
  onset: {name: '机械同步', code: 'AV-onset'},
  lag: {name: '延迟对位', code: 'AV-lag'},
  independent: {name: '独立生成', code: 'AV-independent'},
  visual: {name: '无声视觉', code: 'V-motion'},
  audio: {name: '纯声音', code: 'A-only'}
};
const DESIGN_KEYS = ['pitch', 'bounce', 'body', 'warmth', 'air', 'sparkle', 'grain', 'attack', 'space', 'harmony', 'width', 'motion', 'ambience'];
const DEFAULT_CONFIG = {
  schemaVersion: '2.0.0', engineVersion: '2.0.0', scene: 'breath', condition: 'shared', source: 'synth',
  musicMode: 'tonal', chord: 'sus2', material: 'jelly', rootMidi: 60, brightness: .5, noise: .12, reverb: .26, distance: .2,
  volume: .42, rhythm: 'breath', bpm: 16, rhythmVariant: {breath: 0, pulse: 4}, rhythmCoupling: .5, rhythmSpread: .5, response: 'next', soaMs: 0, noiseModel: 'ou', noiseLevel: .22,
  memoryMode: 'transform', traceDecay: 24, hue: 318, lightness: .74, chroma: .11, transparency: 0, linkStrength: 1, intensity: 'natural', seed: 20261208,
  matTune: {roughness: 0, ior: 0, dispersion: 0, absorb: 0},
  form: {shape: 'squircle', morph: .78, size: 1, rotX: 0, rotY: 0, rotZ: 0, depth: 0},
  light: {azimuth: -38, elevation: 52, intensity: 1, warmth: .15},
  anchor: {x: 0, y: 0},
  voice: 'auto', autoScore: true,
  design: Object.fromEntries(DESIGN_KEYS.map(k => [k, 0])),
  palette: null,
  mappings: {centroid: 'normal', activity: 'normal', space: 'normal', material: 'normal', chromatic: 'normal', deformation: 'normal', memory: 'normal'},
  synth: {osc1: 'sine', osc2: 'triangle', detune: 6, oscMix: .38, harmonics: 4, harmonicDecay: .55, fmRatio: 2, fmIndex: .12, filterType: 'lowpass', cutoff: 2400, resonance: .7, filterEnv: .22, attack: .02, decay: .28, sustain: .5, release: .9, drive: .06, limiter: -14, sub: .7, pulse: .75, breath: .5, harmonic: .6, texture: .45, memory: .6, width: .55, voicing: 'close', fullChord: false, lfoRate: .35, lfoDepth: .12, lfoTarget: 'filter', lfoShape: 'sine', lfoSync: 'free', chorus: .22, drift: .18, glide: .12, keyTrack: .35, filterSlope: '12'},
  drums: {enabled: false, swing: .08, density: .9, kickTune: 58, kickDecay: .34, snareTune: 210, snareDecay: .14, hatTune: 7600, hatDecay: .04, percTune: 420, percDecay: .14, level: .45, steps: {kick: [1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0], snare: [0,0,0,0,1,0,0,0,0,0,0,0,1,0,0,0], hat: [1,0,1,0,1,0,1,0,1,0,1,0,1,0,1,0], perc: [0,0,0,1,0,0,1,0,0,0,0,1,0,1,0,0]}},
  space: {enabled: true, selected: 'body', spread: .55, direct: .72, reverb: .28, early: .12, roomSize: .38, rotation: 0, linkBody: true, sources: {body: {azimuth: 0, elevation: 0, distance: .65}, harmonic: {azimuth: -25, elevation: 8, distance: .85}, texture: {azimuth: 55, elevation: 18, distance: 1.1}, memory: {azimuth: 145, elevation: -8, distance: 1.3}, drums: {azimuth: 0, elevation: -12, distance: .55}}}
};
const MAPPING_OPTIONS = {normal: '一致', reverse: '反向', fixed: '固定', off: '关闭', decoupled: '解耦'};

function sanitizePalette(p) {
  if (!p || !Array.isArray(p.stops)) return null;
  const stops = p.stops.filter(s => s && isHex(s.hex)).slice(0, 12).map((s, i, a) => ({hex: normHex(s.hex), u: clamp(Number.isFinite(Number(s.u)) ? Number(s.u) : i / Math.max(1, a.length - 1)), name: String(s.name || '').slice(0, 24)}));
  if (stops.length < 2) return null;
  stops.sort((a, b) => a.u - b.u);
  const roles = {};
  for (const k of ['identity', 'space', 'rhythm', 'material', 'trace', 'background', 'accent']) if (isHex(p.roles?.[k])) roles[k] = normHex(p.roles[k]);
  return {name: String(p.name || '导入色系').slice(0, 40), source: String(p.source || 'import').slice(0, 24), stops, roles, applyUi: p.applyUi !== false};
}
function sanitizeConfig(input = {}) {
  const aliases = {transparent: 'glass', diffused: 'frost', accumulative: 'mineral', fluid: 'water'};
  if (aliases[input.material]) input = {...input, material: aliases[input.material]};
  const rhythmAliases = {firefly: 'fire'};
  if (rhythmAliases[input.rhythm]) input = {...input, rhythm: rhythmAliases[input.rhythm]};
  const c = clone(DEFAULT_CONFIG), out = {...c};
  const rhythmIds = Object.keys(SL.RHYTHM_SOURCES || {heart: 1, breath: 1, pulse: 1, gait: 1, tide: 1, fire: 1, swarm: 1, kuramoto: 1, oscillator: 1, music: 1});
  const pick = (key, values) => { if (values.includes(input[key])) out[key] = input[key]; };
  const allowed = {scene: Object.keys(SCENES), condition: Object.keys(CONDITIONS), source: ['synth', 'mic', 'file'], musicMode: ['tonal', 'atonal', 'eastern'], material: Object.keys(MATERIALS), rhythm: rhythmIds, response: ['next', 'immediate'], noiseModel: ['fixed', 'white', 'ou'], memoryMode: ['transform', 'repeat', 'none', 'random'], intensity: ['quiet', 'natural', 'vivid', 'static'], voice: ['auto', ...Object.keys(SL.VOICE_PRESETS || {pop: 1, glass: 1, tink: 1, bottle: 1, purr: 1, bubble: 1, marimba: 1, jelly: 1, halo: 1})]};
  for (const [key, values] of Object.entries(allowed)) pick(key, values);
  if (CHORDS[input.chord]) out.chord = input.chord;
  const ranges = {rootMidi: [36, 76], brightness: [0, 1], noise: [0, 1], reverb: [0, .85], distance: [0, 1], volume: [0, .8], bpm: [2, 180], soaMs: [-600, 600], noiseLevel: [0, 1], traceDecay: [4, 60], hue: [0, 360], lightness: [.35, .95], chroma: [0, .3], transparency: [0, 1], linkStrength: [0, 1], seed: [1, 2147483646], rhythmCoupling: [0, 1], rhythmSpread: [0, 1]};
  for (const [key, [min, max]] of Object.entries(ranges)) if (Number.isFinite(Number(input[key]))) out[key] = clamp(Number(input[key]), min, max);
  out.rootMidi = Math.round(out.rootMidi); out.seed = Math.round(out.seed);
  out.rhythmVariant = {...c.rhythmVariant};
  for (const key of ['breath', 'pulse']) if (Number.isFinite(Number(input.rhythmVariant?.[key]))) out.rhythmVariant[key] = clamp(Math.round(Number(input.rhythmVariant[key])), 0, key === 'breath' ? 8 : 27);
  out.form = {...c.form};
  if (SHAPES[input.form?.shape]) out.form.shape = input.form.shape;
  for (const [key, [min, max]] of Object.entries({morph: [0, 1], size: [.55, 1.45], rotX: [-80, 80], rotY: [-180, 180], rotZ: [-180, 180], depth: [-.6, 1]})) if (Number.isFinite(Number(input.form?.[key]))) out.form[key] = clamp(Number(input.form[key]), min, max);
  out.light = {...c.light};
  for (const [key, [min, max]] of Object.entries({azimuth: [-180, 180], elevation: [-10, 90], intensity: [0, 1.6], warmth: [-1, 1]})) if (Number.isFinite(Number(input.light?.[key]))) out.light[key] = clamp(Number(input.light[key]), min, max);
  out.anchor = {x: clamp(Number(input.anchor?.x) || 0, -1, 1), y: clamp(Number(input.anchor?.y) || 0, -1, 1)};
  out.matTune = {...c.matTune};
  for (const key of Object.keys(c.matTune)) if (Number.isFinite(Number(input.matTune?.[key]))) out.matTune[key] = clamp(Number(input.matTune[key]), -1, 1);
  out.design = {...c.design};
  for (const key of DESIGN_KEYS) if (Number.isFinite(Number(input.design?.[key]))) out.design[key] = clamp(Number(input.design[key]), -1, 1);
  out.palette = sanitizePalette(input.palette);
  if (typeof input.autoScore === 'boolean') out.autoScore = input.autoScore;
  out.mappings = {...c.mappings};
  for (const key of Object.keys(c.mappings)) if (Object.keys(MAPPING_OPTIONS).includes(input.mappings?.[key])) out.mappings[key] = input.mappings[key];
  out.synth = {...c.synth};
  const synthRanges = {detune: [-50, 50], oscMix: [0, 1], harmonics: [1, 8], harmonicDecay: [.15, .95], fmRatio: [.25, 8], fmIndex: [0, 4], cutoff: [120, 12000], resonance: [.1, 16], filterEnv: [0, 1], attack: [.002, 2], decay: [.02, 2], sustain: [0, 1], release: [.05, 6], drive: [0, 1], limiter: [-36, 0], sub: [0, 1], pulse: [0, 1], breath: [0, 1], harmonic: [0, 1],   texture: [0, 1], memory: [0, 1], width: [0, 1], lfoRate: [.02, 12], lfoDepth: [0, 1], chorus: [0, 1], drift: [0, 1], glide: [0, 1.5], keyTrack: [0, 1]};
  for (const [key, [min, max]] of Object.entries(synthRanges)) if (Number.isFinite(Number(input.synth?.[key]))) out.synth[key] = clamp(Number(input.synth[key]), min, max);
  out.synth.harmonics = Math.round(out.synth.harmonics);
    for (const [key, values] of Object.entries({lfoTarget: ['pitch', 'filter', 'amp', 'pan'], lfoShape: ['sine', 'triangle', 'square', 'sawtooth'], lfoSync: ['free', 'breath', 'spring'], filterSlope: ['12', '24']})) if (values.includes(input.synth?.[key])) out.synth[key] = input.synth[key];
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

/* ============================================================
   共享生命状态 X(t)：一个引擎、两种感官。
   果冻弹簧 jelly 是唯一的弹性振子——视觉的颤动与声音的颤音读取同一个值，
   因此「Q弹」在画面和声音里同频、同衰减。
   ============================================================ */
class LivingEngine {
  constructor(config) { this.config = config; this.version = 0; this.reset(); }
  reset() {
    this.time = 0; this.rng = new RNG(this.config.seed);
    this.clock = this.clock || new SL.RhythmClock(this.config); this.clock.reset();
    this.state = {activity: .28, tension: .12, growth: .24, stability: .86, memory: .08, relation: .5, position: {x: this.config.anchor.x, y: this.config.anchor.y}, phase: 0, noise: 0, independentNoise: 0, compression: 0, compressionV: 0, impulse: 0, releaseImpulse: 0, breath: .5, pulse: 0, tide: .5, jelly: 0, jellyV: 0, stretch: 0, pressure: 0, depth: this.config.form.depth, rot: {x: this.config.form.rotX, y: this.config.form.rotY, z: this.config.form.rotZ}};
    this.pointer = {x: 0, y: 0, hover: 0, down: false, started: 0, moved: false, velocity: 0, mode: 'squeeze'};
    this.motion = {vx: 0, vy: 0, vz: 0, spin: 0, speed: 0};
    this.external = {activity: 0, centroid: .4, flatness: 0, rms: 0, pitch: 0, confidence: 0};
    this.imported = null;
    this.spring = {k: 180, c: 5.4};
    this.memories = []; this.lastInteraction = 0; this._cache = null;
  }
  get phase() { return this.clock.beats; }
  invalidate() { this.version++; this._cache = null; }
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
  /* 果冻弹簧激励：压入为负、释放为正 */
  kick(amount) { this.state.jellyV += amount; }
  touch(x = 0, y = 0, velocity = 0) {
    const s = this.state;
    s.impulse = 1; s.releaseImpulse = 0; s.compressionV -= 1.8 + clamp(velocity, 0, 2) * .3;
    s.activity = clamp(s.activity + .09); s.tension = clamp(s.tension + .12);
    this.kick(-2.4 - clamp(velocity, 0, 3) * .4);
    this.lastInteraction = this.time;
    if (this.clock.population) this.clock.population.nudge(x, y, .35);
    const notes = CHORDS[this.config.chord].notes;
    const motif = notes[Math.floor(randomEvent(this.config.seed, this.memories.length, 'motif') * notes.length)];
    const memory = {id: `m_${this.memories.length + 1}`, eventId: null, at: this.time, x: clamp(x, -1, 1), y: clamp(y, -1, 1), midi: this.config.rootMidi + motif, weight: 1, recalled: 0, lastRecall: -9};
    this.memories.push(memory);
    if (this.memories.length > 48) this.memories.splice(0, this.memories.length - 48);
    return memory;
  }
  press(x, y) { Object.assign(this.pointer, {down: true, started: this.time, moved: false, x, y, startX: x, startY: y}); this.lastInteraction = this.time; }
  move(x, y, velocity = 0, down = this.pointer.down) {
    const p = this.pointer;
    p.x = clamp(x, -1.6, 1.6); p.y = clamp(y, -1.6, 1.6); p.velocity = velocity;
    p.hover = 1; p.moved ||= down && velocity > .03;
    if (down && p.mode === 'squeeze') this.state.stretch = clamp(Math.hypot(p.x - (p.startX ?? 0), p.y - (p.startY ?? 0)) / 1.2);
  }
  /* 在空间中移动主体（移动工具 / 方向键）：同时改变锚点，主体静息后回到这里 */
  moveTo(x, y) {
    const s = this.state, nx = clamp(x, -1, 1), ny = clamp(y, -1, 1);
    s.position.x = nx; s.position.y = ny; this.config.anchor.x = nx; this.config.anchor.y = ny; this.lastInteraction = this.time;
  }
  release() {
    const s = this.state, held = this.time - this.pointer.started;
    this.pointer.down = false; s.compressionV += .9; s.releaseImpulse = 1; this.lastInteraction = this.time;
    this.kick(2.2 + Math.min(2.6, held * 1.4) + s.stretch * 3.2);
    s.stretch = 0;
  }
  leave() { this.pointer.hover = 0; this.pointer.down = false; this.state.stretch = 0; }
  recall(beatIndex) {
    if (this.config.memoryMode === 'none' || !this.memories.length) return null;
    const r = randomEvent(this.config.seed, beatIndex, 'recall');
    const index = this.config.memoryMode === 'random' ? Math.floor(r * this.memories.length) : Math.floor((1 - r * .35) * (this.memories.length - 1));
    const memory = this.memories[clamp(index, 0, this.memories.length - 1)];
    const transform = this.config.memoryMode === 'repeat' ? 'original' : this.config.memoryMode === 'random' ? 'shuffled_history' : ['transpose_2', 'invert', 'thin', 'age'][Math.floor(randomEvent(this.config.seed, beatIndex, 'transform') * 4)];
    const shift = transform === 'transpose_2' ? 2 : transform === 'invert' ? -2 : 0;
    memory.recalled++; memory.lastRecall = this.time;
    return {memory, transform, midi: memory.midi + shift, gain: transform === 'thin' ? .55 : 1, parentEventId: memory.eventId};
  }
  rhythmSignals() { return this.clock.signals(); }
  update(dt) {
    const c = this.config, s = this.state, intensity = {quiet: .48, natural: 1, vivid: 1.5, static: 0}[c.intensity] ?? 1;
    this.time += dt; this.clock.update(dt); this._cache = null;
    const rho = Math.exp(-dt / 1.8), noiseStep = Math.sqrt(1 - rho * rho) * this.rng.gaussian();
    s.noise = clamp((s.noise * rho + noiseStep) * .82, -2.4, 2.4);
    const independentRho = Math.exp(-dt / 2.7);
    s.independentNoise = clamp((s.independentNoise * independentRho + Math.sqrt(1 - independentRho * independentRho) * this.rng.gaussian()) * .75, -2.4, 2.4);
    const r = this.clock.signals(); s.phase = this.clock.beats; s.pulse = r.pulse * intensity; s.breath = .5 + (r.breath - .5) * intensity; s.tide = .5 + (r.tide - .5) * intensity;
    const idle = this.time - this.lastInteraction;
    const imported = this.imported?.features;
    const externalActivity = (c.source === 'synth' ? 0 : this.external.activity * .55) + (imported ? imported.motion * .5 : 0);
    const activityTarget = clamp(.25 + externalActivity + this.pointer.hover * .055 + (this.pointer.down ? .24 : 0) + (r.pulse * .06 + s.noise * c.noiseLevel * .045) * intensity, .04, .95);
    s.activity += (activityTarget - s.activity) * (1 - Math.exp(-dt * 1.25));
    const tensionTarget = this.pointer.down ? clamp(.62 + this.pointer.velocity * .08 + s.stretch * .2, .5, .98) : clamp(.1 + (c.source === 'synth' ? 0 : this.external.flatness * .28) + Math.abs(s.noise) * c.noiseLevel * .035 * intensity, .05, .6);
    s.tension += (tensionTarget - s.tension) * (1 - Math.exp(-dt * (this.pointer.down ? 2.3 : .65)));
    s.pressure += ((this.pointer.down ? clamp((this.time - this.pointer.started) / 1.6) : 0) - s.pressure) * (1 - Math.exp(-dt * 6));
    const spring = 10.5, damping = 4.8;
    s.compressionV += (-spring * s.compression - damping * s.compressionV) * dt;
    s.compression = clamp(s.compression + s.compressionV * dt, -.32, .32);
    const {k, c: cj} = this.spring;
    s.jellyV += (-k * s.jelly - cj * s.jellyV) * dt;
    s.jelly = clamp(s.jelly + s.jellyV * dt, -1.2, 1.2);
    s.impulse *= Math.exp(-dt * 2.7);
    s.releaseImpulse *= Math.exp(-dt * 2.2);
    if (c.scene === 'growth') {
      const growthTarget = this.pointer.down ? .96 : clamp(.3 + Math.min(.3, this.memories.length * .02) + r.tide * .1, .22, .7);
      s.growth += (growthTarget - s.growth) * (1 - Math.exp(-dt * (this.pointer.down ? .38 : .09)));
    } else s.growth += (.3 - s.growth) * (1 - Math.exp(-dt * .12));
    const memoryWeight = c.memoryMode === 'none' ? 0 : this.memories.reduce((sum, m) => sum + Math.exp(-(this.time - m.at) / c.traceDecay) * m.weight, 0);
    s.memory += (clamp(memoryWeight / 5) - s.memory) * (1 - Math.exp(-dt * 1.1));
    s.stability = clamp(1 - Math.abs(s.noise) * c.noiseLevel * .16 - s.tension * .24 + (idle > 8 ? .08 : 0));
    const px = s.position.x, py = s.position.y, pd = s.depth, prot = s.rot.y + s.rot.z;
    if (!(this.pointer.down && this.pointer.mode === 'move') && idle > 1.2) {
      const returnRate = 1 - Math.exp(-dt * .35);
      s.position.x += (c.anchor.x + s.noise * .03 * intensity - s.position.x) * returnRate;
      s.position.y += (c.anchor.y + Math.cos(this.time * .11) * .015 * intensity - s.position.y) * returnRate;
    }
    const follow = 1 - Math.exp(-dt * 9);
    s.depth += (c.form.depth - s.depth) * follow;
    s.rot.x += (c.form.rotX - s.rot.x) * follow; s.rot.y += (c.form.rotY - s.rot.y) * follow; s.rot.z += (c.form.rotZ - s.rot.z) * follow;
    const m = this.motion, a = 1 - Math.exp(-dt * 12);
    m.vx += ((s.position.x - px) / dt - m.vx) * a; m.vy += ((s.position.y - py) / dt - m.vy) * a; m.vz += ((s.depth - pd) / dt - m.vz) * a;
    m.spin += ((s.rot.y + s.rot.z - prot) / dt - m.spin) * a;
    m.speed = Math.hypot(m.vx, m.vy, m.vz * .6);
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
  independentValue() { return clamp(.5 + this.state.independentNoise * .23 + Math.sin(this.time * .37 + this.config.seed % 17) * .13); }
  /* 每帧只计算一次：视觉描述 → 声音基因 → 声音 / 视觉渲染参数 */
  renderers() {
    const key = `${this.time}|${this.version}`;
    if (this._cache && this._cacheKey === key) return this._cache;
    const V = SL.Vision, vd = V.describe(this), dna = V.derive(this, vd), sound = V.compose(this, vd, dna), visual = V.visualOut(this, vd, dna, sound);
    const crossmodal = {material: this.config.material, roughness: vd.roughness, lightness: vd.L, chroma: vd.C, deformation: sound.deformation, memory: sound.memory, linkStrength: this.config.linkStrength};
    this._cache = {sound, visual, crossmodal, independent: this.independentValue(), rhythm: this.clock.signals(), vd, dna};
    this._cacheKey = key;
    return this._cache;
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
    const render = engine.renderers(), {memories, ...state} = {...engine.state, memories: null};
    this.trial.states.push({time: +engine.time.toFixed(3), ...clone(state), rendered: {cutoffHz: render.sound.cutoffHz, noise: render.sound.noise, fmIndex: render.sound.fmIndex, harmonics: render.sound.harmonics, pitchBendCents: render.sound.pitchBendCents, attack: render.sound.attack, release: render.sound.release, reverb: render.sound.reverb, L: render.visual.L, C: render.visual.C, grain: render.visual.grain, motionRate: render.visual.motionRate}, dna: clone(render.dna.final)});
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

Object.assign(SL, {TAU, clamp, lerp, mod, smooth, clone, midiHz, formatTime, escapeHtml, hash32, RNG, randomEvent, configHash, parseHex, isHex, normHex, toHex, rgbToOklch, hexToOklch, oklchToHex, mixColor, rgba,
  SCENES, CHORDS, MATERIALS, SHAPES, CONDITIONS, DESIGN_KEYS, DEFAULT_CONFIG, MAPPING_OPTIONS, sanitizeConfig, sanitizePalette, LivingEngine, EventStore});
})();
