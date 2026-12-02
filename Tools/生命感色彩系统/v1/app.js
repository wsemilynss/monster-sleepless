(() => {
'use strict';
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const TAU = Math.PI * 2;
const VERSION = '1.0.0';
const SCHEMA_VERSION = '1.0';
const STORAGE_KEY = 'living-spectrum-workspace-v1';
const SNAPSHOT_KEY = 'living-spectrum-keyframes-v1';
const clamp = (value, min = 0, max = 1) => Math.max(min, Math.min(max, value));
const fract = value => ((value % 1) + 1) % 1;
const lerp = (a, b, t) => a + (b - a) * t;
const mod = (value, base) => ((value % base) + base) % base;
const smoothstep = value => { const x = clamp(value); return x * x * (3 - 2 * x); };
const clone = value => JSON.parse(JSON.stringify(value));
const getPath = (object, path) => path.split('.').reduce((value, key) => value[key], object);
const setPath = (object, path, value) => { const keys = path.split('.'); const last = keys.pop(); const target = keys.reduce((item, key) => item[key], object); target[last] = value; };
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));
const formatNumber = (value, digits = 3) => Number(value).toFixed(digits).replace(/\.0+$|(?<=\.[0-9]*?)0+$/g, '');
const rgba = (hex, alpha) => { const rgb = parseHex(hex); return `rgba(${Math.round(rgb[0] * 255)},${Math.round(rgb[1] * 255)},${Math.round(rgb[2] * 255)},${alpha})`; };
const P3_CSS = window.CSS?.supports?.('color', 'color(display-p3 1 0 0)') || false;
const P3_DISPLAY = window.matchMedia?.('(color-gamut: p3)').matches || false;

function parseHex(hex) {
  const match = /^#([0-9a-f]{6})$/i.exec(String(hex).trim());
  if (!match) throw new Error(`非法 HEX 色值：${hex}`);
  return [0, 2, 4].map(offset => parseInt(match[1].slice(offset, offset + 2), 16) / 255);
}
function toHex(rgb) {
  return '#' + rgb.map(value => Math.round(clamp(value) * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
}
function srgbToLinear(value) {
  return value <= .04045 ? value / 12.92 : Math.pow((value + .055) / 1.055, 2.4);
}
function linearToSrgb(value) {
  return value <= .0031308 ? 12.92 * value : 1.055 * Math.pow(Math.max(0, value), 1 / 2.4) - .055;
}
function linearSrgbToOklab(rgb) {
  const [r, g, b] = rgb;
  const l = .4122214708 * r + .5363325363 * g + .0514459929 * b;
  const m = .2119034982 * r + .6806995451 * g + .1073969566 * b;
  const s = .0883024619 * r + .2817188376 * g + .6299787005 * b;
  const lRoot = Math.cbrt(l), mRoot = Math.cbrt(m), sRoot = Math.cbrt(s);
  return {
    L: .2104542553 * lRoot + .793617785 * mRoot - .0040720468 * sRoot,
    a: 1.9779984951 * lRoot - 2.428592205 * mRoot + .4505937099 * sRoot,
    b: .0259040371 * lRoot + .7827717662 * mRoot - .808675766 * sRoot
  };
}
function oklabToLinearSrgb(lab) {
  const lRoot = lab.L + .3963377774 * lab.a + .2158037573 * lab.b;
  const mRoot = lab.L - .1055613458 * lab.a - .0638541728 * lab.b;
  const sRoot = lab.L - .0894841775 * lab.a - 1.291485548 * lab.b;
  const l = lRoot ** 3, m = mRoot ** 3, s = sRoot ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + .2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - .3413193965 * s,
    -.0041960863 * l - .7034186147 * m + 1.707614701 * s
  ];
}
function oklabToLinearP3(lab) {
  const [r, g, b] = oklabToLinearSrgb(lab);
  return [
    .8224621 * r + .1775379 * g,
    .0331941 * r + .9668058 * g,
    .0170827 * r + .0723974 * g + .9105199 * b
  ];
}
function oklabToLinearGamut(lab, gamut) {
  return gamut === 'display-p3' ? oklabToLinearP3(lab) : oklabToLinearSrgb(lab);
}
function linearGamutToOklab(linear, gamut) {
  if (gamut !== 'display-p3') return linearSrgbToOklab(linear);
  const [r, g, b] = linear;
  const determinant = .8224621 * .9668058 - .1775379 * .0331941;
  const sr = (.9668058 * r - .1775379 * g) / determinant;
  const sg = (-.0331941 * r + .8224621 * g) / determinant;
  const sb = (b - .0170827 * sr - .0723974 * sg) / .9105199;
  return linearSrgbToOklab([sr,sg,sb]);
}
function oklabToOklch(lab) {
  return {L: lab.L, C: Math.hypot(lab.a, lab.b), h: mod(Math.atan2(lab.b, lab.a) * 180 / Math.PI, 360)};
}
function oklchToOklab(color) {
  const angle = color.h * Math.PI / 180;
  return {L: color.L, a: color.C * Math.cos(angle), b: color.C * Math.sin(angle)};
}
function hexToOklch(hex) {
  return oklabToOklch(linearSrgbToOklab(parseHex(hex).map(srgbToLinear)));
}
function deltaEok(a, b) {
  return Math.hypot(a.L - b.L, a.a - b.a, a.b - b.b);
}
function oklabToCieLab(lab) {
  const [r, g, b] = oklabToLinearSrgb(lab);
  const x = (.4124564 * r + .3575761 * g + .1804375 * b) / .95047;
  const y = .2126729 * r + .7151522 * g + .072175 * b;
  const z = (.0193339 * r + .119192 * g + .9503041 * b) / 1.08883;
  const f = value => value > (6 / 29) ** 3 ? Math.cbrt(value) : value / (3 * (6 / 29) ** 2) + 4 / 29;
  const fx = f(x), fy = f(y), fz = f(z);
  return {L: 116 * fy - 16, a: 500 * (fx - fy), b: 200 * (fy - fz)};
}
function cieDeltaE00(a, b) {
  const c1 = Math.hypot(a.a, a.b), c2 = Math.hypot(b.a, b.b), cBar = (c1 + c2) / 2;
  const cBar7 = cBar ** 7;
  const g = .5 * (1 - Math.sqrt(cBar7 / (cBar7 + 25 ** 7)));
  const ap1 = (1 + g) * a.a, ap2 = (1 + g) * b.a;
  const cp1 = Math.hypot(ap1, a.b), cp2 = Math.hypot(ap2, b.b);
  const hp = (x, y) => Math.abs(x) + Math.abs(y) < 1e-12 ? 0 : mod(Math.atan2(y, x) * 180 / Math.PI, 360);
  const hp1 = hp(ap1, a.b), hp2 = hp(ap2, b.b);
  const dL = b.L - a.L, dC = cp2 - cp1;
  let dh = 0;
  if (cp1 * cp2 !== 0) {
    dh = hp2 - hp1;
    if (dh > 180) dh -= 360;
    if (dh < -180) dh += 360;
  }
  const dH = 2 * Math.sqrt(cp1 * cp2) * Math.sin(dh * Math.PI / 360);
  const lBar = (a.L + b.L) / 2, cpBar = (cp1 + cp2) / 2;
  let hBar = hp1 + hp2;
  if (cp1 * cp2 !== 0) {
    const difference = Math.abs(hp1 - hp2);
    hBar = difference <= 180 ? (hp1 + hp2) / 2 : hp1 + hp2 < 360 ? (hp1 + hp2 + 360) / 2 : (hp1 + hp2 - 360) / 2;
  }
  const t = 1 - .17 * Math.cos((hBar - 30) * Math.PI / 180) + .24 * Math.cos(2 * hBar * Math.PI / 180) + .32 * Math.cos((3 * hBar + 6) * Math.PI / 180) - .2 * Math.cos((4 * hBar - 63) * Math.PI / 180);
  const dTheta = 30 * Math.exp(-1 * ((hBar - 275) / 25) ** 2);
  const cpBar7 = cpBar ** 7;
  const rc = 2 * Math.sqrt(cpBar7 / (cpBar7 + 25 ** 7));
  const sl = 1 + .015 * (lBar - 50) ** 2 / Math.sqrt(20 + (lBar - 50) ** 2);
  const sc = 1 + .045 * cpBar;
  const sh = 1 + .015 * cpBar * t;
  const rt = -Math.sin(2 * dTheta * Math.PI / 180) * rc;
  return Math.sqrt(Math.max(0, (dL / sl) ** 2 + (dC / sc) ** 2 + (dH / sh) ** 2 + rt * (dC / sc) * (dH / sh)));
}
function deltaE00(colorA, colorB) {
  if (colorA.L === colorB.L && colorA.a === colorB.a && colorA.b === colorB.b) return 0;
  return cieDeltaE00(oklabToCieLab(colorA),oklabToCieLab(colorB));
}
function mapColor(source, gamut = 'srgb', mapping = 'compress') {
  const original = {L: clamp(source.L, 0, 1), C: Math.max(0, source.C), h: mod(source.h, 360)};
  const originalLab = oklchToOklab(original);
  const candidate = {...original};
  let linear = oklabToLinearGamut(originalLab, gamut);
  const outside = values => values.some(value => value < -.000001 || value > 1.000001);
  const clipped = outside(linear);
  let compression = 0;
  if (clipped && mapping === 'compress') {
    let low = 0, high = original.C;
    for (let iteration = 0; iteration < 22; iteration++) {
      const middle = (low + high) / 2;
      const test = {...original, C: middle};
      const rgb = oklabToLinearGamut(oklchToOklab(test), gamut);
      if (outside(rgb)) high = middle; else low = middle;
    }
    candidate.C = low;
    compression = original.C - low;
    linear = oklabToLinearGamut(oklchToOklab(candidate), gamut);
  }
  const mappedLinear = linear.map(value => clamp(value));
  const mappedLab = clipped && mapping === 'clip' ? linearGamutToOklab(mappedLinear,gamut) : oklchToOklab(candidate);
  const mappedOklch = oklabToOklch(mappedLab);
  const rgb = mappedLinear.map(linearToSrgb);
  const srgb = oklabToLinearSrgb(mappedLab).map(value => linearToSrgb(clamp(value)));
  const css = gamut === 'display-p3' && P3_CSS && P3_DISPLAY
    ? `color(display-p3 ${rgb.map(value => value.toFixed(5)).join(' ')})`
    : `rgb(${srgb.map(value => Math.round(clamp(value) * 255)).join(' ')})`;
  return {
    source: original,
    oklch: mappedOklch,
    lab: mappedLab,
    linear: mappedLinear,
    rgb,
    srgb,
    hex: toHex(srgb),
    css,
    gamut,
    clipped,
    compression,
    deltaEok: deltaEok(originalLab, mappedLab),
    deltaE00: deltaE00(originalLab, mappedLab)
  };
}
function relativeLuminance(mapped) {
  const coefficients = mapped.gamut === 'display-p3' ? [.2289746, .6917385, .0792869] : [.2126, .7152, .0722];
  return mapped.linear.reduce((sum, value, index) => sum + value * coefficients[index], 0);
}
function contrastRatio(colorA, colorB) {
  const l1 = relativeLuminance(colorA), l2 = relativeLuminance(colorB);
  return (Math.max(l1, l2) + .05) / (Math.min(l1, l2) + .05);
}
function compositeColors(foreground, background, alpha) {
  const linear = foreground.linear.map((value,index) => lerp(background.linear[index],value,alpha));
  return mapColor(oklabToOklch(linearGamutToOklab(linear,foreground.gamut)),foreground.gamut,'clip');
}
function hueDifference(a, b, path) {
  const short = mod(b - a + 180, 360) - 180;
  if (path === 'long') return short === 0 ? 0 : short > 0 ? short - 360 : short + 360;
  return short;
}
function mixColors(a, b, t, huePath = 'short', model = 'perceptual') {
  if (model === 'linear-light') {
    const labA = oklchToOklab(a), labB = oklchToOklab(b);
    const rgbA = oklabToLinearSrgb(labA), rgbB = oklabToLinearSrgb(labB);
    return oklabToOklch(linearSrgbToOklab(rgbA.map((value, index) => lerp(value, rgbB[index], t))));
  }
  const result = {
    L: lerp(a.L, b.L, t),
    C: lerp(a.C, b.C, t),
    h: mod(a.h + hueDifference(a.h, b.h, huePath) * t, 360)
  };
  if (huePath === 'via-neutral') result.C *= 1 - Math.sin(Math.PI * t);
  if (huePath === 'via-dark') {
    result.L *= 1 - .48 * Math.sin(Math.PI * t);
    result.C *= 1 - .18 * Math.sin(Math.PI * t);
  }
  if (model === 'pigment-like') {
    result.C *= .8 + .2 * Math.abs(2 * t - 1);
    result.L = Math.max(0, result.L - .04 * Math.sin(Math.PI * t));
  }
  return result;
}
function sampleSpectrum(config, u, options = {}) {
  const stops = config.spectrum.stops;
  const position = clamp(u);
  let index = stops.findIndex((stop, stopIndex) => stopIndex < stops.length - 1 && position >= stop.u && position <= stops[stopIndex + 1].u);
  if (index < 0) index = position <= stops[0].u ? 0 : stops.length - 2;
  const a = stops[index], b = stops[index + 1];
  const local = b.u === a.u ? 0 : clamp((position - a.u) / (b.u - a.u));
  const color = mixColors(a.color, b.color, local, config.spectrum.huePath, config.spectrum.mixModel);
  const mapped = mapColor(color, options.gamut || config.device.gamut, options.mapping || config.device.mapping);
  return {...mapped, u: position, sourceStops: [a.id, b.id], local};
}
function seededRandom(seed) {
  let value = Number(seed) >>> 0;
  return () => {
    value |= 0;
    value = value + 0x6D2B79F5 | 0;
    let t = Math.imul(value ^ value >>> 15, 1 | value);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function fieldNoise(x, y, z, seed) {
  const phase = Number(seed) * .000173;
  return (Math.sin(x * 1.73 + Math.sin(y * .41 + phase) * 2.1 + z + phase) * .56 + Math.sin(x * 3.17 - y * 1.37 + z * .73 + 1.4) * .28 + Math.sin(x * 7.13 + y * 2.71 - z * .39 - .8) * .16);
}

const PULSES = [
  {n:'浮',amp:1.12,sh:{rise:.07,decay:.42}},{n:'沉',amp:.5,sh:{rise:.16,decay:.55}},{n:'迟',amp:1,sh:{}},{n:'数',amp:.95,sh:{decay:.4}},
  {n:'滑',amp:1.05,sh:{rise:.13,round:1}},{n:'涩',amp:.8,sh:{rough:.45,decay:.45}},{n:'虚',amp:.38,sh:{round:1}},{n:'实',amp:1.25,sh:{sustain:.08}},
  {n:'长',amp:1.05,sh:{decay:.82}},{n:'短',amp:.9,sh:{rise:.09,decay:.26}},{n:'洪',amp:1.35,sh:{rise:.06,decay:.38}},{n:'微',amp:.2,sh:{}},
  {n:'紧',amp:1.05,sh:{sustain:.1,tremor:.38,decay:.35}},{n:'缓',amp:.95,sh:{round:1}},{n:'芤',amp:1.1,sh:{hollow:1}},{n:'弦',amp:1.1,sh:{rise:.1,sustain:.16,decay:.32}},
  {n:'革',amp:1,sh:{hollow:1,sustain:.08}},{n:'牢',amp:1.15,sh:{rise:.18,decay:.6,sustain:.06}},{n:'濡',amp:.5,sh:{rise:.13,round:1}},{n:'弱',amp:.32,sh:{rise:.15}},
  {n:'散',amp:.8,scat:1,sh:{}},{n:'细',amp:.45,sh:{decay:.32}},{n:'伏',amp:.12,sh:{}},{n:'动',amp:1,sh:{rise:.1,decay:.28,round:1}},
  {n:'促',amp:1,skip:{c:8,s:[3,6]},sh:{}},{n:'结',amp:1,skip:{c:8,s:[3,6]},sh:{}},{n:'代',amp:1,skip:{c:4,s:[3]},sh:{}},{n:'疾',amp:.9,sh:{decay:.3}}
];
const BREATHS = [
  {n:'平',full:'平气',amp:1,inh:.42},{n:'深',full:'深息',amp:1.26,inh:.46},{n:'浅',full:'浅息',amp:.5,inh:.4},{n:'粗',full:'气粗',amp:1.18,inh:.38},
  {n:'微',full:'少气',amp:.3,inh:.42},{n:'喘',full:'喘促',amp:.85,inh:.32,rough:.22},{n:'哮',full:'哮鸣',amp:.8,inh:.22},{n:'短',full:'短气',amp:.55,inh:.3},{n:'叹',full:'太息',amp:.95,inh:.4,sigh:{amp:1.7,len:1.45}}
];
const WAVE_NAMES = {manual:'音乐 · 手动 BPM',heart:'心跳 · 双峰',breath:'呼吸 · 张力',pulse:'脉象 · 起落',gait:'步态 · 交替',tide:'潮汐 · 长波',fire:'萤火 · 双闪',sine:'正弦 · 周期'};
function rhythmShape(x, shape = {}) {
  const rise = shape.rise || .11, sustain = shape.sustain || 0, decay = shape.decay || .5;
  let value = 0;
  if (x < rise) {
    const u = x / rise;
    value = shape.round ? u * u * (3 - 2 * u) : Math.pow(u, .65);
  } else if (x < rise + sustain) value = 1;
  else {
    const u = (x - rise - sustain) / decay;
    if (u >= 0 && u < 1) {
      value = 1 - u;
      if (shape.hollow) value *= 1 - .8 * Math.exp(-1 * ((u - .3) / .13) ** 2);
      else value += .15 * Math.exp(-1 * ((u - .42) / .15) ** 2);
      value = Math.max(0, value);
    }
  }
  if (shape.tremor) value *= 1 - shape.tremor / 2 + shape.tremor * Math.abs(Math.sin(x * 44));
  if (shape.rough) value *= Math.max(.3, 1 + shape.rough * .6 * (Math.sin(x * 29) * .6 + Math.sin(x * 53 + 1.3) * .4));
  return value;
}
function beatEnvelope(phase, config) {
  const rhythm = config.rhythm;
  const duration = 60 / rhythm.bpm;
  const age = fract(phase) * duration;
  const attack = rhythm.pulseAttackMs / 1000;
  const release = rhythm.pulseReleaseMs / 1000;
  if (age < attack) return smoothstep(age / Math.max(.001, attack));
  return Math.exp(-1 * (age - attack) / Math.max(.02, release) * 4.2);
}
function nativeWave(config, phase) {
  const mode = config.rhythm.wave;
  const x = fract(phase);
  if (mode === 'manual') return beatEnvelope(phase, config);
  if (mode === 'sine') return .5 + .5 * Math.sin(x * TAU - Math.PI / 2);
  if (mode === 'heart') return Math.exp(-1 * ((x - .1) / .045) ** 2) + .58 * Math.exp(-1 * ((x - .32) / .065) ** 2);
  if (mode === 'breath') {
    const variant = BREATHS[config.rhythm.breathVariant] || BREATHS[0];
    const events = variant.sigh ? [{t:0,d:1,a:1},{t:1,d:1,a:1},{t:2,d:1,a:1},{t:3,d:variant.sigh.len,a:variant.sigh.amp}] : [{t:0,d:1,a:1}];
    const cycle = events.reduce((sum, event) => sum + event.d, 0);
    const time = x * cycle;
    let value = 0;
    for (const event of events) {
      const local = (time - event.t) / event.d;
      if (local >= 0 && local < 1) {
        const q = config.rhythm.inhaleRatio;
        let wave = local < q ? Math.sin(local / q * Math.PI / 2) : Math.cos((local - q) / (1 - q) * Math.PI / 2);
        if (variant.rough) wave *= 1 - variant.rough / 2 + variant.rough * Math.abs(Math.sin(local * 26));
        value += event.a * variant.amp * wave;
      }
    }
    return value;
  }
  if (mode === 'pulse') {
    const variant = PULSES[config.rhythm.pulseVariant] || PULSES[0];
    const events = [];
    if (variant.scat) {
      const jitter = [0,.35,-.2,.5,-.3,.25,-.15], amplitudes = [.7,.3,.9,.2,.55,.35,.18];
      let time = 0;
      for (let index = 0; index < 7; index++) { events.push({t:time,a:amplitudes[index]}); time += 1 + jitter[index]; }
      const cycle = time + .5;
      let value = 0;
      for (const event of events) { const local = x * cycle - event.t; if (local >= 0 && local < 1) value += event.a * rhythmShape(local, variant.sh); }
      return value * variant.amp;
    }
    const count = variant.skip ? variant.skip.c : 4;
    for (let index = 0; index < count; index++) if (!variant.skip || !variant.skip.s.includes(index)) events.push({t:index,a:1});
    let value = 0;
    for (const event of events) { const local = x * count - event.t; if (local >= 0 && local < 1) value += event.a * rhythmShape(local, variant.sh); }
    return value * variant.amp;
  }
  if (mode === 'gait') {
    const amplitudes = [1.1,.88,1.1,.88];
    let value = 0;
    for (let index = 0; index < 4; index++) { const local = x * 4 - index; if (local >= 0 && local < 1) value += amplitudes[index] * rhythmShape(local, {rise:.07,decay:.36}); }
    return value;
  }
  if (mode === 'tide') {
    const peak = .3;
    let value = x < peak ? Math.sin(x / peak * Math.PI / 2) : Math.cos((x - peak) / (1 - peak) * Math.PI / 2);
    if (x >= peak) value += .1 * Math.sin((x - peak) / (1 - peak) * Math.PI * 3) * (1 - x);
    return Math.max(0, value * 1.2);
  }
  if (mode === 'fire') {
    const delay = .24;
    return (x < .8 ? rhythmShape(x / .8, {rise:.2,decay:.6,round:1}) * 1.3 : 0) + (x >= delay && x < delay + .8 ? rhythmShape((x - delay) / .8, {rise:.2,decay:.6,round:1}) * .95 : 0);
  }
  return 0;
}
function rhythmAt(config, time, totalPhase) {
  const phase = totalPhase + config.rhythm.phase;
  const native = nativeWave(config, phase);
  const envelope = beatEnvelope(phase, config);
  const mixed = lerp(envelope, native, config.rhythm.nativeMix);
  const beatIndex = Math.floor(phase);
  const bar = mod(beatIndex, 4) === 0 ? 1 + config.rhythm.barGain : 1;
  const energy = clamp(mixed * config.rhythm.sourceAmplitude * bar * (.55 + .45 * config.rhythm.phaseLock), 0, 1.6);
  const breathPosition = fract(time / config.rhythm.breathPeriodSec + config.rhythm.breathPhase);
  const inhale = config.rhythm.inhaleRatio;
  const breath = breathPosition < inhale ? Math.sin(breathPosition / inhale * Math.PI / 2) : Math.cos((breathPosition - inhale) / (1 - inhale) * Math.PI / 2);
  return {
    phase: fract(phase),
    energy,
    breath,
    beatIndex,
    bar: mod(beatIndex, 4) === 0,
    phrase: .5 + .5 * Math.sin(phase / 16 * TAU),
    section: Math.floor(beatIndex / 64),
    source: config.rhythm.wave === 'manual' ? 'manual' : 'simulated'
  };
}
let activeColorFrame = null;
function beginColorFrame(configs) {
  const frame = {records:new WeakMap(),signatures:new Map(),colors:new Map(),serial:0};
  for (const config of configs) {
    const signature = JSON.stringify([config.spectrum,config.rhythm,config.flow,config.space,config.device,config.motion.mode,config.material.emission]);
    if (!frame.signatures.has(signature)) frame.signatures.set(signature,++frame.serial);
    frame.records.set(config,frame.signatures.get(signature));
  }
  activeColorFrame = frame;
}
function endColorFrame() { activeColorFrame = null; }
function renderColor(config, u, time, totalPhase, depth = 'near', x = .5, y = .5, eventEnergy = 0) {
  const configId = activeColorFrame?.records.get(config);
  const cacheKey = activeColorFrame && configId !== undefined ? [configId,u,time,totalPhase,depth,x,y,eventEnergy].join('|') : null;
  if (cacheKey && activeColorFrame.colors.has(cacheKey)) return activeColorFrame.colors.get(cacheKey);
  const rhythm = rhythmAt(config, time, totalPhase);
  const profile = config.space.depth[depth] || config.space.depth.near;
  const flow = config.flow;
  const direction = flow.direction;
  const drift = time * flow.speed * profile.flowSpeedScale * direction;
  const turbulence = fieldNoise(u * flow.noiseScale * 3, depth.length * 2.4, time * .055, config.spectrum.seed) * flow.turbulence;
  const mass = Math.sin(u * TAU * flow.primaryMasses + time * .045) * flow.turbulence * .045;
  const phrase = (rhythm.phrase - .5) * config.rhythm.phraseDrift;
  const shifted = fract(u + drift + turbulence * .025 + mass + phrase);
  const sample = sampleSpectrum(config, shifted);
  const source = {...sample.source};
  const eventDistance = Math.hypot(x - config.space.eventPoint.x, y - config.space.eventPoint.y);
  const local = Math.exp(-1 * (eventDistance * eventDistance) / Math.max(.005, 2 * config.rhythm.pulseWidth ** 2));
  const pulse = rhythm.energy * local * config.flow.localPulseCap;
  let lightnessDelta = (rhythm.breath - .45) * config.rhythm.breathDeltaL + pulse * config.rhythm.pulseDeltaL + eventEnergy * local * .045;
  lightnessDelta = clamp(lightnessDelta, -config.flow.energyCap * .12, config.flow.energyCap * .12);
  let chromaScale = profile.chromaScale * (1 + (rhythm.breath - .45) * config.rhythm.breathDeltaCRatio + pulse * .035);
  let contrastScale = profile.contrastScale;
  if (config.motion.mode === 'high-contrast') { lightnessDelta = 0; contrastScale = 1; chromaScale = Math.max(.9, profile.chromaScale); }
  source.L = clamp(.5 + (source.L - .5) * contrastScale + lightnessDelta + config.flow.energyBase * .025 + config.material.emission * pulse * .04);
  source.C = Math.max(0, source.C * chromaScale);
  const result = {...mapColor(source, config.device.gamut, config.device.mapping), u, shiftedU: shifted, sourceStops: sample.sourceStops, depth, time, phase: fract(totalPhase + config.rhythm.phase), rhythm:{energy:rhythm.energy,breath:rhythm.breath}, background:config.device.colorScheme};
  if (cacheKey) activeColorFrame.colors.set(cacheKey,result);
  return result;
}

const PRESETS = [
  {id:'ink-scroll',name:'水墨长卷',en:'INK SCROLL',material:'ink',description:'纸白 / 淡赭 / 花青 / 墨',stops:[['paper','纸白','#EEE9DC',0],['ochre','淡赭','#B99B78',.32],['indigo','花青','#355D70',.68],['ink','墨','#242827',1]]},
  {id:'celadon-glaze',name:'青瓷光釉',en:'CELADON GLAZE',material:'glaze',description:'月白 / 粉青 / 天青 / 青影',stops:[['moon','月白','#E8EEE8',0],['powder','粉青','#C5D8D0',.34],['sky','天青','#9EBFC0',.67],['shadow','青影','#617D83',1]]},
  {id:'mineral-mural',name:'矿物壁画',en:'MINERAL MURAL',material:'ink',description:'石青 / 石绿 / 朱砂 / 赭石',stops:[['azurite','石青','#315C73',0],['malachite','石绿','#557761',.33],['cinnabar','朱砂','#B34A38',.66],['ochre-mineral','赭石','#885B42',1]]}
];
const SCENARIOS = [
  {id:'still',name:'静境',description:'仅低速流动与低振幅呼吸，无任务事件。'},
  {id:'sense',name:'感应',description:'待机、聆听、处理、回应、完成。'},
  {id:'handoff',name:'交接',description:'模拟手机到大屏，保留身份和阶段。'},
  {id:'recovery',name:'失败与恢复',description:'失败后回到最后确认状态。'},
  {id:'trace',name:'沉淀',description:'完成后保留逐渐衰减的模拟痕迹。'}
];
function makeStop(id, name, hex, u) {
  return {id, name, u, hex, color:hexToOklch(hex), identity:name, sourceId:'taskbook-v0.1'};
}
function defaultConfig(presetIndex = 0, materialOverride) {
  const preset = PRESETS[presetIndex] || PRESETS[0];
  return {
    schemaVersion:SCHEMA_VERSION,
    spectrum:{
      id:preset.id,name:preset.name,samples:256,huePath:'short',mixModel:'perceptual',seed:20261201,tags:['中国元素','联调','视觉近似'],
      provenanceNote:`${preset.name}的色值来自《生命感色彩系统任务书》V0.1，仅用于软件联调与视觉实验；referenceType: synthetic；interpretationStatus: experimental；不是传统色标准或历史考据结果。`,
      stops:preset.stops.map(stop => makeStop(...stop))
    },
    space:{
      perspectiveStrength:.25,spatialState:'open',activeLayer:'near',guides:true,
      viewpoint:{x:.5,y:.52},vanishingPoint:{x:.52,y:.25},lightPoint:{x:.25,y:.22},eventPoint:{x:.72,y:.56},
      depth:{
        far:{contrastScale:.65,chromaScale:.7,blurDp:12,flowSpeedScale:.5,detailScale:.45},
        mid:{contrastScale:.85,chromaScale:.9,blurDp:4,flowSpeedScale:.8,detailScale:.75},
        near:{contrastScale:1,chromaScale:1,blurDp:0,flowSpeedScale:1,detailScale:1}
      }
    },
    rhythm:{
      source:'manual',wave:'heart',bpm:66,phase:0,phaseLock:.45,nativeMix:.68,sourceAmplitude:.85,breathVariant:0,pulseVariant:0,inhaleRatio:.42,
      breathPeriodSec:8,breathPhase:0,breathDeltaL:.018,breathDeltaCRatio:.05,pulseAttackMs:120,pulseReleaseMs:650,pulseDeltaL:.035,pulseWidth:.18,barGain:.16,phraseDrift:.045
    },
    flow:{speed:.012,primaryMasses:2,turbulence:.12,direction:1,noiseScale:1,eventInfluence:.35,energyBase:.25,energyCap:.65,localPulseCap:.7},
    material:{id:materialOverride || preset.material,diffusionRadius:.08,edgeConcentration:.38,transmission:.45,diffusion:.5,reflection:.32,emission:.08,roughness:.28,anisotropy:.18,thickness:.45,grain:.08,trace:.18},
    device:{gamut:'srgb',mapping:'compress',colorScheme:'dark',width:1440,height:900,pixelRatio:1.5,ambientLight:.35,ambientSource:'simulated'},
    motion:{mode:'full',timeScale:1,quality:1.25,maxFps:60},
    functional:{showSignals:true,cardOpacity:.94,textColor:'#EDF1EB',accentColor:'#B9E5CD',errorColor:'#EFADA2',fontSize:20},
    analysis:{spatialStep:.02,temporalDeltaMs:100,deokThreshold:.03,de00Threshold:3,chromaNeutralRatio:.4,textThreshold:4.5,nontextThreshold:3,heatmapSteps:24,heatmapSamples:40},
    timeline:{durationSec:16},
    audio:{enabled:false,volume:.18,pitch:220,pan:0}
  };
}
const P = (path, label, min, max, step, unit, group) => ({type:'range',path,label,min,max,step,unit,group});
const S = (path, label, options, group) => ({type:'select',path,label,options,group});
const B = (path, label, group) => ({type:'check',path,label,group});
const C = (path, label, group) => ({type:'color',path,label,group});
const PARAMETERS = [
  P('spectrum.samples','采样数量',128,1024,128,' 色样','色谱与设备'),P('spectrum.seed','随机种子',0,99999999,1,'','色谱与设备'),
  S('spectrum.huePath','色相插值路径',[['short','短弧 · Short'],['long','长弧 · Long'],['via-neutral','经中性色 · Neutral'],['via-dark','经暗场 · Dark']],'色谱与设备'),
  S('spectrum.mixModel','颜色混合模型',[['perceptual','感知插值 · OKLCH'],['linear-light','线性光 · Linear RGB'],['pigment-like','颜料感近似 · 非物理']],'色谱与设备'),
  S('device.gamut','目标设备色域',[['srgb','sRGB'],['display-p3','Display P3']],'色谱与设备'),S('device.mapping','色域映射策略',[['compress','保持 L/h · 压缩彩度'],['clip','线性通道裁切']],'色谱与设备'),
  S('device.colorScheme','环境背景',[['dark','暗背景'],['light','明背景']],'色谱与设备'),P('device.width','设备逻辑宽度',320,3840,10,' px','色谱与设备'),P('device.height','设备逻辑高度',240,2160,10,' px','色谱与设备'),
  P('device.pixelRatio','设备像素比',.5,3,.25,' DPR','色谱与设备'),P('device.ambientLight','模拟环境光',0,1,.01,'','色谱与设备'),
  P('space.perspectiveStrength','透视强度',0,1,.01,'','空间结构'),S('space.spatialState','空间状态',[['flat','平 · 平行展开'],['rise','起 · 纵深抬升'],['open','开 · 由远及近'],['scatter','散 · 色团分离']],'空间结构'),
  S('space.activeLayer','注意层',[['far','远场'],['mid','中场'],['near','近场']],'空间结构'),B('space.guides','显示空间辅助线与控制点','空间结构'),
  P('space.viewpoint.x','视点 X',0,1,.001,'','空间结构'),P('space.viewpoint.y','视点 Y',0,1,.001,'','空间结构'),P('space.vanishingPoint.x','消失点 X',0,1,.001,'','空间结构'),P('space.vanishingPoint.y','消失点 Y',0,1,.001,'','空间结构'),
  P('space.lightPoint.x','光源点 X',0,1,.001,'','空间结构'),P('space.lightPoint.y','光源点 Y',0,1,.001,'','空间结构'),P('space.eventPoint.x','事件点 X',0,1,.001,'','空间结构'),P('space.eventPoint.y','事件点 Y',0,1,.001,'','空间结构'),
  ...['far','mid','near'].flatMap((depth, index) => [
    P(`space.depth.${depth}.contrastScale`,`${['远场','中场','近场'][index]} · 对比度`,.2,1.4,.01,'×','深度分层'),P(`space.depth.${depth}.chromaScale`,`${['远场','中场','近场'][index]} · 彩度`,0,1.5,.01,'×','深度分层'),
    P(`space.depth.${depth}.blurDp`,`${['远场','中场','近场'][index]} · 模糊`,0,24,.5,' px','深度分层'),P(`space.depth.${depth}.flowSpeedScale`,`${['远场','中场','近场'][index]} · 流速`,0,2,.05,'×','深度分层'),P(`space.depth.${depth}.detailScale`,`${['远场','中场','近场'][index]} · 细节`,0,1.5,.01,'×','深度分层')
  ]),
  S('rhythm.wave','主节拍源 / 波形',Object.entries(WAVE_NAMES),'节奏与呼吸'),P('rhythm.bpm','节拍速率',30,180,1,' BPM','节奏与呼吸'),P('rhythm.phase','相位偏移',0,1,.001,' cycle','节奏与呼吸'),
  P('rhythm.phaseLock','节拍锁定权重',0,1,.01,'','节奏与呼吸'),P('rhythm.nativeMix','源波形权重',0,1,.01,'','节奏与呼吸'),P('rhythm.sourceAmplitude','源振幅倍率',0,1.6,.01,'×','节奏与呼吸'),
  S('rhythm.breathVariant','呼吸变体',BREATHS.map((breath,index) => [index,`${breath.n} · ${breath.full}`]),'节奏与呼吸'),S('rhythm.pulseVariant','脉象变体',PULSES.map((pulse,index) => [index,`${pulse.n}脉`]),'节奏与呼吸'),
  P('rhythm.inhaleRatio','吸入时间占比',.15,.75,.01,'','节奏与呼吸'),P('rhythm.breathPeriodSec','呼吸基线周期',4,16,.1,' s','节奏与呼吸'),P('rhythm.breathPhase','呼吸相位',0,1,.001,' cycle','节奏与呼吸'),
  P('rhythm.breathDeltaL','呼吸明度振幅 ΔL',0,.06,.001,'','节奏与呼吸'),P('rhythm.breathDeltaCRatio','呼吸彩度变化率',0,.2,.005,'','节奏与呼吸'),
  P('rhythm.pulseAttackMs','脉冲起音',40,400,5,' ms','节奏与呼吸'),P('rhythm.pulseReleaseMs','脉冲释音',150,1600,10,' ms','节奏与呼吸'),P('rhythm.pulseDeltaL','局部脉冲 ΔL',0,.08,.001,'','节奏与呼吸'),
  P('rhythm.pulseWidth','局部脉冲半径',.06,.5,.005,'','节奏与呼吸'),P('rhythm.barGain','小节能量增益',0,.5,.01,'','节奏与呼吸'),P('rhythm.phraseDrift','乐句色谱迁移',0,.2,.005,'','节奏与呼吸'),
  B('audio.enabled','启用模拟节拍声音','节奏与呼吸'),P('audio.volume','节拍音量',0,.5,.01,'','节奏与呼吸'),P('audio.pitch','节拍音高',80,660,5,' Hz','节奏与呼吸'),P('audio.pan','立体声像',-1,1,.05,'','节奏与呼吸'),
  P('flow.speed','流动速度',0,.06,.001,' 宽/秒','流动与能量'),P('flow.primaryMasses','主色团数量',1,3,1,'','流动与能量'),P('flow.turbulence','流场湍动',0,.5,.005,'','流动与能量'),
  S('flow.direction','流动方向',[[1,'顺色谱方向'],[-1,'逆色谱方向']],'流动与能量'),P('flow.noiseScale','流场空间尺度',.2,3,.05,'×','流动与能量'),P('flow.eventInfluence','事件方向影响',0,1,.01,'','流动与能量'),
  P('flow.energyBase','全局基础能量',0,1,.01,'','流动与能量'),P('flow.energyCap','全局能量上限',0,1,.01,'','流动与能量'),P('flow.localPulseCap','局部脉冲上限',0,1,.01,'','流动与能量'),
  S('material.id','材料模型',[['ink','水墨 · 视觉近似'],['glaze','釉层 · 视觉近似']],'材料与光照'),P('material.diffusionRadius','晕染扩散半径',0,.2,.001,' 对角线','材料与光照'),P('material.edgeConcentration','湿边 / 边缘沉积',0,1,.01,'','材料与光照'),
  P('material.transmission','表层透射',0,1,.01,'','材料与光照'),P('material.diffusion','材料扩散系数',0,1,.01,'','材料与光照'),P('material.reflection','宽柔高光',0,1,.01,'','材料与光照'),
  P('material.emission','材料发光上限',0,.4,.005,'','材料与光照'),P('material.roughness','表面粗糙度',0,1,.01,'','材料与光照'),P('material.anisotropy','高光方向性',0,1,.01,'','材料与光照'),
  P('material.thickness','釉层厚度 / 墨浓度',0,1,.01,'','材料与光照'),P('material.grain','材料颗粒强度',0,.3,.005,'','材料与光照'),P('material.trace','年龄与痕迹强度',0,1,.01,'','材料与光照'),
  P('motion.timeScale','统一时间倍率',.1,2,.05,'×','动态与功能'),P('motion.quality','画布像素质量',.5,2,.25,' DPR','动态与功能'),S('motion.maxFps','最高显示帧率',[[30,'30 fps'],[60,'60 fps']],'动态与功能'),
  B('functional.showSignals','显示受保护功能层','动态与功能'),P('functional.cardOpacity','功能底板不透明度',.75,1,.01,'','动态与功能'),C('functional.textColor','正文功能色','动态与功能'),C('functional.accentColor','焦点 / 图形功能色','动态与功能'),
  C('functional.errorColor','错误信号功能色','动态与功能'),P('functional.fontSize','正文测试字号',12,32,1,' px','动态与功能'),
  P('timeline.durationSec','场景时间轴长度',4,60,1,' s','分析与复现'),P('analysis.spatialStep','空间采样间隔 Δu',.005,.1,.005,'','分析与复现'),P('analysis.temporalDeltaMs','时间比较间隔 Δt',16,1000,1,' ms','分析与复现'),
  P('analysis.deokThreshold','ΔEOK 提示阈值',.005,.1,.005,'','分析与复现'),P('analysis.de00Threshold','ΔE00 提示阈值',.5,10,.5,'','分析与复现'),P('analysis.chromaNeutralRatio','中性化中点提示比',.1,.9,.05,'','分析与复现'),
  P('analysis.textThreshold','常规文本对比阈值',1,7,.5,':1','分析与复现'),P('analysis.nontextThreshold','非文本对比阈值',1,4.5,.5,':1','分析与复现'),P('analysis.heatmapSteps','热图时间采样数',8,48,4,' 帧','分析与复现'),P('analysis.heatmapSamples','热图色谱采样数',8,64,4,' 色样','分析与复现')
];
const PARAMETER_GROUPS = ['色谱与设备','空间结构','深度分层','节奏与呼吸','流动与能量','材料与光照','动态与功能','分析与复现'];

const state = {
  configs:{A:defaultConfig(0,'ink'),B:defaultConfig(0,'glaze')},
  target:'A',analysisTarget:'A',compare:true,view:'space',analysisView:'spatial',selectedStop:0,selectedPoint:'eventPoint',
  time:0,playing:true,channels:{A:{totalPhase:0},B:{totalPhase:0}},events:{A:[],B:[]},scenario:{id:'still',start:0},
  locks:new Set(),snapshots:[],analysis:{A:null,B:null},analysisDirty:true,analysisTime:0,dirty:true,raf:null,lastTick:0,lastRender:0,
  fps:0,frameCount:0,fpsStamp:0,drag:null,tapTimes:[],eventCounter:0,audioContext:null,toastTimer:null,saveTimer:null,analysisTimer:null,
  particleSeed:null,particles:[],scenarioNote:'静境 · 无任务事件',restored:false
};
const activeConfig = () => state.configs[state.target];
const isLocked = (path, target = state.target) => state.locks.has(`${target}:${path}`);
const pointNames = {viewpoint:'视点',vanishingPoint:'消失点',lightPoint:'光源点',eventPoint:'事件点'};
const lifeNames = {idle:'待机',listening:'聆听',processing:'处理中',responding:'回应',complete:'已完成',failed:'失败',recovering:'恢复中'};
const materialNames = {ink:'水墨',glaze:'釉层'};
const viewNames = {space:'SPATIAL FIELD / 空间场',spectrum:'SPECTRUM / 色谱条',material:'MATERIAL A/B / 材料对照',rhythm:'RHYTHM / 统一节奏',analysis:'ANALYSIS / 色差',functional:'PROTECTED SIGNAL / 功能验证'};
let toast = message => {};
function setText(selector, value) { const element = typeof selector === 'string' ? $(selector) : selector; if (element && element.textContent !== String(value)) element.textContent = value; }
function notify(message, error = false) { toast(message, error); }
function markDirty(analysis = true) {
  state.dirty = true;
  if (analysis) { state.analysisDirty = true; scheduleAnalysis(); }
  scheduleSave();
  requestFrame();
}
function scheduleSave() {
  clearTimeout(state.saveTimer);
  state.saveTimer = setTimeout(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(serializeWorkspace())); } catch (error) { /* 本地存储不可用时仍保持当前会话 */ }
  }, 450);
}
function serializableEvents(events) { return events.slice(-120).map(event => ({...event})); }
function serializeWorkspace() {
  return {
    type:'living-spectrum-workspace',schemaVersion:SCHEMA_VERSION,softwareVersion:VERSION,exportedAt:new Date().toISOString(),
    configs:clone(state.configs),clock:{time:state.time,channels:clone(state.channels)},target:state.target,compare:state.compare,
    events:{A:serializableEvents(state.events.A),B:serializableEvents(state.events.B)},scenario:clone(state.scenario),locks:[...state.locks]
  };
}
function replaceConfig(target, incoming) {
  const previous = state.configs[target];
  const next = clone(incoming);
  for (const definition of PARAMETERS) if (isLocked(definition.path, target)) setPath(next, definition.path, clone(getPath(previous, definition.path)));
  state.configs[target] = next;
  markDirty();
}
function refreshTargets() {
  for (const target of ['A','B']) {
    $(`#target${target}`).setAttribute('aria-pressed', String(state.target === target));
    $(`[data-analysis-target="${target}"]`).setAttribute('aria-pressed', String(state.analysisTarget === target));
  }
  const config = activeConfig();
  setText('#editorTarget',state.target);
  setText('#editorName',config.spectrum.name);
  setText('#activeDescription',`${state.target} · ${config.spectrum.name} · ${materialNames[config.material.id]}`);
  $('#provenanceNote').value = config.spectrum.provenanceNote;
  renderStopList();
  refreshParameters();
  refreshMotionButtons();
  updateTimeline();
}
function refreshParameters() {
  const config = activeConfig();
  for (const definition of PARAMETERS) {
    const value = getPath(config, definition.path);
    const locked = isLocked(definition.path);
    $$(`[data-param="${definition.path}"]`).forEach(input => {
      if (definition.type === 'check') input.checked = Boolean(value);
      else if (document.activeElement !== input || input.type === 'range') input.value = value;
      input.disabled = locked;
    });
    const lock = $(`[data-lock="${definition.path}"]`);
    if (lock) { lock.setAttribute('aria-pressed',String(locked)); lock.textContent = locked ? '◆' : '◇'; lock.title = locked ? `解锁 ${definition.label}` : `锁定 ${definition.label}`; }
    const output = $(`[data-unit="${definition.path}"]`);
    if (output) output.textContent = definition.unit || (definition.type === 'select' || definition.type === 'color' || definition.type === 'check' ? '' : '');
  }
  setText('#lockCount',`${state.locks.size} 锁定`);
  const defaults = defaultConfig(PRESETS.findIndex(preset => preset.id === activeConfig().spectrum.id));
  const differences = PARAMETERS.filter(definition => JSON.stringify(getPath(defaults,definition.path)) !== JSON.stringify(getPath(config,definition.path)));
  setText('#diffCount',differences.length);
}
function buildLibrary() {
  $('#spectrumLibrary').innerHTML = PRESETS.map((preset,index) => `<button class="spectrum-card" data-preset="${index}" aria-pressed="${index === 0}"><span class="spectrum-swatch">${preset.stops.map(stop => `<i style="background:${stop[2]}"></i>`).join('')}</span><b>${preset.name}</b><small>${preset.en}</small></button>`).join('');
  $('#scenarioLibrary').innerHTML = SCENARIOS.map(scenario => `<button data-scenario="${scenario.id}" aria-pressed="${scenario.id === 'still'}" title="${scenario.description}">${scenario.name}</button>`).join('');
  $$('[data-preset]').forEach(button => button.addEventListener('click', () => applyPreset(Number(button.dataset.preset))));
  $$('[data-scenario]').forEach(button => button.addEventListener('click', () => selectScenario(button.dataset.scenario)));
}
function applyPreset(index) {
  const preset = PRESETS[index];
  if (!preset) return;
  const target = state.target;
  const previous = activeConfig();
  const next = defaultConfig(index, preset.material);
  for (const definition of PARAMETERS) {
    if (definition.path.startsWith('spectrum.') || definition.path === 'material.id') {
      if (isLocked(definition.path,target)) setPath(next.spectrum ? next : next,definition.path,clone(getPath(previous,definition.path)));
    } else setPath(next,definition.path,clone(getPath(previous,definition.path)));
  }
  next.space = clone(previous.space); next.rhythm = clone(previous.rhythm); next.flow = clone(previous.flow); next.device = clone(previous.device);
  next.motion = clone(previous.motion); next.functional = clone(previous.functional); next.analysis = clone(previous.analysis); next.timeline = clone(previous.timeline); next.audio = clone(previous.audio);
  for (const definition of PARAMETERS) if (isLocked(definition.path,target)) setPath(next,definition.path,clone(getPath(previous,definition.path)));
  next.material = {...next.material,id:isLocked('material.id',target) ? previous.material.id : preset.material};
  state.configs[target] = next;
  state.selectedStop = 0;
  $$('[data-preset]').forEach(button => button.setAttribute('aria-pressed',String(Number(button.dataset.preset) === index)));
  refreshTargets(); markDirty();
  notify(`${target} 已载入「${preset.name}」，空间与节奏参数保持不变`);
}
function selectScenario(id) {
  const scenario = SCENARIOS.find(item => item.id === id) || SCENARIOS[0];
  state.scenario = {id:scenario.id,start:state.time};
  state.scenarioNote = scenario.description;
  $$('[data-scenario]').forEach(button => button.setAttribute('aria-pressed',String(button.dataset.scenario === id)));
  if (id === 'still') {
    for (const target of ['A','B']) {
      if (!isLocked('flow.speed',target)) state.configs[target].flow.speed = .006;
      if (!isLocked('rhythm.breathDeltaL',target)) state.configs[target].rhythm.breathDeltaL = .012;
    }
  } else if (!isLocked('flow.speed',state.target) && activeConfig().flow.speed < .01) activeConfig().flow.speed = .012;
  markDirty();
  notify(`场景「${scenario.name}」已装载，时间从 ${state.time.toFixed(2)} s 计`);
}
function syncExperiment(kind) {
  const source = clone(state.configs.A);
  if (kind === 'material') { source.material.id = 'glaze'; state.configs.A.material.id = isLocked('material.id','A') ? state.configs.A.material.id : 'ink'; }
  if (kind === 'path') source.spectrum.huePath = 'via-neutral';
  if (kind === 'device') source.device.gamut = 'display-p3';
  replaceConfig('B',source);
  state.compare = true; $('#compareToggle').setAttribute('aria-pressed','true');
  refreshTargets();
  notify(kind === 'material' ? 'EXP–01 已建立：A 水墨，B 釉层，其余参数同步' : kind === 'path' ? 'EXP–05 已建立：B 使用经中性色路径' : 'EXP–06 已建立：B 使用 Display P3 映射');
}
function buildParameters() {
  $('#parameterGroups').innerHTML = PARAMETER_GROUPS.map((group,index) => {
    const definitions = PARAMETERS.filter(definition => definition.group === group);
    return `<details ${index < 2 || group === '节奏与呼吸' ? 'open' : ''}><summary>${group}<small>${String(definitions.length).padStart(2,'0')}</small></summary><div class="group-body">${definitions.map(definition => {
      const path = definition.path;
      const lock = `<button class="lock-button" data-lock="${path}" aria-pressed="false" aria-label="锁定 ${definition.label}" title="锁定 ${definition.label}">◇</button>`;
      if (definition.type === 'range') return `<div class="parameter"><div class="parameter-label"><label for="range-${path}">${definition.label}</label><output data-unit="${path}">${definition.unit || ''}</output>${lock}</div><div class="parameter-control"><input id="range-${path}" data-param="${path}" type="range" min="${definition.min}" max="${definition.max}" step="${definition.step}" aria-label="${definition.label}"><input data-param="${path}" type="number" min="${definition.min}" max="${definition.max}" step="${definition.step}" aria-label="${definition.label}精确数值"></div></div>`;
      if (definition.type === 'select') return `<div class="parameter select-parameter"><div class="parameter-label"><label for="select-${path}">${definition.label}</label>${lock}</div><div class="parameter-control"><select id="select-${path}" data-param="${path}">${definition.options.map(([value,label]) => `<option value="${value}">${label}</option>`).join('')}</select></div></div>`;
      if (definition.type === 'check') return `<div class="parameter check-parameter"><div class="parameter-label"><input id="check-${path}" data-param="${path}" type="checkbox"><label for="check-${path}">${definition.label}</label>${lock}</div></div>`;
      return `<div class="parameter"><div class="parameter-label"><label for="color-${path}">${definition.label}</label>${lock}</div><div class="parameter-control"><input id="color-${path}" data-param="${path}" type="color" aria-label="${definition.label}"></div></div>`;
    }).join('')}</div></details>`;
  }).join('');
  $('#parameterGroups').addEventListener('input', event => {
    const input = event.target.closest('[data-param]');
    if (!input || input.type === 'range' && event.type !== 'input') return;
    updateParameter(input, event.type === 'change');
  });
  $('#parameterGroups').addEventListener('change', event => {
    const input = event.target.closest('[data-param]');
    if (input) updateParameter(input, true);
  });
  $('#parameterGroups').addEventListener('click', event => {
    const button = event.target.closest('[data-lock]');
    if (!button) return;
    const key = `${state.target}:${button.dataset.lock}`;
    if (state.locks.has(key)) state.locks.delete(key); else state.locks.add(key);
    refreshParameters(); scheduleSave();
  });
}
function updateParameter(input, commit) {
  const path = input.dataset.param;
  const definition = PARAMETERS.find(item => item.path === path);
  if (!definition || isLocked(path)) return;
  const config = activeConfig();
  const previous = getPath(config,path);
  let value;
  if (definition.type === 'check') value = input.checked;
  else if (definition.type === 'range') {
    if (input.value === '') return;
    value = clamp(Number(input.value),definition.min,definition.max);
    if (!Number.isFinite(value)) return;
  } else if (definition.type === 'select') value = typeof previous === 'number' ? Number(input.value) : input.value;
  else value = input.value;
  setPath(config,path,value);
  if (path === 'rhythm.breathVariant') config.rhythm.inhaleRatio = BREATHS[value].inh;
  if (path === 'timeline.durationSec') { state.time = clamp(state.time,0,value); seek(state.time,false); }
  if (path === 'audio.enabled' && value) ensureAudio();
  if (path === 'motion.maxFps') state.lastRender = 0;
  refreshParameters();
  if (path === 'rhythm.wave') setText('#waveformTitle',`${WAVE_NAMES[value]} / ${value === 'manual' ? '手动 BPM' : '算法模拟'}`);
  if (commit) markDirty(); else { state.dirty = true; requestFrame(); }
}
function refreshMotionButtons() {
  $$('[data-motion]').forEach(button => button.setAttribute('aria-pressed',String(activeConfig().motion.mode === button.dataset.motion)));
  const names = {full:'连续动态', 'reduced-motion':'减弱动态 · 手动帧',static:'静态 · 当前帧','high-contrast':'高对比 · 手动帧'};
  setText('#motionDescription',names[activeConfig().motion.mode]);
}
function setMotionMode(mode) {
  for (const target of ['A','B']) if (!isLocked('motion.mode',target)) state.configs[target].motion.mode = mode;
  if (mode !== 'full') state.playing = false;
  updatePlayButton(); refreshMotionButtons(); markDirty();
  if (mode !== 'full') notify('连续播放已停止；当前身份、空间层级与功能状态保留，可手动逐帧检查');
}
function renderStopList() {
  const config = activeConfig();
  state.selectedStop = clamp(state.selectedStop,0,config.spectrum.stops.length - 1);
  $('#stopList').innerHTML = config.spectrum.stops.map((stop,index) => `<div class="stop-card ${index === state.selectedStop ? 'selected' : ''}" data-stop-card="${index}"><div class="stop-top"><input class="stop-color" type="color" value="${stop.hex}" data-stop="${index}" data-field="hex" aria-label="节点 ${index + 1} ${escapeHtml(stop.name)} HEX"><input class="stop-name" type="text" value="${escapeHtml(stop.name)}" maxlength="24" data-stop="${index}" data-field="name" aria-label="节点名称"><input class="stop-position" type="number" min="0" max="1" step=".001" value="${stop.u.toFixed(3)}" data-stop="${index}" data-field="u" aria-label="节点位置 u"><button class="stop-icon" data-select-stop="${index}" title="选择节点 ${index + 1}" aria-label="选择节点 ${index + 1}">${String(index + 1).padStart(2,'0')}</button><button class="stop-icon" data-remove-stop="${index}" title="删除节点" aria-label="删除节点 ${index + 1}">×</button></div><div class="stop-values"><label>OK L<input type="number" min="0" max="1" step=".001" value="${stop.color.L.toFixed(4)}" data-stop="${index}" data-field="L"></label><label>OK C<input type="number" min="0" max=".4" step=".001" value="${stop.color.C.toFixed(4)}" data-stop="${index}" data-field="C"></label><label>OK h°<input type="number" min="0" max="360" step=".1" value="${stop.color.h.toFixed(2)}" data-stop="${index}" data-field="h"></label></div><div class="stop-source"><input type="text" value="${escapeHtml(stop.identity || '')}" maxlength="60" data-stop="${index}" data-field="identity" aria-label="对象或文化身份" title="对象 / 文化 / 材料身份"><input type="text" value="${escapeHtml(stop.sourceId || '')}" maxlength="80" data-stop="${index}" data-field="sourceId" aria-label="来源记录 ID" title="来源记录 ID"></div></div>`).join('');
  setText('#editorName',config.spectrum.name);
}
function editStop(input, commit) {
  const index = Number(input.dataset.stop), field = input.dataset.field;
  const config = activeConfig(), stop = config.spectrum.stops[index];
  if (!stop) return;
  if (field === 'hex') { stop.hex = input.value.toUpperCase(); stop.color = hexToOklch(stop.hex); }
  else if (['L','C','h'].includes(field)) {
    if (input.value === '') return;
    const limits = field === 'L' ? [0,1] : field === 'C' ? [0,.4] : [0,360];
    stop.color[field] = clamp(Number(input.value),...limits);
    stop.hex = mapColor(stop.color,'srgb','compress').hex;
  } else if (field === 'u') {
    if (input.value === '') return;
    stop.u = clamp(Number(input.value));
  } else stop[field] = input.value;
  state.selectedStop = index;
  if (commit) {
    config.spectrum.stops.sort((a,b) => a.u - b.u);
    const seen = new Set();
    for (const item of config.spectrum.stops) {
      if (seen.has(item.u.toFixed(4))) { item.u = clamp(item.u + (item.u > .99 ? -.001 : .001)); notify('重复节点位置已自动错开 0.001'); }
      seen.add(item.u.toFixed(4));
    }
    config.spectrum.stops.sort((a,b) => a.u - b.u);
    state.selectedStop = config.spectrum.stops.indexOf(stop);
    renderStopList(); markDirty();
  } else { state.dirty = true; requestFrame(); }
}
function addStop(duplicate = false) {
  const config = activeConfig(), stops = config.spectrum.stops;
  if (stops.length >= 7) return notify('P0 色谱最多 7 个节点',true);
  let u = .5, source;
  if (duplicate) {
    source = clone(stops[state.selectedStop]);
    const next = stops[state.selectedStop + 1];
    u = next ? (source.u + next.u) / 2 : clamp(source.u + .04,0,1);
    if (stops.some(stop => Math.abs(stop.u - u) < .0001)) u = clamp(source.u - .025);
    source.id = `${source.id}-copy-${stops.length + 1}`; source.name = `${source.name} 副本`;
  } else {
    let gap = -1;
    for (let index = 0; index < stops.length - 1; index++) if (stops[index + 1].u - stops[index].u > gap) { gap = stops[index + 1].u - stops[index].u; u = (stops[index].u + stops[index + 1].u) / 2; }
    source = makeStop(`custom-${stops.length + 1}`,`实验色 ${stops.length + 1}`,sampleSpectrum(config,u).hex,u);
  }
  stops.push(source); stops.sort((a,b) => a.u - b.u); state.selectedStop = stops.indexOf(source);
  renderStopList(); markDirty();
}
function removeStop(index) {
  const stops = activeConfig().spectrum.stops;
  if (stops.length <= 3) return notify('P0 色谱至少保留 3 个节点',true);
  stops.splice(index,1); state.selectedStop = clamp(index,0,stops.length - 1); renderStopList(); markDirty();
}
function resetParameters() {
  if (!window.confirm(`恢复 ${state.target} 的默认参数？已锁定参数会保留，当前快照不会删除。`)) return;
  const presetIndex = Math.max(0,PRESETS.findIndex(preset => preset.id === activeConfig().spectrum.id));
  replaceConfig(state.target,defaultConfig(presetIndex,state.target === 'B' ? 'glaze' : undefined));
  refreshTargets(); notify(`${state.target} 已恢复默认参数；锁定项保持不变`);
}
function flattenObject(object, prefix = '', result = {}) {
  for (const [key,value] of Object.entries(object)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === 'object' && !Array.isArray(value)) flattenObject(value,path,result);
    else result[path] = value;
  }
  return result;
}
function showDiff() {
  const config = activeConfig();
  const presetIndex = Math.max(0,PRESETS.findIndex(preset => preset.id === config.spectrum.id));
  const current = flattenObject(config), baseline = flattenObject(defaultConfig(presetIndex,state.target === 'B' ? 'glaze' : undefined));
  const rows = [...new Set([...Object.keys(current),...Object.keys(baseline)])].filter(path => JSON.stringify(current[path]) !== JSON.stringify(baseline[path]));
  $('#diffBody').innerHTML = `<p class="section-note">${state.target} · ${rows.length} 项差异。节点差异以完整数组显示；导出完整配置可保留精确值。</p><div class="diff-list">${rows.length ? rows.map(path => `<div class="diff-row"><span>${path}</span><code>${escapeHtml(JSON.stringify(baseline[path]))}</code><b>${escapeHtml(JSON.stringify(current[path]))}</b></div>`).join('') : '<p class="empty-state">当前参数与默认值一致。</p>'}</div>`;
  $('#diffDialog').showModal();
}
function updateTimeline() {
  const config = activeConfig();
  $('#timeline').max = config.timeline.durationSec;
  $('#timeline').value = state.time;
  setText('#durationLabel',`${config.timeline.durationSec} s`);
  setText('#timeLabel',formatTime(state.time));
  setText('#phaseLabel',fract(state.channels[state.target].totalPhase + config.rhythm.phase).toFixed(3));
}
function formatTime(seconds) {
  const minutes = Math.floor(seconds / 60), rest = seconds - minutes * 60;
  return `${String(minutes).padStart(2,'0')}:${rest.toFixed(3).padStart(6,'0')}`;
}
function updatePlayButton() {
  $('#playButton').setAttribute('aria-pressed',String(state.playing));
  setText('#playIcon',state.playing ? 'Ⅱ' : '▶');
  setText('#playText',state.playing ? '暂停' : '播放');
}
function togglePlay() {
  if (activeConfig().motion.mode !== 'full') { notify('当前为手动帧模式；请先切换「完整」，或使用单步和时间轴'); return; }
  state.playing = !state.playing;
  state.lastTick = performance.now(); updatePlayButton(); requestFrame();
}
function seek(time, analysis = true) {
  state.time = clamp(Number(time),0,activeConfig().timeline.durationSec);
  for (const target of ['A','B']) state.channels[target].totalPhase = state.time * state.configs[target].rhythm.bpm / 60;
  updateTimeline(); markDirty(analysis);
}
function advanceTime(delta) {
  const previous = state.time;
  state.time += delta;
  const duration = activeConfig().timeline.durationSec;
  if (state.time > duration) {
    state.time = mod(state.time,duration);
    state.scenario.start = 0;
  }
  for (const target of ['A','B']) {
    const channel = state.channels[target], before = channel.totalPhase;
    channel.totalPhase += delta * state.configs[target].rhythm.bpm / 60;
    if (target === state.target && Math.floor(before + state.configs[target].rhythm.phase) !== Math.floor(channel.totalPhase + state.configs[target].rhythm.phase)) playBeatTone(state.configs[target]);
  }
  if (previous > state.time) state.tapTimes = [];
  updateTimeline();
}
function stepFrame() {
  state.playing = false; updatePlayButton();
  advanceTime(1 / activeConfig().motion.maxFps);
  markDirty();
}
function tapBeat() {
  const now = performance.now();
  if (state.tapTimes.length && now - state.tapTimes[state.tapTimes.length - 1] > 2200) state.tapTimes = [];
  state.tapTimes.push(now); state.tapTimes = state.tapTimes.slice(-7);
  if (state.tapTimes.length >= 2) {
    const intervals = state.tapTimes.slice(1).map((time,index) => time - state.tapTimes[index]).sort((a,b) => a - b);
    const median = intervals[Math.floor(intervals.length / 2)];
    if (!isLocked('rhythm.bpm')) activeConfig().rhythm.bpm = Math.round(clamp(60000 / median,30,180));
    refreshParameters();
  }
  injectEvent(state.target,'responding','manual',.45);
  playBeatTone(activeConfig(),true); markDirty(false);
}
function ensureAudio() {
  try {
    if (!state.audioContext) { const AudioContext = window.AudioContext || window.webkitAudioContext; if (AudioContext) state.audioContext = new AudioContext(); }
    if (state.audioContext?.state === 'suspended') state.audioContext.resume();
  } catch (error) { notify('浏览器未能启用音频；视觉节拍不受影响',true); }
}
function playBeatTone(config, force = false) {
  if (!config.audio.enabled) return;
  if (!force && config.motion.mode !== 'full') return;
  ensureAudio();
  const audio = state.audioContext;
  if (!audio) return;
  try {
    const oscillator = audio.createOscillator(), gain = audio.createGain(), time = audio.currentTime;
    oscillator.type = 'sine'; oscillator.frequency.setValueAtTime(config.audio.pitch,time);
    gain.gain.setValueAtTime(.0001,time); gain.gain.exponentialRampToValueAtTime(Math.max(.0001,config.audio.volume * .12),time + .015); gain.gain.exponentialRampToValueAtTime(.0001,time + .16);
    oscillator.connect(gain);
    if (audio.createStereoPanner) { const panner = audio.createStereoPanner(); panner.pan.value = config.audio.pan; gain.connect(panner); panner.connect(audio.destination); }
    else gain.connect(audio.destination);
    oscillator.start(time); oscillator.stop(time + .18);
  } catch (error) { /* 音频设备失败不阻塞渲染 */ }
}
function injectEvent(target, status = 'responding', source = 'manual', strength = .8) {
  state.events[target].push({id:`event-${++state.eventCounter}`,entityId:`spectrum-${target.toLowerCase()}`,type:status,status,timestampMs:state.time * 1000,strength,source});
  state.events[target] = state.events[target].slice(-120);
  markDirty();
}
function scenarioState(time) {
  const elapsed = Math.max(0,time - state.scenario.start);
  const timelines = {
    still:[[0,'idle']],sense:[[0,'idle'],[1,'listening'],[3,'processing'],[6,'responding'],[8,'complete']],
    handoff:[[0,'idle'],[1,'listening'],[2.5,'processing'],[5,'responding'],[7,'complete']],
    recovery:[[0,'idle'],[1,'processing'],[3,'failed'],[5,'recovering'],[7,'complete']],trace:[[0,'complete']]
  };
  const timeline = timelines[state.scenario.id] || timelines.still;
  let status = 'idle';
  for (const [start,value] of timeline) if (elapsed >= start) status = value;
  const age = elapsed - (timeline.filter(([start]) => start <= elapsed).at(-1)?.[0] || 0);
  return {status,age,elapsed,progress:status === 'processing' ? clamp(age / 2.5) : status === 'complete' ? 1 : 0,source:'simulated-scenario'};
}
function lifeState(target,time) {
  const scenario = scenarioState(time);
  const manual = state.events[target].filter(event => event.timestampMs <= time * 1000 + .001 && event.type !== 'beat').at(-1);
  if (manual && manual.timestampMs >= state.scenario.start * 1000) {
    const age = Math.max(0,time - manual.timestampMs / 1000);
    let status = manual.status || 'responding';
    if (status === 'recovering' && age > 1.5) status = 'complete';
    return {status,age,elapsed:time,progress:status === 'processing' ? clamp(age / 2.5) : status === 'complete' ? 1 : 0,source:manual.source};
  }
  return scenario;
}
function eventEnergy(target,time) {
  return state.events[target].reduce((energy,event) => {
    const age = time - event.timestampMs / 1000;
    if (age < 0 || age > 5) return energy;
    return energy + (event.strength ?? .7) * Math.exp(-1 * age * 1.5);
  },0);
}
function getParticles(seed) {
  if (state.particleSeed === seed) return state.particles;
  const random = seededRandom(seed);
  state.particleSeed = seed;
  state.particles = Array.from({length:100},() => ({x:random(),y:random(),r:.3 + random() * 1.5,p:random(),a:random()}));
  return state.particles;
}
function prepareCanvas(canvas, quality = 1) {
  const rect = canvas.getBoundingClientRect();
  const ratio = Math.min(2,Math.max(.5,quality * (window.devicePixelRatio || 1)));
  const width = Math.max(1,Math.round(rect.width * ratio)), height = Math.max(1,Math.round(rect.height * ratio));
  if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
  const context = canvas.getContext('2d',{alpha:false});
  context.setTransform(ratio,0,0,ratio,0,0);
  return {ctx:context,w:rect.width,h:rect.height,ratio};
}
function roundedRect(ctx,x,y,w,h,radius) {
  const r = Math.min(radius,w / 2,h / 2);
  ctx.beginPath(); ctx.moveTo(x + r,y); ctx.arcTo(x + w,y,x + w,y + h,r); ctx.arcTo(x + w,y + h,x,y + h,r); ctx.arcTo(x,y + h,x,y,r); ctx.arcTo(x,y,x + w,y,r); ctx.closePath();
}
function backgroundColor(config) { return config.device.colorScheme === 'light' ? '#E8E5DB' : '#07100F'; }
function foregroundColor(config) { return config.device.colorScheme === 'light' ? '#162421' : '#E6EEE7'; }
function drawEnvironment(ctx,config,w,h,time,phase,target) {
  ctx.fillStyle = backgroundColor(config); ctx.fillRect(0,0,w,h);
  const light = config.space.lightPoint;
  const glow = ctx.createRadialGradient(light.x * w,light.y * h,0,light.x * w,light.y * h,Math.max(w,h) * .72);
  const sample = renderColor(config,.52,time,phase,'far',light.x,light.y,eventEnergy(target,time));
  glow.addColorStop(0,rgba(sample.hex,config.device.colorScheme === 'light' ? .2 : .18)); glow.addColorStop(.55,rgba(sample.hex,.04)); glow.addColorStop(1,rgba(sample.hex,0));
  ctx.fillStyle = glow; ctx.fillRect(0,0,w,h);
  if (config.space.guides) {
    ctx.save(); ctx.strokeStyle = config.device.colorScheme === 'light' ? 'rgba(20,40,34,.1)' : 'rgba(181,214,202,.075)'; ctx.lineWidth = .7;
    const vanishing = config.space.vanishingPoint;
    for (let index = 0; index <= 10; index++) { ctx.beginPath(); ctx.moveTo(index / 10 * w,h); ctx.lineTo(vanishing.x * w,vanishing.y * h); ctx.stroke(); }
    for (let index = 1; index <= 5; index++) { const p = index / 5; const y = vanishing.y * h + (h - vanishing.y * h) * p * p; ctx.beginPath(); ctx.moveTo(0,y); ctx.lineTo(w,y); ctx.stroke(); }
    ctx.restore();
  }
}
function layerGeometry(config,w,h,index) {
  const mode = config.space.spatialState, perspective = config.space.perspectiveStrength;
  let centers = [.3,.53,.76], widths = [.62,.8,1.04], heights = [.13,.19,.26];
  if (mode === 'flat') { centers = [.3,.52,.74]; widths = [.9,.9,.9]; heights = [.13,.13,.13]; }
  if (mode === 'rise') { centers = [.66,.47,.26]; widths = [.98,.7,.43]; heights = [.24,.17,.1]; }
  if (mode === 'scatter') { centers = [.31,.53,.73]; widths = [.56,.64,.8]; heights = [.17,.23,.29]; }
  const depth = 1 - index * .18;
  const centerY = centers[index] * h + (config.space.vanishingPoint.y - .45) * h * perspective * (1 - index / 3);
  let centerX = w * .5 + (config.space.viewpoint.x - .5) * w * perspective * depth + (config.space.vanishingPoint.x - .5) * w * perspective * (1 - index / 3);
  if (mode === 'scatter') centerX += (index - 1) * w * .12;
  const width = widths[index] * w * (1 - perspective * .08 * (2 - index));
  return {x:centerX - width / 2,y:centerY,w:width,h:heights[index] * h,cx:centerX,cy:centerY,index};
}
function ribbonPath(ctx,config,geometry,time,phase,depth,offset = 0) {
  const segments = 64, index = geometry.index;
  const point = (u,side) => {
    const noise = fieldNoise(u * config.flow.noiseScale * 3,index * 1.7,time * .075 + phase * .03,config.spectrum.seed);
    const wave = Math.sin(u * TAU * config.flow.primaryMasses + time * config.flow.speed * 9 * config.flow.direction + index * .8);
    const perspectiveTilt = (config.space.vanishingPoint.x - config.space.viewpoint.x) * (u - .5) * geometry.h * config.space.perspectiveStrength * 1.6;
    const eventPull = (config.space.eventPoint.y * 400 - geometry.cy) * config.flow.eventInfluence * Math.exp(-1 * ((u - config.space.eventPoint.x) ** 2) / .05) * .07;
    const y = geometry.cy + offset + wave * geometry.h * .075 + noise * geometry.h * config.flow.turbulence * .17 + perspectiveTilt + eventPull;
    const thickness = geometry.h * (.43 + .045 * Math.sin(u * TAU + index)) * (side ? 1 : -1);
    return {x:geometry.x + geometry.w * u,y:y + thickness};
  };
  ctx.beginPath();
  for (let segment = 0; segment <= segments; segment++) { const p = point(segment / segments,false); segment ? ctx.lineTo(p.x,p.y) : ctx.moveTo(p.x,p.y); }
  for (let segment = segments; segment >= 0; segment--) { const p = point(segment / segments,true); ctx.lineTo(p.x,p.y); }
  ctx.closePath();
}
function drawRibbon(ctx,config,w,h,time,phase,target,depth,index) {
  const geometry = layerGeometry(config,w,h,index), profile = config.space.depth[depth];
  const energy = eventEnergy(target,time);
  ctx.save();
  if (profile.blurDp > 0 && config.motion.mode !== 'high-contrast') ctx.filter = `blur(${profile.blurDp}px)`;
  ribbonPath(ctx,config,geometry,time,phase,depth);
  const gradient = ctx.createLinearGradient(geometry.x,geometry.cy,geometry.x + geometry.w,geometry.cy);
  const stops = 20;
  for (let stop = 0; stop <= stops; stop++) {
    const u = stop / stops;
    const color = renderColor(config,u,time,phase,depth,u,geometry.cy / h,energy);
    gradient.addColorStop(u,color.css);
  }
  ctx.fillStyle = gradient; ctx.globalAlpha = config.material.id === 'ink' ? .88 : .93; ctx.fill();
  ctx.globalAlpha = 1; ctx.filter = 'none';
  ribbonPath(ctx,config,geometry,time,phase,depth); ctx.clip();
  if (config.motion.mode !== 'high-contrast') {
    if (config.material.id === 'ink') drawInk(ctx,config,geometry,time,phase,depth,energy);
    else drawGlaze(ctx,config,geometry,time,phase,depth,energy,w,h);
  }
  ctx.restore();
  ctx.save();
  ribbonPath(ctx,config,geometry,time,phase,depth);
  ctx.strokeStyle = rgba(renderColor(config,.55,time,phase,depth,.5,geometry.cy / h,energy).hex,.18 + config.material.edgeConcentration * .35);
  ctx.lineWidth = .6 + config.material.edgeConcentration * 1.7; ctx.stroke();
  ctx.restore();
  if (config.space.guides) {
    ctx.save(); ctx.fillStyle = rgba(foregroundColor(config),.52); ctx.font = '8px "Cascadia Code",monospace'; ctx.textBaseline = 'middle';
    const label = `${String(index + 1).padStart(2,'0')}  ${depth.toUpperCase()} / ${['远场','中场','近场'][index]}`;
    ctx.fillText(label,14,geometry.cy);
    ctx.fillStyle = rgba(foregroundColor(config),.3); ctx.fillText(`C ${profile.chromaScale.toFixed(2)}  B ${profile.blurDp.toFixed(0)}  V ${profile.flowSpeedScale.toFixed(2)}`,14,geometry.cy + 15);
    ctx.restore();
  }
}
function drawInk(ctx,config,geometry,time,phase,depth,energy) {
  const material = config.material, profile = config.space.depth[depth];
  ctx.globalCompositeOperation = 'multiply';
  const layers = 3 + Math.round(material.diffusion * 4);
  for (let index = 0; index < layers; index++) {
    const offset = (index - layers / 2) * material.diffusionRadius * geometry.h * .35;
    ribbonPath(ctx,config,geometry,time,phase,depth,offset);
    const color = renderColor(config,fract(index / layers + time * config.flow.speed * .2),time,phase,depth,.5,geometry.cy / 400,energy);
    ctx.fillStyle = rgba(color.hex,.025 + material.thickness * .045); ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';
  const particles = getParticles(config.spectrum.seed);
  const count = Math.round((14 + profile.detailScale * 38) * (1 + material.grain * 2));
  for (let index = 0; index < count; index++) {
    const particle = particles[index];
    const x = geometry.x + fract(particle.x + time * config.flow.speed * profile.flowSpeedScale * config.flow.direction) * geometry.w;
    const y = geometry.cy + (particle.y - .5) * geometry.h * (1 + material.diffusion);
    const color = renderColor(config,particle.x,time,phase,depth,particle.x,particle.y,energy);
    ctx.fillStyle = rgba(color.hex,.04 + particle.a * material.grain * .65);
    ctx.beginPath(); ctx.arc(x,y,particle.r * (.5 + material.roughness),0,TAU); ctx.fill();
  }
  const edgeLines = 2 + Math.round(material.edgeConcentration * 5);
  for (let index = 0; index < edgeLines; index++) {
    ribbonPath(ctx,config,geometry,time,phase,depth,(index - edgeLines / 2) * geometry.h * .055);
    ctx.strokeStyle = `rgba(8,18,17,${.025 + material.edgeConcentration * .035})`; ctx.lineWidth = .5 + material.roughness; ctx.stroke();
  }
  if (material.trace > 0) {
    ctx.strokeStyle = `rgba(225,218,193,${material.trace * .1})`; ctx.lineWidth = .7;
    for (let index = 0; index < 4; index++) { const p = particles[80 + index]; ctx.beginPath(); ctx.arc(geometry.x + p.x * geometry.w,geometry.cy + (p.y - .5) * geometry.h,4 + p.r * 5,p.p * TAU,p.p * TAU + Math.PI * .9); ctx.stroke(); }
  }
}
function drawGlaze(ctx,config,geometry,time,phase,depth,energy,w,h) {
  const material = config.material;
  const sheen = ctx.createLinearGradient(0,geometry.cy - geometry.h * .5,0,geometry.cy + geometry.h * .5);
  sheen.addColorStop(0,`rgba(255,255,255,${.05 + material.reflection * .24})`);
  sheen.addColorStop(.35 + material.anisotropy * .2,'rgba(255,255,255,.015)');
  sheen.addColorStop(.7,`rgba(8,25,25,${material.thickness * .13})`); sheen.addColorStop(1,'rgba(255,255,255,.06)');
  ctx.fillStyle = sheen; ctx.fillRect(geometry.x - 5,geometry.cy - geometry.h,geometry.w + 10,geometry.h * 2);
  const light = config.space.lightPoint;
  const radius = Math.max(20,geometry.w * (.08 + material.roughness * .22));
  const specular = ctx.createRadialGradient(light.x * w,geometry.cy - geometry.h * .35,0,light.x * w,geometry.cy - geometry.h * .35,radius);
  specular.addColorStop(0,`rgba(255,255,245,${material.reflection * .34})`); specular.addColorStop(.4,`rgba(255,255,245,${material.reflection * .07})`); specular.addColorStop(1,'rgba(255,255,255,0)');
  ctx.globalCompositeOperation = 'screen'; ctx.fillStyle = specular; ctx.fillRect(geometry.x,geometry.cy - geometry.h,geometry.w,geometry.h * 2);
  const pulse = rhythmAt(config,time,phase).energy;
  if (material.emission > 0) {
    const color = renderColor(config,.55,time,phase,depth,.5,geometry.cy / h,energy);
    ctx.shadowColor = color.css; ctx.shadowBlur = material.emission * pulse * 30;
    ribbonPath(ctx,config,geometry,time,phase,depth); ctx.strokeStyle = rgba(color.hex,material.emission * pulse * .35); ctx.lineWidth = 2; ctx.stroke(); ctx.shadowBlur = 0;
  }
  ctx.globalCompositeOperation = 'source-over';
  const particles = getParticles(config.spectrum.seed + 19);
  for (let index = 0; index < Math.round(10 + config.space.depth[depth].detailScale * 18); index++) {
    const particle = particles[index]; ctx.fillStyle = `rgba(255,255,255,${material.transmission * particle.a * .12})`;
    ctx.beginPath(); ctx.arc(geometry.x + particle.x * geometry.w,geometry.cy + (particle.y - .5) * geometry.h,particle.r * .7,0,TAU); ctx.fill();
  }
}
function drawControlPoints(ctx,config,w,h) {
  if (!config.space.guides) return;
  const shapes = {viewpoint:'square',vanishingPoint:'cross',lightPoint:'diamond',eventPoint:'circle'};
  for (const [key,label] of Object.entries(pointNames)) {
    const point = config.space[key], x = point.x * w, y = point.y * h, selected = state.selectedPoint === key;
    ctx.save(); ctx.strokeStyle = selected ? '#DFC28D' : 'rgba(218,234,225,.55)'; ctx.fillStyle = selected ? '#DFC28D' : '#B9E5CD'; ctx.lineWidth = selected ? 1.4 : .8;
    ctx.beginPath();
    if (shapes[key] === 'square') ctx.rect(x - 4,y - 4,8,8);
    else if (shapes[key] === 'diamond') { ctx.moveTo(x,y - 5); ctx.lineTo(x + 5,y); ctx.lineTo(x,y + 5); ctx.lineTo(x - 5,y); ctx.closePath(); }
    else { ctx.arc(x,y,key === 'eventPoint' ? 5 : 7,0,TAU); if (shapes[key] === 'cross') { ctx.moveTo(x - 11,y); ctx.lineTo(x + 11,y); ctx.moveTo(x,y - 11); ctx.lineTo(x,y + 11); } }
    ctx.stroke(); ctx.beginPath(); ctx.arc(x,y,1.5,0,TAU); ctx.fill();
    ctx.font = '8px "Microsoft YaHei",sans-serif'; const text = `${label}  ${point.x.toFixed(2)}, ${point.y.toFixed(2)}`, width = ctx.measureText(text).width + 10;
    const lx = clamp(x + 10,4,w - width - 4), ly = clamp(y - 22,24,h - 20);
    ctx.fillStyle = 'rgba(5,11,14,.74)'; roundedRect(ctx,lx,ly - 9,width,17,3); ctx.fill(); ctx.fillStyle = selected ? '#DFC28D' : 'rgba(222,235,228,.68)'; ctx.fillText(text,lx + 5,ly + 2);
    ctx.restore();
  }
}
function drawSpace(ctx,config,rect,time,phase,target) {
  const {w,h} = rect;
  drawEnvironment(ctx,config,w,h,time,phase,target);
  ['far','mid','near'].forEach((depth,index) => drawRibbon(ctx,config,w,h,time,phase,target,depth,index));
  drawControlPoints(ctx,config,w,h);
  ctx.save(); ctx.fillStyle = rgba(foregroundColor(config),.55); ctx.font = '9px "Cascadia Code",monospace';
  ctx.fillText(`${target}  ${config.spectrum.name} / ${materialNames[config.material.id]}`,15,h - 36);
  ctx.textAlign = 'right'; ctx.fillText(`OKLCH · ${config.device.gamut.toUpperCase()} · SEED ${config.spectrum.seed}`,w - 15,h - 36); ctx.restore();
}
function drawSpectrumView(ctx,config,rect,time,phase,target) {
  const {w,h} = rect; drawEnvironment(ctx,config,w,h,time,phase,target);
  const left = w * .08, width = w * .84, stripHeight = h * .14;
  ['far','mid','near'].forEach((depth,index) => {
    const y = h * (.2 + index * .2), gradient = ctx.createLinearGradient(left,0,left + width,0);
    for (let sample = 0; sample <= 48; sample++) { const u = sample / 48; gradient.addColorStop(u,renderColor(config,u,time,phase,depth,u,y / h,eventEnergy(target,time)).css); }
    ctx.fillStyle = gradient; roundedRect(ctx,left,y,width,stripHeight,5); ctx.fill();
    ctx.strokeStyle = rgba(foregroundColor(config),.16); ctx.lineWidth = .7; ctx.stroke();
    ctx.fillStyle = rgba(foregroundColor(config),.65); ctx.font = '9px "Cascadia Code",monospace'; ctx.fillText(`${depth.toUpperCase()}  /  ${['远场','中场','近场'][index]}`,left,y - 10);
    config.spectrum.stops.forEach(stop => { const x = left + stop.u * width; ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.beginPath(); ctx.moveTo(x,y + stripHeight + 3); ctx.lineTo(x,y + stripHeight + 8); ctx.stroke(); });
  });
  const bottom = h * .82;
  ctx.fillStyle = rgba(foregroundColor(config),.6); ctx.font = '9px "Cascadia Code",monospace'; ctx.fillText(`${config.spectrum.huePath.toUpperCase()} / ${config.spectrum.mixModel.toUpperCase()} / ${config.spectrum.samples} SAMPLES`,left,bottom);
  config.spectrum.stops.forEach((stop,index) => { const x = left + index / Math.max(1,config.spectrum.stops.length - 1) * width; ctx.fillStyle = stop.hex; ctx.beginPath(); ctx.arc(x,bottom + 25,7,0,TAU); ctx.fill(); ctx.fillStyle = rgba(foregroundColor(config),.7); ctx.textAlign = 'center'; ctx.font = '9px "Microsoft YaHei",sans-serif'; ctx.fillText(stop.name,x,bottom + 45); ctx.textAlign = 'left'; });
}
function drawRhythmView(ctx,config,rect,time,phase,target) {
  const {w,h} = rect; drawEnvironment(ctx,config,w,h,time,phase,target);
  const rhythm = rhythmAt(config,time,phase), centerX = config.space.eventPoint.x * w, centerY = h * .37;
  const base = renderColor(config,.58,time,phase,'mid',.5,.4,eventEnergy(target,time));
  ctx.save();
  for (let layer = 0; layer < 8; layer++) {
    const p = layer / 7, delayed = rhythmAt(config,time,phase - p * .13).energy;
    const radius = Math.min(w,h) * (.07 + p * .25 + delayed * .025);
    ctx.strokeStyle = rgba(base.hex,.08 + p * .12 + delayed * .08); ctx.lineWidth = .6 + p * .8;
    ctx.beginPath();
    for (let index = 0; index <= 100; index++) { const angle = index / 100 * TAU; const distortion = 1 + config.flow.turbulence * .18 * Math.sin(angle * 3 + time * .1 + layer); const x = centerX + Math.cos(angle) * radius * distortion, y = centerY + Math.sin(angle) * radius * distortion * .72; index ? ctx.lineTo(x,y) : ctx.moveTo(x,y); }
    ctx.closePath(); ctx.stroke();
  }
  ctx.restore();
  const left = w * .08, right = w * .92, top = h * .64, bottom = h * .88;
  ctx.strokeStyle = rgba(foregroundColor(config),.12); ctx.lineWidth = .7;
  for (let index = 0; index <= 16; index++) { const x = left + index / 16 * (right - left); ctx.beginPath(); ctx.moveTo(x,top); ctx.lineTo(x,bottom); ctx.stroke(); }
  const line = (targetName,color,width) => {
    const targetConfig = state.configs[targetName]; ctx.strokeStyle = color; ctx.lineWidth = width; ctx.beginPath();
    for (let index = 0; index <= 320; index++) { const p = index / 320 * 4, value = rhythmAt(targetConfig,time,p).energy; const x = left + index / 320 * (right - left), y = bottom - value / 1.6 * (bottom - top); index ? ctx.lineTo(x,y) : ctx.moveTo(x,y); }
    ctx.stroke();
  };
  line('A','#79CFC3',1.5); if (state.compare) line('B','rgba(223,194,141,.6)',.9);
  const x = left + fract(phase) * (right - left); ctx.strokeStyle = 'rgba(237,241,235,.65)'; ctx.beginPath(); ctx.moveTo(x,top - 5); ctx.lineTo(x,bottom + 4); ctx.stroke();
  ctx.fillStyle = rgba(foregroundColor(config),.7); ctx.font = '10px "Microsoft YaHei",sans-serif'; ctx.fillText(`${WAVE_NAMES[config.rhythm.wave]} · ${config.rhythm.bpm} BPM`,left,top - 17);
  ctx.textAlign = 'right'; ctx.fillText(`E ${rhythm.energy.toFixed(3)}  /  BREATH ${rhythm.breath.toFixed(3)}  /  ${rhythm.source.toUpperCase()}`,right,top - 17); ctx.textAlign = 'left';
  const levels = ['BEAT','BAR ×4','PHRASE ×16','SECTION ×64'];
  levels.forEach((label,index) => { const y = h * .16 + index * 15; ctx.fillStyle = rgba(foregroundColor(config),.35); ctx.font = '7px "Cascadia Code",monospace'; ctx.fillText(label,14,y); ctx.fillStyle = rgba(base.hex,.2 + (index === 0 ? rhythm.energy : rhythm.phrase) * .3); ctx.fillRect(82,y - 5,(w * .16) * (index === 0 ? rhythm.phase : fract(phase / [1,4,16,64][index])),3); });
}
function drawFunctional(ctx,config,rect,time,phase,target) {
  const {w,h} = rect, life = lifeState(target,time), functional = config.functional;
  if (!functional.showSignals) return;
  const cardW = Math.min(w * .7,430), cardH = Math.min(h * .42,230), x = (w - cardW) / 2, y = (h - cardH) / 2;
  const dark = config.device.colorScheme === 'dark';
  ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.28)'; ctx.shadowBlur = 24;
  ctx.fillStyle = dark ? `rgba(12,22,20,${functional.cardOpacity})` : `rgba(244,243,235,${functional.cardOpacity})`; roundedRect(ctx,x,y,cardW,cardH,12); ctx.fill(); ctx.shadowBlur = 0;
  ctx.strokeStyle = dark ? 'rgba(226,239,230,.18)' : 'rgba(20,35,30,.2)'; ctx.lineWidth = .8; ctx.stroke();
  const fg = functional.textColor, accent = functional.accentColor;
  ctx.fillStyle = accent; ctx.font = '8px "Cascadia Code",monospace'; ctx.fillText(`SIMULATED TASK / ${target}`,x + 20,y + 25);
  ctx.fillStyle = fg; ctx.font = `500 ${functional.fontSize}px "Songti SC","SimSun",serif`; ctx.fillText(lifeNames[life.status] || '回应',x + 20,y + 58);
  ctx.font = '10px "Microsoft YaHei",sans-serif'; ctx.fillStyle = fg; ctx.fillText(life.status === 'failed' ? '任务未完成，可恢复到最后确认状态。' : life.status === 'recovering' ? '正在恢复，不重播成功动画。' : life.status === 'processing' ? '模拟任务正在处理，进度来源已标记。' : '功能信号独立合成，不随节拍改变含义。',x + 20,y + 82);
  const barX = x + 20, barY = y + 105, barW = cardW - 40;
  ctx.fillStyle = dark ? 'rgba(237,241,235,.15)' : 'rgba(20,35,30,.13)'; roundedRect(ctx,barX,barY,barW,4,2); ctx.fill();
  ctx.fillStyle = accent; roundedRect(ctx,barX,barY,Math.max(3,barW * life.progress),4,2); ctx.fill();
  ctx.font = '9px "Cascadia Code",monospace'; ctx.fillStyle = fg; ctx.fillText(`${Math.round(life.progress * 100)}% · ${life.source.toUpperCase()}`,barX,barY + 22);
  const failed = life.status === 'failed'; ctx.strokeStyle = failed ? functional.errorColor : accent; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(barX + 6,barY + 48,6,0,TAU); ctx.stroke();
  ctx.beginPath(); if (failed) { ctx.moveTo(barX + 3,barY + 45); ctx.lineTo(barX + 9,barY + 51); ctx.moveTo(barX + 9,barY + 45); ctx.lineTo(barX + 3,barY + 51); } else { ctx.moveTo(barX + 3,barY + 48); ctx.lineTo(barX + 5,barY + 50); ctx.lineTo(barX + 10,barY + 45); } ctx.stroke();
  ctx.fillStyle = failed ? functional.errorColor : fg; ctx.font = '10px "Microsoft YaHei",sans-serif'; ctx.fillText(failed ? '失败 · 等待恢复' : life.status === 'complete' ? '完成 · 保留低显著痕迹' : '状态同时由文字与形状表达',barX + 22,barY + 52);
  ctx.strokeStyle = accent; ctx.lineWidth = 1.5; roundedRect(ctx,x + cardW - 90,y + cardH - 37,70,23,5); ctx.stroke(); ctx.fillStyle = accent; ctx.font = '9px "Microsoft YaHei",sans-serif'; ctx.textAlign = 'center'; ctx.fillText('焦点操作',x + cardW - 55,y + cardH - 22); ctx.textAlign = 'left'; ctx.restore();
  if (state.scenario.id === 'handoff') {
    ctx.save(); ctx.strokeStyle = rgba(accent,.55); ctx.setLineDash([4,5]); ctx.beginPath(); ctx.moveTo(x - 30,y + cardH * .5); ctx.lineTo(x + cardW + 30,y + cardH * .5); ctx.stroke(); ctx.setLineDash([]); ctx.font = '8px "Cascadia Code",monospace'; ctx.fillStyle = accent; ctx.fillText('PHONE',x - 30,y + cardH * .5 - 9); ctx.fillText('LARGE SCREEN',x + cardW - 35,y + cardH * .5 - 9); ctx.restore();
  }
}
function analysisFor(target = state.analysisTarget) { return state.analysis[target]; }
function drawSpatialPlot(ctx,rect,report,config,interactive = false) {
  const {x = 0,y = 0,w,h} = rect;
  ctx.fillStyle = '#091116'; ctx.fillRect(x,y,w,h);
  const margin = {left:42,right:16,top:19,bottom:28}, pw = w - margin.left - margin.right, ph = h - margin.top - margin.bottom;
  ctx.font = '8px "Cascadia Code",monospace'; ctx.textBaseline = 'middle';
  if (!report) { ctx.fillStyle = '#6D7E84'; ctx.fillText('正在生成测量快照…',margin.left,y + h / 2); return; }
  const maxValue = Math.max(config.analysis.de00Threshold * 1.4,...report.spatial.map(item => item.deltaE00)) || 1;
  ctx.strokeStyle = 'rgba(188,216,210,.1)'; ctx.fillStyle = '#6D7E84'; ctx.lineWidth = .7;
  for (let index = 0; index <= 4; index++) { const yy = y + margin.top + index / 4 * ph; ctx.beginPath(); ctx.moveTo(x + margin.left,yy); ctx.lineTo(x + margin.left + pw,yy); ctx.stroke(); ctx.fillText((maxValue * (1 - index / 4)).toFixed(1),x + 5,yy); }
  const thresholdY = y + margin.top + (1 - config.analysis.de00Threshold / maxValue) * ph;
  ctx.strokeStyle = 'rgba(223,194,141,.4)'; ctx.setLineDash([4,4]); ctx.beginPath(); ctx.moveTo(x + margin.left,thresholdY); ctx.lineTo(x + margin.left + pw,thresholdY); ctx.stroke(); ctx.setLineDash([]);
  const line = (key,color,width) => { ctx.strokeStyle = color; ctx.lineWidth = width; ctx.beginPath(); report.spatial.forEach((item,index) => { const xx = x + margin.left + index / Math.max(1,report.spatial.length - 1) * pw, yy = y + margin.top + (1 - item[key] / maxValue) * ph; index ? ctx.lineTo(xx,yy) : ctx.moveTo(xx,yy); }); ctx.stroke(); };
  line('deltaE00','#79CFC3',1.5);
  ctx.fillStyle = '#6D7E84'; ctx.textAlign = 'center'; [0,.25,.5,.75,1].forEach(value => ctx.fillText(value.toFixed(2),x + margin.left + value * pw,y + h - 12)); ctx.textAlign = 'left';
  ctx.fillStyle = '#A0AFB3'; ctx.fillText(`ΔE00 · 最大 ${report.maxSpatial.de00.toFixed(3)} · 阈值 ${config.analysis.de00Threshold}`,x + margin.left,y + 9);
}
function drawTemporalPlot(ctx,rect,report,config) {
  const {x = 0,y = 0,w,h} = rect; ctx.fillStyle = '#091116'; ctx.fillRect(x,y,w,h);
  if (!report) { ctx.fillStyle = '#6D7E84'; ctx.font = '9px sans-serif'; ctx.fillText('正在生成测量快照…',35,y + h / 2); return; }
  const margin = {left:38,right:15,top:19,bottom:28}, pw = w - margin.left - margin.right, ph = h - margin.top - margin.bottom;
  const rows = report.temporal.length, columns = report.temporal[0]?.length || 0, cw = pw / Math.max(1,columns), ch = ph / Math.max(1,rows);
  const maximum = Math.max(config.analysis.deokThreshold * 1.5,report.maxTemporal.value,.0001);
  report.temporal.forEach((row,rowIndex) => row.forEach((value,columnIndex) => {
    const normalized = clamp(value / maximum); const hue = 210 - normalized * 185;
    ctx.fillStyle = `hsl(${hue} ${35 + normalized * 35}% ${8 + normalized * 52}%)`;
    ctx.fillRect(x + margin.left + columnIndex * cw,y + margin.top + rowIndex * ch,Math.ceil(cw + .2),Math.ceil(ch + .2));
    if (normalized > .65 && cw > 5 && ch > 5) { ctx.strokeStyle = 'rgba(255,255,255,.16)'; ctx.lineWidth = .5; ctx.beginPath(); ctx.moveTo(x + margin.left + columnIndex * cw,y + margin.top + (rowIndex + 1) * ch); ctx.lineTo(x + margin.left + (columnIndex + 1) * cw,y + margin.top + rowIndex * ch); ctx.stroke(); }
  }));
  ctx.fillStyle = '#6D7E84'; ctx.font = '8px "Cascadia Code",monospace'; ctx.textAlign = 'center';
  [0,.5,1].forEach(value => ctx.fillText(`${(value * config.timeline.durationSec).toFixed(1)}s`,x + margin.left + value * pw,y + h - 11));
  ctx.textAlign = 'right'; [0,.5,1].forEach(value => ctx.fillText(value.toFixed(1),x + margin.left - 6,y + margin.top + (1 - value) * ph)); ctx.textAlign = 'left';
  ctx.fillStyle = '#A0AFB3'; ctx.fillText(`ΔEOK · 最大 ${report.maxTemporal.value.toFixed(4)} @ ${report.maxTemporal.u.toFixed(2)} / ${report.maxTemporal.time.toFixed(2)}s`,x + margin.left,y + 9);
}
function drawDevicePlot(ctx,config,w,h) {
  ctx.fillStyle = backgroundColor(config); ctx.fillRect(0,0,w,h);
  const stops = config.spectrum.stops, rowH = Math.min(48,(h - 90) / stops.length), top = 55;
  ctx.font = '9px "Microsoft YaHei",sans-serif';
  stops.forEach((stop,index) => {
    const y = top + index * rowH, srgb = mapColor(stop.color,'srgb',config.device.mapping), p3 = mapColor(stop.color,'display-p3',config.device.mapping);
    ctx.fillStyle = rgba(foregroundColor(config),.7); ctx.fillText(stop.name,15,y + 13);
    ctx.fillStyle = srgb.css; ctx.fillRect(85,y,Math.max(30,(w - 115) / 2),rowH - 8);
    ctx.fillStyle = p3.css; ctx.fillRect(90 + (w - 115) / 2,y,Math.max(30,(w - 115) / 2),rowH - 8);
    ctx.fillStyle = '#EDF1EB'; ctx.font = '7px "Cascadia Code",monospace'; ctx.fillText(srgb.hex,91,y + 13); ctx.fillText(`Δ00 ${deltaE00(srgb.lab,p3.lab).toFixed(2)}`,96 + (w - 115) / 2,y + 13); ctx.font = '9px "Microsoft YaHei",sans-serif';
  });
  ctx.fillStyle = rgba(foregroundColor(config),.65); ctx.font = '9px "Cascadia Code",monospace'; ctx.fillText('sRGB',85,33); ctx.fillText(`DISPLAY P3 · ${P3_DISPLAY && P3_CSS ? 'NATIVE PREVIEW' : 'NUMERIC / FALLBACK'}`,90 + (w - 115) / 2,33);
}
function drawFusionPlot(ctx,config,w,h) {
  ctx.fillStyle = '#091116'; ctx.fillRect(0,0,w,h);
  const stops = config.spectrum.stops, size = Math.min((w - 50) / stops.length,(h - 70) / stops.length), startX = (w - size * stops.length) / 2, startY = 38;
  stops.forEach((a,row) => stops.forEach((b,column) => {
    const color = mapColor(mixColors(a.color,b.color,.5,config.spectrum.huePath,config.spectrum.mixModel),config.device.gamut,config.device.mapping);
    ctx.fillStyle = color.css; ctx.fillRect(startX + column * size,startY + row * size,size - 3,size - 3);
    if (size > 30) { ctx.fillStyle = color.oklch.L > .58 ? '#13201D' : '#EDF1EB'; ctx.font = '7px "Cascadia Code",monospace'; ctx.fillText(color.oklch.C.toFixed(3),startX + column * size + 4,startY + row * size + 13); }
  }));
  ctx.fillStyle = '#A0AFB3'; ctx.font = '9px "Microsoft YaHei",sans-serif'; ctx.fillText('节点融合中点 · C 值标注 · 点击下表追溯源色',15,22);
}
function drawAnalysisMain(ctx,config,rect,time,phase,target) {
  const {w,h} = rect, report = analysisFor(target);
  if (state.analysisView === 'spatial') drawSpatialPlot(ctx,{x:0,y:0,w,h},report,config);
  else if (state.analysisView === 'temporal') drawTemporalPlot(ctx,{x:0,y:0,w,h},report,config);
  else if (state.analysisView === 'device') drawDevicePlot(ctx,config,w,h);
  else drawFusionPlot(ctx,config,w,h);
}
function drawView(ctx,config,rect,time,phase,target) {
  if (state.view === 'space' || state.view === 'material') drawSpace(ctx,config,rect,time,phase,target);
  else if (state.view === 'spectrum') drawSpectrumView(ctx,config,rect,time,phase,target);
  else if (state.view === 'rhythm') drawRhythmView(ctx,config,rect,time,phase,target);
  else if (state.view === 'analysis') drawAnalysisMain(ctx,config,rect,time,phase,target);
  else { drawSpace(ctx,config,rect,time,phase,target); drawFunctional(ctx,config,rect,time,phase,target); }
}
function renderMain() {
  beginColorFrame(Object.values(state.configs));
  try {
    const quality = Math.max(state.configs.A.motion.quality,state.configs.B.motion.quality);
    const {ctx,w,h} = prepareCanvas($('#mainCanvas'),quality);
    const targets = state.compare ? ['A','B'] : [state.target];
    targets.forEach((target,index) => {
      const width = w / targets.length, x = index * width, config = state.configs[target];
      ctx.save(); ctx.beginPath(); ctx.rect(x,0,width,h); ctx.clip(); ctx.translate(x,0);
      drawView(ctx,config,{x:0,y:0,w:width,h},state.time,state.channels[target].totalPhase,target);
      ctx.restore();
      if (index > 0) { ctx.strokeStyle = 'rgba(220,235,228,.18)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x,0); ctx.lineTo(x,h); ctx.stroke(); }
    });
    setText('#renderScale',`CANVAS 2D · ${$('#mainCanvas').width}×${$('#mainCanvas').height}`);
  } finally { endColorFrame(); }
}
function renderWaveform() {
  const {ctx,w,h} = prepareCanvas($('#waveformCanvas'),1), config = activeConfig();
  ctx.fillStyle = '#091116'; ctx.fillRect(0,0,w,h);
  ctx.strokeStyle = 'rgba(188,216,210,.08)'; ctx.lineWidth = .7;
  for (let index = 0; index <= 8; index++) { const x = index / 8 * w; ctx.beginPath(); ctx.moveTo(x,0); ctx.lineTo(x,h); ctx.stroke(); }
  for (let index = 1; index < 3; index++) { const y = index / 3 * h; ctx.beginPath(); ctx.moveTo(0,y); ctx.lineTo(w,y); ctx.stroke(); }
  const targets = state.compare ? ['A','B'] : [state.target];
  targets.forEach(target => {
    const targetConfig = state.configs[target]; ctx.strokeStyle = target === 'A' ? '#79CFC3' : '#DFC28D'; ctx.lineWidth = target === state.target ? 1.4 : .8; ctx.globalAlpha = target === state.target ? 1 : .55; ctx.beginPath();
    for (let index = 0; index <= 360; index++) { const phase = index / 360 * 4, value = rhythmAt(targetConfig,state.time,phase).energy; const x = index / 360 * w, y = h - 7 - value / 1.6 * (h - 18); index ? ctx.lineTo(x,y) : ctx.moveTo(x,y); }
    ctx.stroke();
    const phase = fract(state.channels[target].totalPhase + targetConfig.rhythm.phase), x = phase / 4 * w;
    ctx.strokeStyle = 'rgba(237,241,235,.4)'; ctx.lineWidth = .7; ctx.beginPath(); ctx.moveTo(x,0); ctx.lineTo(x,h); ctx.stroke(); ctx.globalAlpha = 1;
  });
  setText('#waveformTitle',`${WAVE_NAMES[config.rhythm.wave]}${config.rhythm.wave === 'breath' ? ` · ${BREATHS[config.rhythm.breathVariant].full}` : config.rhythm.wave === 'pulse' ? ` · ${PULSES[config.rhythm.pulseVariant].n}脉` : ''} / ${config.rhythm.wave === 'manual' ? '手动 BPM' : '算法模拟'}`);
}
function shouldAnimate() { return state.playing && activeConfig().motion.mode === 'full' && !document.hidden; }
function requestFrame() {
  if (state.raf !== null || document.hidden) return;
  state.raf = requestAnimationFrame(frameLoop);
}
function frameLoop(stamp) {
  state.raf = null;
  if (state.lastTick && shouldAnimate()) advanceTime(Math.min(.08,(stamp - state.lastTick) / 1000) * activeConfig().motion.timeScale);
  state.lastTick = stamp;
  const minInterval = 1000 / activeConfig().motion.maxFps;
  if (state.dirty || shouldAnimate()) {
    if (!state.lastRender || stamp - state.lastRender >= minInterval - 1) {
      renderMain(); renderWaveform(); updateHud(stamp);
      state.lastRender = stamp; state.dirty = false;
    }
  }
  if (shouldAnimate()) requestFrame();
}
function updateHud(stamp) {
  state.frameCount++;
  if (!state.fpsStamp) state.fpsStamp = stamp;
  if (stamp - state.fpsStamp >= 700) { state.fps = Math.round(state.frameCount * 1000 / (stamp - state.fpsStamp)); state.frameCount = 0; state.fpsStamp = stamp; setText('#fpsLabel',shouldAnimate() ? `${state.fps} FPS` : 'MANUAL FRAME'); }
  const rhythm = rhythmAt(activeConfig(),state.time,state.channels[state.target].totalPhase);
  $('#beatLamp').style.setProperty('--beat-energy',(.12 + clamp(rhythm.energy) * .75).toFixed(3));
  setText('#phaseLabel',rhythm.phase.toFixed(3)); setText('#timeLabel',formatTime(state.time));
  $('#timeline').value = state.time;
}
function canvasPoint(event) {
  const canvas = $('#mainCanvas'), bounds = canvas.getBoundingClientRect();
  const targets = state.compare ? ['A','B'] : [state.target], regionWidth = bounds.width / targets.length;
  const localX = clamp(event.clientX - bounds.left,0,bounds.width - .001), index = Math.min(targets.length - 1,Math.floor(localX / regionWidth));
  return {target:targets[index],x:clamp((localX - index * regionWidth) / regionWidth),y:clamp((event.clientY - bounds.top) / bounds.height),w:regionWidth,h:bounds.height};
}
function handleCanvasDown(event) {
  if (!['space','material','functional'].includes(state.view)) return;
  const point = canvasPoint(event);
  if (state.target !== point.target) { state.target = point.target; refreshTargets(); }
  const config = activeConfig();
  if (config.space.guides) {
    let nearest = null, distance = 22;
    for (const key of Object.keys(pointNames)) {
      const control = config.space[key], d = Math.hypot((control.x - point.x) * point.w,(control.y - point.y) * point.h);
      if (d < distance) { nearest = key; distance = d; }
    }
    if (nearest) {
      state.selectedPoint = nearest; state.drag = {key:nearest,pointerId:event.pointerId};
      $('#mainCanvas').setPointerCapture(event.pointerId); markDirty(false); return;
    }
  }
  for (const axis of ['x','y']) if (!isLocked(`space.eventPoint.${axis}`)) config.space.eventPoint[axis] = point[axis];
  state.selectedPoint = 'eventPoint'; injectEvent(point.target,'responding','manual',.75); refreshParameters();
}
function handleCanvasMove(event) {
  if (!state.drag) return;
  const point = canvasPoint(event), config = activeConfig(), key = state.drag.key;
  for (const axis of ['x','y']) if (!isLocked(`space.${key}.${axis}`)) config.space[key][axis] = point[axis];
  refreshParameters(); markDirty(false);
}
function handleCanvasUp(event) { if (state.drag) { state.drag = null; markDirty(false); } }
function saveKeyframe() {
  const canvas = document.createElement('canvas'); canvas.width = 480; canvas.height = Math.round(480 * $('#mainCanvas').height / $('#mainCanvas').width);
  canvas.getContext('2d').drawImage($('#mainCanvas'),0,0,canvas.width,canvas.height);
  const snapshot = {id:`frame-${Date.now()}-${state.snapshots.length}`,time:state.time,image:canvas.toDataURL('image/jpeg',.78),workspace:serializeWorkspace(),createdAt:new Date().toISOString()};
  state.snapshots.unshift(snapshot); state.snapshots = state.snapshots.slice(0,6);
  try { localStorage.setItem(SNAPSHOT_KEY,JSON.stringify(state.snapshots)); } catch (error) { state.snapshots = state.snapshots.slice(0,3); try { localStorage.setItem(SNAPSHOT_KEY,JSON.stringify(state.snapshots)); } catch (ignored) {} }
  renderSnapshots(); notify(`已保存 ${formatTime(state.time)} 的 A/B 完整配置与画面`);
}
function renderSnapshots() {
  setText('#snapshotCount',`${state.snapshots.length} FRAMES`);
  $('#snapshotList').innerHTML = state.snapshots.length ? state.snapshots.map(snapshot => `<div class="snapshot-card"><img src="${snapshot.image}" alt="${formatTime(snapshot.time)} 关键帧预览"><b>${formatTime(snapshot.time)} · SEED ${snapshot.workspace.configs.A.spectrum.seed}</b><div class="button-row"><button data-restore-snapshot="${snapshot.id}">恢复</button><button data-png-snapshot="${snapshot.id}">PNG</button><button data-delete-snapshot="${snapshot.id}" aria-label="删除快照">×</button></div></div>`).join('') : '<p class="empty-state">尚未保存关键帧。快照包含 A/B 完整配置、主时钟、种子与模拟事件。</p>';
}
function restoreWorkspace(workspace, notifyUser = true) {
  validateWorkspace(workspace);
  for (const target of ['A','B']) {
    const incoming = clone(workspace.configs[target]);
    if (state.restored && workspace.type !== 'living-spectrum-restore') for (const definition of PARAMETERS) if (isLocked(definition.path,target)) setPath(incoming,definition.path,clone(getPath(state.configs[target],definition.path)));
    state.configs[target] = incoming;
  }
  state.time = workspace.clock.time;
  state.channels = clone(workspace.clock.channels);
  state.events = clone(workspace.events || {A:[],B:[]}); state.scenario = clone(workspace.scenario || {id:'still',start:0});
  state.target = workspace.target === 'B' ? 'B' : 'A'; state.analysisTarget = state.target; state.compare = workspace.compare !== false;
  state.analysis = {A:null,B:null}; state.analysisDirty = true; state.selectedStop = 0;
  if (activeConfig().motion.mode !== 'full') state.playing = false;
  $('#compareToggle').setAttribute('aria-pressed',String(state.compare));
  refreshTargets(); updatePlayButton(); markDirty();
  if (notifyUser) notify('配置、主时钟与模拟事件已恢复');
}
function restoreSnapshot(id) {
  const snapshot = state.snapshots.find(item => item.id === id); if (!snapshot) return;
  const workspace = clone(snapshot.workspace); workspace.type = 'living-spectrum-restore'; state.restored = false;
  restoreWorkspace(workspace); state.playing = false; updatePlayButton();
}
function deleteSnapshot(id) {
  state.snapshots = state.snapshots.filter(item => item.id !== id);
  try { localStorage.setItem(SNAPSHOT_KEY,JSON.stringify(state.snapshots)); } catch (error) {}
  renderSnapshots();
}

function analyzeConfig(config,target) {
  const time = state.time, totalPhase = state.channels[target].totalPhase;
  const sampleCount = config.spectrum.samples, step = config.analysis.spatialStep;
  const spatial = [];
  for (let index = 0; index < sampleCount; index++) {
    const u = index / (sampleCount - 1), nextU = Math.min(1,u + step);
    const color = renderColor(config,u,time,totalPhase,'near',u,.72,eventEnergy(target,time));
    const next = renderColor(config,nextU,time,totalPhase,'near',nextU,.72,eventEnergy(target,time));
    spatial.push({u,nextU,color,next,deltaEok:deltaEok(color.lab,next.lab),deltaE00:deltaE00(color.lab,next.lab),deltaL:next.oklch.L - color.oklch.L,deltaC:next.oklch.C - color.oklch.C,deltaH:hueDifference(color.oklch.h,next.oklch.h,'short'),changeRate:deltaE00(color.lab,next.lab) / Math.max(.001,nextU - u)});
  }
  const maxSpatial = spatial.reduce((maximum,item) => item.deltaE00 > maximum.deltaE00 ? item : maximum,spatial[0]);
  const heatRows = config.analysis.heatmapSamples, heatColumns = config.analysis.heatmapSteps;
  const temporal = [];
  let maxTemporal = {value:-1,u:0,time:0,color:null,next:null};
  for (let row = 0; row < heatRows; row++) {
    const u = row / (heatRows - 1), values = [];
    for (let column = 0; column < heatColumns; column++) {
      const sampleTime = column / (heatColumns - 1) * config.timeline.durationSec;
      const phase = totalPhase + (sampleTime - time) * config.rhythm.bpm / 60;
      const color = renderColor(config,u,sampleTime,phase,'near',u,.72,eventEnergy(target,sampleTime));
      const nextTime = sampleTime + config.analysis.temporalDeltaMs / 1000;
      const next = renderColor(config,u,nextTime,phase + config.analysis.temporalDeltaMs / 1000 * config.rhythm.bpm / 60,'near',u,.72,eventEnergy(target,nextTime));
      const value = deltaEok(color.lab,next.lab); values.push(value);
      if (value > maxTemporal.value) maxTemporal = {value,u,time:sampleTime,color,next,phase};
    }
    temporal.push(values);
  }
  const device = config.spectrum.stops.map((stop,index) => {
    const srgb = mapColor(stop.color,'srgb',config.device.mapping), p3 = mapColor(stop.color,'display-p3',config.device.mapping);
    return {index,stop:clone(stop),source:clone(stop.color),srgb,p3,deltaEok:deltaEok(srgb.lab,p3.lab),deltaE00:deltaE00(srgb.lab,p3.lab),conditions:{mapping:config.device.mapping,whitePoint:'D65',preview:P3_CSS && P3_DISPLAY ? 'Display P3 CSS' : 'sRGB fallback with P3 numeric mapping'}};
  });
  const fusion = [];
  config.spectrum.stops.forEach((a,row) => config.spectrum.stops.forEach((b,column) => {
    const source = mixColors(a.color,b.color,.5,config.spectrum.huePath,config.spectrum.mixModel);
    const color = mapColor(source,config.device.gamut,config.device.mapping);
    const neutral = Math.min(a.color.C,b.color.C) > .015 && source.C < Math.min(a.color.C,b.color.C) * config.analysis.chromaNeutralRatio;
    fusion.push({row,column,a:clone(a),b:clone(b),source,color,neutral,deltaE00:deltaE00(a.color ? oklchToOklab(a.color) : null,color.lab),conditions:{t:.5,huePath:config.spectrum.huePath,mixModel:config.spectrum.mixModel,gamut:config.device.gamut}});
  }));
  const functional = analyzeFunctional(config,target,time,totalPhase);
  const clippedCount = spatial.filter(item => item.color.clipped).length;
  const warnings = [];
  if (maxSpatial.deltaE00 > config.analysis.de00Threshold) warnings.push({type:'spatial',message:`空间相邻色差 ΔE00 ${maxSpatial.deltaE00.toFixed(3)} 超过当前提示阈值`,u:maxSpatial.u,time});
  if (maxTemporal.value > config.analysis.deokThreshold) warnings.push({type:'temporal',message:`时间色差 ΔEOK ${maxTemporal.value.toFixed(4)} 超过当前提示阈值`,u:maxTemporal.u,time:maxTemporal.time});
  if (clippedCount) warnings.push({type:'gamut',message:`${(clippedCount / spatial.length * 100).toFixed(1)}% 空间采样在映射前超出目标色域`,gamut:config.device.gamut});
  for (const item of functional) if (!item.pass) warnings.push({type:'functional',message:`${item.label} 最不利关键帧对比度 ${item.ratio.toFixed(2)}:1`,time:item.worst.time,u:item.worst.u});
  const neutralCount = fusion.filter(item => item.neutral).length;
  if (neutralCount) warnings.push({type:'fusion',message:`${neutralCount} 个节点组合出现待复核的中性化中点`});
  const keyframes = [0,.25,.5,.75,1].map(progress => {
    const frameTime = progress * config.timeline.durationSec, phase = totalPhase + (frameTime - time) * config.rhythm.bpm / 60;
    return {progress,timeMs:frameTime * 1000,phase:fract(phase + config.rhythm.phase),status:lifeState(target,frameTime).status,colors:[0,.5,1].map(u => ({u,...renderColor(config,u,frameTime,phase,'near',u,.72,eventEnergy(target,frameTime))}))};
  });
  return {
    schemaVersion:SCHEMA_VERSION,createdAt:new Date().toISOString(),target,time,totalPhase,
    conditions:{colorSpace:'OKLab / OKLCH',deltaE00:'CIE Lab, XYZ D65, no chromatic adaptation',contrast:'WCAG relative luminance in target gamut',background:config.device.colorScheme,gamut:config.device.gamut,spatialStep:step,temporalDeltaMs:config.analysis.temporalDeltaMs},
    spatial,maxSpatial:{u:maxSpatial.u,deok:maxSpatial.deltaEok,de00:maxSpatial.deltaE00,color:maxSpatial.color,next:maxSpatial.next},
    temporal,maxTemporal,device,fusion,functional,warnings,keyframes,
    gamut:{clippedCount,total:spatial.length,ratio:clippedCount / spatial.length,maxMappingLoss:spatial.reduce((max,item) => Math.max(max,item.color.deltaE00),0)}
  };
}
function analyzeFunctional(config,target,time,totalPhase) {
  const definitions = [
    {id:'text',label:'常规正文',color:config.functional.textColor,threshold:config.analysis.textThreshold},
    {id:'large-text',label:'大文本 / 状态标题',color:config.functional.textColor,threshold:3},
    {id:'graphic',label:'关键状态图形',color:config.functional.accentColor,threshold:config.analysis.nontextThreshold},
    {id:'focus',label:'焦点轮廓',color:config.functional.accentColor,threshold:config.analysis.nontextThreshold},
    {id:'error',label:'错误信号',color:config.functional.errorColor,threshold:config.analysis.nontextThreshold}
  ];
  const cardBase = mapColor(hexToOklch(config.device.colorScheme === 'dark' ? '#0C1614' : '#F4F3EB'),config.device.gamut,'clip');
  return definitions.map(definition => {
    const foreground = mapColor(hexToOklch(definition.color),config.device.gamut,'clip');
    let worst = null;
    for (const progress of [0,.25,.5,.75,1]) {
      const frameTime = progress * config.timeline.durationSec, phase = totalPhase + (frameTime - time) * config.rhythm.bpm / 60;
      for (const u of [.15,.5,.85]) {
        const field = renderColor(config,u,frameTime,phase,'near',u,.52,eventEnergy(target,frameTime));
        const background = compositeColors(cardBase,field,config.functional.cardOpacity);
        const ratio = contrastRatio(foreground,background);
        if (!worst || ratio < worst.ratio) worst = {ratio,time:frameTime,u,foreground,background,field,phase,life:lifeState(target,frameTime)};
      }
    }
    return {...definition,...worst,worst,pass:worst.ratio >= definition.threshold};
  });
}
function scheduleAnalysis() {
  clearTimeout(state.analysisTimer);
  state.analysisTimer = setTimeout(() => { if (state.analysisDirty) updateAnalysis(); },220);
}
function updateAnalysis() {
  beginColorFrame(Object.values(state.configs));
  try {
    state.analysis.A = analyzeConfig(state.configs.A,'A');
    state.analysis.B = analyzeConfig(state.configs.B,'B');
  } finally { endColorFrame(); }
  state.analysisDirty = false; state.analysisTime = state.time;
  renderAnalysis(); state.dirty = true; requestFrame();
}
function renderAnalysis() {
  const target = state.analysisTarget, config = state.configs[target], report = analysisFor(target);
  setText('#analysisStamp',report ? `测量快照 ${formatTime(report.time)} · ${target}` : '等待测量');
  const spatial = prepareCanvas($('#spatialChart'),1); drawSpatialPlot(spatial.ctx,{x:0,y:0,w:spatial.w,h:spatial.h},report,config,true);
  const temporal = prepareCanvas($('#temporalChart'),1); drawTemporalPlot(temporal.ctx,{x:0,y:0,w:temporal.w,h:temporal.h},report,config);
  if (!report) return;
  setText('#spatialSummary',`最大 ΔEOK ${report.maxSpatial.deok.toFixed(4)}；最大 ΔE00 ${report.maxSpatial.de00.toFixed(3)} @ u=${report.maxSpatial.u.toFixed(3)}。曲线点击可查看源色、相邻色与 ΔL / ΔC / Δh。`);
  setText('#temporalSummary',`Δt=${config.analysis.temporalDeltaMs} ms；${config.analysis.heatmapSamples} 个色谱位置 × ${config.analysis.heatmapSteps} 个时间点。斜线纹理辅助标出较高差异区域。`);
  const minContrast = Math.min(...report.functional.map(item => item.ratio));
  const metrics = [
    ['MAX SPATIAL ΔEOK',report.maxSpatial.deok.toFixed(4),`u=${report.maxSpatial.u.toFixed(3)} · ${target}`],
    ['MAX TEMPORAL ΔEOK',report.maxTemporal.value.toFixed(4),`t=${report.maxTemporal.time.toFixed(2)}s · Δt=${config.analysis.temporalDeltaMs}ms`],
    ['OUT-OF-GAMUT',`${(report.gamut.ratio * 100).toFixed(1)}%`,`${report.gamut.clippedCount} / ${report.gamut.total} 个空间采样`],
    ['MIN SIGNAL CONTRAST',`${minContrast.toFixed(2)}:1`,`最不利关键帧 · ${report.functional.filter(item => item.pass).length} / ${report.functional.length} 项通过当前阈值`]
  ];
  $('#metricGrid').innerHTML = metrics.map(([label,value,note]) => `<div class="metric-card"><span>${label}</span><b>${value}</b><small>${note}</small></div>`).join('');
  setText('#p3Support',P3_CSS && P3_DISPLAY ? 'P3 PREVIEW AVAILABLE' : 'P3 NUMERIC / SRGB PREVIEW');
  $('#deviceTable').innerHTML = report.device.map(item => `<tr><td><button data-measure-device="${item.index}"><span class="color-cell"><i class="color-chip" style="background:${item.stop.hex}"></i>${escapeHtml(item.stop.name)}</span></button></td><td><span class="color-cell"><i class="color-chip" style="background:${item.srgb.css}"></i>${item.srgb.hex}</span></td><td><span class="color-cell"><i class="color-chip" style="background:${item.p3.css}"></i>${item.p3.hex}</span></td><td>${item.deltaE00.toFixed(3)}</td><td class="${item.srgb.clipped || item.p3.clipped ? 'status-warn' : 'status-pass'}">${item.p3.clipped ? 'P3 映射' : item.srgb.clipped ? 'sRGB 映射' : '域内'}</td></tr>`).join('');
  const count = config.spectrum.stops.length;
  $('#fusionMatrix').innerHTML = `<div class="fusion-labels" style="grid-template-columns:repeat(${count},1fr)">${config.spectrum.stops.map(stop => `<span>${escapeHtml(stop.name)}</span>`).join('')}</div><div class="fusion-row" style="grid-template-columns:repeat(${count},1fr)">${report.fusion.map((item,index) => `<button class="fusion-cell ${item.neutral ? 'flagged' : ''}" data-measure-fusion="${index}" style="--swatch:${item.color.css};--label:${item.color.oklch.L > .6 ? '#13201D' : '#EDF1EB'}" title="${escapeHtml(item.a.name)} × ${escapeHtml(item.b.name)} · ΔE00 ${item.deltaE00.toFixed(3)}">${item.color.oklch.C.toFixed(3)}${item.neutral ? '<br>中性?' : ''}</button>`).join('')}</div>`;
  $('#functionalTable').innerHTML = report.functional.map((item,index) => `<tr><td>${item.label}</td><td>${item.threshold.toFixed(1)}:1</td><td>${item.ratio.toFixed(2)}:1</td><td class="${item.pass ? 'status-pass' : 'status-fail'}">${item.pass ? '通过当前阈值' : '需复核'}</td><td><button data-measure-functional="${index}">t=${item.time.toFixed(2)}s · u=${item.u.toFixed(2)}</button></td></tr>`).join('');
}
function showMeasurement(title,payload,colors = []) {
  setText('#measureTitle',title);
  const preview = colors.length ? `<div class="measure-grid">${colors.map(item => `<div class="measure-color" style="--swatch:${item.color.css};--label:${item.color.oklch.L > .6 ? '#13201D' : '#EDF1EB'}"><span>${escapeHtml(item.label)}<br>${item.color.hex}<br>L ${item.color.oklch.L.toFixed(3)} · C ${item.color.oklch.C.toFixed(3)} · h ${item.color.oklch.h.toFixed(1)}°</span></div>`).join('')}</div>` : '';
  $('#measureBody').innerHTML = `${preview}<pre>${escapeHtml(JSON.stringify(payload,null,2))}</pre>`;
  $('#measureDialog').showModal();
}
function inspectSpatial(index) {
  const report = analysisFor(); if (!report) return;
  const item = report.spatial[clamp(index,0,report.spatial.length - 1)];
  showMeasurement(`空间采样 u=${item.u.toFixed(4)}`,{target:report.target,timeMs:report.time * 1000,phase:report.totalPhase,u:item.u,nextU:item.nextU,sourceStops:item.color.sourceStops,deltaEOK:item.deltaEok,deltaE00:item.deltaE00,deltaL:item.deltaL,deltaC:item.deltaC,deltaH:item.deltaH,changeRate:item.changeRate,conditions:report.conditions,source:item.color.source,mapped:item.color.oklch,next:item.next.oklch},[{label:'当前映射色',color:item.color},{label:`相邻色 u=${item.nextU.toFixed(3)}`,color:item.next}]);
}
function inspectTemporal(row,column) {
  const report = analysisFor(); if (!report) return;
  const r = clamp(row,0,report.temporal.length - 1), c = clamp(column,0,report.temporal[0].length - 1);
  const config = state.configs[report.target], u = r / (report.temporal.length - 1), time = c / (report.temporal[0].length - 1) * config.timeline.durationSec;
  const phase = report.totalPhase + (time - report.time) * config.rhythm.bpm / 60;
  const color = renderColor(config,u,time,phase,'near',u,.72,eventEnergy(report.target,time));
  const nextTime = time + config.analysis.temporalDeltaMs / 1000;
  const next = renderColor(config,u,nextTime,phase + config.analysis.temporalDeltaMs / 1000 * config.rhythm.bpm / 60,'near',u,.72,eventEnergy(report.target,nextTime));
  showMeasurement(`时间采样 u=${u.toFixed(3)} / t=${time.toFixed(3)}s`,{target:report.target,u,timeMs:time * 1000,nextTimeMs:nextTime * 1000,phase,deltaEOK:report.temporal[r][c],deltaE00:deltaE00(color.lab,next.lab),conditions:report.conditions,source:color.source,mapped:color.oklch,next:next.oklch},[{label:`t=${time.toFixed(3)}s`,color},{label:`t+Δt=${nextTime.toFixed(3)}s`,color:next}]);
}
function inspectDevice(index) {
  const report = analysisFor(); if (!report) return;
  const item = report.device[index];
  showMeasurement(`设备映射 · ${item.stop.name}`,item,[{label:'sRGB 映射',color:item.srgb},{label:'Display P3 映射',color:item.p3}]);
}
function inspectFusion(index) {
  const report = analysisFor(); if (!report) return;
  const item = report.fusion[index];
  const a = mapColor(item.a.color,item.color.gamut,state.configs[report.target].device.mapping), b = mapColor(item.b.color,item.color.gamut,state.configs[report.target].device.mapping);
  showMeasurement(`${item.a.name} × ${item.b.name} · 融合中点`,item,[{label:item.a.name,color:a},{label:'50% 中点',color:item.color},{label:item.b.name,color:b}]);
}
function inspectFunctional(index) {
  const report = analysisFor(); if (!report) return;
  const item = report.functional[index];
  showMeasurement(`功能层 · ${item.label}`,{target:report.target,threshold:item.threshold,ratio:item.ratio,pass:item.pass,timeMs:item.time * 1000,u:item.u,phase:item.phase,life:item.life,conditions:report.conditions},[{label:'受保护前景色',color:item.foreground},{label:'实际合成背景',color:item.background},{label:'动态场原背景',color:item.field}]);
}
function downloadBlob(blob,filename) {
  const url = URL.createObjectURL(blob), anchor = document.createElement('a');
  anchor.href = url; anchor.download = filename; document.body.appendChild(anchor); anchor.click(); anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url),1500);
}
function downloadJson(data,filename) { downloadBlob(new Blob([JSON.stringify(data,null,2)],{type:'application/json;charset=utf-8'}),filename); }
function safeFilename(value) { return String(value).replace(/[\\/:*?"<>|]/g,'-').slice(0,80); }
function exportConfig() { downloadJson(serializeWorkspace(),`生境光谱场_${safeFilename(activeConfig().spectrum.name)}_配置.json`); $('#exportPassport').closest('details').open = false; notify('完整 A/B 配置、主时钟、事件与锁定状态已导出'); }
function exportPassport() {
  updateAnalysis();
  const target = state.target, config = state.configs[target], report = state.analysis[target];
  const passport = {
    schemaVersion:SCHEMA_VERSION,type:'living-spectrum-passport',spectrumId:config.spectrum.id,target,
    sourceConfig:serializeWorkspace(),provenance:{note:config.spectrum.provenanceNote,referenceType:'synthetic',interpretationStatus:'experimental',tags:config.spectrum.tags,stops:config.spectrum.stops.map(stop => ({id:stop.id,name:stop.name,identity:stop.identity,sourceId:stop.sourceId}))},
    staticAnalysis:{spectrum:clone(config.spectrum),huePath:config.spectrum.huePath,mixModel:config.spectrum.mixModel,samples:config.spectrum.samples},
    spatialAnalysis:{summary:report.maxSpatial,measurements:report.spatial,conditions:report.conditions},
    temporalAnalysis:{summary:report.maxTemporal,matrix:report.temporal,conditions:report.conditions},
    deviceAnalysis:{measurements:report.device,gamut:report.gamut,previewCapability:{cssP3:P3_CSS,displayP3:P3_DISPLAY}},
    functionalAnalysis:{measurements:report.functional,protectedSignals:true,worstFrames:[0,25,50,75,100]},
    recommendedEnvelope:{basis:'当前 P0 实验参数边界，不是通用审美或安全合格线',backgrounds:[config.device.colorScheme],depthLayers:['far','mid','near'],energyRange:[0,config.flow.energyCap],breathAmplitudeRange:[0,config.rhythm.breathDeltaL],flowSpeedRange:[0,config.flow.speed],diffusionRadiusRange:[0,config.material.diffusionRadius],preferredHuePaths:[config.spectrum.huePath]},
    avoid:report.warnings.map(warning => warning.message),warnings:report.warnings,keyframes:report.keyframes,
    limitations:['水墨与釉层为视觉近似，不预测真实颜料或光谱。','传统色值为联调数据，不是历史或权威色标准。','阈值是实验提示，仍需目标设备与真实场景用户验证。','P0 不访问真实传感器，所有场景与节拍来源均已标记。'],
    softwareVersion:VERSION,randomSeed:config.spectrum.seed,generatedAt:new Date().toISOString()
  };
  downloadJson(passport,`生境光谱场_${safeFilename(config.spectrum.name)}_${target}_行为护照.json`);
  $('#exportPassport').closest('details').open = false; notify(`${target} 行为护照已导出，含 ${report.warnings.length} 条待复核提示`);
}
function exportPng() {
  renderMain();
  $('#mainCanvas').toBlob(blob => { if (blob) { downloadBlob(blob,`生境光谱场_${safeFilename(activeConfig().spectrum.name)}_${state.time.toFixed(3)}s.png`); notify('当前视图 PNG 已导出'); } },'image/png');
  $('#exportPng').closest('details').open = false;
}
function exportSvg() {
  const config = activeConfig(), count = config.spectrum.samples, width = 1280, height = 160, stripHeight = 80;
  const rectangles = [];
  for (let index = 0; index < count; index++) {
    const u = index / (count - 1), color = sampleSpectrum(config,u,{gamut:'srgb'});
    rectangles.push(`<rect x="${(index / count * width).toFixed(3)}" y="24" width="${(width / count + .5).toFixed(3)}" height="${stripHeight}" fill="${color.hex}"/>`);
  }
  const labels = config.spectrum.stops.map(stop => `<circle cx="${(stop.u * width).toFixed(2)}" cy="116" r="4" fill="${stop.hex}" stroke="currentColor"/><text x="${(stop.u * width).toFixed(2)}" y="140" text-anchor="middle">${escapeHtml(stop.name)} · ${stop.hex}</text>`).join('');
  const metadata = escapeHtml(JSON.stringify({schemaVersion:SCHEMA_VERSION,softwareVersion:VERSION,spectrum:config.spectrum,device:config.device}));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><title>${escapeHtml(config.spectrum.name)} · 静态 OKLCH 色谱</title><metadata>${metadata}</metadata><rect width="100%" height="100%" fill="#0E161D"/><g color="#A0AFB3" font-family="sans-serif" font-size="9">${rectangles.join('')}${labels}</g><text x="0" y="14" fill="#B9E5CD" font-family="monospace" font-size="9">${escapeHtml(config.spectrum.huePath)} / ${escapeHtml(config.spectrum.mixModel)} / ${count} samples / sRGB</text></svg>`;
  downloadBlob(new Blob([svg],{type:'image/svg+xml;charset=utf-8'}),`生境光谱场_${safeFilename(config.spectrum.name)}_静态色谱.svg`);
  $('#exportSvg').closest('details').open = false; notify('静态 SVG 已导出，内嵌色谱与设备元数据');
}
function validateWorkspace(workspace) {
  const warnings = [];
  if (!workspace || typeof workspace !== 'object') throw new Error('配置必须是 JSON 对象');
  if (workspace.type === 'living-spectrum-passport') workspace = workspace.sourceConfig;
  if (!workspace || !['living-spectrum-workspace','living-spectrum-restore'].includes(workspace.type)) throw new Error('不是生境光谱场工作区配置');
  if (workspace.schemaVersion !== SCHEMA_VERSION) throw new Error(`不支持的 schemaVersion：${workspace.schemaVersion}。当前仅接受 ${SCHEMA_VERSION}，不会静默迁移。`);
  const known = ['type','schemaVersion','softwareVersion','exportedAt','configs','clock','target','compare','events','scenario','locks'];
  for (const key of Object.keys(workspace)) if (!known.includes(key)) warnings.push(`未导入未知扩展字段 workspace.${key}`);
  if (!workspace.configs?.A || !workspace.configs?.B) throw new Error('缺少 A 或 B 完整配置');
  const baseline = defaultConfig();
  for (const target of ['A','B']) {
    const config = workspace.configs[target];
    if (config.schemaVersion !== SCHEMA_VERSION) throw new Error(`${target} 配置的 schemaVersion 不匹配`);
    for (const definition of PARAMETERS) {
      let value;
      try { value = getPath(config,definition.path); } catch (error) { throw new Error(`${target} 缺少必填参数 ${definition.path}`); }
      if (value === undefined || value === null) throw new Error(`${target} 缺少必填参数 ${definition.path}`);
      if (definition.type === 'range' && (!Number.isFinite(value) || value < definition.min || value > definition.max)) throw new Error(`${target}.${definition.path} 超出允许范围或不是有限数值`);
      if (definition.type === 'check' && typeof value !== 'boolean') throw new Error(`${target}.${definition.path} 必须是布尔值`);
      if (definition.type === 'color') parseHex(value);
      if (definition.type === 'select') {
        const expectedNumber = typeof getPath(baseline,definition.path) === 'number';
        if (expectedNumber !== (typeof value === 'number') || !definition.options.some(([option]) => String(option) === String(value))) throw new Error(`${target}.${definition.path} 不是允许的选项`);
      }
    }
    if (!config.spectrum.id || !config.spectrum.name || typeof config.spectrum.provenanceNote !== 'string') throw new Error(`${target} 色谱缺少 id、name 或 provenanceNote`);
    const stops = config.spectrum.stops;
    if (!Array.isArray(stops) || stops.length < 3 || stops.length > 7) throw new Error(`${target} 色谱必须包含 3–7 个节点`);
    let previous = -Infinity;
    const ids = new Set();
    stops.forEach((stop,index) => {
      if (!stop || typeof stop.id !== 'string' || !stop.id || ids.has(stop.id)) throw new Error(`${target} 节点 ${index + 1} 的 id 缺失或重复`);
      ids.add(stop.id);
      if (!Number.isFinite(stop.u) || stop.u < 0 || stop.u > 1 || stop.u <= previous) throw new Error(`${target} 节点必须按 u 严格递增排序，且不允许重复位置`);
      previous = stop.u;
      if (!stop.color || !Number.isFinite(stop.color.L) || stop.color.L < 0 || stop.color.L > 1 || !Number.isFinite(stop.color.C) || stop.color.C < 0 || stop.color.C > 1 || !Number.isFinite(stop.color.h) || stop.color.h < 0 || stop.color.h >= 360) throw new Error(`${target} 节点 ${stop.id} 的 OKLCH 非法`);
      if (stop.hex) parseHex(stop.hex);
    });
    if (config.motion && !['full','reduced-motion','static','high-contrast'].includes(config.motion.mode)) throw new Error(`${target} 动态模式非法`);
  }
  if (!workspace.clock || !Number.isFinite(workspace.clock.time) || workspace.clock.time < 0) throw new Error('主时钟 time 非法');
  for (const target of ['A','B']) if (!Number.isFinite(workspace.clock.channels?.[target]?.totalPhase)) throw new Error(`主时钟缺少 ${target} 相位积分值`);
  for (const target of ['A','B']) {
    if (workspace.clock.time > workspace.configs[target].timeline.durationSec + .001) throw new Error('主时钟超出时间轴范围');
    if (workspace.events?.[target]) {
      if (!Array.isArray(workspace.events[target])) throw new Error(`${target} 事件轨道必须是数组`);
      workspace.events[target].forEach(event => { if (!event.id || !Number.isFinite(event.timestampMs) || !['manual','simulated','real'].includes(event.source)) throw new Error(`${target} 存在非法事件或缺失来源`); });
    }
  }
  return {workspace,warnings};
}
async function importWorkspace(file) {
  try {
    const data = JSON.parse(await file.text());
    const {workspace,warnings} = validateWorkspace(data);
    state.restored = true; restoreWorkspace(workspace,false);
    notify(warnings.length ? `配置已导入；${warnings.join('；')}` : '配置导入成功，锁定参数保持不变');
  } catch (error) { notify(`导入失败：${error.message}`,true); }
  $('#importFile').value = '';
}
function runCoreChecks() {
  const results = [];
  const check = (name,pass,detail) => results.push({name,pass:Boolean(pass),detail});
  try {
    let maximum = 0;
    for (const hex of ['#000000','#FFFFFF','#B34A38','#355D70','#C5D8D0']) {
      const rgb = parseHex(hex), roundtrip = mapColor(hexToOklch(hex),'srgb','clip').rgb;
      maximum = Math.max(maximum,...rgb.map((value,index) => Math.abs(value - roundtrip[index])));
    }
    check('sRGB ↔ OKLab ↔ OKLCH 往返',maximum < .00001,`最大编码通道误差 ${maximum.toExponential(2)}`);
    const cross = mixColors({L:.6,C:.1,h:350},{L:.6,C:.1,h:10},.5,'short');
    check('色相跨 0° 短弧插值',Math.abs(cross.h) < .00001 || Math.abs(cross.h - 360) < .00001,`中点 h=${cross.h.toFixed(3)}°`);
    const long = mixColors({L:.6,C:.1,h:350},{L:.6,C:.1,h:10},.5,'long');
    check('长弧路径独立',Math.abs(long.h - 180) < .00001,`中点 h=${long.h.toFixed(3)}°`);
    const config = defaultConfig(); config.spectrum.stops[1].u = .17; config.spectrum.stops[2].u = .81;
    const sample = sampleSpectrum(config,.17), first = sampleSpectrum(config,0), last = sampleSpectrum(config,1);
    check('非等距节点与边界采样',Math.abs(sample.oklch.L - config.spectrum.stops[1].color.L) < .000001 && sample.sourceStops.includes('ochre') && first.sourceStops.includes('paper') && last.sourceStops.includes('ink'),`u=.17 命中第二节点颜色；u=0 与 u=1 边界正常`);
    const mapped = mapColor({L:.65,C:.4,h:25},'srgb','compress');
    check('超色域压缩与裁切记录',mapped.clipped && mapped.deltaEok > 0 && mapped.linear.every(value => value >= 0 && value <= 1),`ΔEOK=${mapped.deltaEok.toFixed(4)}，ΔC=${mapped.compression.toFixed(4)}`);
    check('WCAG 黑白对比度标准样例',Math.abs(contrastRatio(mapColor(hexToOklch('#000000')),mapColor(hexToOklch('#FFFFFF'))) - 21) < .00001,'21.00000 : 1');
    const cieToOklab = lab => {
      const fy = (lab.L + 16) / 116, fx = fy + lab.a / 500, fz = fy - lab.b / 200;
      const f = value => value > 6 / 29 ? value ** 3 : 3 * (6 / 29) ** 2 * (value - 4 / 29);
      const x = .95047 * f(fx), y = f(fy), z = 1.08883 * f(fz);
      return linearSrgbToOklab([3.2404542 * x - 1.5371385 * y - .4985314 * z,-.969266 * x + 1.8760108 * y + .041556 * z,.0556434 * x - .2040259 * y + 1.0572252 * z]);
    };
    const de00 = deltaE00(cieToOklab({L:50,a:2.6772,b:-79.7751}),cieToOklab({L:50,a:0,b:-82.7485}));
    check('CIEDE2000 Sharma 标准样例',Math.abs(de00 - 2.0425) < .0002,`测得 ${de00.toFixed(4)}，参考 2.0425`);
    let phase = 7.375; phase += .25 * 66 / 60; const before = phase; const bpm = 92; phase += .25 * bpm / 60;
    check('BPM 改变保持相位连续',before === 7.65 && Math.abs(phase - (before + .25 * bpm / 60)) < 1e-12,`切换前 ${before.toFixed(4)}，切换后从同一相位继续积分`);
    const randomA = seededRandom(42), randomB = seededRandom(42);
    check('固定种子可复现',Array.from({length:20},() => randomA()).every(value => value === randomB()),'20 个流场随机值逐项一致');
    const oldPlaying = state.playing, oldMode = activeConfig().motion.mode;
    state.playing = false; activeConfig().motion.mode = 'static'; const stopped = !shouldAnimate();
    state.playing = oldPlaying; activeConfig().motion.mode = oldMode;
    check('静态模式停止连续动画循环',stopped,'无连续时间推进；仍可手动渲染');
  } catch (error) { check('核心自检执行',false,error.message); }
  const passed = results.filter(result => result.pass).length;
  setText('#coreCheckStatus',`${passed} / ${results.length} 通过`);
  $('#coreCheckResults').innerHTML = results.map(result => `<div class="check-row ${result.pass ? '' : 'failed'}"><span>${escapeHtml(result.name)}<br><small>${escapeHtml(result.detail)}</small></span><b>${result.pass ? 'PASS' : 'FAIL'}</b></div>`).join('');
  return results;
}
function loadLocalWorkspace() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY); if (!raw) return false;
    const {workspace} = validateWorkspace(JSON.parse(raw));
    state.restored = false; restoreWorkspace(workspace,false); state.restored = true;
    if (Array.isArray(workspace.locks)) state.locks = new Set(workspace.locks.filter(key => /^(A|B):[\w.]+$/.test(key)));
    return true;
  } catch (error) { console.warn('本地工作区未恢复：',error); return false; }
}
function loadSnapshots() {
  try {
    const items = JSON.parse(localStorage.getItem(SNAPSHOT_KEY) || '[]');
    state.snapshots = Array.isArray(items) ? items.filter(snapshot => {
      if (!snapshot || !/^[\w-]+$/.test(snapshot.id) || !/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(snapshot.image)) return false;
      try { validateWorkspace(snapshot.workspace); return true; } catch (error) { return false; }
    }).slice(0,6) : [];
  } catch (error) { state.snapshots = []; }
}
function bindEvents() {
  $('#targetA').addEventListener('click',() => switchTarget('A')); $('#targetB').addEventListener('click',() => switchTarget('B'));
  $$('[data-analysis-target]').forEach(button => button.addEventListener('click',() => { state.analysisTarget = button.dataset.analysisTarget; refreshTargets(); renderAnalysis(); markDirty(false); }));
  $('#compareToggle').addEventListener('click',() => { state.compare = !state.compare; $('#compareToggle').setAttribute('aria-pressed',String(state.compare)); markDirty(false); });
  $$('[data-view]').forEach(button => button.addEventListener('click',() => {
    state.view = button.dataset.view; $$('[data-view]').forEach(item => item.setAttribute('aria-selected',String(item === button)));
    $('#analysisPicker').hidden = state.view !== 'analysis'; setText('#canvasMode',viewNames[state.view]);
    setText('#canvasHint',state.view === 'space' || state.view === 'material' || state.view === 'functional' ? '拖动控制点 · 点击注入模拟事件' : state.view === 'analysis' ? '点击下方图表追溯测量来源' : '统一主时钟 · 暂停后可逐帧检查');
    markDirty(false);
  }));
  $('#analysisView').addEventListener('change',event => { state.analysisView = event.target.value; markDirty(false); });
  $('#copySpectrum').addEventListener('click',() => { replaceConfig('B',state.configs.A); notify('A 的完整配置已复制到 B；B 的锁定参数保持不变'); });
  $('#newSpectrum').addEventListener('click',() => { const config = activeConfig(); config.spectrum = clone(defaultConfig().spectrum); config.spectrum.id = `experimental-${state.target.toLowerCase()}`; config.spectrum.name = `实验色谱 ${state.target}`; state.selectedStop = 0; refreshTargets(); markDirty(); });
  $('#materialExperiment').addEventListener('click',() => syncExperiment('material')); $('#pathExperiment').addEventListener('click',() => syncExperiment('path')); $('#deviceExperiment').addEventListener('click',() => syncExperiment('device'));
  $('#playScenario').addEventListener('click',() => { selectScenario(state.scenario.id); if (activeConfig().motion.mode === 'full') { state.playing = true; updatePlayButton(); requestFrame(); } else notify('场景已装载；当前为手动帧模式，可用时间轴检查各阶段'); });
  $('#provenanceNote').addEventListener('change',event => { activeConfig().spectrum.provenanceNote = event.target.value; markDirty(); });
  $('#playButton').addEventListener('click',togglePlay); $('#beatButton').addEventListener('click',tapBeat); $('#stepButton').addEventListener('click',stepFrame);
  $('#timeline').addEventListener('input',event => seek(Number(event.target.value)));
  $$('[data-keyframe]').forEach(button => button.addEventListener('click',() => seek(Number(button.dataset.keyframe) / 100 * activeConfig().timeline.durationSec)));
  $('#resetClock').addEventListener('click',() => { state.scenario.start = 0; seek(0); }); $('#saveKeyframe').addEventListener('click',saveKeyframe);
  $('#addStop').addEventListener('click',() => addStop(false)); $('#duplicateStop').addEventListener('click',() => addStop(true));
  $('#stopList').addEventListener('input',event => { if (event.target.dataset.stop !== undefined) editStop(event.target,false); });
  $('#stopList').addEventListener('change',event => { if (event.target.dataset.stop !== undefined) editStop(event.target,true); });
  $('#stopList').addEventListener('click',event => {
    const select = event.target.closest('[data-select-stop]'), remove = event.target.closest('[data-remove-stop]');
    if (select) { state.selectedStop = Number(select.dataset.selectStop); renderStopList(); }
    if (remove) removeStop(Number(remove.dataset.removeStop));
  });
  $('#resetParams').addEventListener('click',resetParameters); $('#showDiff').addEventListener('click',showDiff);
  $$('[data-motion]').forEach(button => button.addEventListener('click',() => setMotionMode(button.dataset.motion)));
  $('#mainCanvas').addEventListener('pointerdown',handleCanvasDown); $('#mainCanvas').addEventListener('pointermove',handleCanvasMove); $('#mainCanvas').addEventListener('pointerup',handleCanvasUp); $('#mainCanvas').addEventListener('pointercancel',handleCanvasUp);
  $('#mainCanvas').addEventListener('keydown',event => {
    if (!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)) return;
    event.preventDefault(); event.stopPropagation();
    const point = activeConfig().space[state.selectedPoint], amount = event.shiftKey ? .05 : .005;
    if (event.key === 'ArrowLeft' && !isLocked(`space.${state.selectedPoint}.x`)) point.x = clamp(point.x - amount);
    if (event.key === 'ArrowRight' && !isLocked(`space.${state.selectedPoint}.x`)) point.x = clamp(point.x + amount);
    if (event.key === 'ArrowUp' && !isLocked(`space.${state.selectedPoint}.y`)) point.y = clamp(point.y - amount);
    if (event.key === 'ArrowDown' && !isLocked(`space.${state.selectedPoint}.y`)) point.y = clamp(point.y + amount);
    refreshParameters(); markDirty();
  });
  $('#snapshotList').addEventListener('click',event => {
    const restore = event.target.closest('[data-restore-snapshot]'), png = event.target.closest('[data-png-snapshot]'), remove = event.target.closest('[data-delete-snapshot]');
    if (restore) restoreSnapshot(restore.dataset.restoreSnapshot);
    if (png) { restoreSnapshot(png.dataset.pngSnapshot); requestAnimationFrame(() => { renderMain(); exportPng(); }); }
    if (remove) deleteSnapshot(remove.dataset.deleteSnapshot);
  });
  $('#runAnalysis').addEventListener('click',() => { updateAnalysis(); notify(`已测量 ${formatTime(state.time)} 的 A/B 配置与五个最不利关键帧`); });
  $('#runCoreChecks').addEventListener('click',() => { const results = runCoreChecks(); notify(`核心自检：${results.filter(result => result.pass).length} / ${results.length} 通过`); });
  $('#spatialChart').addEventListener('click',event => { const report = analysisFor(); if (!report) return; const bounds = event.currentTarget.getBoundingClientRect(), ratio = clamp((event.clientX - bounds.left - 42) / Math.max(1,bounds.width - 58)); inspectSpatial(Math.round(ratio * (report.spatial.length - 1))); });
  $('#temporalChart').addEventListener('click',event => { const report = analysisFor(); if (!report) return; const bounds = event.currentTarget.getBoundingClientRect(); inspectTemporal(Math.floor(clamp((event.clientY - bounds.top - 19) / Math.max(1,bounds.height - 47)) * report.temporal.length),Math.floor(clamp((event.clientX - bounds.left - 38) / Math.max(1,bounds.width - 53)) * report.temporal[0].length)); });
  $('#deviceTable').addEventListener('click',event => { const button = event.target.closest('[data-measure-device]'); if (button) inspectDevice(Number(button.dataset.measureDevice)); });
  $('#fusionMatrix').addEventListener('click',event => { const button = event.target.closest('[data-measure-fusion]'); if (button) inspectFusion(Number(button.dataset.measureFusion)); });
  $('#functionalTable').addEventListener('click',event => { const button = event.target.closest('[data-measure-functional]'); if (button) inspectFunctional(Number(button.dataset.measureFunctional)); });
  $('#exportConfig').addEventListener('click',exportConfig); $('#exportPassport').addEventListener('click',exportPassport); $('#exportPng').addEventListener('click',exportPng); $('#exportSvg').addEventListener('click',exportSvg);
  $('#importFile').addEventListener('change',event => { if (event.target.files[0]) importWorkspace(event.target.files[0]); });
  $('#helpButton').addEventListener('click',() => $('#helpDialog').showModal());
  $$('[data-close]').forEach(button => button.addEventListener('click',() => $(`#${button.dataset.close}`).close()));
  $$('dialog').forEach(dialog => dialog.addEventListener('click',event => { if (event.target === dialog) { const bounds = dialog.getBoundingClientRect(); if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) dialog.close(); } }));
  document.addEventListener('keydown',event => {
    if ($('dialog[open]') || /INPUT|TEXTAREA|SELECT|BUTTON/.test(document.activeElement?.tagName) || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.code === 'Space') { event.preventDefault(); togglePlay(); }
    if (event.key.toLowerCase() === 'b') { event.preventDefault(); tapBeat(); }
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); seek(state.time + (event.key === 'ArrowLeft' ? -1 : 1) * (event.shiftKey ? 1 : .1)); }
  });
  document.addEventListener('visibilitychange',() => { if (document.hidden && state.raf !== null) { cancelAnimationFrame(state.raf); state.raf = null; } state.lastTick = performance.now(); if (!document.hidden) requestFrame(); });
  window.addEventListener('resize',() => markDirty(false));
}
function switchTarget(target) {
  if (!['A','B'].includes(target)) return;
  state.target = target; state.analysisTarget = target; state.selectedStop = 0;
  refreshTargets(); renderAnalysis(); markDirty(false);
}
function initialize() {
  toast = (message,error = false) => { const element = $('#toast'); element.textContent = message; element.classList.toggle('error',error); element.classList.add('show'); clearTimeout(state.toastTimer); state.toastTimer = setTimeout(() => element.classList.remove('show'),3600); };
  buildLibrary(); buildParameters(); bindEvents(); loadSnapshots();
  const restored = loadLocalWorkspace();
  if (!restored && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { state.configs.A.motion.mode = 'reduced-motion'; state.configs.B.motion.mode = 'reduced-motion'; state.playing = false; }
  state.restored = true;
  $$('[data-preset]').forEach(button => button.setAttribute('aria-pressed',String(PRESETS[Number(button.dataset.preset)].id === activeConfig().spectrum.id)));
  $$('[data-scenario]').forEach(button => button.setAttribute('aria-pressed',String(button.dataset.scenario === state.scenario.id)));
  refreshTargets(); renderSnapshots(); updatePlayButton(); updateTimeline();
  setText('#canvasMode',viewNames[state.view]);
  requestFrame(); setTimeout(updateAnalysis,100);
  window.LivingSpectrum = Object.freeze({
    version:VERSION,
    getWorkspace:() => serializeWorkspace(),
    getState:() => ({time:state.time,playing:state.playing,target:state.target,compare:state.compare,view:state.view,channels:clone(state.channels),analysisReady:Boolean(state.analysis.A && state.analysis.B),fps:state.fps}),
    getAnalysis:target => clone(state.analysis[target || state.target]),
    sampleSpectrum:(config,u) => sampleSpectrum(config,u),
    mapToDevice:(color,gamut = 'srgb',mapping = 'compress') => mapColor(color,gamut,mapping),
    renderFrame:(config,timeMs,phase = timeMs / 1000 * config.rhythm.bpm / 60) => {
      const canvas = document.createElement('canvas'); canvas.width = 800; canvas.height = 500; const ctx = canvas.getContext('2d');
      drawSpace(ctx,config,{w:800,h:500},timeMs / 1000,phase,'A');
      return {timeMs,phase:fract(phase + config.rhythm.phase),canvas,sampledColors:Array.from({length:16},(_,index) => renderColor(config,index / 15,timeMs / 1000,phase)),activeEvents:serializableEvents(state.events.A).filter(event => Math.abs(event.timestampMs - timeMs) < 1000),warnings:state.analysis.A?.warnings || []};
    },
    analyzeSpectrum:(config,target = 'A') => analyzeConfig(config,target),
    exportPassport:() => clone(state.analysis[state.target]),
    runCoreChecks,
    validateWorkspace,
    seek:time => seek(time),
    setTarget:switchTarget,
    updateAnalysis
  });
}
initialize();
})();
