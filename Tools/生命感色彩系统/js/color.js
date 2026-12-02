/* 生境光谱场 · 色彩数学：OKLCH / CIEDE2000 / 光谱 LUT / 感知折点提取 / 五层角色 */
(() => {
'use strict';
const LS = window.LS = window.LS || {};
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const mod = (v, b) => ((v % b) + b) % b;

function parseHex(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex).trim());
  if (!m) throw new Error(`非法 HEX 色值：${hex}`);
  return [0, 2, 4].map(o => parseInt(m[1].slice(o, o + 2), 16) / 255);
}
const toHex = rgb => '#' + rgb.map(v => Math.round(clamp(v) * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
const srgbToLinear = v => v <= .04045 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4);
const linearToSrgb = v => v <= .0031308 ? 12.92 * v : 1.055 * Math.pow(Math.max(0, v), 1 / 2.4) - .055;
function linearSrgbToOklab([r, g, b]) {
  const l = Math.cbrt(.4122214708 * r + .5363325363 * g + .0514459929 * b);
  const m = Math.cbrt(.2119034982 * r + .6806995451 * g + .1073969566 * b);
  const s = Math.cbrt(.0883024619 * r + .2817188376 * g + .6299787005 * b);
  return {L: .2104542553 * l + .793617785 * m - .0040720468 * s, a: 1.9779984951 * l - 2.428592205 * m + .4505937099 * s, b: .0259040371 * l + .7827717662 * m - .808675766 * s};
}
function oklabToLinearSrgb(lab) {
  const l = (lab.L + .3963377774 * lab.a + .2158037573 * lab.b) ** 3;
  const m = (lab.L - .1055613458 * lab.a - .0638541728 * lab.b) ** 3;
  const s = (lab.L - .0894841775 * lab.a - 1.291485548 * lab.b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + .2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - .3413193965 * s, -.0041960863 * l - .7034186147 * m + 1.707614701 * s];
}
const oklabToOklch = lab => ({L: lab.L, C: Math.hypot(lab.a, lab.b), h: mod(Math.atan2(lab.b, lab.a) * 180 / Math.PI, 360)});
const oklchToOklab = c => ({L: c.L, a: c.C * Math.cos(c.h * Math.PI / 180), b: c.C * Math.sin(c.h * Math.PI / 180)});
const srgbToOklch = rgb => oklabToOklch(linearSrgbToOklab(rgb.map(srgbToLinear)));
const hexToOklch = hex => srgbToOklch(parseHex(hex));
const deltaEok = (a, b) => Math.hypot(a.L - b.L, a.a - b.a, a.b - b.b);

function oklabToCieLab(lab) {
  const [r, g, b] = oklabToLinearSrgb(lab);
  const x = (.4124564 * r + .3575761 * g + .1804375 * b) / .95047;
  const y = .2126729 * r + .7151522 * g + .072175 * b;
  const z = (.0193339 * r + .119192 * g + .9503041 * b) / 1.08883;
  const f = v => v > (6 / 29) ** 3 ? Math.cbrt(v) : v / (3 * (6 / 29) ** 2) + 4 / 29;
  const fx = f(x), fy = f(y), fz = f(z);
  return {L: 116 * fy - 16, a: 500 * (fx - fy), b: 200 * (fy - fz)};
}
function cieDeltaE00(a, b) {
  const c1 = Math.hypot(a.a, a.b), c2 = Math.hypot(b.a, b.b), cBar7 = ((c1 + c2) / 2) ** 7;
  const g = .5 * (1 - Math.sqrt(cBar7 / (cBar7 + 25 ** 7)));
  const ap1 = (1 + g) * a.a, ap2 = (1 + g) * b.a;
  const cp1 = Math.hypot(ap1, a.b), cp2 = Math.hypot(ap2, b.b);
  const hp = (x, y) => Math.abs(x) + Math.abs(y) < 1e-12 ? 0 : mod(Math.atan2(y, x) * 180 / Math.PI, 360);
  const hp1 = hp(ap1, a.b), hp2 = hp(ap2, b.b);
  const dL = b.L - a.L, dC = cp2 - cp1;
  let dh = 0;
  if (cp1 * cp2 !== 0) { dh = hp2 - hp1; if (dh > 180) dh -= 360; if (dh < -180) dh += 360; }
  const dH = 2 * Math.sqrt(cp1 * cp2) * Math.sin(dh * Math.PI / 360);
  const lBar = (a.L + b.L) / 2, cpBar = (cp1 + cp2) / 2;
  let hBar = hp1 + hp2;
  if (cp1 * cp2 !== 0) { const d = Math.abs(hp1 - hp2); hBar = d <= 180 ? (hp1 + hp2) / 2 : hp1 + hp2 < 360 ? (hp1 + hp2 + 360) / 2 : (hp1 + hp2 - 360) / 2; }
  const rad = Math.PI / 180;
  const t = 1 - .17 * Math.cos((hBar - 30) * rad) + .24 * Math.cos(2 * hBar * rad) + .32 * Math.cos((3 * hBar + 6) * rad) - .2 * Math.cos((4 * hBar - 63) * rad);
  const dTheta = 30 * Math.exp(-(((hBar - 275) / 25) ** 2));
  const cp7 = cpBar ** 7, rc = 2 * Math.sqrt(cp7 / (cp7 + 25 ** 7));
  const sl = 1 + .015 * (lBar - 50) ** 2 / Math.sqrt(20 + (lBar - 50) ** 2), sc = 1 + .045 * cpBar, sh = 1 + .015 * cpBar * t;
  const rt = -Math.sin(2 * dTheta * rad) * rc;
  return Math.sqrt(Math.max(0, (dL / sl) ** 2 + (dC / sc) ** 2 + (dH / sh) ** 2 + rt * (dC / sc) * (dH / sh)));
}
const deltaE00Lch = (x, y) => cieDeltaE00(oklabToCieLab(oklchToOklab(x)), oklabToCieLab(oklchToOklab(y)));

/* sRGB 色域内的色度压缩映射 */
function mapToSrgb(c) {
  const src = {L: clamp(c.L), C: Math.max(0, c.C), h: mod(c.h, 360)};
  const out = v => v.some(x => x < -1e-6 || x > 1 + 1e-6);
  let lin = oklabToLinearSrgb(oklchToOklab(src));
  if (out(lin)) {
    let lo = 0, hi = src.C;
    for (let i = 0; i < 20; i++) { const mid = (lo + hi) / 2; if (out(oklabToLinearSrgb(oklchToOklab({...src, C: mid})))) hi = mid; else lo = mid; }
    lin = oklabToLinearSrgb(oklchToOklab({...src, C: lo}));
  }
  return lin.map(v => linearToSrgb(clamp(v)));
}
const oklchToHex = c => toHex(mapToSrgb(c));
const oklchCss = c => `oklch(${(c.L * 100).toFixed(1)}% ${c.C.toFixed(3)} ${c.h.toFixed(1)})`;
const luminance = rgb => rgb.map(srgbToLinear).reduce((s, v, i) => s + v * [.2126, .7152, .0722][i], 0);
const contrast = (a, b) => { const l1 = luminance(a), l2 = luminance(b); return (Math.max(l1, l2) + .05) / (Math.min(l1, l2) + .05); };

function mixLch(a, b, t) {
  const short = mod(b.h - a.h + 180, 360) - 180;
  // 低彩度端点的色相不可靠：沿用另一端色相，避免灰色穿越彩虹
  let h = mod(a.h + short * t, 360);
  if (a.C < .02 && b.C >= .02) h = b.h; else if (b.C < .02 && a.C >= .02) h = a.h;
  return {L: lerp(a.L, b.L, t), C: lerp(a.C, b.C, t), h};
}
function sampleStops(stops, u) {
  const p = clamp(u);
  if (p <= stops[0].u) return {...stops[0].color};
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i], b = stops[i + 1];
    if (p <= b.u) return mixLch(a.color, b.color, b.u === a.u ? 0 : (p - a.u) / (b.u - a.u));
  }
  return {...stops[stops.length - 1].color};
}
function buildLUT(stops, n = 256) {
  const data = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const rgb = mapToSrgb(sampleStops(stops, i / (n - 1)));
    data.set([...rgb.map(v => Math.round(v * 255)), 255], i * 4);
  }
  return data;
}

const HUE_NAMES = [[0, '绯'], [22, '朱'], [44, '赭'], [68, '缃'], [98, '苔'], [132, '青绿'], [168, '碧'], [198, '天青'], [232, '靛'], [262, '黛紫'], [298, '藕'], [334, '粉'], [356, '绯']];
function colorName(c) {
  if (c.C < .028) return c.L > .88 ? '雾白' : c.L > .68 ? '烟灰' : c.L > .42 ? '石墨' : '墨';
  let name = HUE_NAMES[0][1];
  for (const [start, n] of HUE_NAMES) if (c.h >= start) name = n;
  return (c.L > .82 ? '浅' : c.L < .42 ? '深' : '') + name;
}

/* 感知折点提取：在 OKLab 折线上迭代加入偏离最大的点（Douglas–Peucker 思路） */
function perceptualBreakpoints(labs, k) {
  const n = labs.length;
  const picked = new Set([0, n - 1]);
  while (picked.size < Math.min(k, n)) {
    const idx = [...picked].sort((a, b) => a - b);
    let best = -1, bestD = -1;
    for (let s = 0; s < idx.length - 1; s++) {
      const a = idx[s], b = idx[s + 1];
      for (let i = a + 1; i < b; i++) {
        const t = (i - a) / (b - a);
        const ref = {L: lerp(labs[a].L, labs[b].L, t), a: lerp(labs[a].a, labs[b].a, t), b: lerp(labs[a].b, labs[b].b, t)};
        // 偏离 + 轻微的间距奖励，避免节点挤在一起
        const d = deltaEok(labs[i], ref) + .004 * Math.min(i - a, b - i) / n;
        if (d > bestD) { bestD = d; best = i; }
      }
    }
    if (best < 0) break;
    picked.add(best);
  }
  return [...picked].sort((a, b) => a - b);
}
function stopsFromSamples(rgbList, k) {
  const sm = rgbList.map((c, i) => {
    const a = rgbList[Math.max(0, i - 1)], b = rgbList[Math.min(rgbList.length - 1, i + 1)];
    return c.map((v, j) => (a[j] + 2 * v + b[j]) / 4);
  });
  const labs = sm.map(c => linearSrgbToOklab(c.map(srgbToLinear)));
  const idx = perceptualBreakpoints(labs, k);
  return idx.map((i, order) => {
    const color = oklabToOklch(labs[i]);
    return {id: `s${order}`, u: i / (labs.length - 1), color, name: colorName(color), hex: oklchToHex(color)};
  });
}

function computeRoles(stops) {
  const score = s => s.color.C * (1 - Math.abs(s.color.L - .62) * 1.1);
  let id = stops.reduce((best, s) => score(s) > score(best) ? s : best, stops[0]);
  if (id.color.C < .02) id = stops[Math.floor(stops.length / 2)];
  const others = stops.filter(s => s !== id);
  const pool = others.length ? others : stops;
  const far = pool.reduce((b, s) => s.color.L > b.color.L ? s : b, pool[0]);
  const near = pool.reduce((b, s) => s.color.L < b.color.L ? s : b, pool[0]);
  const idLab = oklchToOklab(id.color);
  const acc = pool.reduce((b, s) => {
    const v = deltaEok(oklchToOklab(s.color), idLab) * (.5 + s.color.C * 4);
    return v > b.v ? {s, v} : b;
  }, {s: pool[0], v: -1}).s;
  const accent = {L: clamp(acc.color.L, .5, .76), C: Math.min(.3, Math.max(.09, acc.color.C * 1.3)), h: acc.color.C < .02 ? mod(id.color.h + 160, 360) : acc.color.h};
  const trace = {L: Math.min(.9, id.color.L + .1), C: id.color.C * .55, h: mod(id.color.h + 10, 360)};
  const role = (key, label, question, color, u) => ({key, label, question, color, u, hex: oklchToHex(color), name: colorName(color)});
  return {
    identity: role('identity', '身份色', '它是谁', id.color, id.u),
    far: role('far', '空间色 · 远', '它在哪里', far.color, far.u),
    near: role('near', '空间色 · 近', '它在哪里', near.color, near.u),
    accent: role('accent', '节奏色', '它何时回应', accent, acc.u),
    trace: role('trace', '痕迹色', '它曾经发生什么', trace, id.u)
  };
}

const PRESETS = [
  {id: 'ink-scroll', name: '水墨长卷', stops: [['纸白', '#EEE9DC', 0], ['淡赭', '#B99B78', .32], ['花青', '#355D70', .68], ['墨', '#242827', 1]]},
  {id: 'celadon', name: '青瓷光釉', stops: [['月白', '#E8EEE8', 0], ['粉青', '#C5D8D0', .34], ['天青', '#9EBFC0', .67], ['青影', '#617D83', 1]]},
  {id: 'mineral', name: '矿物壁画', stops: [['石青', '#315C73', 0], ['石绿', '#557761', .33], ['朱砂', '#B34A38', .66], ['赭石', '#885B42', 1]]},
  {id: 'turrell-dusk', name: '天光暮色', stops: [['暮金', '#F2D27A', 0], ['蔷薇', '#E7A2B0', .35], ['紫菀', '#9B6BE0', .7], ['夜蓝', '#3B3F9A', 1]]}
].map(p => ({id: p.id, name: p.name, stops: p.stops.map(([name, hex, u], i) => ({id: `${p.id}-${i}`, name, hex, u, color: hexToOklch(hex)}))}));

LS.color = {clamp, lerp, mod, parseHex, toHex, srgbToLinear, linearToSrgb, linearSrgbToOklab, oklabToLinearSrgb, oklabToOklch, oklchToOklab,
  srgbToOklch, hexToOklch, oklchToHex, oklchCss, mapToSrgb, deltaEok, deltaE00Lch, contrast, sampleStops, buildLUT, colorName,
  stopsFromSamples, computeRoles, PRESETS};
})();
