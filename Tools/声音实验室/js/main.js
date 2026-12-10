(() => {
'use strict';
const SL = window.SL;
const {clamp, lerp, midiHz, formatTime, escapeHtml, SCENES, CHORDS, MATERIALS, SHAPES, CONDITIONS, MAPPING_OPTIONS, sanitizeConfig, VD_META, DNA_RECIPES, VOICE_PRESETS, VOICE_MODELS, RHYTHM_SOURCES, PHYS} = SL;
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const getPath = (o, p) => p.split('.').reduce((v, k) => v?.[k], o);
const setPath = (o, p, v) => { const ks = p.split('.'), last = ks.pop(); ks.reduce((t, k) => t[k], o)[last] = v; };
const STORAGE = 'living-sound-lab-v2';
let saved = null;
try { saved = JSON.parse(localStorage.getItem(STORAGE) || 'null'); } catch {}
const config = sanitizeConfig(saved?.config || {});
config.source = 'synth';
const engine = new SL.LivingEngine(config), audio = new SL.AudioEngine(config), store = new SL.EventStore(config);
let pet = null;
try { pet = new SL.PetRenderer($('#petCanvas'), config); } catch (error) { console.warn('[pet] init failed:', error); }
const organism = new SL.OrganismRenderer($('#organismCanvas'), engine, config, pet);
const scope = new SL.ScopeRenderer($('#scopeCanvas'), engine, config);
const timeline = new SL.TimelineRenderer($('#timelineCanvas'), store, engine);
const rhythmView = new SL.RhythmRenderer($('#rhythmCanvas'), engine);
const transport = new SL.Transport(engine, audio, store, config);
engine.transport = transport;
let view = ['experience', 'studio', 'lab'].includes(saved?.view) ? saved.view : 'studio', playing = true, motion = saved?.motion ?? !matchMedia('(prefers-reduced-motion: reduce)').matches;
let latestFeatures = null, toastTimer = 0, saveTimer = 0, last = performance.now(), accumulator = 0, lastUi = 0, lastFeatures = 0, lastTimeline = 0, lastFree = 0, lastNum = 0, taps = [];
const ratings = {aliveness: 4, causality: 4, continuity: 4, autonomy: 4, musicality: 4, material: 4, memory: 4};
const production = new SL.ProductionUI({config, engine, audio, transport, store, toast, getFeatures: () => latestFeatures, playNote: playNote, playChord: playChord, onChange: () => { changed(); syncUI(); }});
const importer = new SL.Importer({engine, config, stage: $('#importStage'), frame: $('#importFrame'), onPointer: importPointer, onStatus: importStatus, toast});
const recorder = new SL.VideoRecorder({config, engine, audio, organism, pet, importer, getFeatures: () => latestFeatures, toast});
const compare = new SL.CompareUI({engine, config, getFeatures: () => latestFeatures, root: $('#comparePanel')});

function toast(message) { const el = $('#toast'); el.textContent = message; el.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 3200); }
function save() { clearTimeout(saveTimer); saveTimer = setTimeout(() => { try { localStorage.setItem(STORAGE, JSON.stringify({config, motion, view})); } catch {} }, 300); }
function changed() { engine.invalidate(); save(); }
const NOTE_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const noteName = midi => `${NOTE_NAMES[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`;
const fill = input => input.style.setProperty('--fill', `${clamp((Number(input.value) - Number(input.min)) / (Number(input.max) - Number(input.min) || 1)) * 100}%`);
const morphStage = v => v < .2 ? '平面按钮' : v < .5 ? '立体按钮' : v < .8 ? '软枕' : '捏捏乐';
function fmt(format, v) {
  switch (format) {
    case 'percent': return `${Math.round(v * 100)}%`;
    case 'degree': return `${Math.round(v)}°`;
    case 'note': return `${noteName(v)} · ${Math.round(midiHz(v))} Hz`;
    case 'r2': return v.toFixed(2);
    case 'r3': return v.toFixed(3);
    case 'x': return `${v.toFixed(2)}×`;
    case 'morph': return morphStage(v);
    case 'depth': return `${(1.05 + (v + .6) / 1.6 * 6.5).toFixed(1)} m`;
    case 'warmth': return v < -.1 ? `冷光 ${v.toFixed(2)}` : v > .1 ? `暖光 +${v.toFixed(2)}` : '中性';
    case 'rate': return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${RHYTHM_SOURCES[config.rhythm].unit}`;
    case 'seconds': return `${Math.round(v)} s`;
    case 'room': return v < .33 ? '小房间' : v < .66 ? '中厅' : '大空间';
    case 'signed': return Math.abs(v) < .005 ? '材质原值' : `${v > 0 ? '+' : ''}${v.toFixed(2)}`;
    default: return String(v);
  }
}
function row(path, label, min, max, step, format, hint = '') {
  const id = `r_${path.replace(/\W/g, '_')}`;
  return `<div class="range-row" data-row="${path}"><label for="${id}">${label}${hint ? `<small>${hint}</small>` : ''}</label><output data-out="${path}"></output><input id="${id}" type="range" data-path="${path}" data-format="${format}" min="${min}" max="${max}" step="${step}" data-config></div>`;
}
const SHAPE_ICONS = {square: '<rect x="5" y="5" width="14" height="14" rx="2"/>', squircle: '<rect x="5" y="5" width="14" height="14" rx="5.5"/>', circle: '<circle cx="12" cy="12" r="7.5"/>', ellipse: '<ellipse cx="12" cy="12" rx="9" ry="6"/>', rect: '<rect x="3" y="7" width="18" height="10" rx="2"/>', pill: '<rect x="3" y="7" width="18" height="10" rx="5"/>'};
/* 色盘预设：年轻、温润、偏低饱和的光感色系（身份色 id 决定主体与声音的明度 / 色温） */
const PALETTE_PRESETS = [
  {name: '粉紫棉花糖', id: '#C9A6F2', stops: ['#FFD6EC', '#F3B8DA', '#C9A6F2', '#A9C8FF', '#9EDCF0']},
  {name: '蜜桃汽水', id: '#FFB49A', stops: ['#FFE6C7', '#FFC9A8', '#FFB49A', '#FF9FB4', '#E58FC7']},
  {name: '薄荷青柠', id: '#8FDCC2', stops: ['#E5F9C8', '#B8EFC4', '#8FDCC2', '#7CC9DE', '#8FA8E8']},
  {name: '晴空天青', id: '#8EC5F0', stops: ['#E2F2FF', '#B9DCFA', '#8EC5F0', '#9DA9F2', '#C2A3EC']},
  {name: '月白青瓷', id: '#A9CFC0', stops: ['#F2F5EC', '#D3E6DA', '#A9CFC0', '#8DB6B4', '#7F9FB0']},
  {name: '暮色鸢尾', id: '#9B86D9', stops: ['#F2C9D9', '#C9A3DD', '#9B86D9', '#6F7CC9', '#4E5FA8']},
  {name: '珊瑚奶油', id: '#F49C8E', stops: ['#FFF1DC', '#FFD3B3', '#F49C8E', '#E9839F', '#C77BB2']},
  {name: '夜色草坡', id: '#5F86A6', stops: ['#22364A', '#3D5A73', '#5F86A6', '#C9B85C', '#F6E9A6']}
];

/* ---------- 构建控件 ---------- */
function build() {
  $('#shapeGrid').innerHTML = Object.entries(SHAPES).map(([id, s]) => `<button type="button" data-shape="${id}" data-config aria-pressed="false" title="${s.name} · ${s.en}"><svg viewBox="0 0 24 24">${SHAPE_ICONS[id]}</svg><span>${s.name}</span></button>`).join('');
  $('#formRanges').innerHTML = row('form.morph', '形态进化', 0, 1, .01, 'morph', '按钮 → 立体 → 软枕 → 捏捏乐') + row('form.size', '尺寸', .55, 1.45, .01, 'x', '越大越低沉');
  $('#materialGrid').innerHTML = Object.entries(MATERIALS).map(([id, m]) => `<button type="button" data-material="${id}" data-config aria-pressed="false" title="${m.note}"><i class="swatch sw-${id}"></i><b>${m.name}</b><small>${VOICE_MODELS[PHYS[id].model].name}</small></button>`).join('');
  $('#materialTune').innerHTML = row('matTune.roughness', '粗糙', -1, 1, .01, 'signed', '光滑镜面 ↔ 磨砂 → 颗粒 / 闷') + row('matTune.ior', '折射率', -1, 1, .01, 'signed', '弱 ↔ 强透镜 → 音高弯曲') + row('matTune.dispersion', '色散', -1, 1, .01, 'signed', '→ 声像色散 / 宽度') + row('matTune.absorb', '吸光 · 厚度着色', -1, 1, .01, 'signed', '→ 饱满 / 温润');
  $('#colorRanges').innerHTML = row('hue', '色相 · H', 0, 360, 1, 'degree') + row('lightness', '明度 · L', .35, .95, .01, 'r2', '→ 音高 / 通透') + row('chroma', '彩度 · C', 0, .3, .005, 'r3', '→ 和声丰富度') + row('transparency', '透明度 · α', 0, 1, .01, 'percent', '→ 透射 / 玻璃分音 / 更轻更亮的默认音色');
  $('#palettePresets').innerHTML = PALETTE_PRESETS.map((p, i) => `<button type="button" data-palette="${i}" data-config title="${p.name}" aria-label="色盘 ${p.name}"><i style="background:linear-gradient(135deg, ${p.stops.join(', ')})"></i><span>${p.name}</span></button>`).join('');
  $('#lightRanges').innerHTML = row('light.azimuth', '方位', -180, 180, 1, 'degree') + row('light.elevation', '高度', -10, 90, 1, 'degree') + row('light.intensity', '光强', 0, 1.6, .01, 'r2', '→ 光泽分音') + row('light.warmth', '色温', -1, 1, .01, 'warmth', '→ 温润');
  $('#spaceRanges').innerHTML = row('form.depth', '纵深距离', -.6, 1, .01, 'depth', '→ 空气吸收 / 混响') + row('space.roomSize', '空间尺度', .1, 1, .01, 'room', '→ 混响尺寸') + row('form.rotX', '俯仰 X', -80, 80, 1, 'degree') + row('form.rotY', '转动 Y', -180, 180, 1, 'degree', '→ 立体宽度') + row('form.rotZ', '倾斜 Z', -180, 180, 1, 'degree');
  $('#voiceGrid').innerHTML = `<button type="button" data-voice="auto" data-config aria-pressed="true"><b>自动</b><small>由材质识别</small></button>` + Object.entries(VOICE_PRESETS).map(([id, p]) => `<button type="button" data-voice="${id}" data-config aria-pressed="false" title="${p.note}"><b>${p.name}</b><small>${p.en}</small></button>`).join('');
  $('#dnaList').innerHTML = Object.entries(DNA_RECIPES).map(([key, r]) => `<div class="dna-row" data-dna-row="${key}" title="${r.hint}"><div class="dna-top"><span class="dna-name">${r.name}<small>${r.en}</small></span><span class="dna-ends"><em>${r.low}</em><em>${r.high}</em></span><b data-dna-val>0.50</b><button type="button" class="dna-reset" data-dna-reset="${key}" title="回到视觉推导" aria-label="${r.name}回到视觉推导">↺</button></div><div class="dna-track"><i class="dna-bias" data-dna-bias></i><i class="dna-base" data-dna-base></i><input type="range" min="0" max="1" step=".01" data-dna="${key}" data-config aria-label="${r.name}（最终值）"></div><p class="dna-src" data-dna-src></p></div>`).join('');
  $('#linkRange').innerHTML = row('linkStrength', '跟随视觉', 0, 1, .01, 'percent', '0 = 不再由视觉推导');
  $('#rhythmGrid').innerHTML = Object.entries(RHYTHM_SOURCES).map(([id, r]) => `<button type="button" data-rhythm="${id}" data-config aria-pressed="false" title="${r.hint}"><i style="background:${r.color}"></i><b>${r.name}</b><small>${r.sub}</small></button>`).join('');
  $('#rhythmRanges').innerHTML = row('bpm', '速率', 2, 180, .5, 'rate') + row('rhythmCoupling', '耦合强度', 0, 1, .01, 'percent', '萤火同步 / 耦合振荡') + row('rhythmSpread', '个体差异', 0, 1, .01, 'percent');
  $('#chordSelect').innerHTML = Object.entries(CHORDS).map(([id, c]) => `<option value="${id}">${c.name} · [${c.notes.join(', ')}]</option>`).join('');
  $('#harmonyRanges').innerHTML = row('rootMidi', '根音', 40, 76, 1, 'note', '音高基因会在此基础上 ±7 / 12 半音');
  $('#outputRanges').innerHTML = row('volume', '输出音量', 0, .8, .01, 'percent');
  $('#importRanges').innerHTML = `<div class="range-row"><label for="importBlend">识别融合<small>1 = 完全由导入对象决定</small></label><output id="importBlendOut">100%</output><input id="importBlend" type="range" min="0" max="1" step=".01" value="1"></div>`;
  $('#importMaterial').innerHTML = Object.entries(MATERIALS).map(([id, m]) => `<option value="${id}">${m.name} · ${VOICE_MODELS[PHYS[id].model].name}</option>`).join('');
  const mappings = [['centroid', '明度 → 音高 / 通透', 'LIGHTNESS'], ['activity', '活跃 / 速度 → 律动', 'ACTIVITY'], ['space', '位置 / 纵深 → 声像 / 空间', 'SPACE'], ['material', '材质光学 → 音色', 'MATERIAL'], ['chromatic', '彩度 → 和声', 'CHROMA'], ['deformation', '形态 / 形变 → Q弹 / 音高弯曲', 'DEFORMATION'], ['memory', '痕迹 → 回声', 'MEMORY']];
  $('#mappingRows').innerHTML = mappings.map(([key, name, en]) => `<div class="mapping-row"><label for="mapping_${key}">${name}<small>${en}</small></label><select id="mapping_${key}" data-mapping="${key}" data-config>${Object.entries(MAPPING_OPTIONS).map(([id, n]) => `<option value="${id}">${n}</option>`).join('')}</select></div>`).join('');
  $('#temporalRanges').innerHTML = row('noiseLevel', '有界自主扰动', 0, 1, .01, 'percent') + row('traceDecay', '痕迹衰减时间', 4, 60, 1, 'seconds') + `<div class="range-row"><label>生命表现强度</label><div class="seg small" id="intensitySeg"><button data-intensity="quiet" data-config>静谧</button><button data-intensity="natural" data-config>自然</button><button data-intensity="vivid" data-config>鲜活</button><button data-intensity="static" data-config>静态</button></div></div>`;
  const states = [['activity', '活动'], ['tension', '张力'], ['growth', '生长'], ['stability', '稳定'], ['memory', '记忆'], ['jelly', '弹簧']];
  $('#stateBars').innerHTML = `<div class="state-bars">${states.map(([k, n]) => `<div class="state-bar"><span>${n}</span><i data-state="${k}"></i><b data-state-value="${k}">0.00</b></div>`).join('')}</div>`;
  const questions = {aliveness: '持续存在与生命感', causality: '因果与回应', continuity: '状态连续性', autonomy: '自主而非随机', musicality: '音乐组织', material: '声画材料一致', memory: '历史与记忆感'};
  $('#ratingRows').innerHTML = Object.entries(questions).map(([k, n]) => `<div class="rating-row"><label for="rating_${k}">${n}</label><output id="ratingOut_${k}">4</output><input id="rating_${k}" type="range" data-rating="${k}" min="1" max="7" step="1" value="4" aria-label="${n}，1 到 7 分"></div>`).join('');
}

/* ---------- 同步界面 ---------- */
function syncOutputs() {
  for (const input of $$('input[data-path]')) {
    const v = Number(getPath(config, input.dataset.path));
    if (document.activeElement !== input && Number(input.value) !== v) input.value = v;
    fill(input);
    const out = $(`[data-out="${input.dataset.path}"]`); if (out) out.textContent = fmt(input.dataset.format, v);
  }
}
const press = (sel, test) => $$(sel).forEach(b => b.setAttribute('aria-pressed', String(test(b))));
function syncUI() {
  document.body.dataset.scene = config.scene; document.body.dataset.condition = config.condition;
  press('button[data-scene]', b => b.dataset.scene === config.scene);
  press('[data-shape]', b => b.dataset.shape === config.form.shape);
  press('[data-morph]', b => Math.abs(Number(b.dataset.morph) - config.form.morph) < .06);
  press('[data-material]', b => b.dataset.material === config.material);
  press('[data-voice]', b => b.dataset.voice === config.voice);
  press('[data-rhythm]', b => b.dataset.rhythm === config.rhythm);
  press('#musicModeSeg button', b => b.dataset.musicMode === config.musicMode);
  press('[data-palette]', b => config.palette?.name === PALETTE_PRESETS[Number(b.dataset.palette)].name);
  press('#sourceSeg button', b => b.dataset.source === config.source);
  press('#intensitySeg button', b => b.dataset.intensity === config.intensity);
  press('[data-object-source]', b => b.dataset.objectSource === (importer.active ? 'import' : 'pet'));
  $$('[data-mapping]').forEach(s => s.value = config.mappings[s.dataset.mapping]);
  $('#chordSelect').value = config.chord; $('#conditionSelect').value = config.condition; $('#responseSelect').value = config.response; $('#noiseSelect').value = config.noiseModel; $('#memorySelect').value = config.memoryMode;
  $('#soaRange').value = config.soaMs; $('#soaOut').textContent = `${config.soaMs} ms`; fill($('#soaRange')); $('#seedInput').value = config.seed;
  const src = RHYTHM_SOURCES[config.rhythm], bpmInput = $('#r_bpm');
  if (bpmInput) { bpmInput.min = src.min; bpmInput.max = src.max; bpmInput.step = src.max > 40 ? 1 : .5; }
  $('#bpmValue').textContent = config.bpm < 10 ? config.bpm.toFixed(1) : Math.round(config.bpm); $('#bpmUnit').textContent = src.unit; $('#rhythmName').textContent = src.name;
  const variants = src.variants; $('#variantSelect').hidden = $('#variantLabel').hidden = !variants;
  if (variants) { const key = config.rhythm === 'breath' ? 'breath' : 'pulse'; if ($('#variantSelect').dataset.for !== key) { $('#variantSelect').innerHTML = variants.map((v, i) => `<option value="${i}">${v}</option>`).join(''); $('#variantSelect').dataset.for = key; } $('#variantSelect').value = config.rhythmVariant[key]; $('#variantLabel').textContent = config.rhythm === 'breath' ? '呼吸九态' : '二十八脉象'; $('#rhythmSub').textContent = variants[config.rhythmVariant[key]]; }
  else $('#rhythmSub').textContent = src.sub;
  $$('[data-row="rhythmCoupling"], [data-row="rhythmSpread"]').forEach(r => r.hidden = !src.dynamic);
  $('#rhythmHint').textContent = `${src.name} · ${src.hint}${src.dynamic ? '。轻触主体会推动附近个体的相位。' : '。声音事件落在波形的起音点上。'}`;
  syncMode();
  $('#materialNote').textContent = MATERIALS[config.material].note;
  renderOptics();
  $('#sceneNote').textContent = SCENES[config.scene].note;
  $('#filePicker').hidden = config.source !== 'file';
  $('#sourceNote').textContent = {synth: '以视觉推导的声音模型实时合成，无需设备权限。', mic: '仅本地提取 RMS、频谱与音高置信度，驱动分析—重合成；原始声音不回放、不保存。', file: '本地音频在浏览器内试听与识别：可外放监听、分轨模拟到深度制作台，并把调式 / 速度 / 音色倾向更新到视觉推导层；不上传。'}[config.source];
  $('#importMaterial').value = config.material;
  syncOutputs(); syncSound(); updatePalette(); production.sync();
}
function syncMode() {
  const snd = engine.renderers().sound, preset = VOICE_PRESETS[config.voice];
  $('#voiceNote').textContent = preset ? `${preset.name} · ${preset.note}。声音模型「${snd.modelName}」，偏置叠加在视觉推导之上。` : snd.autoScore ? `自动：识别为连续画面 → 「${snd.modelName}」与区域音（琴 / 箫 / 磬），氛围床随场景感出现。` : `自动：由「${MATERIALS[config.material].name}」识别为「${snd.modelName}」声音模型，品质全部来自视觉推导。`;
  if (snd.eastern) $('#pitchSet').innerHTML = snd.scale.map(cn => `<i>${cn}¢</i>`).join('') + `<span>${noteName(Math.round(snd.rootMidi))} · ${snd.modeName}（${snd.modeFeel}）· 三分损益五声</span>`;
  else $('#pitchSet').innerHTML = CHORDS[config.chord].notes.map(n => `<i>${n}</i>`).join('') + `<span>${noteName(config.rootMidi)} · ${CHORDS[config.chord].name}</span>`;
  $('#chordSelect').disabled = snd.eastern || store.trial != null; $('#chordLabel').textContent = snd.eastern ? '音高关系（东方模式下由画面色温选择调式）' : '音高关系';
  $('#autoScore').checked = config.autoScore !== false;
  press('#musicModeSeg button', b => b.dataset.musicMode === (snd.eastern ? 'eastern' : config.musicMode));
  $('#modeNote').textContent = snd.autoScore ? `已识别为连续画面 · 自动编配：${snd.modeName} · 氛围 + 区域音（关闭下方选项可改回手动）` : snd.eastern ? `${snd.modeName} · ${snd.modeFeel}：五声用音分生成，带滑音与迟到的颤音，节拍自由（散板）。` : config.musicMode === 'atonal' ? '非功能音集：没有主音与解决，靠音色、音区与重复组织。' : '调性和弦：开放 / 悬置和声，声部随「和声」基因增减。';
}
function syncSound() {
  const active = audio.ready && !audio.muted && config.condition !== 'visual';
  $('#soundBtn').setAttribute('aria-pressed', String(active)); $('#soundBtn span').textContent = active ? '声音 ON' : '声音 OFF';
  $('#startBtn span').textContent = active ? '声音已开启' : '开始聆听';
  $('#transportState').textContent = !playing ? 'PAUSED' : config.condition === 'visual' ? 'VISUAL ONLY' : active ? 'AUDIO + VISUAL' : 'VISUAL RUNNING';
}
/* 材质光学读数：基础材质 + 微调 + 色彩透明度之后、真正送进着色器与声音推导的数值 */
function renderOptics() {
  const p = SL.Vision.physOf(config), snd = engine.renderers().sound;
  const rows = [['透射', p.transmission], ['粗糙', p.roughness], ['折射率', p.ior, `n ${(1.02 + .9 * p.ior).toFixed(2)}`], ['色散', p.dispersion], ['散射', p.scatter], ['吸光', p.absorb], ['清漆', p.clearcoat]];
  $('#materialOptics').innerHTML = rows.map(([n, v, s]) => `<div class="optic"><span>${n}</span><i style="--v:${Math.round(clamp(v) * 100)}%"></i><b>${s || v.toFixed(2)}</b></div>`).join('') + `<p class="optic-voice">→ 默认音色「${escapeHtml(snd.modelName)}」${config.transparency > .03 ? ` · 透明度 ${Math.round(config.transparency * 100)}% 已并入` : ''}</p>`;
}
/* 色系：舞台、主体与（可选）界面同时使用同一套颜色 */
function updatePalette() {
  const render = engine.renderers(), pal = SL.Vision.palette(config, render.visual), root = document.documentElement.style;
  $('#paletteStrip').style.background = `linear-gradient(90deg, ${pal.stops.map(s => `${s.hex} ${Math.round(s.u * 100)}%`).join(', ')})`;
  $('#paletteName').textContent = pal.imported ? `导入色系「${pal.name}」· ${config.palette.stops.length} 色 · 滑块为相对调整` : '由身份色派生 · 可导入色彩 JSON';
  const ui = !pal.imported || $('#paletteUi').checked;
  root.setProperty('--identity', ui ? pal.identity : '#8f86b5'); root.setProperty('--accent', ui ? pal.accent : '#d5a37e'); root.setProperty('--trace', pal.trace);
  root.setProperty('--spectrum', `linear-gradient(90deg, ${pal.stops.map(s => s.hex).join(', ')})`);
  root.setProperty('--bg', pal.bgTop); root.setProperty('--bg2', pal.bgBot);
  SL.Layout.screenGlow(pal.glow);
  document.querySelector('meta[name="theme-color"]').content = pal.bgTop;
}

/* ---------- 场景、视图、工具 ---------- */
function setScene(id, initial = false) {
  if (!SCENES[id]) return;
  config.scene = id;
  if (!initial) {
    const p = SCENES[id];
    Object.assign(config, {chord: p.chord, material: p.material, rhythm: p.rhythm, bpm: p.bpm, rootMidi: p.root});
    if (!config.palette) Object.assign(config, {hue: p.hue, lightness: p.lightness, chroma: p.chroma});
    config.form.morph = p.morph; config.form.shape = p.shape;
    transport.retune();
    store.log('state', 'scene_changed', engine.time, {origin: 'researcher', payload: {scene: id}});
    toast(`${p.name} · ${p.note}`);
  }
  $('#trialId').value = `E${Object.keys(SCENES).indexOf(id) + 1}-${SCENES[id].en}-001`;
  changed(); syncUI();
}
function setView(next) {
  if (!['experience', 'studio', 'lab'].includes(next)) return;
  view = next; document.body.dataset.view = next; organism.view = next;
  if (!store.trial) config.synth.fullChord = false;
  press('[data-set-view]', b => b.dataset.setView === next);
  if (next !== 'studio') document.body.dataset.deck = 'closed';
  setSheet('stage'); save(); refreshFree();
}
function setTool(tool) { organism.tool = tool; engine.pointer.mode = tool; document.body.dataset.tool = tool; press('button[data-tool]', b => b.dataset.tool === tool); }
function setSheet(id) { document.body.dataset.sheet = id; press('button[data-sheet]', b => b.dataset.sheet === id); refreshFree(); }
function setMotion(value) {
  motion = value; document.body.dataset.motion = value ? 'on' : 'off'; organism.setMotion(value);
  $('#motionBtn').textContent = value ? '动效' : '静态'; $('#motionBtn').setAttribute('aria-pressed', String(value));
  if (value && config.intensity === 'static') { config.intensity = 'natural'; syncUI(); }
  save();
}
function refreshFree() { requestAnimationFrame(() => { organism.freeCache = SL.Layout.freeRect($('#organismCanvas')); layoutImportStage(); }); }
function layoutImportStage() {
  const st = $('#importStage'); if (st.hidden) return;
  if (document.body.dataset.device !== 'full') return;
  const f = SL.Layout.freeRect($('#organismCanvas')), pad = 16;
  Object.assign(st.style, {left: `${f.x + pad}px`, top: `${f.y + pad}px`, width: `${f.w - pad * 2}px`, height: `${f.h - pad * 2}px`, borderRadius: '24px'});
}

/* ---------- 声音 ---------- */
async function enableSound() {
  try {
    if (config.source === 'mic' && audio.activeSource !== 'mic') await audio.startMic();
    await audio.ensure(); audio.setMuted(false); audio.syncClock(engine.time);
    store.log('state', 'audio_enabled', engine.time, {origin: 'user', payload: {sampleRate: audio.ctx.sampleRate, source: config.source}});
    syncSound(); toast('声音已开启 · 请从舒适音量开始。试着捏一下、拖动或推远主体。');
  } catch (error) { toast(error.message || '音频无法启动，请检查浏览器权限'); }
}
async function toggleSound() { if (!audio.ready || audio.muted) await enableSound(); else { audio.setMuted(true); store.log('state', 'muted', engine.time, {origin: 'user'}); syncSound(); } }
async function selectSource(source) {
  if (source === 'file') { $('#filePicker').hidden = false; $('#audioFile').click(); return; }
  try {
    audio.stopExternal(); latestFeatures = null;
    if (source === 'mic') { toast('即将请求麦克风权限；只提取低维特征，不回放原始声音。'); await audio.startMic(); }
    config.source = source; audio.activeSource = source;
    store.log('state', 'source_changed', engine.time, {origin: 'researcher', payload: {source, rawAudioRecorded: false}});
    syncUI(); save();
  } catch (error) { config.source = 'synth'; audio.stopExternal(); syncUI(); toast(error.message || '无法启用麦克风，已保留合成声源'); }
}
async function playNote(midi) {
  if (config.condition === 'visual') { toast('当前为无声视觉条件。'); return; }
  if (!audio.audible) await enableSound();
  const sound = engine.renderers().sound, result = audio.playEvent({at: engine.time, kind: 'touch', midi, pan: sound.pan, gain: 1}, sound);
  store.log('input', 'keyboard_note', engine.time, {origin: 'user', audible: result.audible, payload: {midi, frequencyHz: midiHz(midi)}});
  organism.addEvent({kind: 'touch', x: 0, y: -.2}); engine.kick(-2);
}
async function playChord() {
  if (config.condition === 'visual') { toast('当前为无声视觉条件。'); return; }
  if (!audio.audible) await enableSound();
  const sound = engine.renderers().sound;
  sound.chord.forEach((f, i) => audio.playEvent({at: engine.time + i * .045, kind: 'harmonic', frequency: f * 2, gain: .6}, sound));
  store.log('input', 'chord_preview', engine.time, {origin: 'user', payload: {chord: config.chord, frequenciesHz: sound.chord.map(f => f * 2)}});
}
function setPlaying(value) {
  playing = value; transport.playing = value;
  $('#playBtn').setAttribute('aria-pressed', String(value)); $('#playBtn').setAttribute('aria-label', value ? '暂停' : '播放');
  $('#playBtn').innerHTML = `<i class="${value ? 'pause-icon' : 'play-icon'}"></i>`;
  if (value) audio.resume().then(() => audio.syncClock(engine.time)).catch(() => {}); else audio.suspend().catch(() => {});
  store.log('state', value ? 'resumed' : 'paused', engine.time, {origin: 'user'}); syncSound();
}
function resetExperiment(clearEvents = true) {
  engine.reset(); transport.reset(); organism.ripples = []; organism.replay = null; organism.frozen = null; latestFeatures = null; accumulator = 0;
  if (clearEvents) store.events = [];
  store.lastSample = 0; audio.syncClock(engine.time);
  store.log('state', 'seed_reset', 0, {origin: 'researcher', payload: {seed: config.seed, configHash: SL.configHash(config)}});
  toast(`已按种子 ${config.seed} 重建状态与事件序列`);
}
function touchAt(x = 0, y = 0, velocity = 0) {
  const memory = engine.touch(x, y, velocity);
  const inputEvent = store.log('input', 'touch', engine.time, {origin: 'user', payload: {x, y, velocity, scene: config.scene, tool: organism.tool, object: importer.active ? 'import' : 'pet'}});
  memory.eventId = inputEvent.eventId;
  const render = engine.renderers();
  const stateEvent = store.log('state', 'state_disturbed', engine.time, {origin: 'state_engine', parentEventId: inputEvent.eventId, payload: {activity: engine.state.activity, tension: engine.state.tension, growth: engine.state.growth, memoryId: memory.id, material: config.material, morph: config.form.morph, dna: render.dna.final}});
  organism.addEvent({kind: 'touch', x, y, sourceEventId: inputEvent.eventId});
  store.log('visual', 'local_deformation', engine.time, {origin: 'visual_engine', parentEventId: stateEvent.eventId, payload: {x, y, immediate: true}});
  transport.respond(memory, stateEvent);
}
function tapTempo() {
  const now = performance.now(); taps = taps.filter(t => now - t < 2600); taps.push(now);
  if (taps.length >= 2) { const gaps = taps.slice(1).map((t, i) => t - taps[i]); const r = RHYTHM_SOURCES[config.rhythm]; config.bpm = clamp(60000 / (gaps.reduce((a, b) => a + b, 0) / gaps.length), r.min, r.max); }
  transport.tap(); changed(); syncUI(); lamp();
}
function lamp() { const l = $('#beatLamp'); l.classList.remove('hit'); void l.offsetWidth; l.classList.add('hit'); }
function lockRecording(locked) { document.body.dataset.recording = locked ? 'on' : 'off'; $$('[data-config]').forEach(el => el.disabled = locked); $('#importConfig').disabled = locked; }
function toggleRecording() {
  if (store.trial) {
    store.log('state', 'trial_end', engine.time, {origin: 'researcher'});
    const finished = store.stopTrial(); lockRecording(false);
    $('#recordStatus').textContent = `已保存 · ${finished.id}`; $('#recordMeta').textContent = `${finished.events.length} 个事件 · ${finished.states.length} 个状态采样 · ${finished.durationSec}s`;
    $('#recordBtn').textContent = '开始记录试次'; toast('试次已保存到当前浏览器。');
  } else {
    resetExperiment(); store.startTrial($('#trialId').value, $('#deviceSelect').value); lockRecording(true);
    if (!playing) setPlaying(true);
    store.log('state', 'trial_start', 0, {origin: 'researcher', payload: {trialId: store.trial.id, configHash: store.trial.configHash, device: store.trial.device}});
    $('#recordStatus').textContent = `记录中 · ${store.trial.id}`; $('#recordMeta').textContent = '参数已锁定；静音、暂停与停止记录始终可用。'; $('#recordBtn').textContent = '结束并保存试次';
    toast('试次开始 · 已按当前种子复现，参数锁定。');
  }
}
function processVisualEvents() {
  for (const event of transport.consume()) {
    organism.addEvent(event);
    if (['pulse', 'sub', 'texture'].includes(event.kind) && (event.gain ?? 1) > .3) engine.kick(-.55 * (event.gain ?? 1) * (.4 + engine.renderers().dna.final.bounce));
    store.log('visual', event.kind === 'recall' ? 'memory_reactivated' : event.kind === 'touch' ? 'response_visible' : 'rhythm_pulse', engine.time, {origin: event.kind === 'recall' ? 'history' : 'visual_engine', parentEventId: event.parentEventId, payload: {plannedEngineTime: event.at, transform: event.transform || null}});
    if (['pulse', 'touch', 'sub'].includes(event.kind)) lamp();
  }
}

/* ---------- 舞台手势：捏 / 移 / 转 / 光 · 滚轮与双指 ---------- */
const canvas = $('#organismCanvas'), pointers = new Map();
let gesture = null;
const local = e => { const r = canvas.getBoundingClientRect(); return {px: e.clientX - r.left, py: e.clientY - r.top}; };
canvas.addEventListener('contextmenu', e => e.preventDefault());
canvas.addEventListener('pointerdown', e => {
  if (config.condition === 'audio') return;
  const {px, py} = local(e); pointers.set(e.pointerId, {px, py});
  canvas.setPointerCapture(e.pointerId);
  if (pointers.size === 2) { if (gesture?.kind === 'squeeze') engine.release(); const [a, b] = [...pointers.values()]; gesture = {kind: 'pinch', dist: Math.hypot(a.px - b.px, a.py - b.py), ang: Math.atan2(b.py - a.py, b.px - a.px), depth: config.form.depth, rotZ: config.form.rotZ}; organism.gesture = null; return; }
  const lh = organism.lightHandle();
  let kind = organism.tool;
  if (lh && Math.hypot(px - lh.x, py - lh.y) < 20 && view !== 'experience') kind = 'light';
  else if (e.shiftKey) kind = 'move'; else if (e.altKey || e.button === 2) kind = 'rotate';
  const o = organism.toObject(px, py);
  gesture = {kind, px, py, lastPx: px, lastPy: py, t: performance.now(), moved: false};
  organism.gesture = gesture; engine.pointer.mode = kind;
  if (kind === 'squeeze') { engine.press(o.x, o.y); if (Math.hypot(o.x, o.y) < 1.35) touchAt(o.x, o.y); else store.log('input', 'press_outside', engine.time, {origin: 'user', payload: o}); }
  else if (kind === 'light') organism.setLightFrom(px, py);
  else store.log('input', `${kind}_start`, engine.time, {origin: 'user', payload: {x: engine.state.position.x, y: engine.state.position.y}});
});
canvas.addEventListener('pointermove', e => {
  if (config.condition === 'audio') return;
  const {px, py} = local(e);
  if (pointers.has(e.pointerId)) pointers.set(e.pointerId, {px, py});
  if (gesture?.kind === 'pinch' && pointers.size === 2) {
    const [a, b] = [...pointers.values()], d = Math.hypot(a.px - b.px, a.py - b.py), ang = Math.atan2(b.py - a.py, b.px - a.px);
    config.form.depth = clamp(gesture.depth - (d / gesture.dist - 1) * 1.2, -.6, 1); config.form.rotZ = clamp(gesture.rotZ + (ang - gesture.ang) * 180 / Math.PI, -180, 180);
    changed(); syncOutputs(); return;
  }
  const o = organism.toObject(px, py), now = performance.now();
  if (!gesture) { engine.move(o.x, o.y, 0, false); return; }
  const dt = Math.max(.008, (now - gesture.t) / 1000), dx = px - gesture.lastPx, dy = py - gesture.lastPy, g = organism.geom;
  gesture.moved ||= Math.hypot(px - gesture.px, py - gesture.py) > 3;
  if (gesture.kind === 'squeeze') engine.move(o.x, o.y, Math.hypot(dx, dy) / g.r / dt, true);
  else if (gesture.kind === 'move') { const f = g.free; engine.moveTo(engine.state.position.x + dx / (f.w * .34 * Math.sqrt(g.persp)), engine.state.position.y + dy / (f.h * .26 * g.persp)); }
  else if (gesture.kind === 'rotate') { config.form.rotY = clamp(config.form.rotY + dx * .55, -180, 180); config.form.rotX = clamp(config.form.rotX + dy * .45, -80, 80); }
  else if (gesture.kind === 'light') organism.setLightFrom(px, py);
  gesture.lastPx = px; gesture.lastPy = py; gesture.t = now;
  if (gesture.kind !== 'squeeze') { changed(); syncOutputs(); }
});
function endPointer(e) {
  pointers.delete(e.pointerId);
  if (!gesture) return;
  if (gesture.kind === 'pinch') { if (pointers.size < 2) { gesture = null; store.log('input', 'pinch_end', engine.time, {origin: 'user', payload: {depth: config.form.depth, rotZ: config.form.rotZ}}); } return; }
  const {px, py} = local(e), o = organism.toObject(px, py);
  if (gesture.kind === 'squeeze') { engine.release(); store.log('input', engine.pointer.moved ? 'drag_end' : 'release', engine.time, {origin: 'user', payload: {x: o.x, y: o.y, stayed: engine.time - engine.pointer.started}}); store.log('state', 'recovery_started', engine.time, {origin: 'state_engine', payload: {jelly: engine.state.jellyV}}); }
  else { engine.kick(1.2 + clamp(engine.motion.speed, 0, 3)); store.log('input', `${gesture.kind}_end`, engine.time, {origin: 'user', payload: {x: engine.state.position.x, y: engine.state.position.y, depth: config.form.depth, rotX: config.form.rotX, rotY: config.form.rotY, light: {...config.light}}}); }
  gesture = null; organism.gesture = null; engine.pointer.mode = organism.tool; changed(); syncOutputs();
}
canvas.addEventListener('pointerup', endPointer); canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('pointerleave', () => { if (!gesture) engine.leave(); });
canvas.addEventListener('wheel', e => { e.preventDefault(); config.form.depth = clamp(config.form.depth + e.deltaY * .0011, -.6, 1); organism.note(`纵深 ${fmt('depth', config.form.depth)} → 空间 ${engine.renderers().dna.final.space.toFixed(2)} · 混响 ${Math.round(engine.renderers().sound.reverb * 100)}%`); changed(); syncOutputs(); }, {passive: false});
canvas.addEventListener('keydown', e => {
  if (e.key === 'Enter') { e.preventDefault(); touchAt(0, 0); }
  const moves = {ArrowLeft: [-.08, 0], ArrowRight: [.08, 0], ArrowUp: [0, -.08], ArrowDown: [0, .08]};
  if (moves[e.key]) { e.preventDefault(); engine.moveTo(engine.state.position.x + moves[e.key][0], engine.state.position.y + moves[e.key][1]); changed(); }
});

/* ---------- 导入对象 ---------- */
const EXAMPLES = {
  button: {kind: 'algorithm', name: '示例 · 呼吸按钮.js', code: `function(api, U){
  const {ctx, w, h, time, input} = api, s = api.state;
  s.p = s.p || 0; s.v = s.v || 0;
  if (input.justPressed) s.v -= 3.2;
  s.v += (-90 * s.p - 6 * s.v) * api.dt; s.p += s.v * api.dt;
  const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#f7f3f8'); g.addColorStop(1, '#ece6f0'); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  const br = Math.sin(time * 1.4) * .04, size = Math.min(w, h) * .32 * (1 + br), sx = 1 - s.p * .25, sy = 1 + s.p * .3, r = size * .32;
  ctx.save(); ctx.translate(w / 2, h / 2); ctx.scale(sx, sy);
  ctx.shadowColor = 'rgba(150,110,170,.35)'; ctx.shadowBlur = 40; ctx.shadowOffsetY = 18;
  const fill = ctx.createLinearGradient(-size, -size, size, size); fill.addColorStop(0, '#ffd6ec'); fill.addColorStop(.55, '#d9c2ff'); fill.addColorStop(1, '#a9d8ff');
  ctx.fillStyle = fill; ctx.beginPath(); ctx.roundRect(-size / 2, -size / 2, size, size, r); ctx.fill();
  ctx.shadowColor = 'transparent'; ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.beginPath(); ctx.ellipse(-size * .16, -size * .2, size * .2, size * .1, -.5, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}`},
  shader: {kind: 'shader', name: '示例 · 软光着色器.glsl', code: `void mainImage(out vec4 o, in vec2 f){
  vec2 p = (f - .5 * iResolution.xy) / iResolution.y;
  float t = iTime;
  float d = length(p * vec2(1., 1.08)) - .26 - .02 * sin(atan(p.y, p.x) * 3. + t * 1.3) - .015 * sin(t * 1.7);
  vec3 bg = mix(vec3(.96, .95, .97), vec3(.9, .92, .96), f.y / iResolution.y);
  vec3 col = .55 + .45 * cos(6.2831 * (p.x * .8 + p.y * .5 + t * .05 + vec3(0., .33, .67)));
  col = mix(col, vec3(1.), .35);
  float body = smoothstep(.01, -.01, d);
  float rim = smoothstep(.03, 0., abs(d));
  vec3 c = mix(bg, col, body);
  c += rim * .25 * (.5 + .5 * cos(6.28 * (atan(p.y, p.x) / 6.28 + t * .1 + vec3(0., .33, .67))));
  c += body * exp(-length(p - vec2(-.08, .1)) * 18.) * .6;
  o = vec4(c, 1.);
}`},
  web: {kind: 'web', name: '示例 · 果冻按钮.html', code: `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;height:100%;display:grid;place-items:center;background:linear-gradient(#fbf7f2,#f1ebe4);font-family:system-ui}
.jelly{width:42vmin;height:42vmin;border-radius:34%;background:radial-gradient(circle at 32% 28%,#fff8 0 12%,transparent 13%),linear-gradient(145deg,#ffe0b8,#ffb7c5 55%,#f7a0b5);box-shadow:0 30px 60px -20px #e78fa688,inset 0 -18px 40px #e0708840;transition:transform .5s cubic-bezier(.3,1.8,.4,1),border-radius .5s;cursor:pointer}
.jelly:hover{border-radius:46%}.jelly:active{transform:scale(1.12,.84);transition-duration:.08s}
</style></head><body><div class="jelly" role="button" aria-label="果冻按钮"></div></body></html>`}
};
function importPointer(d) {
  const st = $('#importStage').getBoundingClientRect(), cr = canvas.getBoundingClientRect(), px = st.left - cr.left + d.x * st.width, py = st.top - cr.top + d.y * st.height;
  const f = engine.imported?.features, cx = f ? st.left - cr.left + f.cx * st.width : px, cy = f ? st.top - cr.top + f.cy * st.height : py, rad = Math.max(40, Math.sqrt(f?.coverage || .2) * Math.min(st.width, st.height) * .55);
  const x = clamp((px - cx) / rad, -1.5, 1.5), y = clamp((py - cy) / rad, -1.5, 1.5);
  if (d.kind === 'pointerdown') { importPointer.down = {px, py, t: performance.now()}; engine.pointer.mode = 'squeeze'; engine.press(x, y); touchAt(x, y); }
  else if (d.kind === 'pointermove') { const pd = importPointer.down, v = pd ? Math.hypot(px - pd.px, py - pd.py) / rad / Math.max(.016, (performance.now() - pd.t) / 1000) : 0; if (pd) importPointer.down = {px, py, t: performance.now()}; engine.move(x, y, v, !!pd); }
  else if (d.kind === 'pointerup' || d.kind === 'pointercancel') { if (importPointer.down) engine.release(); importPointer.down = null; }
  else if (d.kind === 'wheel') { config.form.depth = clamp(config.form.depth + d.dy * .0011, -.6, 1); changed(); syncOutputs(); }
}
organism.importRect = () => { const st = $('#importStage').getBoundingClientRect(), cr = canvas.getBoundingClientRect(); return {x: st.left - cr.left, y: st.top - cr.top, w: st.width, h: st.height}; };
organism.importGeom = () => {
  const f = engine.imported?.features; if (!f) return null;
  const st = $('#importStage').getBoundingClientRect(), cr = canvas.getBoundingClientRect();
  return {c: {x: st.left - cr.left + f.cx * st.width, y: st.top - cr.top + f.cy * st.height}, r: Math.max(40, Math.sqrt(f.coverage) * Math.min(st.width, st.height) * .5)};
};
function importStatus(state, info) {
  const card = $('#importCard');
  if (state === 'off') { card.hidden = true; syncUI(); refreshFree(); return; }
  card.hidden = false; $('#importName').textContent = importer.meta?.name || '—';
  const kinds = {web: '交互网页', algorithm: '算法', shader: '着色器', image: '图像', video: '视频'};
  if (state === 'loading') { $('#importKind').textContent = `${kinds[importer.meta?.kind] || ''} · 载入中…`; refreshFree(); syncUI(); }
  if (state === 'ready') $('#importKind').textContent = `${kinds[importer.meta?.kind] || ''} · 运行中${info ? ` · ${info}` : ''}`;
  if (state === 'error') { $('#importKind').textContent = `运行错误：${String(info).slice(0, 80)}`; }
}
function renderRecognition() {
  const f = engine.imported?.features; if (!f || $('#importCard').hidden) return;
  const snd = engine.renderers().sound;
  const cls = [['物体感', f.objectness ?? 0, '单一主体 → 有身份的音色'], ['场景感', f.fieldness ?? 0, '连续画面 → 氛围床与调式'], ['群体感', f.swarm ?? 0, '多处运动 → 区域音粒'], ['流向一致', f.coherence ?? 0, '一致 → 支声齐奏']];
  $('#sceneClass').innerHTML = cls.map(([n, v, hint]) => `<div class="cls-row" title="${hint}"><span>${n}</span><i style="--v:${Math.round(clamp(v) * 100)}%"></i><b>${clamp(v).toFixed(2)}</b></div>`).join('');
  const kind = (f.fieldness ?? 0) > .5 ? ((f.swarm ?? 0) > .35 ? '连续画面 · 含群体运动' : '连续画面 · 环境 / 风景') : (f.objectness ?? 0) > .45 ? '单一主体 · 物体' : '混合画面';
  $('#strategyNote').textContent = `识别为「${kind}」→ ${snd.autoScore ? `自动编配：${snd.modeName}散板 · 氛围 ${snd.ambience.toFixed(2)} · ${snd.modelName} · 区域音 ${transport.fieldRate().toFixed(1)} /秒` : `声音模型「${snd.modelName}」· ${snd.modeName}`}`;
  const cv = $('#regionGrid'), ctx = cv.getContext('2d'), {w, h} = SL.fitCanvas(cv, ctx, 1.5);
  ctx.clearRect(0, 0, w, h);
  const pal = SL.Vision.palette(config, engine.renderers().visual);
  (f.regions || []).forEach((v, i) => {
    const spike = clamp(((v - (f.base?.[i] || 0) * 1.15) * 28)), act = clamp(v * 40), col = i % 8, row = i >> 3, cw = w / 8, ch = h / 4;
    ctx.fillStyle = `rgba(35,32,50,${.04 + act * .25})`; ctx.fillRect(col * cw + 1, row * ch + 1, cw - 2, ch - 2);
    if (spike > .05) { ctx.fillStyle = SL.rgba(pal.accent, .3 + spike * .7); ctx.beginPath(); ctx.arc(col * cw + cw / 2, row * ch + ch / 2, 2 + spike * Math.min(cw, ch) * .38, 0, Math.PI * 2); ctx.fill(); }
  });
  const fx = (f.flowX || 0) * 2, fy = (f.flowY || 0) * 2, mag = Math.hypot(fx, fy);
  if (mag > .02) { const cx = w / 2, cy = h / 2, k = Math.min(w, h) * .45 / Math.max(mag, .25); ctx.strokeStyle = SL.rgba(pal.deep, .4 + (f.coherence || 0) * .5); ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + fx * k, cy + fy * k); ctx.stroke(); ctx.beginPath(); ctx.arc(cx + fx * k, cy + fy * k, 3, 0, Math.PI * 2); ctx.fillStyle = ctx.strokeStyle; ctx.fill(); }
  const items = [['覆盖面积', f.coverage, '→ 尺寸 / 音高'], ['圆润度', f.circularity, '→ 柔和'], ['明度', clamp((f.L - .35) / .6), `L ${f.L.toFixed(2)} → 音高 / 调式`], ['彩度', clamp(f.C / .22), `C ${f.C.toFixed(3)} → 和声`], ['画面肌理', f.edge, (f.fieldness ?? 0) > .5 ? '→ 风与叶声' : '→ 颗粒'], ['高光', clamp(f.highlight * 3), '→ 光泽'], ['运动能量', f.motion, '→ 律动 / 风']];
  const hue = SL.oklchToHex({L: clamp(f.L, .4, .9), C: f.C, h: f.h});
  $('#recogList').innerHTML = `<div class="recog-color"><i style="background:${hue}"></i><span>识别主色 ${hue} · 源 ${f.source}${f.transparent ? ' · 透明背景' : ''}</span></div>` + items.map(([n, v, hint]) => `<div class="recog-row"><span>${n}</span><i style="--v:${Math.round(v * 100)}%"></i><b>${v.toFixed(2)}</b><small>${hint}</small></div>`).join('');
}

/* ---------- 实时界面 ---------- */
function updateDna(render) {
  const d = render.dna;
  for (const [key] of Object.entries(DNA_RECIPES)) {
    const el = $(`[data-dna-row="${key}"]`); if (!el) continue;
    const base = d.base[key], bias = d.bias[key], fin = d.final[key], off = d.offset[key], input = $('input[data-dna]', el);
    if (document.activeElement !== input && !input.matches(':active')) input.value = fin;
    fill(input);
    const track = $('.dna-track', el); track.style.setProperty('--p', base.toFixed(3));
    const b0 = clamp(base), b1 = clamp(base + bias); track.style.setProperty('--b0', Math.min(b0, b1).toFixed(3)); track.style.setProperty('--bw', Math.abs(b1 - b0).toFixed(3));
    $('[data-dna-val]', el).textContent = fin.toFixed(2);
    el.dataset.offset = Math.abs(off) > .005 ? 'true' : 'false';
    if (input._num && document.activeElement !== input._num) input._num.value = fin.toFixed(2);
    const src = d.terms[key].slice(0, 3).map(t => `<span class="${t.push >= 0 ? 'up' : 'down'}">${VD_META[t.field].name} ${t.value.toFixed(2)}${t.mapped !== t.value ? '*' : ''}</span>`).join('');
    $('[data-dna-src]', el).innerHTML = `← ${src}${bias ? `<span class="bias">配方 ${bias > 0 ? '+' : ''}${bias.toFixed(2)}</span>` : ''}${Math.abs(off) > .005 ? `<span class="off">调整 ${off > 0 ? '+' : ''}${off.toFixed(2)}</span>` : ''}`;
  }
}
function updateLive() {
  const s = engine.state, render = engine.renderers(), c = config;
  $('#transportClock').textContent = formatTime(engine.time); $('#stateClock').textContent = formatTime(engine.time);
  const pop = engine.clock.population;
  $('#presenceDetail').textContent = `${CONDITIONS[c.condition].code} · ${render.sound.modelName} · ${pop ? `同步 ${pop.order.toFixed(2)}` : `${fmt('rate', c.bpm)}`}`;
  const idle = engine.time - engine.lastInteraction;
  let presence = SCENES[c.scene].label;
  if (!playing) presence = '时间已暂停';
  else if (gesture?.kind === 'move') presence = '在空间中移动';
  else if (gesture?.kind === 'rotate') presence = '正在转动';
  else if (gesture?.kind === 'light') presence = '光线在移动';
  else if (engine.pointer.down) presence = c.scene === 'growth' ? '正在分化生长' : s.stretch > .2 ? '被拉长 · 张力上升' : '被捏住';
  else if (Math.abs(s.jelly) > .15) presence = '回弹中 · Q弹';
  else if (idle > 10) presence = '静息 · 自主延续';
  $('#presenceLabel').textContent = presence;
  $$('[data-state]').forEach(el => el.style.setProperty('--v', `${clamp(Math.abs(s[el.dataset.state])) * 100}%`));
  $$('[data-state-value]').forEach(el => el.textContent = s[el.dataset.stateValue].toFixed(2));
  if (store.trial) $('#recordMeta').textContent = `参数已锁定 · ${store.trial.events.length} 事件 · ${store.trial.states.length} 状态采样`;
  updateDna(render);
  const f = latestFeatures;
  $('#featureSource').textContent = f ? `${f.source.toUpperCase()} · 2048 FFT` : 'MODEL · 2048 FFT';
  $('#rmsFeature').textContent = f ? f.rms.toFixed(3) : '— · 无实时输入';
  $('#centroidFeature').textContent = f && f.centroid ? Math.round(f.centroid) : '—';
  $('#flatnessFeature').textContent = f ? f.flatness.toFixed(3) : '—';
  $('#pitchFeature').textContent = f?.pitch ? `${f.pitch.toFixed(1)} Hz / ${Math.round(f.confidence * 100)}%` : '复音 · 不强行判定';
  $('#chromaReading').textContent = f?.chroma?.length ? `音级候选 · ${f.chroma.map(x => `${x.name} ${Math.round(x.value * 100)}%`).join(' / ')}` : `生成音集 · ${CHORDS[c.chord].name} [${CHORDS[c.chord].notes.join(', ')}]`;
  renderRecognition();
  if (importer.active && (updateLive.n = (updateLive.n || 0) + 1) % 5 === 0) syncMode();
}

/* ---------- 导出 ---------- */
function download(name, data, type = 'application/json') {
  const blob = data instanceof Blob ? data : new Blob([data], {type: `${type};charset=utf-8`}), url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1500);
}
const csvCell = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
function exportEventCsv() {
  const pkg = store.package(), events = pkg.trials.flatMap(t => t.events.map(e => ({...e, trialId: e.trialId || t.id})));
  if (pkg.activeTrial) events.push(...pkg.activeTrial.events);
  const src = events.length ? events : pkg.recentEvents, fields = ['eventId', 'sessionId', 'trialId', 'track', 'type', 'origin', 'engineTime', 'performanceTimeMs', 'conditionId', 'seed', 'parentEventId', 'plannedAudioTime', 'scheduledAudioTime', 'audible'];
  download(`声音实验室-事件-${config.seed}.csv`, '\uFEFF' + [fields.join(',') + ',payload', ...src.map(e => [...fields.map(k => csvCell(e[k])), csvCell(JSON.stringify(e.payload))].join(','))].join('\n'), 'text/csv');
}
function exportResponseCsv() {
  const fields = ['responseId', 'trialId', 'createdAt', 'conditionId', 'scene', 'seed', 'configHash', ...Object.keys(ratings), 'note'];
  download(`声音实验室-评价-${config.seed}.csv`, '\uFEFF' + [fields.join(','), ...store.responses.map(r => fields.map(k => csvCell(k in r ? r[k] : r.ratings[k])).join(','))].join('\n'), 'text/csv');
}
function exportConfig() {
  const render = engine.renderers();
  download(`声音实验室-声音设计-${MATERIALS[config.material].name}-${config.seed}.json`, JSON.stringify({schemaVersion: config.schemaVersion, engineVersion: config.engineVersion, workspace: view, module: production.module, config, configHash: SL.configHash(config), soundDesign: {model: render.sound.modelName, dna: render.dna, visual: render.vd}}, null, 2));
}
function exportPng() {
  const src = canvas, out = document.createElement('canvas'); organism.render();
  out.width = src.width; out.height = src.height; const g = out.getContext('2d');
  g.fillStyle = '#F4F2F5'; g.fillRect(0, 0, out.width, out.height);
  if (pet?.ok) g.drawImage($('#petCanvas'), 0, 0, out.width, out.height);
  if (importer.active && importer.mirror) { const st = $('#importStage').getBoundingClientRect(), cr = src.getBoundingClientRect(), k = out.width / cr.width; g.drawImage(importer.mirror, (st.left - cr.left) * k, (st.top - cr.top) * k, st.width * k, st.height * k); }
  g.drawImage(src, 0, 0);
  out.toBlob(blob => { if (blob) download(`声音实验室-${SCENES[config.scene].name}-${config.seed}.png`, blob, 'image/png'); }, 'image/png');
}
const closeMenus = () => $$('details.menu').forEach(d => d.open = false);

/* ---------- 绑定 ---------- */
build();
document.addEventListener('input', e => {
  const el = e.target;
  if (el.matches('input[data-path]')) {
    const path = el.dataset.path; setPath(config, path, Number(el.value)); fill(el);
    const out = $(`[data-out="${path}"]`); if (out) out.textContent = fmt(el.dataset.format, Number(el.value));
    if (path === 'bpm') { transport.retune(); syncUI(); }
    if (path === 'volume') audio.setVolume();
    if (['hue', 'lightness', 'chroma'].includes(path)) updatePalette();
    if (path === 'transparency' || path.startsWith('matTune.')) { engine.invalidate(); renderOptics(); syncMode(); }
    if (path.startsWith('form.') && path !== 'form.size') press('[data-morph]', b => Math.abs(Number(b.dataset.morph) - config.form.morph) < .06);
    changed();
  } else if (el.matches('input[data-dna]')) {
    const key = el.dataset.dna, d = engine.renderers().dna; config.design[key] = clamp(Number(el.value) - d.base[key] - d.bias[key], -1, 1); fill(el); changed();
  } else if (el.matches('[data-rating]')) { ratings[el.dataset.rating] = Number(el.value); $(`#ratingOut_${el.dataset.rating}`).textContent = el.value; fill(el); }
});
document.addEventListener('change', e => { if (e.target.matches('input[data-path], input[data-dna]')) store.log('state', 'parameter_changed', engine.time, {origin: 'user', payload: {path: e.target.dataset.path || `design.${e.target.dataset.dna}`, value: Number(e.target.value)}}); });
$$('[data-set-view]').forEach(b => b.addEventListener('click', () => setView(b.dataset.setView)));
$$('button[data-scene]').forEach(b => b.addEventListener('click', () => setScene(b.dataset.scene)));
$$('button[data-tool]').forEach(b => b.addEventListener('click', () => setTool(b.dataset.tool)));
$$('button[data-sheet]').forEach(b => b.addEventListener('click', () => setSheet(b.dataset.sheet)));
$$('[data-shape]').forEach(b => b.addEventListener('click', () => { config.form.shape = b.dataset.shape; changed(); syncUI(); organism.note(`${SHAPES[b.dataset.shape].name} · 圆润度 → 柔和 ${engine.renderers().dna.final.attack.toFixed(2)}`); }));
$$('[data-morph]').forEach(b => b.addEventListener('click', () => { config.form.morph = Number(b.dataset.morph); engine.kick(2.4); changed(); syncUI(); organism.note(`${morphStage(config.form.morph)} → Q弹 ${engine.renderers().dna.final.bounce.toFixed(2)} · 饱满 ${engine.renderers().dna.final.body.toFixed(2)}`); }));
$$('[data-material]').forEach(b => b.addEventListener('click', () => { config.material = b.dataset.material; changed(); syncUI(); organism.note(`${MATERIALS[config.material].name} → ${engine.renderers().sound.modelName}`); if (audio.audible) setTimeout(() => touchAt(0, -.1), 60); }));
$$('[data-voice]').forEach(b => b.addEventListener('click', () => { config.voice = b.dataset.voice; changed(); syncUI(); if (audio.audible) setTimeout(() => touchAt(0, -.1), 60); }));
$$('[data-rhythm]').forEach(b => b.addEventListener('click', () => { config.rhythm = b.dataset.rhythm; const src = RHYTHM_SOURCES[config.rhythm]; config.bpm = config.rhythm === 'breath' ? SL.BREATHS[config.rhythmVariant.breath].rate : config.rhythm === 'pulse' ? SL.PULSES[config.rhythmVariant.pulse].rate : src.rate; transport.retune(); changed(); syncUI(); }));
$('#variantSelect').addEventListener('change', e => { const key = config.rhythm === 'breath' ? 'breath' : 'pulse', i = Number(e.target.value); config.rhythmVariant[key] = i; config.bpm = (key === 'breath' ? SL.BREATHS : SL.PULSES)[i].rate; transport.retune(); changed(); syncUI(); });
$$('[data-dna-reset]').forEach(b => b.addEventListener('click', () => { config.design[b.dataset.dnaReset] = 0; changed(); }));
$('#dnaReset').addEventListener('click', () => { for (const k of SL.DESIGN_KEYS) config.design[k] = 0; config.voice = 'auto'; config.linkStrength = 1; changed(); syncUI(); toast('声音基因已全部回到视觉推导。'); });
$('#auditionBtn').addEventListener('click', async () => { if (!audio.audible) await enableSound(); touchAt(.1, -.2); });
$('#chordBtn').addEventListener('click', playChord);
$$('#musicModeSeg button').forEach(b => b.addEventListener('click', () => { config.musicMode = b.dataset.musicMode; if (config.musicMode === 'atonal') config.chord = 'pitchset'; else if (config.musicMode === 'tonal' && ['pitchset', 'cluster'].includes(config.chord)) config.chord = 'sus2'; changed(); syncUI(); if (audio.audible) playChord(); }));
$('#autoScore').addEventListener('change', e => { config.autoScore = e.target.checked; changed(); syncUI(); });
$('#palettePresets').addEventListener('click', e => { const b = e.target.closest('[data-palette]'); if (!b) return; const p = PALETTE_PRESETS[Number(b.dataset.palette)]; SL.applyPalette(config, SL.sanitizePalette({name: p.name, source: 'preset', stops: p.stops.map((hex, i) => ({hex, u: i / (p.stops.length - 1)})), roles: {identity: p.id}})); changed(); syncUI(); organism.note(`色盘「${p.name}」→ ${engine.renderers().sound.modelName} · 温润 ${engine.renderers().dna.final.warmth.toFixed(2)}`); });
$('#chordSelect').addEventListener('change', e => { config.chord = e.target.value; config.musicMode = ['pitchset', 'cluster'].includes(config.chord) ? 'atonal' : 'tonal'; changed(); syncUI(); });
$$('#sourceSeg button').forEach(b => b.addEventListener('click', () => selectSource(b.dataset.source)));
$$('#intensitySeg button').forEach(b => b.addEventListener('click', () => { config.intensity = b.dataset.intensity; setMotion(config.intensity !== 'static'); changed(); syncUI(); }));
$$('[data-mapping]').forEach(s => s.addEventListener('change', () => { config.mappings[s.dataset.mapping] = s.value; store.log('state', 'mapping_changed', engine.time, {origin: 'researcher', payload: {mapping: s.dataset.mapping, mode: s.value}}); changed(); }));
$$('[data-tab]').forEach(b => b.addEventListener('click', () => { press('[data-tab]', x => x === b); $$('[data-tab]').forEach(x => x.setAttribute('aria-selected', String(x === b))); $$('[data-tab-panel]').forEach(p => p.hidden = p.dataset.tabPanel !== b.dataset.tab); }));
$$('#scopeTabs button').forEach(b => b.addEventListener('click', () => { scope.mode = b.dataset.scope; press('#scopeTabs button', x => x === b); }));
$$('#compareScopeTabs button').forEach(b => b.addEventListener('click', () => { compare.scope.mode = b.dataset.cscope; press('#compareScopeTabs button', x => x === b); }));
$('#conditionSelect').addEventListener('change', e => { const prev = config.condition; config.condition = e.target.value; if (config.condition === 'lag' && prev !== 'lag') config.soaMs = 180; store.log('state', 'condition_changed', engine.time, {origin: 'researcher', payload: {previous: prev, condition: config.condition, soaMs: config.soaMs}}); audio.applyMaster(); changed(); syncUI(); });
$('#responseSelect').addEventListener('change', e => { config.response = e.target.value; changed(); });
$('#noiseSelect').addEventListener('change', e => { config.noiseModel = e.target.value; transport.ou = 0; changed(); });
$('#memorySelect').addEventListener('change', e => { config.memoryMode = e.target.value; changed(); });
$('#soaRange').addEventListener('input', e => { config.soaMs = Number(e.target.value); $('#soaOut').textContent = `${config.soaMs} ms`; fill(e.target); changed(); });
$('#seedInput').addEventListener('change', e => { config.seed = Math.round(clamp(Number(e.target.value) || 1, 1, 2147483646)); resetExperiment(); changed(); syncUI(); });
$('#resetTrial').addEventListener('click', () => resetExperiment());
$('#bpmDown').addEventListener('click', () => { const r = RHYTHM_SOURCES[config.rhythm]; config.bpm = clamp(config.bpm - (config.bpm < 10 ? .5 : 2), r.min, r.max); transport.retune(); changed(); syncUI(); });
$('#bpmUp').addEventListener('click', () => { const r = RHYTHM_SOURCES[config.rhythm]; config.bpm = clamp(config.bpm + (config.bpm < 10 ? .5 : 2), r.min, r.max); transport.retune(); changed(); syncUI(); });
$('#tapBtn').addEventListener('click', tapTempo);
$('#playBtn').addEventListener('click', () => setPlaying(!playing));
$('#soundBtn').addEventListener('click', toggleSound); $('#startBtn').addEventListener('click', enableSound);
$('#motionBtn').addEventListener('click', () => setMotion(!motion));
$('#touchBtn').addEventListener('click', () => touchAt(0, -.15));
$('#depthNear').addEventListener('click', () => { config.form.depth = clamp(config.form.depth - .15, -.6, 1); changed(); syncOutputs(); });
$('#depthFar').addEventListener('click', () => { config.form.depth = clamp(config.form.depth + .15, -.6, 1); changed(); syncOutputs(); });
$('#resetTransform').addEventListener('click', () => { Object.assign(config.form, {rotX: 0, rotY: 0, rotZ: 0, depth: 0}); config.anchor = {x: 0, y: 0}; engine.kick(2); changed(); syncOutputs(); toast('位置、转动与纵深已归零'); });
$('#clearMemory').addEventListener('click', () => { engine.memories = []; store.log('state', 'memory_cleared', engine.time, {origin: 'researcher', payload: {tombstone: true}}); toast('当前痕迹已清除。'); });
$('#recordBtn').addEventListener('click', toggleRecording);
$('#saveResponse').addEventListener('click', () => { store.saveResponse(ratings, $('#responseNote').value); $('#responseStatus').textContent = `已保存 ${store.responses.length} 条本机评价`; toast('评价已保存，并关联条件、种子与配置哈希。'); });
$('#deckOpen').addEventListener('click', () => { document.body.dataset.deck = 'open'; if (view !== 'studio') setView('studio'); });
$('#matTuneReset')?.addEventListener('click', () => { for (const k of Object.keys(config.matTune)) config.matTune[k] = 0; changed(); syncUI(); toast('材质微调已回到材质原值'); });
$('#deckClose').addEventListener('click', () => { document.body.dataset.deck = 'closed'; });
$('#layoutReset').addEventListener('click', () => { SL.Layout.resetAll(); toast('面板已全部归位'); });
$('#conceptBtn').addEventListener('click', () => { $('#conceptSheet').dataset.open = 'true'; $('#conceptSheet').setAttribute('aria-hidden', 'false'); });
$$('[data-close-concept]').forEach(b => b.addEventListener('click', () => { $('#conceptSheet').dataset.open = 'false'; $('#conceptSheet').setAttribute('aria-hidden', 'true'); }));
$('#helpBtn').addEventListener('click', () => $('#helpDialog').showModal()); $('#helpClose').addEventListener('click', () => $('#helpDialog').close());
$('#helpDialog').addEventListener('click', e => { if (e.target === $('#helpDialog')) $('#helpDialog').close(); });
$$('details.menu').forEach(d => d.addEventListener('toggle', () => { if (d.open) $$('details.menu').filter(x => x !== d).forEach(x => x.open = false); }));
$('#openAudioExport').addEventListener('click', () => { recorder.open('audio'); closeMenus(); });
$('#openVideoExport').addEventListener('click', () => { recorder.open('video'); closeMenus(); });
$('#quickAudio').addEventListener('click', () => recorder.open('audio')); $('#quickVideo').addEventListener('click', () => recorder.open('video'));
$('#exportPng').addEventListener('click', () => { exportPng(); closeMenus(); });
$('#exportJson').addEventListener('click', () => { download(`声音实验室-研究记录-${config.seed}.json`, JSON.stringify(store.package(), null, 2)); closeMenus(); });
$('#exportConfig').addEventListener('click', () => { exportConfig(); closeMenus(); }); $('#exportStudioConfig').addEventListener('click', exportConfig);
$('#exportEvents').addEventListener('click', () => { exportEventCsv(); closeMenus(); }); $('#exportResponses').addEventListener('click', () => { exportResponseCsv(); closeMenus(); });
const exportPalette = () => { download(`声音实验室-色系-${SL.Vision.palette(config, engine.renderers().visual).name || SCENES[config.scene].name}.json`, JSON.stringify(SL.exportPalette(config, engine.renderers().visual), null, 2)); closeMenus(); };
$('#exportPalette').addEventListener('click', exportPalette); $('#exportPalette2').addEventListener('click', exportPalette);
$('#clearPalette').addEventListener('click', () => { config.palette = null; const p = SCENES[config.scene]; Object.assign(config, {hue: p.hue, lightness: p.lightness, chroma: p.chroma}); changed(); syncUI(); toast('已恢复为由身份色派生的色系'); });
$('#paletteUi').addEventListener('change', updatePalette);
$('#clearRecords').addEventListener('click', () => { if (store.trial) { toast('请先结束当前试次。'); return; } if (confirm('清除当前浏览器中的全部试次与评价记录？')) { store.clear(); toast('本机试次、评价与暂存事件已清除。'); closeMenus(); } });
$('#importPalette').addEventListener('change', async e => {
  const file = e.target.files[0]; if (!file) return;
  try { const p = SL.parsePalette(await file.text(), file.name); SL.applyPalette(config, p); store.log('state', 'palette_imported', engine.time, {origin: 'user', payload: {name: p.name, stops: p.stops.length, source: p.source}}); changed(); syncUI(); toast(`已导入色系「${p.name}」· ${p.stops.length} 色——主体、空间与声音同时更新`); }
  catch (err) { toast(`色彩文件无法读取：${err.message}`); }
  e.target.value = ''; closeMenus();
});
$('#importObject').addEventListener('change', async e => {
  const file = e.target.files[0]; if (!file) return;
  try { await importer.load(file); store.log('state', 'object_imported', engine.time, {origin: 'user', payload: {kind: importer.meta.kind, bytes: file.size}}); toast(`已导入「${file.name}」· 正在识别视觉特征，可直接在对象上点击与拖动`); }
  catch (err) { toast(err.message); }
  e.target.value = ''; closeMenus();
});
$('#importConfig').addEventListener('change', async e => {
  const file = e.target.files[0]; if (!file) return;
  try {
    const data = JSON.parse(await file.text()), imported = sanitizeConfig(data.config || data.current?.config || data);
    Object.keys(config).forEach(k => delete config[k]); Object.assign(config, imported); config.source = 'synth'; audio.stopExternal();
    resetExperiment(); if (['experience', 'studio', 'lab'].includes(data.workspace)) setView(data.workspace);
    if (['arrange', 'synth', 'drums', 'space', 'monitor'].includes(data.module)) production.setModule(data.module);
    changed(); syncUI(); toast('配置已导入：视觉、声音基因、节拍与制作参数已恢复。');
  } catch { toast('配置文件无法读取，请检查 JSON 格式'); }
  e.target.value = ''; closeMenus();
});
$$('[data-object-source]').forEach(b => b.addEventListener('click', () => { if (b.dataset.objectSource === 'pet') { importer.unload(); toast('已回到内置光宠'); } else $('#importObject').click(); }));
$$('[data-example]').forEach(b => b.addEventListener('click', () => { const ex = EXAMPLES[b.dataset.example]; importer.loadCode(ex.code, ex.kind, ex.name); toast(`已载入${ex.name} · 在对象上点击试试`); }));
$('#importUnload').addEventListener('click', () => importer.unload());
$('#importMaterial').addEventListener('change', e => { config.material = e.target.value; changed(); syncUI(); });
$('#importBlend').addEventListener('input', e => { if (engine.imported) engine.imported.blend = Number(e.target.value); $('#importBlendOut').textContent = `${Math.round(e.target.value * 100)}%`; fill(e.target); changed(); });
$('#importOverlay').addEventListener('change', e => { if (engine.imported) engine.imported.showOverlay = e.target.checked; });
$('#replayBtn').addEventListener('click', () => {
  const duration = organism.startReplay(store.events);
  if (!duration && !store.events.some(e => e.track === 'input')) { toast('先触达主体，再回看真实发生的历程。'); return; }
  let n = 0;
  if (organism.replay && audio.audible) { const r = organism.replay, sound = engine.renderers().sound; for (const e of r.events.filter(e => e.track === 'sound' && e.audible)) { audio.playEvent({at: engine.time + (e.engineTime - r.origin) - config.soaMs / 1000, kind: e.type === 'motif_recall' ? 'recall' : e.type === 'touch_response' ? 'touch' : 'pulse', frequency: e.payload.frequencyHz, pan: e.payload.pan, gain: e.payload.gain}, sound); n++; } }
  toast(`${n ? `声画回看 · ${n} 个声音事件` : '静音视觉回看'} · 最近 ${Math.max(1, duration).toFixed(1)} 秒`);
});
window.addEventListener('sound-source-ended', () => { config.source = 'synth'; syncUI(); toast('麦克风采集已停止，已切回合成声源。'); });
window.addEventListener('keydown', e => {
  if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.target.isContentEditable) return;
  if (e.code === 'Space' && !/BUTTON|A|SUMMARY/.test(e.target.tagName)) { e.preventDefault(); setPlaying(!playing); }
  const k = e.key.toLowerCase();
  if (k === 'b') tapTempo();
  if (k === 'm') toggleSound();
  if (k === 'h') { const v = ['experience', 'studio', 'lab']; setView(v[(v.indexOf(view) + 1) % v.length]); }
  if (['1', '2', '3', '4'].includes(k)) setTool(['squeeze', 'move', 'rotate', 'light'][Number(k) - 1]);
  if (e.key === 'Escape') { $('#conceptSheet').dataset.open = 'false'; document.body.dataset.deck = 'closed'; if ($('#helpDialog').open) $('#helpDialog').close(); closeMenus(); recorder.close(); }
});
document.addEventListener('visibilitychange', () => { last = performance.now(); accumulator = 0; store.log('state', document.hidden ? 'page_hidden' : 'page_visible', engine.time, {origin: 'system'}); if (!document.hidden) audio.syncClock(engine.time); });
window.addEventListener('beforeunload', () => { audio.stopExternal(); if (store.trial) store.stopTrial(); if (recorder.active) recorder.stop(); });
window.addEventListener('resize', refreshFree);

/* ---------- 帧循环 ---------- */
function frame(now) {
  const elapsed = Math.min(.1, Math.max(0, (now - last) / 1000)); last = now;
  if (playing) { accumulator += elapsed; while (accumulator >= 1 / 60) { engine.update(1 / 60); accumulator -= 1 / 60; } store.sampleState(engine); }
  processVisualEvents();
  if (audio.ready && now - lastFeatures > 50) { lastFeatures = now; latestFeatures = audio.readFeatures(); organism.features = latestFeatures; if (config.source !== 'synth') engine.setExternalFeatures(latestFeatures); }
  if (audio.ready) audio.update(engine.renderers().sound, engine);
  if (now - lastFree > 400) { lastFree = now; organism.freeCache = SL.Layout.freeRect(canvas); layoutImportStage(); }
  organism.render(); rhythmView.render(engine.rhythmSignals(), motion);
  const narrow = innerWidth < 760, sheet = document.body.dataset.sheet;
  if ((view === 'studio' && !narrow) || sheet === 'compare') compare.update(now);
  if (view === 'lab' && $('[data-tab-panel="input"]').hidden === false) scope.render(latestFeatures);
  if (view === 'lab' && now - lastTimeline > 100) { lastTimeline = now; const n = timeline.render(); $('#eventCount').textContent = `${n} EVENTS`; $('#timelineEmpty').hidden = n > 0; }
  if (now - lastUi > 100) { lastUi = now; updateLive(); if (document.body.dataset.deck === 'open') production.update(latestFeatures); }
  if (now - lastNum > 250) { lastNum = now; SL.Layout.syncNumbers(); }
  recorder.update(now);
  window.SoundLab.backdrop?.frame(now); window.SoundLab.reference?.frame(now);
  requestAnimationFrame(frame);
}
setInterval(() => transport.tick(), 25);
SL.Layout.init({onChange: refreshFree, toast});
setScene(config.scene, true); setView(view); setTool('squeeze'); setMotion(motion); syncUI(); setPlaying(true);
requestAnimationFrame(frame);
window.SoundLab = {config, engine, audio, store, transport, organism, pet, production, recorder, importer, compare, resetExperiment, touchAt, setScene, setView, setTool, setPlaying, playNote, playChord, enableSound, toast, syncUI, changed, download, exportPng, ratings, get view() { return view; }, get motion() { return motion; }, setMotion};
})();
