/* 生境光谱场 · 主控：取样 → 光谱实验；统一节拍、参数循环、曲面空间、光宠、光源、设备取景 */
(() => {
'use strict';
const LS = window.LS, C = LS.color;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const clamp = C.clamp, lerp = C.lerp;
const STORE = 'living-spectrum-v3';

const HOME = {target: [0, 2.8, -4], yaw: 0, pitch: .06, dist: 10, pmin: -.3, pmax: .8};
const MODES = [
  {id: 'mirror', name: '太空镜', en: 'SPACE MIRROR', ref: 'James Turrell · Skyspace / Space Division', cam: HOME,
    note: '洞口与层层退远的结构保持稳定，光色在内部缓慢迁移，并晕染到墙面。里外光源互为反差；转到侧面，才看见它是一条有纵深的光之隧道。',
    icon: '<rect x="3" y="4" width="18" height="16" rx="5"/><rect x="7" y="8" width="10" height="8" rx="4" class="f"/><rect x="9.5" y="10" width="5" height="4" rx="2"/>'},
  {id: 'anam', name: '视点', en: 'ANAMORPHIC', ref: 'Felice Varini · 杨淞《光纤维传导》', cam: {target: [-4.6, 1.6, -5], yaw: .55, pitch: .12, dist: 13, pmin: -.3, pmax: .8},
    note: '形只在一个视点闭合。转向后墙面投形减弱；空间里的透明导光丝只在穿过光锥的位置发亮，光形被切成不同纵深的切片，随视角滑动、游离漂浮。节拍沿光路推进。',
    icon: '<path d="M3 20 L10 13 L10 3 M10 13 L21 13"/><path d="M6 9 a5 5 0 0 1 8 -3" class="f2"/><path d="M14 15 a5 5 0 0 1 -6 4" class="f2"/>'},
  {id: 'halo', name: '月晕', en: 'HALO', ref: 'Moodmoon · 环形光', cam: HOME,
    note: '圆盘与背后光环有前后距离，转动视角时二者错位，像一次缓慢的日食。',
    icon: '<circle cx="13" cy="12" r="7.5"/><circle cx="11" cy="12" r="6" class="f"/>'},
  {id: 'pet', name: '光宠', en: 'LIGHT PET', ref: '光谱介质肌理 · 捏捏乐', cam: {target: [0, 2.4, -2.6], yaw: 0, pitch: .1, dist: 8.5, pmin: -.3, pmax: .9},
    note: '按住光宠表面揉捏、拉扯，松手后它会像捏捏乐一样慢慢回弹；轻点一下它会打个激灵。它会呼吸、会犯困，被陪伴得越久越明亮。',
    icon: '<path d="M7 5c4-3 11 0 11 6 0 5-3 9-8 9s-7-3-6-7c1-3-2-5 3-8z" class="f"/><circle cx="10" cy="10" r="1" class="dot"/><circle cx="14" cy="10" r="1" class="dot"/>'},
  {id: 'abyss', name: '天之渊', en: 'ABYSS', ref: 'James Turrell · Aten Reign', cam: {target: [0, 6.5, -.6], yaw: .2, pitch: -1.0, dist: 7, pmin: -1.45, pmax: .25},
    note: '天花板上层层收窄的椭圆光井。上下拖动可以大角度抬头，光井一层层退向天空深处；打开雾，能看到光柱落下。',
    icon: '<ellipse cx="12" cy="7" rx="9" ry="4"/><ellipse cx="12" cy="6.4" rx="5.5" ry="2.4" class="f"/><path d="M5 10 L7 21 M19 10 L17 21" class="f2"/>'}
];
const MATERIALS = [
  {id: 'frost', name: '雾面', en: 'FROST', note: '散射颗粒：光像隔着磨砂玻璃到来', set: {grain: .32, glaze: .2, gloss: .3}},
  {id: 'strata', name: '层叠', en: 'STRATA', note: '等高层叠：光谱被切成一圈圈可数的层', set: {grain: .16, glaze: .2, gloss: .25}},
  {id: 'halftone', name: '网点', en: 'HALFTONE', note: '印刷网点：光以点的疏密存在', set: {grain: .08, glaze: .15, gloss: .2}},
  {id: 'glaze', name: '釉光', en: 'GLAZE', note: '釉面反射：高光、薄膜虹彩与镜面地坪', set: {grain: .12, glaze: 1, gloss: .62}}
];
const DEVICES = [
  {id: 'full', name: '全屏', en: 'FULL'},
  {id: 'phone', name: '手机', en: 'PHONE', cm: [7.4, 16], bezel: .28, radius: 1.05, screenR: .82},
  {id: 'tablet', name: '平板', en: 'TABLET', cm: [28.4, 19.4], bezel: .65, radius: 1.15, screenR: .55}
];
const R = (key, label, min, max, step, fmt) => ({key, label, min, max, step, fmt});
const S = (key, label, options) => ({key, label, type: 'seg', options});
const PARAMS = [
  {id: 'form', name: '光形态', en: 'FORM', layer: '身份 · 它是谁', open: false, items: [
    R('intensity', '光强', .6, 1.6, .01), R('chroma', '色彩张力', .8, 2.4, .01), R('size', '光体尺度', .6, 1.4, .01),
    R('soft', '边缘柔度', 0, 1, .01), R('layers', '层叠层数', 3, 14, 1, v => `${v} 层`)]},
  {id: 'mirror', mode: 'mirror', name: '太空镜', en: 'SPACE MIRROR', layer: '当前形态', open: true, items: [
    S('apShape', '洞口', [[0, '圆'], [1, '椭圆'], [2, '拱门'], [3, '方圆'], [4, '胶囊']]),
    R('apOpen', '洞口开合', .3, 1.3, .01), R('apLayers', '里空间层次', 1, 7, 1, v => `${v} 层`), R('apContrast', '里外反差', 0, 1, .01),
    R('apEcc', '层叠偏移', -1, 1, .01), R('apDepth', '层间距', .3, 1.6, .01), R('apRim', '边缘光', 0, 1, .01)]},
  {id: 'anam', mode: 'anam', name: '视点', en: 'ANAMORPHIC', layer: '当前形态', open: true, items: [
    S('shape', '投形', [[0, '圆'], [1, '胶囊'], [2, '方'], [3, '环']]), R('projSize', '投形尺度', .1, .32, .005)]},
  {id: 'pet', mode: 'pet', name: '光宠', en: 'LIGHT PET', layer: '当前形态', open: true, items: [
    R('petLobes', '形态瓣数', 0, 7, 1, v => v ? `${v} 瓣` : '圆润'), R('petIrid', '虹彩薄膜', 0, 1, .01), R('petSpeckle', '斑点', 0, 1, .01),
    R('petLines', '内部流纹', 0, 1, .01), R('petRecover', '回弹时间', .4, 5, .1, v => `${v.toFixed(1)} s`), R('petJelly', '果冻弹性', 0, 1, .01)]},
  {id: 'abyss', mode: 'abyss', name: '天之渊', en: 'ABYSS', layer: '当前形态', open: true, items: [
    R('abyOpen', '光井开合', .4, 1.3, .01), R('abyLayers', '光井层次', 2, 9, 1, v => `${v} 层`), R('abyDepth', '层间距', .25, 1.2, .01), R('abyBeam', '光柱', 0, 1.5, .01)]},
  {id: 'space', name: '空间', en: 'SPACE', layer: '空间 · 它在哪里', open: false, items: [
    {key: 'plan', type: 'plan'},
    R('lampI', '光源强度', 0, 1.5, .01), R('lampU', '光源色位', 0, 1, .01), R('lampY', '光源高度', .4, 6, .01, v => `${v.toFixed(1)} m`),
    R('fog', '雾 · 浓淡', 0, 1, .01), R('fogNoise', '雾的流动', 0, 1, .01),
    R('roundness', '空间曲率', 0, 1, .01), R('flow', '流体形变', 0, 1, .01), R('ribs', '参数化流线', 0, 1, .01),
    R('gloss', '地面反射', 0, .9, .01), R('depth', '空间纵深', 0, 1, .01), R('fov', '视野', 34, 76, 1, v => `${v}°`)]},
  {id: 'fiber', name: '导光丝', en: 'LIGHT FIBER', layer: '材料 · 它如何存在', open: false, items: [
    S('fibDir', '走向', [[0, '随形态'], [1, '垂悬'], [2, '横拉'], [3, '交织']]),
    R('fibLayers', '纤维层数', 4, 16, 1, v => `${v} 层`), R('fibSpacing', '丝间距', .08, .4, .005, v => `${Math.round(v * 100)} cm`),
    R('fibYaw', '层面朝向', -60, 60, 1, v => `${Math.round(v)}°`), R('fibSway', '垂坠 · 飘动', 0, 1, .01), R('fibSharp', '闪烁锐度', 0, 1, .01),
    R('fibBody', '丝的可见度', 0, 1, .01), R('fibGain', '导光强度', 0, 2, .01), R('fibDim', '环境压暗', 0, 1, .01)]},
  {id: 'rhythm', name: '节奏', en: 'RHYTHM', layer: '节奏 · 它何时回应', open: false, items: [
    R('pulseAmt', '脉 · 回应强度', 0, 1, .01), R('breathAmt', '息 · 体量呼吸', 0, 1, .01), R('tideAmt', '潮 · 色彩漂移', 0, 1, .01), R('anchor', '身份锚定', 0, 1, .01)]},
  {id: 'material', name: '材料', en: 'MATERIAL', layer: '材料 · 它如何存在', open: false, items: [
    R('grain', '颗粒', 0, 1, .01), R('glaze', '釉光', 0, 1, .01), R('bloom', '辉光', 0, 1.5, .01), R('dot', '网点尺寸', 4, 16, .5, v => `${v}px`)]},
  {id: 'trace', name: '痕迹', en: 'TRACE', layer: '痕迹 · 它曾经发生什么', open: false, items: [
    R('traceT', '留痕时长', 4, 60, 1, v => `${v}s`), R('growthRate', '成长速率', 0, 1, .01),
    {key: 'quantize', label: '回应对齐下一拍', type: 'toggle'}, {key: 'clearTrace', label: '清除痕迹与成长', type: 'button'}]}
];
const RANGE_PARAMS = new Map(PARAMS.flatMap(g => g.items).filter(p => !p.type).map(p => [p.key, p]));
const DEFAULT_PARAMS = {
  intensity: 1.05, chroma: 1.5, size: 1, soft: .25, layers: 7, shape: 0, projSize: .2,
  apShape: 3, apOpen: 1, apLayers: 4, apContrast: .75, apEcc: .25, apDepth: .8, apRim: .45,
  petLobes: 0, petIrid: .35, petSpeckle: 0, petLines: .2, petRecover: 1.8, petJelly: .55,
  abyOpen: 1, abyLayers: 6, abyDepth: .55, abyBeam: .8,
  lampI: .55, lampU: .12, lampY: 4.4, lampX: 2.8, lampZ: -1.5,
  fog: .45, fogNoise: .55, roundness: .78, flow: .25, ribs: .35, gloss: .3, depth: .45, fov: 52,
  pulseAmt: .7, breathAmt: .65, tideAmt: .5, anchor: .45,
  grain: .32, glaze: .2, bloom: .5, dot: 7, traceT: 20, growthRate: .5, quantize: true,
  fibDir: 0, fibLayers: 6, fibSpacing: .12, fibYaw: 0, fibSway: .45, fibSharp: .6, fibBody: .16, fibGain: 1.9, fibDim: .6
};
const DEFAULT_SPECTRUM = C.PRESETS[3];
const PET_HOME = [0, 2.5, -3.6];

const state = {
  stage: 'sample', mode: 'mirror', material: 'frost', device: 'full', fogOn: true, fogEff: .45, fibOn: true, fibEff: 1, params: {...DEFAULT_PARAMS}, loops: {}, loopOpen: null,
  spectrum: {name: DEFAULT_SPECTRUM.name, source: 'preset', stops: DEFAULT_SPECTRUM.stops.map(s => ({...s}))},
  roles: null, pending: null, rawPending: null, roleOverrides: {}, habitat: LS.samples[0].id, habitatName: LS.samples[0].name,
  weights: MODES.map((m, i) => i === 0 ? 1 : 0), strata: 0, halftone: 0,
  cam: {yaw: HOME.yaw, pitch: HOME.pitch, dist: HOME.dist, ty: HOME.yaw, tp: HOME.pitch, td: HOME.dist, pos: [0, 2, 8], basis: null, target: HOME.target},
  pan: [0, 0, 0], deviceOffset: {x: 0, y: 0},
  events: [], growth: 0, lastInteract: 0, attn: {pos: [0, 3.1, -7], amt: 0, target: 0, goal: [0, 3.1, -7]},
  pet: {slots: [null, null, null, null], squash: 0, squashV: 0, mood: .6, lastTouch: 0, grab: null, center: [...PET_HOME], status: '清醒'},
  pointer: {x: 0, y: 0, inside: false, drag: null}, probe: {hex: '#FFFFFF', lch: null, rate: 0, history: [], at: 0},
  screen: [1, 1, 1], capture: false, frame: 0, lastUi: 0, revealUntil: 0
};
const rhythm = new LS.rhythm.Rhythm();
let sampler, lab, videoRecorder;

/* ---------- 工具 ---------- */
let toastTimer;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2600); }
function hexToLinear(hex) { return C.parseHex(hex).map(C.srgbToLinear); }
function gradientCss(stops, n = 18) { return `linear-gradient(90deg, ${Array.from({length: n}, (_, i) => `${C.oklchToHex(C.sampleStops(stops, i / (n - 1)))} ${(i / (n - 1) * 100).toFixed(1)}%`).join(',')})`; }
const fmt = (v, d = 2) => Number(v).toFixed(d);
const specAt = u => hexToLinear(C.oklchToHex(C.sampleStops(state.spectrum.stops, clamp(u))));
function save() {
  clearTimeout(save.t);
  save.t = setTimeout(() => {
    try {
      localStorage.setItem(STORE, JSON.stringify({spectrum: state.spectrum, params: state.params, loops: state.loops, mode: state.mode, material: state.material,
        device: state.device, deviceOffset: state.deviceOffset, fogOn: state.fogOn, fibOn: state.fibOn, rhythm: {source: rhythm.source, bpm: rhythm.bpm, speed: rhythm.speed}, sample: {...sampler.lens, habitat: state.habitat}}));
    } catch { /* 存储不可用时静默 */ }
  }, 400);
}
function load() {
  try {
    const d = JSON.parse(localStorage.getItem(STORE) || 'null');
    if (!d) return;
    if (d.spectrum?.stops?.length >= 2) state.spectrum = d.spectrum;
    Object.assign(state.params, d.params || {});
    if (d.loops) for (const [k, v] of Object.entries(d.loops)) if (RANGE_PARAMS.has(k)) state.loops[k] = v;
    if (MODES.some(m => m.id === d.mode)) { state.mode = d.mode; state.weights = MODES.map(m => m.id === d.mode ? 1 : 0); }
    if (MATERIALS.some(m => m.id === d.material)) state.material = d.material;
    if (DEVICES.some(x => x.id === d.device)) state.device = d.device;
    if (Number.isFinite(d.deviceOffset?.x) && Number.isFinite(d.deviceOffset?.y)) state.deviceOffset = {x: d.deviceOffset.x, y: d.deviceOffset.y};
    if (typeof d.fogOn === 'boolean') state.fogOn = d.fogOn;
    if (typeof d.fibOn === 'boolean') state.fibOn = d.fibOn;
    if (d.rhythm && LS.rhythm.SOURCES[d.rhythm.source]) { rhythm.setSource(d.rhythm.source); rhythm.setBpm(d.rhythm.bpm); rhythm.speed = d.rhythm.speed || 1; }
    if (d.sample) { const {habitat, ...lens} = d.sample; Object.assign(sampler.lens, lens); if (LS.MEDIA[lens.medium] === undefined) sampler.lens.medium = 'frost'; if (habitat) state.habitat = habitat; }
  } catch { /* 旧数据损坏则使用默认 */ }
}

/* ---------- 光谱 ---------- */
function applySpectrum() {
  const stops = state.spectrum.stops;
  stops.sort((a, b) => a.u - b.u);
  stops.forEach(s => { s.hex = C.oklchToHex(s.color); s.name = s.name || C.colorName(s.color); });
  state.roles = rolesWithOverrides(stops);
  lab?.setSpectrum(C.buildLUT(stops));
  const r = state.roles, root = document.documentElement.style;
  root.setProperty('--identity', r.identity.hex); root.setProperty('--accent', r.accent.hex);
  root.setProperty('--trace', r.trace.hex); root.setProperty('--spectrum', gradientCss(stops));
  state.u = {accent: hexToLinear(r.accent.hex), trace: hexToLinear(r.trace.hex)};
  renderRibbon();
  save();
}
function rolesWithOverrides(stops) {
  const roles = C.computeRoles(stops);
  for (const [key, hex] of Object.entries(state.roleOverrides)) {
    if (!roles[key]) continue;
    const color = C.hexToOklch(hex);
    Object.assign(roles[key], {color, hex: C.oklchToHex(color), name: C.colorName(color)});
  }
  return roles;
}
function rolesHtml(roles) {
  return Object.values(roles).map(r => `<div class="role" data-role="${r.key}"><label class="role-color" title="调整${r.label}"><input type="color" value="${r.hex}" data-role-color="${r.key}" aria-label="调整${r.label}"><i style="background:${r.hex}"></i></label><div><b>${r.label}</b><span>「${r.question}」</span></div><code>${r.name}<br>${r.hex}</code></div>`).join('');
}

/* ---------- 01 取样 ---------- */
const sampleImages = new Map();
function sampleImage(sample, cb) {
  if (sampleImages.has(sample.id)) { const img = sampleImages.get(sample.id); if (img.complete) cb(img); else img.addEventListener('load', () => cb(img), {once: true}); return; }
  const img = new Image();
  img.addEventListener('load', () => cb(img), {once: true});
  img.src = sample.src;
  sampleImages.set(sample.id, img);
}
function buildSample() {
  const list = $('#habitatList');
  list.innerHTML = LS.samples.map(s => `<button class="habitat" data-habitat="${s.id}" aria-pressed="false" title="${s.name} · ${s.en}"><canvas width="120" height="150"></canvas><span>${s.name}</span></button>`).join('');
  $$('.habitat', list).forEach(btn => {
    const sample = LS.samples.find(s => s.id === btn.dataset.habitat);
    sampleImage(sample, img => {
      const x = btn.querySelector('canvas').getContext('2d'), k = Math.max(120 / img.width, 150 / img.height);
      x.drawImage(img, (120 - img.width * k) / 2, (150 - img.height * k) / 2, img.width * k, img.height * k);
    });
    btn.addEventListener('click', () => selectHabitat(sample.id));
  });
  const groups = [...new Set(Object.values(LS.MEDIA).map(m => m.group))];
  $('#mediumList').innerHTML = groups.map(g => `<div class="medium-group"><span class="mini-label">${g}</span><div class="medium-grid">${
    Object.entries(LS.MEDIA).filter(([, m]) => m.group === g).map(([id, m]) => `<button class="medium" data-medium="${id}" aria-pressed="false"><i class="mi mi-${id}"></i><b>${m.name}</b><small>${m.en}</small></button>`).join('')}</div></div>`).join('');
  $$('.medium').forEach(b => b.addEventListener('click', () => { sampler.set('medium', b.dataset.medium); syncSampleControls(); save(); }));
  $$('#shapeSeg button').forEach(b => b.addEventListener('click', () => { sampler.set('shape', b.dataset.shape); syncSampleControls(); save(); }));
  const bindRange = (id, key) => {
    const input = $(id); input.addEventListener('input', () => { sampler.set(key, Number(input.value)); input.nextElementSibling.textContent = input.value; save(); });
  };
  bindRange('#blurRange', 'blur'); bindRange('#countRange', 'count');
  $('#presetList').innerHTML = C.PRESETS.map((p, i) => `<button class="preset" data-preset="${i}"><i style="background:${gradientCss(p.stops, 8)}"></i>${p.name}</button>`).join('');
  $$('.preset').forEach(b => b.addEventListener('click', () => {
    const p = C.PRESETS[Number(b.dataset.preset)];
    state.roleOverrides = {};
    state.spectrum = {name: p.name, source: 'preset', stops: p.stops.map(s => ({...s, color: {...s.color}}))};
    applySpectrum(); goLab();
  }));
  $('#extractRoles').addEventListener('input', e => {
    const input = e.target.closest('[data-role-color]');
    if (!input) return;
    state.roleOverrides[input.dataset.roleColor] = input.value;
    refreshExtraction(false);
  });
  $('#uploadFile').addEventListener('change', e => e.target.files[0] && loadFile(e.target.files[0]));
  $('#enterLab').addEventListener('click', () => {
    if (!state.pending) return;
    state.spectrum = {name: `${state.habitatName} · ${LS.MEDIA[sampler.lens.medium].name}`, source: 'sampled', stops: state.pending.map(s => ({...s, color: {...s.color}}))};
    applySpectrum(); goLab();
  });
  window.addEventListener('dragover', e => { if (state.stage === 'sample') { e.preventDefault(); document.body.classList.add('dropping'); } });
  window.addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('dropping'); });
  window.addEventListener('drop', e => { e.preventDefault(); document.body.classList.remove('dropping'); const f = e.dataTransfer?.files?.[0]; if (f && state.stage === 'sample') loadFile(f); });
  window.addEventListener('paste', e => { const f = [...(e.clipboardData?.files || [])].find(x => x.type.startsWith('image/')); if (f && state.stage === 'sample') loadFile(f); });
}
function syncSampleControls() {
  const l = sampler.lens;
  $$('.habitat').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.habitat === state.habitat)));
  $$('.medium').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.medium === l.medium)));
  $$('#shapeSeg button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.shape === l.shape)));
  $('#mediumNote').textContent = LS.MEDIA[l.medium].note;
  $('#blurRange').value = l.blur; $('#blurRange').nextElementSibling.textContent = l.blur;
  $('#countRange').value = l.count; $('#countRange').nextElementSibling.textContent = l.count;
}
function selectHabitat(id) {
  const sample = LS.samples.find(s => s.id === id) || LS.samples[0];
  state.habitat = sample.id; state.habitatName = sample.name;
  sampleImage(sample, img => sampler.setSource(img));
  syncSampleControls(); save();
}
function loadFile(file) {
  if (!file.type.startsWith('image/')) { toast('请选择图片文件'); return; }
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => { state.habitat = 'upload'; state.habitatName = file.name.replace(/\.[^.]+$/, '').slice(0, 16) || '上传照片'; sampler.setSource(img); syncSampleControls(); toast(`已载入「${state.habitatName}」，拖动取样窗提取光谱`); };
    img.onerror = () => toast('图片无法读取');
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
}
function editedStops(raw) {
  const stops = raw.map(s => ({...s, color: {...s.color}})), base = C.computeRoles(stops);
  const makeStop = (key, u, hex) => {
    const color = C.hexToOklch(hex);
    return {id: `role-${key}`, roleEdit: key, u: clamp(u, .01, .99), color, hex: C.oklchToHex(color), name: C.colorName(color)};
  };
  for (const [key, hex] of Object.entries(state.roleOverrides)) {
    const role = base[key];
    if (!role) continue;
    let stop = stops.find(s => s.roleEdit === key);
    if (!stop) {
      stop = stops.reduce((best, s) => Math.abs(s.u - role.u) < Math.abs(best.u - role.u) ? s : best, stops[0]);
      if (stop.roleEdit && stop.roleEdit !== key) stop = null;
    }
    if (!stop) {
      const direction = role.u > .94 ? -1 : 1;
      stop = makeStop(key, role.u + direction * .03, hex);
      stops.push(stop);
    }
    Object.assign(stop, makeStop(key, stop.u, hex));
  }
  return stops.sort((a, b) => a.u - b.u);
}
function refreshExtraction(rebuildRoles = true) {
  if (!state.rawPending) return;
  const stops = state.pending = editedStops(state.rawPending), roles = rolesWithOverrides(stops);
  $('#extractBar').style.background = gradientCss(stops, 24);
  $('#extractStops').innerHTML = stops.map(s => `<li><i style="background:${s.hex}"></i><b>${s.name}</b><code>${s.hex}</code><small>L ${fmt(s.color.L)} · C ${fmt(s.color.C, 3)} · h ${Math.round(s.color.h)}°</small></li>`).join('');
  if (rebuildRoles) $('#extractRoles').innerHTML = rolesHtml(roles);
  else for (const [key, role] of Object.entries(roles)) {
    const row = $(`.role[data-role="${key}"]`);
    row.querySelector('input').value = role.hex;
    row.querySelector('i').style.background = role.hex;
    row.querySelector('code').innerHTML = `${role.name}<br>${role.hex}`;
  }
}
function onExtract(stops) {
  state.rawPending = stops;
  refreshExtraction();
}

/* ---------- 阶段切换 ---------- */
function goLab() {
  if (state.stage === 'lab') return;
  const c = sampler.center(), lc = $('#labCanvas');
  lc.style.setProperty('--rx', `${c.x - (state.device === 'full' ? 0 : lc.offsetLeft)}px`); lc.style.setProperty('--ry', `${c.y - (state.device === 'full' ? 0 : lc.offsetTop)}px`);
  document.body.classList.add('revealing');
  state.stage = 'lab'; document.body.dataset.stage = 'lab';
  lastTime = performance.now();
  layoutDevice();
  requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.add('revealed')));
  state.revealUntil = performance.now() + 1700;
  if (!lab.ok) toast('当前浏览器不支持 WebGL2，无法渲染光空间');
  setTimeout(() => $('#labHint').classList.add('fade'), 8000);
  updateStepper();
}
function goSample() { if (videoRecorder?.active) { toast('请先停止录制再返回取样'); return; } state.stage = 'sample'; document.body.dataset.stage = 'sample'; sampler.dirty = true; syncDeviceTheme(); updateStepper(); }
function updateStepper() { $$('.step').forEach(s => s.setAttribute('aria-current', s.dataset.goto === state.stage ? 'step' : 'false')); }

/* ---------- 02 实验：界面 ---------- */
let floatingZ = 40;
function keepFloatingInside(el) {
  if (!el?.classList.contains('is-floating')) return;
  const w = Math.min(el.offsetWidth, innerWidth - 16), h = Math.min(el.offsetHeight, innerHeight - 16);
  const x = clamp(parseFloat(el.style.left) || 0, 8, Math.max(8, innerWidth - w - 8));
  const y = clamp(parseFloat(el.style.top) || 0, 8, Math.max(8, innerHeight - h - 8));
  Object.assign(el.style, {left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px`});
}
function floatPanel(el) {
  if (!el.classList.contains('is-floating')) {
    const r = el.getBoundingClientRect(), closed = el.classList.contains('dock') && el.dataset.open !== 'true';
    el.classList.add('is-floating', 'ui-floating');
    Object.assign(el.style, {left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${closed ? Math.min(420, innerHeight * .6) : r.height}px`, right: 'auto', bottom: 'auto', maxHeight: 'none', transform: 'none', margin: '0'});
  }
  el.style.zIndex = String(++floatingZ); keepFloatingInside(el);
}
function resetFloatingPanel(el) {
  el.classList.remove('is-floating', 'ui-floating');
  ['left', 'top', 'width', 'height', 'right', 'bottom', 'maxHeight', 'transform', 'margin', 'zIndex'].forEach(k => { el.style[k] = ''; });
  if (el.classList.contains('dock')) el.dataset.open = String(innerWidth > 820);
}
function bindFloatingPanel(el, handle) {
  if (!el || !handle) return;
  const minW = el.classList.contains('dock') ? 220 : 180, minH = el.classList.contains('dock') || el.classList.contains('panel') ? 160 : 40;
  handle.classList.add('float-drag-handle');
  const makeGrip = (side, id) => {
    let grip = id ? $(`#${id}`) : null;
    if (!grip) { grip = document.createElement('span'); el.appendChild(grip); }
    grip.classList.add('panel-resize', `panel-resize-${side}`);
    grip.setAttribute('role', 'separator'); grip.tabIndex = 0;
    grip.setAttribute('aria-label', `${side === 'bottom' ? '下边缘拖动调整高度' : `${side === 'left' ? '左' : '右'}边缘拖动调整宽度`}，方向键微调`);
    return grip;
  };
  const ids = el.id === 'paramDock' ? {left: 'paramDockResizeLeft', right: 'paramDockResize', bottom: 'paramDockResizeBottom'} : {};
  const grips = {left: makeGrip('left', ids.left), right: makeGrip('right', ids.right), bottom: makeGrip('bottom', ids.bottom)};
  let move = null, suppress = false;
  handle.addEventListener('pointerdown', e => {
    if (e.button !== 0 || e.target.closest('input, select, textarea')) return;
    move = {x: e.clientX, y: e.clientY, left: 0, top: 0, moved: false};
    handle.setPointerCapture(e.pointerId);
  });
  handle.addEventListener('pointermove', e => {
    if (!move) return;
    if (!move.moved && Math.hypot(e.clientX - move.x, e.clientY - move.y) < 4) return;
    if (!move.moved) {
      floatPanel(el); if (el.classList.contains('dock')) el.dataset.open = 'true';
      const r = el.getBoundingClientRect(); move.left = r.left; move.top = r.top; move.moved = true;
    }
    el.style.left = `${clamp(move.left + e.clientX - move.x, 8, Math.max(8, innerWidth - el.offsetWidth - 8))}px`;
    el.style.top = `${clamp(move.top + e.clientY - move.y, 8, Math.max(8, innerHeight - el.offsetHeight - 8))}px`;
  });
  const endMove = () => { if (move?.moved) { suppress = true; setTimeout(() => { suppress = false; }, 0); } move = null; };
  handle.addEventListener('pointerup', endMove); handle.addEventListener('pointercancel', endMove);
  handle.addEventListener('click', e => { if (suppress) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  handle.addEventListener('dblclick', e => { if (e.altKey) { e.preventDefault(); e.stopPropagation(); resetFloatingPanel(el); } });
  const bindResize = (grip, side) => {
    let resize = null;
    const apply = (w, h) => {
      if (side === 'left') el.style.left = `${resize.left + resize.w - w}px`;
      el.style.width = `${w}px`; el.style.height = `${h}px`;
    };
    grip.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      e.preventDefault(); e.stopPropagation(); floatPanel(el);
      if (el.classList.contains('dock')) el.dataset.open = 'true';
      const r = el.getBoundingClientRect();
      resize = {x: e.clientX, y: e.clientY, w: r.width, h: r.height, left: r.left, top: r.top};
      grip.setPointerCapture(e.pointerId);
    });
    grip.addEventListener('pointermove', e => {
      if (!resize) return;
      const dx = e.clientX - resize.x, dy = e.clientY - resize.y;
      const maxW = side === 'left' ? resize.left + resize.w - 8 : innerWidth - resize.left - 8;
      const w = side === 'bottom' ? resize.w : clamp(side === 'left' ? resize.w - dx : resize.w + dx, minW, Math.max(minW, maxW));
      const h = side === 'bottom' ? clamp(resize.h + dy, minH, Math.max(minH, innerHeight - resize.top - 8)) : resize.h;
      apply(w, h);
    });
    const endResize = () => { resize = null; };
    grip.addEventListener('pointerup', endResize); grip.addEventListener('pointercancel', endResize);
    grip.addEventListener('keydown', e => {
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
      if ((side === 'bottom' && ['ArrowLeft', 'ArrowRight'].includes(e.key)) || (side !== 'bottom' && ['ArrowUp', 'ArrowDown'].includes(e.key))) return;
      e.preventDefault(); floatPanel(el);
      const r = el.getBoundingClientRect(), step = e.shiftKey ? 48 : 12;
      resize = {left: r.left, top: r.top, w: r.width, h: r.height};
      const maxW = side === 'left' ? r.right - 8 : innerWidth - r.left - 8;
      const w = side !== 'bottom' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') ? clamp(r.width + (e.key === 'ArrowRight' ? step : -step), minW, maxW) : r.width;
      const h = side === 'bottom' && (e.key === 'ArrowUp' || e.key === 'ArrowDown') ? clamp(r.height + (e.key === 'ArrowDown' ? step : -step), minH, innerHeight - r.top - 8) : r.height;
      apply(w, h); resize = null;
    });
  };
  bindResize(grips.left, 'left'); bindResize(grips.right, 'right'); bindResize(grips.bottom, 'bottom');
  window.addEventListener('resize', () => keepFloatingInside(el));
}
function bindParamDock() {
  bindFloatingPanel($('#paramDock'), $('#paramDockDrag'));
  $('#paramDockReset').addEventListener('click', () => resetFloatingPanel($('#paramDock')));
}
function bindFloatingPanels() {
  bindFloatingPanel($('#dataDock'), $('#dataDock .dock-tab'));
  bindFloatingPanel($('#modeRail'), $('#modeRail'));
  bindFloatingPanel($('#materialBar'), $('#materialBar'));
  bindFloatingPanel($('.view-bar'), $('.view-bar'));
  bindFloatingPanel($('#viewMeter'), $('#viewMeter'));
  bindFloatingPanel($('.lifebar'), $('.lifebar .ribbon-head'));
  bindFloatingPanel($('#recordPanel'), $('#recordPanel .record-head'));
  bindFloatingPanel($('.sample-left'), $('.sample-left > .eyebrow'));
  bindFloatingPanel($('.sample-right'), $('.sample-right > .eyebrow'));
}
function buildLab() {
  bindParamDock();
  $('#modeRail').innerHTML = MODES.map((m, i) => `<button class="mode" data-mode="${m.id}" aria-pressed="false" title="${m.name} · ${m.en}（${i + 1}）"><svg viewBox="0 0 24 24" aria-hidden="true">${m.icon}</svg><span><b>${m.name}</b><small>${m.en}</small></span><kbd>${i + 1}</kbd></button>`).join('') + '<div class="mode-note" id="modeNote"></div>';
  $$('.mode').forEach(b => b.addEventListener('click', () => setMode(b.dataset.mode)));
  $('#materialBar').innerHTML = '<span class="mini-label">材料</span>' + MATERIALS.map(m => `<button class="mat mat-${m.id}" data-material="${m.id}" aria-pressed="false" title="${m.note}"><i></i>${m.name}</button>`).join('');
  $$('.mat').forEach(b => b.addEventListener('click', () => setMaterial(b.dataset.material)));
  $('#deviceSeg').innerHTML = DEVICES.map(d => `<button data-device="${d.id}" aria-pressed="false" title="${d.name}取景 · ${d.en}"><i class="dv dv-${d.id}"></i>${d.name}</button>`).join('');
  $$('#deviceSeg button').forEach(b => b.addEventListener('click', () => setDevice(b.dataset.device)));
  $('#fogToggle').addEventListener('click', () => setFog(!state.fogOn));
  $('#fibToggle').addEventListener('click', () => setFiber(!state.fibOn));
  $('#fogRange').addEventListener('input', e => { state.params.fog = Number(e.target.value); if (!state.fogOn) setFog(true); exitLoop('fog', true); syncParams(); save(); });

  $('#paramBody').innerHTML = PARAMS.map(g => `<details class="group" data-group="${g.id}" ${g.mode ? `data-for="${g.mode}"` : ''} ${g.open ? 'open' : ''}><summary><span><b>${g.name}</b><small>${g.en}</small></span><em>${g.layer}</em></summary><div class="group-body">${g.items.map(paramHtml).join('')}</div></details>`).join('');
  const body = $('#paramBody');
  body.addEventListener('input', e => {
    const t = e.target;
    if (t.dataset.param) { exitLoop(t.dataset.param, true); state.params[t.dataset.param] = Number(t.value); syncParams(); save(); return; }
    const ed = t.closest('[data-loop-ed]'); if (!ed) return;
    const key = ed.dataset.loopEd, loop = state.loops[key]; if (!loop) return;
    if (t.dataset.la !== undefined) loop.a = Number(t.value);
    if (t.dataset.lb !== undefined) loop.b = Number(t.value);
    if (t.dataset.lp !== undefined) loop.period = clamp(Number(t.value) || 1, .25, 240);
    renderLoopEditor(key, false); save();
  });
  body.addEventListener('click', e => {
    const b = e.target.closest('button, output'); if (!b) return;
    if (b.dataset.seg) { state.params[b.dataset.seg] = Number(b.dataset.value); syncParams(); save(); }
    if (b.dataset.toggle) { state.params[b.dataset.toggle] = !state.params[b.dataset.toggle]; syncParams(); save(); }
    if (b.dataset.action === 'clearTrace') { state.events = []; state.growth = 0; toast('痕迹与成长已清除'); }
    if (b.dataset.loop || b.dataset.loopOpen) openLoop(b.dataset.loop || b.dataset.loopOpen);
    const ed = b.closest('[data-loop-ed]');
    if (ed) {
      const key = ed.dataset.loopEd, loop = state.loops[key];
      if (b.dataset.lu && loop) { const before = loop.unit; loop.unit = b.dataset.lu; if (before !== loop.unit) loop.period = loop.unit === 'beat' ? Math.max(1, Math.round(loop.period * rhythm.bpm / 60)) : +(loop.period * 60 / rhythm.bpm).toFixed(1); }
      if (b.dataset.lw && loop) loop.wave = b.dataset.lw;
      if (b.dataset.lexit !== undefined) { exitLoop(key); return; }
      if (b.dataset.lclose !== undefined) { state.loopOpen = null; renderLoopEditor(key, true); return; }
      renderLoopEditor(key, false); save();
    }
  });
  $('#sourceSeg').innerHTML = Object.entries(LS.rhythm.SOURCES).map(([id, s]) => `<button data-source="${id}" aria-pressed="false" title="${s.note}">${s.name}</button>`).join('');
  $$('#sourceSeg button').forEach(b => b.addEventListener('click', () => { rhythm.setSource(b.dataset.source); syncRhythm(); toast(`节拍源 · ${LS.rhythm.SOURCES[b.dataset.source].name}：${LS.rhythm.SOURCES[b.dataset.source].note}`); save(); }));
  $('#speedSeg').innerHTML = LS.rhythm.SPEEDS.map(s => `<button data-speed="${s.value}" aria-pressed="false">${s.name}</button>`).join('');
  $$('#speedSeg button').forEach(b => b.addEventListener('click', () => { rhythm.speed = Number(b.dataset.speed); syncRhythm(); save(); }));
  $('#playBtn').addEventListener('click', togglePlay);
  $('#tapBtn').addEventListener('click', () => { rhythm.tap(); syncRhythm(); });
  $('#bpmDown').addEventListener('click', () => { rhythm.setBpm(rhythm.bpm - stepFor()); syncRhythm(); save(); });
  $('#bpmUp').addEventListener('click', () => { rhythm.setBpm(rhythm.bpm + stepFor()); syncRhythm(); save(); });
  $('#snapBtn').addEventListener('click', () => snapSweetSpot());
  $$('.dock-tab').forEach(t => t.addEventListener('click', () => { const d = $(`#${t.dataset.dock}`); d.dataset.open = d.dataset.open === 'true' ? 'false' : 'true'; }));
  rhythm.onBeat = onBeat; bindFloatingPanels();
  bindCanvas(); bindCanvasMove(); bindDeviceBackground(); bindRibbon(); bindPlan();
  window.addEventListener('resize', layoutDevice);
}
const stepFor = () => rhythm.bpm < 10 ? .2 : 2;
const LOOP_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12a8 8 0 0 1 13.7-5.6L20 8.7M20 4v4.7h-4.7M20 12a8 8 0 0 1-13.7 5.6L4 15.3M4 20v-4.7h4.7"/></svg>';
function paramHtml(p) {
  if (p.type === 'plan') return `<div class="plan-wrap"><div class="plan-head"><span>平面 · 光源位置</span><small>拖动光点移动光源；也可在空间中直接拖动光球</small></div><canvas id="planCanvas" class="plan" aria-label="空间平面图：拖动光源点"></canvas></div>`;
  if (p.type === 'seg') return `<div class="prow seg-row"><span>${p.label}</span><div class="seg small">${p.options.map(([v, l]) => `<button data-seg="${p.key}" data-value="${v}" aria-pressed="false">${l}</button>`).join('')}</div></div>`;
  if (p.type === 'toggle') return `<div class="prow"><span>${p.label}</span><button class="toggle" data-toggle="${p.key}" aria-pressed="false"><i></i></button></div>`;
  if (p.type === 'button') return `<div class="prow"><button class="wide-btn" data-action="${p.key}">${p.label}</button></div>`;
  return `<div class="prow slider" data-row="${p.key}"><span class="plabel">${p.label}</span><button class="loop-btn" data-loop="${p.key}" aria-pressed="false" title="循环 LOOP：让这一参数段随节拍往复">${LOOP_ICON}</button><output data-out="${p.key}" data-loop-open="${p.key}" title="点击设置循环"></output><div class="track"><i class="loop-band"></i><input type="range" data-param="${p.key}" min="${p.min}" max="${p.max}" step="${p.step}" aria-label="${p.label}"></div><div class="loop-ed" data-loop-ed="${p.key}" hidden></div></div>`;
}
function syncParams() {
  for (const p of PARAMS.flatMap(g => g.items)) {
    const v = state.params[p.key];
    if (!p.type) syncRange(p);
    else if (p.type === 'seg') $$(`[data-seg="${p.key}"]`).forEach(b => b.setAttribute('aria-pressed', String(Number(b.dataset.value) === v)));
    else if (p.type === 'toggle') $(`[data-toggle="${p.key}"]`).setAttribute('aria-pressed', String(!!v));
  }
  $('#fogRange').value = state.params.fog;
  $('#fogRange').style.setProperty('--fill', `${state.params.fog * 100}%`);
}
function syncRange(p) {
  const v = state.params[p.key];
  for (const input of $$(`[data-param="${p.key}"]`)) {
    if (Number(input.value) !== v) input.value = v;
    input.style.setProperty('--fill', `${(v - p.min) / (p.max - p.min) * 100}%`);
  }
  for (const out of $$(`[data-out="${p.key}"]`)) out.textContent = p.fmt ? p.fmt(p.step >= 1 ? Math.round(v) : v) : fmt(v);
}

/* ---------- 参数循环 LOOP：任一参数段可在两个值之间随主时钟往复 ---------- */
const WAVES = [['sine', '正弦'], ['tri', '三角'], ['saw', '锯齿'], ['pulse', '随脉']];
function openLoop(key) {
  const p = RANGE_PARAMS.get(key); if (!p) return;
  if (!state.loops[key]) {
    const span = p.max - p.min, v = state.params[key];
    state.loops[key] = {a: clamp(v - span * .22, p.min, p.max), b: clamp(v + span * .22, p.min, p.max), period: 8, unit: 'beat', wave: 'sine'};
    toast(`「${p.label}」进入循环：随节拍往复，可在下方调整区间与周期`);
  }
  const prev = state.loopOpen;
  state.loopOpen = prev === key ? null : key;
  if (prev && prev !== key) renderLoopEditor(prev, true);
  renderLoopEditor(key, state.loopOpen !== key);
  save();
}
function exitLoop(key, silent) {
  if (!state.loops[key]) return;
  delete state.loops[key];
  if (state.loopOpen === key) state.loopOpen = null;
  renderLoopEditor(key, true);
  const p = RANGE_PARAMS.get(key);
  if (!silent) toast(`已退出「${p.label}」的循环，数值停在 ${p.fmt ? p.fmt(state.params[key]) : fmt(state.params[key])}`);
  syncParams(); save();
}
function renderLoopEditor(key, close) {
  const row = $(`[data-row="${key}"]`); if (!row) return;
  const ed = row.querySelector('.loop-ed'), loop = state.loops[key], p = RANGE_PARAMS.get(key);
  row.classList.toggle('looping', !!loop);
  row.querySelector('.loop-btn').setAttribute('aria-pressed', String(!!loop));
  const track = row.querySelector('.track');
  if (loop) {
    const lo = Math.min(loop.a, loop.b), hi = Math.max(loop.a, loop.b);
    track.style.setProperty('--la', `${(lo - p.min) / (p.max - p.min) * 100}%`);
    track.style.setProperty('--lb', `${(hi - p.min) / (p.max - p.min) * 100}%`);
  }
  if (close || !loop) { ed.hidden = true; ed.innerHTML = ''; return; }
  const f = v => p.fmt ? p.fmt(p.step >= 1 ? Math.round(v) : v) : fmt(v);
  if (!ed.innerHTML) {
    ed.innerHTML = `<div class="loop-head"><b>循环 · LOOP</b><small>参数段在「起 ↔ 止」之间随主时钟往复</small><button class="loop-x" data-lclose aria-label="收起">×</button></div>
      <div class="dual"><input type="range" data-la min="${p.min}" max="${p.max}" step="${p.step}" aria-label="循环起点"><input type="range" data-lb min="${p.min}" max="${p.max}" step="${p.step}" aria-label="循环终点"></div>
      <div class="loop-vals"><span>起 <b data-la-out></b></span><span>止 <b data-lb-out></b></span></div>
      <div class="loop-row"><span>周期</span><input type="number" data-lp min=".25" max="240" step=".25" aria-label="周期"><div class="seg small"><button data-lu="beat">拍</button><button data-lu="s">秒</button></div></div>
      <div class="loop-row"><span>波形</span><div class="seg small">${WAVES.map(([id, n]) => `<button data-lw="${id}">${n}</button>`).join('')}</div></div>
      <button class="wide-btn exit" data-lexit>退出循环</button>`;
  }
  ed.hidden = false;
  const la = ed.querySelector('[data-la]'), lb = ed.querySelector('[data-lb]'), lp = ed.querySelector('[data-lp]');
  if (document.activeElement !== la) la.value = loop.a;
  if (document.activeElement !== lb) lb.value = loop.b;
  if (document.activeElement !== lp) lp.value = loop.period;
  ed.querySelector('[data-la-out]').textContent = f(loop.a);
  ed.querySelector('[data-lb-out]').textContent = f(loop.b);
  $$('[data-lu]', ed).forEach(b => b.setAttribute('aria-pressed', String(b.dataset.lu === loop.unit)));
  $$('[data-lw]', ed).forEach(b => b.setAttribute('aria-pressed', String(b.dataset.lw === loop.wave)));
}
function applyLoops() {
  for (const [key, loop] of Object.entries(state.loops)) {
    const p = RANGE_PARAMS.get(key); if (!p) continue;
    const x = loop.unit === 'beat' ? rhythm.phase / Math.max(.25, loop.period) : rhythm.time / Math.max(.25, loop.period);
    const fr = x - Math.floor(x);
    const k = loop.wave === 'tri' ? 1 - Math.abs(1 - 2 * fr) : loop.wave === 'saw' ? fr : loop.wave === 'pulse' ? clamp(rhythm.signals.pulse) : .5 - .5 * Math.cos(fr * Math.PI * 2);
    let v = lerp(loop.a, loop.b, k);
    if (p.step >= 1) v = Math.round(v);
    state.params[key] = v;
  }
}
function syncLoopUI() {
  for (const key of Object.keys(state.loops)) {
    const p = RANGE_PARAMS.get(key); if (p) syncRange(p);
    if (key === 'fog') { $('#fogRange').value = state.params.fog; $('#fogRange').style.setProperty('--fill', `${state.params.fog * 100}%`); }
  }
}

function syncRhythm() {
  const s = LS.rhythm.SOURCES[rhythm.source];
  $$('#sourceSeg button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.source === rhythm.source)));
  $$('#speedSeg button').forEach(b => b.setAttribute('aria-pressed', String(Number(b.dataset.speed) === rhythm.speed)));
  $('#bpmVal').textContent = rhythm.bpm < 10 ? rhythm.bpm.toFixed(1) : Math.round(rhythm.bpm);
  $('#bpmUnit').textContent = s.unit;
  $('#playBtn').innerHTML = rhythm.playing ? '<i class="pause"></i>' : '<i class="playtri"></i>';
  $('#playBtn').setAttribute('aria-label', rhythm.playing ? '暂停' : '播放');
}
function togglePlay() { rhythm.playing = !rhythm.playing; syncRhythm(); }
const modeOf = id => MODES.find(m => m.id === id);
function setCam(cam) { Object.assign(state.cam, {ty: cam.yaw, tp: cam.pitch, td: cam.dist}); state.pan = [0, 0, 0]; }
function setMode(id) {
  state.mode = id;
  $$('.mode').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === id)));
  const m = modeOf(id);
  $('#modeNote').innerHTML = `<b>${m.name} · ${m.en}</b><p>${m.note}</p><small>参考：${m.ref}</small>`;
  setCam(m.cam);
  $$('.group[data-for]').forEach(g => { g.hidden = g.dataset.for !== id; });
  const cur = $(`.group[data-for="${id}"]`); if (cur) { cur.open = true; $('#paramBody').scrollTop = 0; }
  document.body.dataset.mode = id;
  save();
}
function setMaterial(id, applyDefaults = true) {
  state.material = id;
  const m = MATERIALS.find(x => x.id === id);
  if (applyDefaults) { for (const [k, v] of Object.entries(m.set)) if (!state.loops[k]) state.params[k] = v; syncParams(); }
  $$('.mat').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.material === id)));
  save();
}
function setFiber(on) {
  state.fibOn = on;
  $('#fibToggle').setAttribute('aria-pressed', String(on));
  $('#fibToggle').querySelector('span').textContent = on ? '导光丝 · 开' : '导光丝 · 关';
  document.body.dataset.fiber = on ? 'on' : 'off';
  save();
}
const FIBER_AUTO = {mirror: 1, anam: 1, halo: 1, pet: 3, abyss: 2};
function setFog(on) {
  state.fogOn = on;
  $('#fogToggle').setAttribute('aria-pressed', String(on));
  $('#fogToggle').querySelector('span').textContent = on ? '雾 · 开' : '雾 · 关';
  document.body.dataset.fog = on ? 'on' : 'off';
  save();
}
function snapSweetSpot(silent) {
  if (state.mode !== 'anam') setMode('anam'); else setCam(modeOf('anam').cam);
  if (!silent) toast('回到视点：投形在此处重新闭合为完整的形');
}

/* ---------- 设备取景：手机 / 平板（暗色环境与屏幕溢光） ---------- */
function syncDeviceTheme() {
  const dark = document.body.dataset.stage === 'lab' && document.body.dataset.device !== 'full';
  document.querySelector('meta[name="theme-color"]').content = dark ? '#101116' : '#f3f3f1';
  document.querySelector('meta[name="color-scheme"]').content = dark ? 'dark' : 'light';
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
}
function setDevice(id) {
  if (window.innerWidth < 820 && id !== 'full') { toast('窄屏下仅支持全屏取景'); id = 'full'; }
  if (state.device !== id) state.deviceOffset = {x: 0, y: 0};
  state.device = id;
  document.body.dataset.device = id;
  layoutDevice(); save();
}
function syncCanvasMoveHandle() {
  const h = $('#canvasMoveHandle'), r = $('#labCanvas').getBoundingClientRect();
  Object.assign(h.style, {left: `${r.left + r.width / 2}px`, top: `${r.top + r.height / 2}px`, width: `${r.width * .5}px`, height: `${r.height * .5}px`});
  h.setAttribute('aria-label', '拖动平移内部画面的中心区域，双击复位');
}
function layoutDevice() {
  const cv = $('#labCanvas'), stage = $('#deviceStage'), dev = DEVICES.find(d => d.id === state.device);
  if (!dev || dev.id === 'full' || window.innerWidth < 820) {
    state.device = 'full'; state.deviceOffset = {x: 0, y: 0};
    cv.removeAttribute('style'); stage.hidden = true; document.body.dataset.device = 'full';
    $$('#deviceSeg button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.device === 'full')));
    syncCanvasMoveHandle(); syncDeviceTheme(); return;
  }
  document.body.dataset.device = dev.id;
  $$('#deviceSeg button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.device === dev.id)));
  const W = window.innerWidth, H = window.innerHeight;
  const area = {x: 120, y: 84, w: W - 120 - 340, h: H - 84 - 186};
  const [cw, ch] = dev.cm;
  const ppc = dev.id === 'phone' ? Math.min(area.h * .9 / ch, area.w * .55 / cw) : Math.min(area.w * .84 / cw, area.h * .92 / ch);
  const dw = cw * ppc, dh = ch * ppc, baseX = area.x + (area.w - dw) / 2, baseY = area.y + (area.h - dh) * (dev.id === 'phone' ? .3 : .42);
  const dx = clamp(baseX + state.deviceOffset.x, 8, Math.max(8, W - dw - 8)), dy = clamp(baseY + state.deviceOffset.y, 8, Math.max(8, H - dh - 8));
  state.deviceOffset = {x: dx - baseX, y: dy - baseY};
  const bz = dev.bezel * ppc;
  const scr = {x: dx + bz, y: dy + bz, w: dw - bz * 2, h: dh - bz * 2};
  Object.assign(cv.style, {left: `${scr.x}px`, top: `${scr.y}px`, width: `${scr.w}px`, height: `${scr.h}px`, borderRadius: `${dev.screenR * ppc}px`});
  stage.hidden = false;
  for (const el of $$('.device-glow, .device-bloom, .device-body', stage)) Object.assign(el.style, {left: `${dx}px`, top: `${dy}px`, width: `${dw}px`, height: `${dh}px`, borderRadius: `${dev.radius * ppc}px`});
  syncCanvasMoveHandle(); applyScreenColor(); syncDeviceTheme();
}
function applyScreenColor() {
  if (state.device === 'full') return;
  const [r, g, b] = state.screen.map(v => Math.round(clamp(v) * 255));
  document.documentElement.style.setProperty('--screen', `rgb(${r},${g},${b})`);
}

/* ---------- 光谱色带（可拖动节点 / 点击改色） ---------- */
function renderRibbon() {
  const r = $('#ribbon'); if (!r) return;
  const stops = state.spectrum.stops, roles = state.roles;
  r.style.background = gradientCss(stops, 32);
  r.innerHTML = `<div class="tide-window" id="tideWindow"></div>` + stops.map((s, i) => `<button class="knot" data-knot="${i}" style="left:${s.u * 100}%;--c:${s.hex}" title="${s.name} ${s.hex} · 拖动调整位置，单击改色"></button>`).join('') +
    `<span class="id-mark" style="left:${roles.identity.u * 100}%" title="身份色"></span>`;
  $('#ribbonName').textContent = state.spectrum.name;
  $('#ribbonRoles').innerHTML = ['identity', 'far', 'near', 'accent', 'trace'].map(k => `<span title="${roles[k].label}「${roles[k].question}」"><i style="background:${roles[k].hex}"></i>${roles[k].label.replace('空间色 · ', '')}</span>`).join('');
}
function bindRibbon() {
  const r = $('#ribbon'), picker = $('#stopColor');
  let drag = null;
  r.addEventListener('pointerdown', e => {
    const k = e.target.closest('.knot'); if (!k) return;
    drag = {x: e.clientX, moved: false, stop: state.spectrum.stops[Number(k.dataset.knot)]};
    k.setPointerCapture(e.pointerId);
  });
  r.addEventListener('pointermove', e => {
    if (!drag) return;
    if (Math.abs(e.clientX - drag.x) > 3) drag.moved = true;
    if (!drag.moved) return;
    const rect = r.getBoundingClientRect(), stops = state.spectrum.stops, i = stops.indexOf(drag.stop);
    const lo = i > 0 ? stops[i - 1].u + .02 : 0, hi = i < stops.length - 1 ? stops[i + 1].u - .02 : 1;
    drag.stop.u = clamp((e.clientX - rect.left) / rect.width, lo, hi);
    $(`[data-knot="${i}"]`).style.left = `${drag.stop.u * 100}%`;
    clearTimeout(bindRibbon.t); bindRibbon.t = setTimeout(applySpectrum, 30);
  });
  r.addEventListener('pointerup', () => {
    if (drag && !drag.moved) { picker.value = drag.stop.hex; picker.dataset.i = String(state.spectrum.stops.indexOf(drag.stop)); picker.click(); }
    drag = null;
  });
  picker.addEventListener('input', () => {
    const s = state.spectrum.stops[Number(picker.dataset.i)]; if (!s) return;
    state.roleOverrides = {};
    s.color = C.hexToOklch(picker.value); s.name = C.colorName(s.color); applySpectrum();
  });
}

/* ---------- 平面图：俯视曲面空间，拖动光源 ---------- */
function planMap() {
  const c = $('#planCanvas'); if (!c) return null;
  const w = c.clientWidth, h = c.clientHeight, pad = 10, s = Math.min((w - pad * 2) / 21, (h - pad * 2) / 16);
  const ox = (w - 21 * s) / 2, oy = (h - 16 * s) / 2;
  return {c, w, h, s, toPx: (x, z) => [ox + (z + 7) * s, oy + (x + 8) * s], toWorld: (px, py) => [(py - oy) / s - 8, (px - ox) / s - 7]};
}
function drawPlan() {
  const m = planMap(); if (!m || !m.w) return;
  const {c, w, h, s, toPx} = m, dpr = 2;
  if (c.width !== w * dpr) { c.width = w * dpr; c.height = h * dpr; }
  const x = c.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, w, h);
  const P = state.params, r = (.35 + 2.55 * P.roundness) * s, [ax, ay] = toPx(-8, -7);
  x.fillStyle = 'rgba(255,255,255,.7)'; x.strokeStyle = 'rgba(28,32,38,.28)'; x.lineWidth = 1;
  x.beginPath(); x.roundRect(ax, ay, 21 * s, 16 * s, r); x.fill(); x.stroke();
  if (P.ribs > .05) {
    x.save(); x.beginPath(); x.roundRect(ax, ay, 21 * s, 16 * s, r); x.clip(); x.strokeStyle = `rgba(28,32,38,${.05 + .08 * P.ribs})`;
    for (let k = -8; k <= 8; k += 1.6) { x.beginPath(); for (let z = -7; z <= 14; z += .5) { const [px, py] = toPx(k + .9 * P.flow * Math.sin(z * .27 + k), z); z === -7 ? x.moveTo(px, py) : x.lineTo(px, py); } x.stroke(); }
    x.restore();
  }
  const w8 = state.weights, id = state.roles.identity.hex;
  if (w8[0] > .1) { const [p1x, p1y] = toPx(-2.35 * P.apOpen * P.size, -7), [, p2y] = toPx(2.35 * P.apOpen * P.size, -7); x.strokeStyle = id; x.lineWidth = 4; x.beginPath(); x.moveTo(p1x, p1y); x.lineTo(p1x, p2y); x.stroke(); }
  if (w8[4] > .1) { const [px, py] = toPx(0, -.6); x.strokeStyle = id; x.lineWidth = 1.5; x.beginPath(); x.ellipse(px, py, 2.2 * P.abyOpen * P.size * s, 2.9 * P.abyOpen * P.size * s, 0, 0, Math.PI * 2); x.stroke(); }
  if (w8[3] > .1) { const pc = state.pet.center, [px, py] = toPx(pc[0], pc[2]); x.fillStyle = id; x.globalAlpha = .6; x.beginPath(); x.arc(px, py, 1.1 * P.size * s, 0, Math.PI * 2); x.fill(); x.globalAlpha = 1; }
  if (w8[2] > .1) { const [px, py] = toPx(0, -6); x.strokeStyle = id; x.lineWidth = 3; x.beginPath(); x.moveTo(px, py - 1.75 * s); x.lineTo(px, py + 1.75 * s); x.stroke(); }
  const cam = state.cam;
  if (cam.basis) {
    const [cx, cy] = toPx(cam.pos[0], cam.pos[2]), f = cam.basis.f, ang = Math.atan2(f[0], f[2]), half = Math.atan(Math.tan(P.fov * Math.PI / 360) * 1.3);
    x.fillStyle = 'rgba(28,32,38,.1)'; x.beginPath(); x.moveTo(cx, cy); x.arc(cx, cy, 40, ang - half, ang + half); x.closePath(); x.fill();
    x.fillStyle = '#1c2026'; x.beginPath(); x.arc(cx, cy, 3.5, 0, Math.PI * 2); x.fill();
  }
  const [lx, ly] = toPx(P.lampX, P.lampZ), lc = C.oklchToHex(C.sampleStops(state.spectrum.stops, P.lampU));
  const g = x.createRadialGradient(lx, ly, 0, lx, ly, 22); g.addColorStop(0, lc); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.globalAlpha = .4 + .6 * Math.min(1, P.lampI); x.beginPath(); x.arc(lx, ly, 22, 0, Math.PI * 2); x.fill(); x.globalAlpha = 1;
  x.fillStyle = lc; x.strokeStyle = '#fff'; x.lineWidth = 2; x.beginPath(); x.arc(lx, ly, 6, 0, Math.PI * 2); x.fill(); x.stroke();
}
function moveLamp(xw, zw) {
  const P = state.params;
  const nx = clamp(xw, -7.4, 7.4), nz = clamp(zw, -6.4, 13.4);
  if (LS.lab.roomSDF([nx, P.lampY, nz], P.roundness, P.flow) < .35) return;
  P.lampX = nx; P.lampZ = nz; save();
}
function bindPlan() {
  const c = $('#planCanvas'); if (!c) return;
  let dragging = false;
  const at = e => { const r = c.getBoundingClientRect(), m = planMap(); return m.toWorld(e.clientX - r.left, e.clientY - r.top); };
  c.addEventListener('pointerdown', e => { dragging = true; c.setPointerCapture(e.pointerId); const [xw, zw] = at(e); moveLamp(xw, zw); });
  c.addEventListener('pointermove', e => { if (dragging) { const [xw, zw] = at(e); moveLamp(xw, zw); } });
  c.addEventListener('pointerup', () => { dragging = false; });
}

/* ---------- 相机、拾取 ---------- */
const v3 = {
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s], dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: a => Math.hypot(a[0], a[1], a[2]), norm: a => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }, lerp: (a, b, t) => a.map((v, i) => lerp(v, b[i], t))
};
function basis(from, to) {
  const f = v3.norm(v3.sub(to, from)), up = Math.abs(f[1]) > .985 ? [0, 0, -1] : [0, 1, 0];
  const r = v3.norm(v3.cross(f, up)), u = v3.cross(r, f);
  return {r, u, f, mat: new Float32Array([...r, ...u, ...f])};
}
function orbit(target, yaw, pitch, dist) { return v3.add(target, [Math.sin(yaw) * Math.cos(pitch) * dist, Math.sin(pitch) * dist, Math.cos(yaw) * Math.cos(pitch) * dist]); }
const ANAM = modeOf('anam').cam;
const PROJ_POS = orbit(ANAM.target, ANAM.yaw, ANAM.pitch, ANAM.dist);
const PROJ_BASIS = basis(PROJ_POS, ANAM.target);
function tanEff() {
  const cv = $('#labCanvas'), aspect = cv.clientWidth / Math.max(1, cv.clientHeight), t = Math.tan(state.params.fov * Math.PI / 360);
  return t * Math.max(1, .5 / aspect);
}
function keepInside(p) {
  const P = state.params, sdf = q => LS.lab.roomSDF(q, P.roundness, P.flow);
  let q = [clamp(p[0], -7, 7), clamp(p[1], .45, 6.05), clamp(p[2], -6.2, 13.2)];
  for (let i = 0; i < 4; i++) {
    const d = sdf(q); if (d >= .5) break;
    const e = .05, g = v3.norm([sdf([q[0] + e, q[1], q[2]]) - sdf([q[0] - e, q[1], q[2]]), sdf([q[0], q[1] + e, q[2]]) - sdf([q[0], q[1] - e, q[2]]), sdf([q[0], q[1], q[2] + e]) - sdf([q[0], q[1], q[2] - e])]);
    q = v3.add(q, v3.mul(g, .5 - d + .02));
  }
  return q;
}
function updateCamera(dt) {
  const c = state.cam, k = 1 - Math.exp(-dt * 6), m = modeOf(state.mode).cam;
  c.ty = clamp(c.ty, -1.35, 1.35); c.tp = clamp(c.tp, m.pmin, m.pmax);
  c.yaw += (c.ty - c.yaw) * k; c.pitch += (c.tp - c.pitch) * k; c.dist += (c.td - c.dist) * k;
  const sum = state.weights.reduce((a, b) => a + b, 0) || 1;
  const target = v3.add(MODES.reduce((acc, mm, i) => v3.add(acc, v3.mul(mm.cam.target, state.weights[i] / sum)), [0, 0, 0]), state.pan);
  c.pos = keepInside(orbit(target, c.yaw, c.pitch, c.dist));
  c.target = target; c.basis = basis(c.pos, target);
}
function rayFrom(px, py) {
  const cv = $('#labCanvas'), w = cv.clientWidth, h = cv.clientHeight, tf = tanEff();
  const x = (px - w / 2) / h * 2 * tf, y = -(py - h / 2) / h * 2 * tf, b = state.cam.basis;
  return v3.norm(v3.add(v3.add(v3.mul(b.r, x), v3.mul(b.u, y)), b.f));
}
function pick(px, py) { const P = state.params; return LS.lab.marchRoom(state.cam.pos, rayFrom(px, py), P.roundness, P.flow).point; }
function respond(point) {
  const quant = state.params.quantize && rhythm.playing;
  const start = quant ? rhythm.nextBeatTime() : rhythm.time;
  state.events.push({pos: point, start});
  if (state.events.length > 8) state.events.shift();
  state.growth = clamp(state.growth + .07 * state.params.growthRate);
  state.lastInteract = performance.now();
  state.attn.goal = point; state.attn.amt = 1;
  const delay = Math.max(0, (start - rhythm.time) / rhythm.speed * 1000);
  $('#responseVal').textContent = quant ? `回应延迟 ${Math.round(delay)} ms · 落在下一拍` : '即时回应';
}

/* ---------- 光宠：揉捏、回弹、情绪 ---------- */
const petActive = () => state.weights[3] > .5;
function petRadius() {
  const P = state.params, s = P.size * (1 + .22 * state.growth);
  return 1.18 * s * (1 + .16 * (rhythm.signals.breath - .5) * P.breathAmt);
}
function petGrab(ro, rd, px, py) {
  const pet = state.pet, c = pet.center, R = petRadius();
  const t = LS.lab.raySphere(ro, rd, c, R * 1.08);
  if (t < 0) return false;
  const hit = v3.add(ro, v3.mul(rd, t)), local = v3.sub(hit, c), normal = v3.norm(local);
  let idx = pet.slots.findIndex(s => !s);
  if (idx < 0) idx = pet.slots.reduce((best, s, i) => s.born < pet.slots[best].born ? i : best, 0);
  const slot = {a: v3.mul(normal, R * .98), r: R * (.5 + .22 * state.params.petJelly), d: [0, 0, 0, 0], v: [0, 0, 0, 0], drag: [0, 0, 0], press: 0, held: true, moved: false,
    normal, hit, planeN: state.cam.basis.f, born: performance.now(), sx: px, sy: py};
  pet.slots[idx] = slot; pet.grab = slot;
  pet.lastTouch = performance.now(); pet.status = '被揉捏';
  return true;
}
function petDrag(px, py) {
  const g = state.pet.grab; if (!g) return;
  const ro = state.cam.pos, rd = rayFrom(px, py), denom = v3.dot(rd, g.planeN);
  if (Math.abs(denom) < 1e-4) return;
  const t = v3.dot(v3.sub(g.hit, ro), g.planeN) / denom;
  let drag = v3.sub(v3.add(ro, v3.mul(rd, t)), g.hit);
  const R = petRadius(), L = v3.len(drag), max = R * 1.6;
  if (L > max) drag = v3.mul(drag, max / L * (1 + Math.log(L / max) * .15));
  if (Math.hypot(px - g.sx, py - g.sy) > 6) g.moved = true;
  g.drag = drag;
}
function petRelease() {
  const pet = state.pet, g = pet.grab; if (!g) return;
  g.held = false; pet.grab = null;
  const energy = Math.hypot(...g.d), P = state.params;
  pet.squashV -= (energy * 1.6 + (g.moved ? 0 : .9)) * (.4 + P.petJelly);
  pet.mood = clamp(pet.mood + (g.moved ? .06 : .1));
  if (!g.moved) { respond(v3.add(pet.center, g.a)); pet.status = '激灵'; } else pet.status = '回弹中';
  state.lastInteract = performance.now();
}
function updatePet(dt, now) {
  const pet = state.pet, P = state.params, R = petRadius();
  const kk = 9 / (P.petRecover * P.petRecover), cc = 2 * Math.sqrt(kk) * lerp(1.15, .5, P.petJelly);
  for (let i = 0; i < 4; i++) {
    const s = pet.slots[i]; if (!s) continue;
    if (s.held) {
      // 原地按住 → 凹陷加深；拖动 → 拉出光丝
      s.press = Math.min(R * .45, s.press + dt * R * (s.moved ? 0 : .6));
      const target = [...s.drag, s.press];
      s.d = s.d.map((v, k) => lerp(v, target[k], 1 - Math.exp(-dt * 14)));
      s.v = [0, 0, 0, 0];
    } else {
      // 松手：带阻尼的弹簧，像捏捏乐一样缓慢回弹，果冻弹性越高越会轻微过冲
      s.v = s.v.map((v, k) => v + (-kk * s.d[k] - cc * v) * dt);
      s.d = s.d.map((v, k) => v + s.v[k] * dt);
      if (Math.hypot(...s.d) < .003 && Math.hypot(...s.v) < .01) pet.slots[i] = null;
    }
  }
  const w = lerp(14, 6.5, P.petJelly), z = lerp(.55, .12, P.petJelly);
  pet.squashV += (-w * w * pet.squash - 2 * z * w * pet.squashV) * dt;
  pet.squash = clamp(pet.squash + pet.squashV * dt, -.34, .34);
  const idle = (now - Math.max(pet.lastTouch, state.lastInteract)) / 1000;
  const goal = idle > 25 ? .22 : idle > 8 ? .5 : .85;
  pet.mood += (goal - pet.mood) * (1 - Math.exp(-dt * (goal < pet.mood ? .05 : .8)));
  if (!pet.grab && !pet.slots.some(Boolean)) pet.status = idle > 25 ? '困倦 · 呼吸变慢' : pet.mood > .7 ? '开心' : '清醒';
  const a = state.attn, lean = v3.mul(v3.sub(a.pos, PET_HOME), .08 * a.amt);
  pet.center = v3.add(PET_HOME, v3.add(lean, [0, -(1 - pet.mood) * .35 + Math.max(0, -pet.squash) * .3, 0]));
}

function bindCanvasMove() {
  const h = $('#canvasMoveHandle');
  let drag = null;
  const moveBy = (dx, dy) => {
    const b = state.cam.basis; if (!b) return;
    const scale = 2 * state.cam.dist * tanEff() / Math.max(1, $('#labCanvas').clientHeight);
    state.pan = v3.add(state.pan, v3.add(v3.mul(b.r, -dx * scale), v3.mul(b.u, dy * scale)));
    const length = v3.len(state.pan); if (length > 8) state.pan = v3.mul(state.pan, 8 / length);
  };
  h.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    e.preventDefault(); e.stopPropagation(); drag = {x: e.clientX, y: e.clientY, moved: false};
    h.setPointerCapture(e.pointerId); h.dataset.drag = 'true';
  });
  h.addEventListener('pointermove', e => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.hypot(dx, dy) > 2) drag.moved = true;
    moveBy(dx, dy); drag.x = e.clientX; drag.y = e.clientY;
  });
  const end = e => {
    if (drag && !drag.moved && e.type === 'pointerup' && state.cam.basis) {
      const r = $('#labCanvas').getBoundingClientRect(); respond(pick(e.clientX - r.left, e.clientY - r.top));
    }
    drag = null; delete h.dataset.drag;
  };
  h.addEventListener('pointerup', end); h.addEventListener('pointercancel', end);
  h.addEventListener('dblclick', e => { e.preventDefault(); state.pan = [0, 0, 0]; toast('画面平移位置已复位'); });
  h.addEventListener('keydown', e => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    moveBy(e.key === 'ArrowLeft' ? 40 : e.key === 'ArrowRight' ? -40 : 0, e.key === 'ArrowUp' ? 40 : e.key === 'ArrowDown' ? -40 : 0);
  });
}
function bindDeviceBackground() {
  const stage = $('#deviceStage');
  let drag = null;
  stage.addEventListener('pointerdown', e => {
    if (state.device === 'full' || e.button !== 0) return;
    e.preventDefault(); drag = {x: e.clientX, y: e.clientY};
    stage.setPointerCapture(e.pointerId); stage.dataset.drag = 'true';
  });
  stage.addEventListener('pointermove', e => {
    if (!drag || state.device === 'full') return;
    state.deviceOffset.x += e.clientX - drag.x; state.deviceOffset.y += e.clientY - drag.y;
    drag.x = e.clientX; drag.y = e.clientY; layoutDevice(); save();
  });
  const end = () => { drag = null; delete stage.dataset.drag; };
  stage.addEventListener('pointerup', end); stage.addEventListener('pointercancel', end);
  stage.addEventListener('dblclick', e => {
    if (state.device === 'full') return;
    e.preventDefault(); state.deviceOffset = {x: 0, y: 0}; layoutDevice(); save(); toast('设备位置已复位');
  });
}
/* ---------- 画布交互：光源 > 光宠 > 旋转 / 回应 ---------- */
function bindCanvas() {
  const cv = $('#labCanvas');
  const pos = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  cv.addEventListener('pointerdown', e => {
    if (!state.cam.basis) return;
    const [x, y] = pos(e), ro = state.cam.pos, rd = rayFrom(x, y), P = state.params;
    cv.setPointerCapture(e.pointerId); $('#labHint').classList.add('fade');
    if (P.lampI > .01 && LS.lab.raySphere(ro, rd, [P.lampX, P.lampY, P.lampZ], .45) > 0) { state.pointer.drag = {kind: 'lamp'}; cv.dataset.drag = 'lamp'; return; }
    if (petActive() && petGrab(ro, rd, x, y)) { state.pointer.drag = {kind: 'pet'}; cv.dataset.drag = 'pet'; return; }
    state.pointer.drag = {kind: 'orbit', x, y, sx: x, sy: y, moved: false};
  });
  cv.addEventListener('pointermove', e => {
    const [x, y] = pos(e); state.pointer.x = x; state.pointer.y = y; state.pointer.inside = true;
    const d = state.pointer.drag;
    if (!d) {
      if (!state.cam.basis) return;
      const ro = state.cam.pos, rd = rayFrom(x, y), P = state.params;
      const overLamp = P.lampI > .01 && LS.lab.raySphere(ro, rd, [P.lampX, P.lampY, P.lampZ], .45) > 0;
      const overPet = !overLamp && petActive() && LS.lab.raySphere(ro, rd, state.pet.center, petRadius() * 1.08) > 0;
      cv.dataset.hover = overLamp ? 'lamp' : overPet ? 'pet' : '';
      state.attn.goal = pick(x, y);
      return;
    }
    if (d.kind === 'lamp') {
      const ro = state.cam.pos, rd = rayFrom(x, y), P = state.params;
      if (Math.abs(rd[1]) > 1e-3) { const t = (P.lampY - ro[1]) / rd[1]; if (t > 0) { const q = v3.add(ro, v3.mul(rd, t)); moveLamp(q[0], q[2]); } }
      return;
    }
    if (d.kind === 'pet') { petDrag(x, y); return; }
    if (Math.hypot(x - d.sx, y - d.sy) > 5) d.moved = true;
    if (d.moved) {
      state.cam.ty -= (x - d.x) * .005;
      state.cam.tp += (y - d.y) * (state.mode === 'abyss' ? -.005 : .004);
      cv.dataset.drag = 'orbit';
    }
    d.x = x; d.y = y;
  });
  const end = e => {
    const d = state.pointer.drag; state.pointer.drag = null; delete cv.dataset.drag;
    if (!d) return;
    if (d.kind === 'pet') petRelease();
    else if (d.kind === 'orbit' && !d.moved && e.type === 'pointerup') respond(pick(d.sx, d.sy));
  };
  cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
  cv.addEventListener('pointerleave', () => { state.pointer.inside = false; });
  cv.addEventListener('wheel', e => { e.preventDefault(); state.cam.td = clamp(state.cam.td * Math.exp(e.deltaY * .001), 3.5, 16); }, {passive: false});
  cv.addEventListener('dblclick', () => setCam(modeOf(state.mode).cam));
}
function onBeat() {
  const lamp = $('#beatLamp');
  lamp.classList.remove('hit'); void lamp.offsetWidth; lamp.classList.add('hit');
  const pet = state.pet;
  if (state.mode === 'pet' && pet.mood > .72 && !pet.grab && Math.random() < .22) pet.squashV -= .55 * (.4 + state.params.petJelly);
}

/* ---------- 实时数据 ---------- */
function readProbe() {
  const cv = $('#labCanvas');
  const x = state.pointer.inside && !state.pointer.drag ? state.pointer.x : cv.clientWidth / 2;
  const y = state.pointer.inside && !state.pointer.drag ? state.pointer.y : cv.clientHeight / 2;
  const rgb = lab.readPixel(x, y); if (!rgb) return;
  const lch = C.srgbToOklch(rgb), now = performance.now(), p = state.probe;
  if (p.lch && now > p.at) { const de = C.deltaE00Lch(p.lch, lch), dt = (now - p.at) / 1000; p.rate = p.rate * .8 + (de / Math.max(dt, .016)) * .2; }
  p.lch = lch; p.hex = C.toHex(rgb); p.rgb = rgb; p.at = now; p.x = x; p.y = y; p.follow = state.pointer.inside && !state.pointer.drag;
  if (!p.histAt || now - p.histAt > 100) { p.history.push(p.hex); p.histAt = now; if (p.history.length > 200) p.history.shift(); }
}
function bar(el, v) { el.style.setProperty('--v', `${clamp(v) * 100}%`); }
function updateData() {
  const p = state.probe; if (!p.lch) return;
  const id = state.roles.identity, ok = C.oklchToOklab(p.lch), cv = $('#labCanvas'), rect = cv.getBoundingClientRect();
  $('#probeSwatch').style.background = p.hex;
  $('#probeHex').textContent = p.hex;
  $('#probeLch').textContent = `L ${fmt(p.lch.L)} · C ${fmt(p.lch.C, 3)} · h ${Math.round(p.lch.h)}°`;
  $('#probeMeta').textContent = p.follow ? '探针 · 跟随指针' : '探针 · 视野中心';
  $('#probeRing').style.transform = `translate(${rect.left + p.x}px, ${rect.top + p.y}px)`;
  const dId = C.deltaE00Lch(p.lch, id.color);
  $('#mIdentity').textContent = fmt(dId, 1); bar($('#bIdentity'), dId / 40);
  $('#mRate').textContent = fmt(p.rate, 2);
  bar($('#bRate'), Math.log10(1 + p.rate) / Math.log10(31));
  $('#mRateZone').textContent = p.rate < .5 ? '阈下 · Turrell' : p.rate < 4 ? '可感 · 生命' : '事件 · 回应';
  const warm = ok.b * .75 + ok.a * .25;
  $('#mTemp').textContent = warm > .012 ? '偏暖' : warm < -.012 ? '偏冷' : '中性';
  $('#bTemp').style.setProperty('--v', `${clamp(.5 + warm * 4) * 100}%`);
  $('#mContrast').textContent = `白 ${fmt(C.contrast(p.rgb, [1, 1, 1]), 1)} : 墨 ${fmt(C.contrast(p.rgb, C.parseHex('#1C2026')), 1)}`;
  const s = rhythm.signals, src = LS.rhythm.SOURCES[rhythm.source], cam = state.cam, P = state.params;
  const align = clamp(1 - v3.len(v3.sub(cam.pos, PROJ_POS)) / 3.2);
  const living = state.events.filter(e => rhythm.time - e.start < P.traceT * 3).length;
  const loops = Object.keys(state.loops).length;
  $('#lIdentity').textContent = `${id.name} ${id.hex} · ΔE00 ${fmt(dId, 1)}`;
  $('#lSpace').textContent = `曲率 ${Math.round(P.roundness * 100)}% · 雾 ${state.fogOn ? Math.round(P.fog * 100) + '%' : '关'} · 方位 ${Math.round(cam.yaw * 57.3)}° · 俯仰 ${Math.round(cam.pitch * 57.3)}°`;
  $('#lRhythm').textContent = `${src.name} ${$('#bpmVal').textContent} ${src.unit} · 息 ${fmt(s.breathSec, 1)} s · 潮 ${Math.round(s.tideSec)} s${loops ? ` · ${loops} 个循环` : ''}`;
  $('#lMaterial').textContent = `${MATERIALS.find(m => m.id === state.material).name} · 颗粒 ${fmt(P.grain)} · 釉 ${fmt(P.glaze)} · 辉光 ${fmt(P.bloom)}`;
  $('#lTrace').textContent = `${living} 处回应 · 留痕 ${P.traceT}s · 成长 ${Math.round(state.growth * 100)}%`;
  if (state.mode === 'pet') $('#responseVal').textContent = `光宠 · ${state.pet.status} · 心情 ${Math.round(state.pet.mood * 100)}%`;
  $('#renderMeta').textContent = `WEBGL2 · SDF 曲面空间 · 渲染比例 ${Math.round(lab.scale * 100)}% · ${Math.round(1000 / Math.max(1, lab.frameMs))} FPS`;
  $('#clockVal').textContent = `${String(Math.floor(rhythm.time / 60)).padStart(2, '0')}:${String(Math.floor(rhythm.time % 60)).padStart(2, '0')}`;
  $('#lifeVal').textContent = `拍 ${s.beat} · 息 ${Math.round(s.breathPhase * 100)}% · 潮 ${Math.round(s.tidePhase * 100)}%`;
  $('#viewMeter').dataset.show = String(state.weights[1] > .5);
  $('#alignVal').textContent = `${Math.round(align * 100)}%`;
  bar($('#bAlign'), align);
  $('#alignText').textContent = align > .95 ? '视点重合 · 形在此成立' : align > .6 ? '接近视点 · 形开始闭合' : state.fogOn ? '离开视点 · 雾中显出立体光锥' : '离开视点 · 形碎裂于墙与地面';
  drawHistory(); drawPlan();
}
function drawHistory() {
  const c = $('#historyStrip'), ctx = c.getContext('2d'), h = state.probe.history;
  const w = c.width = c.clientWidth * 2, hh = c.height = c.clientHeight * 2, bw = w / 200;
  h.forEach((hex, i) => { ctx.fillStyle = hex; ctx.fillRect(w - (h.length - i) * bw, 0, bw + 1, hh); });
}
function drawWave() {
  const c = $('#wave'), ctx = c.getContext('2d'), w = c.width = c.clientWidth * 2, h = c.height = c.clientHeight * 2, H = rhythm.history;
  ctx.clearRect(0, 0, w, h);
  const lane = (vals, color, y0, amp, width) => {
    ctx.beginPath(); vals.forEach((v, i) => { const x = i / 239 * w, y = y0 - v * amp; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke();
  };
  lane(H.map(v => v[2]), state.roles.identity.hex, h * .92, h * .8, 3);
  lane(H.map(v => v[1]), 'rgba(28,32,38,.38)', h * .92, h * .62, 2.5);
  lane(H.map(v => Math.min(1, v[0])), state.roles.accent.hex, h * .92, h * .78, 2.5);
}

/* ---------- 主循环 ---------- */
let lastTime = performance.now();
function frame(now) {
  const dt = clamp((now - lastTime) / 1000, 0, .1); lastTime = Math.max(lastTime, now);
  if (state.revealUntil && now > state.revealUntil) { state.revealUntil = 0; document.body.classList.remove('revealing', 'revealed'); }
  if (state.stage === 'sample') { sampler.render(); lab.poll(state.mode); }
  else if (lab.ok && !lab.poll(state.mode)) document.body.classList.add('lab-pending');
  else if (!lab.ok) { if (!state.failNotified) { state.failNotified = true; document.body.classList.remove('lab-pending'); document.body.classList.add('no-webgl'); toast(lab.error ? `光空间着色器编译失败：${String(lab.error).slice(0, 140)}` : '当前浏览器不支持 WebGL2'); } }
  else {
    if (document.body.classList.contains('lab-pending')) { document.body.classList.remove('lab-pending'); lastTime = now; }
    const s = rhythm.update(dt);
    applyLoops();
    const P = state.params;
    const tau = .9 / (rhythm.speed < .5 ? .6 : 1);
    MODES.forEach((m, i) => { state.weights[i] += ((m.id === state.mode ? 1 : 0) - state.weights[i]) * (1 - Math.exp(-dt / tau)); });
    state.strata += ((state.material === 'strata' ? 1 : 0) - state.strata) * (1 - Math.exp(-dt / .6));
    state.halftone += ((state.material === 'halftone' ? 1 : 0) - state.halftone) * (1 - Math.exp(-dt / .6));
    state.fogEff += ((state.fogOn ? P.fog : 0) - state.fogEff) * (1 - Math.exp(-dt / .5));
    state.fibEff += ((state.fibOn ? 1 : 0) - state.fibEff) * (1 - Math.exp(-dt / .45));
    updateCamera(dt);
    const a = state.attn;
    a.target = state.pointer.inside && !state.pointer.drag ? .65 : 0;
    a.amt += (a.target - a.amt) * (1 - Math.exp(-dt * 1.5));
    a.pos = v3.lerp(a.pos, a.goal, 1 - Math.exp(-dt * 3));
    updatePet(dt, now);
    if (rhythm.playing) state.growth = clamp(state.growth + dt * .004 * P.growthRate - (now - state.lastInteract > 25000 ? dt * .006 : 0));
    const r = state.roles, amp = P.tideAmt * (1 - P.anchor * .85) * .45;
    const shift = (s.tide - .5) * 2 * amp + .03 * (s.breath - .5) * P.breathAmt;
    state.shift = shift;
    const ev = new Float32Array(32).fill(-1);
    state.events = state.events.filter(e => rhythm.time - e.start < P.traceT * 4);
    state.events.forEach((e, i) => ev.set([...e.pos, e.start], i * 4));
    const petA = new Float32Array(16), petD = new Float32Array(16);
    let maxD = 0, stretch = 0;
    state.pet.slots.forEach((sl, i) => { if (!sl) return; petA.set([...sl.a, sl.r], i * 4); petD.set(sl.d, i * 4); const L = Math.hypot(sl.d[0], sl.d[1], sl.d[2]); maxD = Math.max(maxD, L); stretch += (L + Math.abs(sl.d[3])) / sl.r; });
    const sq = state.pet.squash, cam = state.cam, sz = P.size * (1 + .22 * state.growth);
    const uEnd = r.identity.u < .5 ? 1 : 0;
    const layers = MODES.map((m, i) => ({mode: m.id, w: state.weights[i]})).filter(l => l.w > .004);
    lab.render(layers, {
      uTime: rhythm.time, uCam: cam.pos, uRot: {mat3: cam.basis.mat}, uTanF: tanEff(),
      uW: state.weights.slice(0, 4), uW4: state.weights[4],
      uLife: [s.pulse, s.breath, s.tide, s.pulseAge], uAmt: [P.pulseAmt, P.breathAmt, P.tideAmt, state.growth],
      uSpace: [state.fogEff * (1 - .5 * state.fibEff), P.gloss, P.depth, P.size], uRoom: [P.roundness, P.flow, P.ribs, P.fogNoise],
      uMat: [state.strata, P.layers, P.glaze, P.soft], uPetM: [P.petIrid, P.petSpeckle, P.petLines, P.petLobes],
      uU: [r.identity.u, r.far.u, r.near.u], uShift: shift, uUEnd: uEnd, uAccent: state.u.accent, uTraceC: state.u.trace,
      uAttn: [...a.pos, a.amt], uEv: {vec4array: ev}, uTraceT: P.traceT,
      uPP: PROJ_POS, uPR: {mat3: PROJ_BASIS.mat}, uPS: [P.projSize, P.shape],
      uBlob: state.pet.center, uPetB: 3.4 * sz + maxD + .3, uPetA: {vec4array: petA}, uPetD: {vec4array: petD}, uSquash: [1 - sq * .5, 1 + sq, 1 - sq * .5], uMood: state.pet.mood, uPetK: 1 / (1 + .55 * stretch),
      uLamp: [P.lampX, P.lampY, P.lampZ, P.lampI], uLampC: specAt(P.lampU),
      uAp: [P.apShape, P.apOpen, P.apLayers, P.apContrast], uAp2: [P.apEcc * .8, -.1 - .45 * Math.abs(P.apEcc), P.apDepth, P.apRim],
      uAby: [P.abyOpen, P.abyLayers, P.abyDepth, P.abyBeam], uGain: [P.chroma, P.intensity],
      uFib: [state.fibEff, P.fibLayers, P.fibSpacing, P.fibYaw * Math.PI / 180], uFib2: [P.fibSway, P.fibSharp, P.fibBody, P.fibDim],
      uFib3: [P.fibDir || FIBER_AUTO[state.mode] || 1, P.fibGain, 0, 0]
    }, {uTime: now / 1000, uGrain: P.grain * .11, uHalftone: state.halftone, uDot: P.dot, uBloom: P.bloom});
    videoRecorder?.draw();
    if (state.frame % 8 === 0) readProbe();
    if (state.device !== 'full' && state.frame % 6 === 0) { const avg = lab.averageColor(); if (avg) { state.screen = v3.lerp(state.screen, avg, .5); applyScreenColor(); } }
    if (state.capture) {
      state.capture = false;
      download($('#labCanvas').toDataURL('image/png'), `生境光谱场-${state.spectrum.name}-${Date.now()}.png`);
    }
    lab.adapt(dt * 1000);
    drawWave();
    syncLoopUI();
    const tw = $('#tideWindow');
    if (tw) { const a1 = 1 - Math.abs(1 - C.mod(r.identity.u + shift, 2)), b1 = 1 - Math.abs(1 - C.mod(r.far.u + shift, 2)); tw.style.left = `${Math.min(a1, b1) * 100}%`; tw.style.width = `${Math.abs(b1 - a1) * 100}%`; }
    if (now - state.lastUi > 140) { state.lastUi = now; updateData(); if (state.loopOpen) renderLoopEditor(state.loopOpen, false); }
    state.frame++;
  }
  requestAnimationFrame(frame);
}

/* ---------- 导入导出 ---------- */
function download(url, name) { const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); }
function exportJson() {
  const r = state.roles, p = state.probe, c = state.cam;
  const data = {
    type: 'living-spectrum-passport', version: '4.0', exportedAt: new Date().toISOString(),
    principle: '身份色负责“它是谁”，空间色负责“它在哪里”，节奏负责“它何时回应”，材料负责“它如何存在”，痕迹负责“它曾经发生什么”。',
    spectrum: {name: state.spectrum.name, source: state.spectrum.source, stops: state.spectrum.stops.map(s => ({name: s.name, u: +s.u.toFixed(4), hex: s.hex, oklch: {L: +s.color.L.toFixed(4), C: +s.color.C.toFixed(4), h: +s.color.h.toFixed(2)}}))},
    roles: Object.fromEntries(Object.entries(r).map(([k, v]) => [k, {label: v.label, question: v.question, hex: v.hex, u: +v.u.toFixed(4)}])),
    roleOverrides: state.roleOverrides,
    form: state.mode, material: state.material, device: state.device, deviceOffset: {...state.deviceOffset}, fog: state.fogOn, fiber: state.fibOn,
    stage: state.stage, params: state.params, loops: state.loops,
    weights: state.weights, strata: state.strata, halftone: state.halftone, fogEff: state.fogEff, fibEff: state.fibEff,
    camera: {yaw: c.yaw, pitch: c.pitch, dist: c.dist, ty: c.ty, tp: c.tp, td: c.td, pan: [...state.pan]},
    rhythm: {source: rhythm.source, rate: rhythm.bpm, unit: LS.rhythm.SOURCES[rhythm.source].unit, speed: rhythm.speed, playing: rhythm.playing, time: rhythm.time, phase: rhythm.phase, history: rhythm.history, hierarchy: '脉 ⊂ 息 ⊂ 潮'},
    sample: {habitat: state.habitat, habitatName: state.habitatName, lens: {...sampler.lens}, image: state.habitat === 'upload' && sampler.source?.src?.startsWith('data:') ? sampler.source.src : null},
    events: state.events.map(e => ({pos: [...e.pos], start: e.start})), growth: state.growth,
    attention: {pos: [...state.attn.pos], amt: state.attn.amt, target: state.attn.target, goal: [...state.attn.goal]},
    pet: {mood: state.pet.mood, squash: state.pet.squash, squashV: state.pet.squashV, center: [...state.pet.center], status: state.pet.status,
      slots: state.pet.slots.map(s => s ? {...s, held: false, born: 0} : null)},
    lastMeasurement: p.lch ? {hex: p.hex, oklch: p.lch, deltaE00ToIdentity: +C.deltaE00Lch(p.lch, r.identity.color).toFixed(2), deltaE00PerSecond: +p.rate.toFixed(3)} : null,
    note: '完整效果文件包含光谱、参数、视角、节拍、取样设置、回应痕迹与光宠状态；上传图片会内嵌在此文件中。渲染为算法模拟，非物理光谱预测。'
  };
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], {type: 'application/json'}));
  download(url, `完整效果-${state.spectrum.name}.json`); setTimeout(() => URL.revokeObjectURL(url), 5000);
}
function importJson(file) {
  if (videoRecorder?.recorder) { toast('请先停止录制再导入效果'); return; }
  const reader = new FileReader();
  reader.onload = async () => {
    try {
      const d = JSON.parse(reader.result);
      const stops = (d.spectrum?.stops || []).filter(s => /^#?[0-9a-f]{6}$/i.test(s.hex)).map((s, i) => ({id: `i${i}`, name: s.name, u: clamp(Number(s.u) || 0), hex: s.hex, color: C.hexToOklch(s.hex)}));
      if (stops.length < 2) throw new Error('至少需要两个有效色节点');
      state.spectrum = {name: d.spectrum.name || '导入光谱', source: 'import', stops};
      state.roleOverrides = d.roleOverrides || {};
      for (const [k, v] of Object.entries(d.params || {})) if (k in state.params && typeof v === typeof state.params[k]) state.params[k] = v;
      state.loops = {};
      if (d.loops) for (const [k, v] of Object.entries(d.loops)) if (RANGE_PARAMS.has(k)) state.loops[k] = v;
      const legacy = {sky: 'mirror', beam: 'abyss', bloom: 'pet'}, form = legacy[d.form] || d.form;
      if (MODES.some(m => m.id === form)) setMode(form);
      if (MATERIALS.some(m => m.id === d.material)) setMaterial(d.material, false);
      if (typeof d.fog === 'boolean') setFog(d.fog);
      if (typeof d.fiber === 'boolean') setFiber(d.fiber);
      if (d.rhythm && LS.rhythm.SOURCES[d.rhythm.source]) {
        rhythm.setSource(d.rhythm.source); rhythm.setBpm(d.rhythm.rate); rhythm.speed = d.rhythm.speed || 1;
        if (Number.isFinite(d.rhythm.time)) rhythm.time = d.rhythm.time;
        if (Number.isFinite(d.rhythm.phase)) rhythm.phase = d.rhythm.phase;
        rhythm.playing = d.rhythm.playing !== false;
        if (Array.isArray(d.rhythm.history)) rhythm.history = d.rhythm.history.slice(-240);
        rhythm.signals = rhythm.compute();
      }
      if (d.sample?.lens) { Object.assign(sampler.lens, d.sample.lens); sampler.dirty = true; }
      if (d.sample?.habitat) { state.habitat = d.sample.habitat; state.habitatName = d.sample.habitatName || state.habitatName; }
      if (state.habitat === 'upload' && d.sample?.image) {
        const img = new Image();
        await new Promise((resolve, reject) => { img.onload = resolve; img.onerror = () => reject(new Error('无法恢复上传图片')); img.src = d.sample.image; });
        sampler.setSource(img);
      } else selectHabitat(LS.samples.some(s => s.id === state.habitat) ? state.habitat : LS.samples[0].id);
      if (d.camera) for (const k of ['yaw', 'pitch', 'dist', 'ty', 'tp', 'td']) if (Number.isFinite(d.camera[k])) state.cam[k] = d.camera[k];
      if (Array.isArray(d.camera?.pan) && d.camera.pan.length === 3) state.pan = [...d.camera.pan]; else state.pan = [0, 0, 0];
      state.events = (d.events || []).filter(e => Array.isArray(e.pos) && e.pos.length === 3 && Number.isFinite(e.start)).map(e => ({pos: [...e.pos], start: e.start}));
      if (Number.isFinite(d.growth)) state.growth = d.growth;
      if (d.attention) Object.assign(state.attn, d.attention);
      if (d.pet) {
        for (const k of ['mood', 'squash', 'squashV', 'status']) if (d.pet[k] !== undefined) state.pet[k] = d.pet[k];
        if (Array.isArray(d.pet.center)) state.pet.center = [...d.pet.center];
        if (Array.isArray(d.pet.slots)) state.pet.slots = d.pet.slots.slice(0, 4).map(s => s ? {...s, held: false, born: performance.now()} : null);
        while (state.pet.slots.length < 4) state.pet.slots.push(null);
        state.pet.grab = null;
      }
      state.weights = Array.isArray(d.weights) && d.weights.length === MODES.length ? [...d.weights] : MODES.map(m => m.id === state.mode ? 1 : 0);
      for (const k of ['strata', 'halftone', 'fogEff', 'fibEff']) if (Number.isFinite(d[k])) state[k] = d[k];
      applySpectrum(); syncParams(); syncRhythm(); syncSampleControls();
      for (const k of RANGE_PARAMS.keys()) renderLoopEditor(k, true);
      state.deviceOffset = {x: 0, y: 0};
      if (DEVICES.some(x => x.id === d.device)) setDevice(d.device);
      if (Number.isFinite(d.deviceOffset?.x) && Number.isFinite(d.deviceOffset?.y)) { state.deviceOffset = {x: d.deviceOffset.x, y: d.deviceOffset.y}; layoutDevice(); }
      if (d.stage === 'sample') goSample(); else goLab();
      toast(`已完整恢复「${state.spectrum.name}」`);
    } catch (err) { toast(`导入失败：${err.message}`); }
  };
  reader.readAsText(file);
}

/* ---------- 全局 ---------- */
function bindGlobal() {
  $$('.step').forEach(s => s.addEventListener('click', () => {
    if (s.dataset.goto === 'sample') goSample();
    else if (state.stage === 'sample') $('#enterLab').click();
  }));
  $('#conceptBtn').addEventListener('click', () => toggleSheet(true));
  $$('[data-close-sheet]').forEach(b => b.addEventListener('click', () => toggleSheet(false)));
  $('#helpBtn').addEventListener('click', () => $('#helpDialog').showModal());
  $$('[data-close]').forEach(b => b.addEventListener('click', () => b.closest('dialog').close()));
  $('#immersiveBtn').addEventListener('click', toggleImmersive);
  $('#exitImmersive').addEventListener('click', toggleImmersive);
  $('#recordVideo').addEventListener('click', () => { $('.menu').open = false; if (state.stage !== 'lab') goLab(); if (!lab.ok) { toast('当前浏览器不支持 WebGL2，无法录制光空间'); return; } lab.resize(); videoRecorder.open(); });
  $('#exportPng').addEventListener('click', () => { if (state.stage !== 'lab') goLab(); state.capture = true; $('.menu').open = false; });
  $('#exportJson').addEventListener('click', () => { exportJson(); $('.menu').open = false; });
  $('#importFile').addEventListener('change', e => { if (e.target.files[0]) importJson(e.target.files[0]); e.target.value = ''; $('.menu').open = false; });
  window.addEventListener('keydown', e => {
    if (e.target.closest('input, textarea, select') || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape') { toggleSheet(false); if (document.body.dataset.ui === 'off') toggleImmersive(); return; }
    if (state.stage !== 'lab') return;
    const k = e.key.toLowerCase();
    if (k === ' ') { e.preventDefault(); togglePlay(); }
    else if (k === 'b') { rhythm.tap(); syncRhythm(); }
    else if (k === 'h') toggleImmersive();
    else if (k === 'f') setFog(!state.fogOn);
    else if (k === 'g') setFiber(!state.fibOn);
    else if (k === 'd') setDevice(DEVICES[(DEVICES.findIndex(x => x.id === state.device) + 1) % DEVICES.length].id);
    else if (k === 'v') snapSweetSpot();
    else if (k === 'r') setCam(modeOf(state.mode).cam);
    else if (/^[1-5]$/.test(k)) setMode(MODES[Number(k) - 1].id);
  });
}
function toggleSheet(open) { const s = $('#conceptSheet'); s.dataset.open = String(open); s.setAttribute('aria-hidden', String(!open)); }
function toggleImmersive() { document.body.dataset.ui = document.body.dataset.ui === 'off' ? 'on' : 'off'; }

function init() {
  sampler = new LS.Sampler($('#sampleCanvas'), onExtract);
  load();
  const firstMode = new URLSearchParams(location.search).get('mode');
  lab = new LS.Lab($('#labCanvas'), MODES.some(m => m.id === firstMode) ? firstMode : state.mode);
  videoRecorder = new LS.VideoRecorder(() => $('#labCanvas'), toast);
  if (!lab.ok) document.body.classList.add('no-webgl');
  buildSample(); buildLab(); bindGlobal();
  selectHabitat(LS.samples.some(s => s.id === state.habitat) ? state.habitat : LS.samples[0].id);
  applySpectrum();
  const params = new URLSearchParams(location.search);
  const qMode = params.get('mode'), qMat = params.get('material'), qDev = params.get('device');
  if (MODES.some(m => m.id === qMode)) state.mode = qMode;
  setMode(state.mode); state.weights = MODES.map(m => m.id === state.mode ? 1 : 0);
  const cam = modeOf(state.mode).cam; Object.assign(state.cam, {yaw: cam.yaw, pitch: cam.pitch, dist: cam.dist});
  setMaterial(MATERIALS.some(m => m.id === qMat) ? qMat : state.material, MATERIALS.some(m => m.id === qMat));
  if (params.get('fog') === '0') state.fogOn = false;
  setFog(state.fogOn); state.fogEff = state.fogOn ? state.params.fog : 0;
  if (params.get('fiber') === '0') state.fibOn = false;
  setFiber(state.fibOn); state.fibEff = state.fibOn ? 1 : 0;
  syncParams(); syncRhythm(); syncSampleControls(); updateStepper();
  for (const k of Object.keys(state.loops)) renderLoopEditor(k, true);
  setDevice(DEVICES.some(x => x.id === qDev) ? qDev : state.device);
  if (window.matchMedia('(max-width: 820px)').matches) $$('.dock').forEach(d => { d.dataset.open = 'false'; });
  if (params.get('stage') === 'lab') goLab();
  requestAnimationFrame(frame);
  window.__lsState = state;
  window.__ls = {setMode, setDevice, setFog, setFiber, openLoop, exitLoop, rhythm, recorder: videoRecorder};
}
document.addEventListener('DOMContentLoaded', init);
})();
