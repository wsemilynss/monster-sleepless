(() => {
'use strict';
const SL = window.SL;
const {$, clamp, lerp, clone, midiHz, formatTime, escapeHtml, SCENES, RHYTHMS, CHORDS, MATERIALS, CONDITIONS, MAPPING_OPTIONS, sanitizeConfig} = Object.assign(SL, {$: (s, r = document) => r.querySelector(s)});
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const STORAGE = 'living-sound-lab-v1';
let saved = null;
try {saved = JSON.parse(localStorage.getItem(STORAGE) || 'null');} catch {}
const config = sanitizeConfig(saved?.config || {});
if (config.source !== 'synth' && !saved) config.source = 'synth';
const engine = new SL.LivingEngine(config), audio = new SL.AudioEngine(config), store = new SL.EventStore(config);
// 光宠在 WebGL2 上渲染；初始化失败时回退到 Canvas 2D 版本，不影响其余功能
let pet = null;
try {pet = new SL.PetRenderer($('#petCanvas'), config);} catch (error) {console.warn('[pet] init failed:', error);}
const organism = new SL.OrganismRenderer($('#organismCanvas'), engine, config, pet);
const scope = new SL.ScopeRenderer($('#scopeCanvas'), engine, config);
const timeline = new SL.TimelineRenderer($('#timelineCanvas'), store, engine);
const rhythmView = new SL.RhythmRenderer($('#rhythmCanvas'));
const transport = new SL.Transport(engine, audio, store, config);
let view = 'experience', playing = true, motion = saved?.motion ?? !matchMedia('(prefers-reduced-motion: reduce)').matches;
let activeTab = 'sound', latestFeatures = null, pointer = null, toastTimer = 0, saveTimer = 0, last = performance.now(), accumulator = 0;
let lastUi = 0, lastFeatures = 0, lastAudioUpdate = 0, lastTimeline = 0, taps = [], dragLogged = false, stayLogged = false;
const ratings = {aliveness: 4, causality: 4, continuity: 4, autonomy: 4, musicality: 4, memory: 4};
const production = new SL.ProductionUI({config, engine, audio, transport, store, toast, getFeatures: () => latestFeatures, playNote: productionPlayNote, playChord: productionPlayChord, onChange: () => {syncUI(); save();}});
const recorder = new SL.VideoRecorder({config, engine, audio, organism, pet, getFeatures: () => latestFeatures, toast});

function toast(message) {const el = $('#toast'); el.textContent = message; el.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 3200);}
function save() {clearTimeout(saveTimer); saveTimer = setTimeout(() => {try {localStorage.setItem(STORAGE, JSON.stringify({config, motion}));} catch {}}, 250);}
function noteName(midi) {const names = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B']; return `${names[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`;}
function setRangeFill(input) {const min = Number(input.min), max = Number(input.max), value = Number(input.value); input.style.setProperty('--fill', `${clamp((value - min) / (max - min || 1)) * 100}%`);}
function rangeHtml(key, label, min, max, step, format) {return `<div class="range-row"><label for="range_${key}">${label}</label><output id="out_${key}"></output><input id="range_${key}" type="range" data-key="${key}" data-format="${format}" data-config min="${min}" max="${max}" step="${step}"></div>`;}
function buildControls() {
  $('#materialGrid').innerHTML = Object.entries(MATERIALS).map(([id, material]) => `<button data-material="${id}" data-config aria-pressed="false" title="${material.note}"><i class="mat-${id}"></i>${material.name}</button>`).join('');
  $('#chordSelect').innerHTML = Object.entries(CHORDS).map(([id, chord]) => `<option value="${id}">${chord.name} · [${chord.notes.join(', ')}]</option>`).join('');
  $('#soundRanges').innerHTML = rangeHtml('rootMidi', '根音 / MIDI', 36, 72, 1, 'note') + rangeHtml('brightness', '频谱明亮度', 0, 1, .01, 'percent') + rangeHtml('noise', '噪声与颗粒', 0, 1, .01, 'percent') + rangeHtml('reverb', '空间混响', 0, .85, .01, 'percent') + rangeHtml('distance', '距离模型', 0, 1, .01, 'percent') + rangeHtml('hue', '身份色相 · OKLCH', 0, 360, 1, 'degree');
  $('#mappingRanges').innerHTML = rangeHtml('linkStrength', '音画联动强度', 0, 1, .01, 'percent') + rangeHtml('lightness', '光宠明度 · OKLCH L', .35, .9, .01, 'percent') + rangeHtml('chroma', '光宠彩度 · OKLCH C', 0, .3, .005, 'percent') + rangeHtml('noiseLevel', '有界自主扰动', 0, 1, .01, 'percent') + rangeHtml('traceDecay', '痕迹衰减时间', 4, 60, 1, 'seconds') + `<div class="range-row"><label>生命表现强度</label><div class="seg" id="intensitySeg"><button data-intensity="quiet" data-config>静谧</button><button data-intensity="natural" data-config>自然</button><button data-intensity="vivid" data-config>鲜活</button><button data-intensity="static" data-config>静态</button></div></div>`;
  const mappings = [{key: 'centroid', name: '明度 → 滤波 / 亮度', en: 'LIGHTNESS → FILTER'}, {key: 'activity', name: '活动度 → 脉冲 / 运动速率', en: 'ACTIVITY → PULSE / MOTION'}, {key: 'space', name: '主体位置 → 声像', en: 'POSITION → PAN'}, {key: 'material', name: '材料 → 噪声 / FM / 包络', en: 'MATERIAL → TIMBRE'}, {key: 'chromatic', name: '彩度 → 谐波丰富度', en: 'CHROMA → HARMONICS'}, {key: 'deformation', name: '形变 → 音高弯曲 / FM', en: 'DEFORMATION → PITCH / FM'}, {key: 'memory', name: '痕迹 → 延迟 / 残响', en: 'MEMORY → DELAY'}];
  $('#mappingRows').innerHTML = mappings.map(m => `<div class="mapping-row"><label for="mapping_${m.key}">${m.name}<small>${m.en}</small></label><select id="mapping_${m.key}" data-mapping="${m.key}" data-config>${Object.entries(MAPPING_OPTIONS).map(([id, name]) => `<option value="${id}">${name}</option>`).join('')}</select></div>`).join('');
  $('#soundLayers').innerHTML = ['Sub', 'Pulse', 'Breath', 'Harmonic', 'Texture', 'Memory'].map(name => `<div class="sound-layer"><span>${name}</span><i data-layer="${name}"></i><b data-layer-value="${name}">0%</b></div>`).join('');
  const states = [['activity', '活动'], ['tension', '张力'], ['growth', '生长'], ['stability', '稳定'], ['memory', '记忆']];
  $('#stateBars').innerHTML = `<div class="state-bars">${states.map(([key, name]) => `<div class="state-bar"><span>${name}</span><i data-state="${key}"></i><b data-state-value="${key}">0.00</b></div>`).join('')}</div>`;
  const questions = {aliveness: '持续存在与生命感', causality: '因果与回应', continuity: '状态连续性', autonomy: '自主而非随机', musicality: '音乐组织', memory: '历史与记忆感'};
  $('#ratingRows').innerHTML = Object.entries(questions).map(([key, name]) => `<div class="rating-row"><label for="rating_${key}">${name}</label><output id="ratingOut_${key}">4</output><input id="rating_${key}" type="range" data-rating="${key}" min="1" max="7" step="1" value="4" aria-label="${name}，1 到 7 分"></div>`).join('');
}
function bindRangeContainer(container) {
  container.addEventListener('input', event => {
    const input = event.target.closest('input[data-key]'); if (!input) return;
    config[input.dataset.key] = Number(input.value); setRangeFill(input); syncRangeOutputs(); save();
    if (input.dataset.key === 'hue' || input.dataset.key === 'brightness') updatePalette();
  });
}
function syncRangeOutputs() {
  $$('input[data-key]').forEach(input => {
    if (Number(input.value) !== Number(config[input.dataset.key])) input.value = config[input.dataset.key];
    setRangeFill(input);
    const value = Number(config[input.dataset.key]), format = input.dataset.format;
    const text = format === 'note' ? `${noteName(value)} · ${Math.round(midiHz(value))} Hz` : format === 'percent' ? `${Math.round(value * 100)}%` : format === 'degree' ? `${Math.round(value)}°` : `${Math.round(value)} s`;
    $(`#out_${input.dataset.key}`).textContent = text;
  });
}
function setScene(id, initial = false) {
  if (!SCENES[id]) return;
  config.scene = id;
  if (!initial) {
    const p = SCENES[id]; Object.assign(config, {hue: p.hue, chord: p.chord, material: p.material, rhythm: p.rhythm, bpm: p.bpm, rootMidi: p.root});
    retuneTransport();
    if (id === 'growth' && config.musicMode === 'tonal') config.chord = 'add9';
    store.log('state', 'scene_changed', engine.time, {origin: 'researcher', payload: {scene: id}});
    toast(`${SCENES[id].name} · ${SCENES[id].note}`);
  }
  document.body.dataset.scene = id;
  $$('.scene-card').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.scene === id)));
  $('#sceneNote').textContent = SCENES[id].note; $('#identityName').textContent = SCENES[id].name; $('#identityDescription').textContent = SCENES[id].description;
  $('#trialId').value = `E${Object.keys(SCENES).indexOf(id) + 1}-${SCENES[id].en}-001`;
  syncUI(); updatePalette(); save();
}
function updatePalette() {
  const hex = SL.oklchToHex({L: .61, C: .13, h: config.hue});
  const accent = SL.oklchToHex({L: .73, C: .11, h: (config.hue + 63) % 360});
  const trace = SL.oklchToHex({L: .7, C: .065, h: (config.hue + 320) % 360});
  document.documentElement.style.setProperty('--identity', hex); document.documentElement.style.setProperty('--accent', accent); document.documentElement.style.setProperty('--trace', trace);
}
function syncUI() {
  document.body.dataset.condition = config.condition;
  $$('#sourceSeg button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.source === config.source)));
  $$('#musicModeSeg button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.musicMode === config.musicMode)));
  $$('#materialGrid button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.material === config.material)));
  $$('#rhythmSources button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.rhythm === config.rhythm)));
  $$('#intensitySeg button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.intensity === config.intensity)));
  $$('[data-mapping]').forEach(select => select.value = config.mappings[select.dataset.mapping]);
  $('#chordSelect').value = config.chord; $('#conditionSelect').value = config.condition; $('#responseSelect').value = config.response; $('#noiseSelect').value = config.noiseModel; $('#memorySelect').value = config.memoryMode;
  $('#soaRange').value = config.soaMs; $('#soaOut').textContent = `${config.soaMs} ms`; setRangeFill($('#soaRange'));
  $('#seedInput').value = config.seed; $('#volumeRange').value = config.volume; $('#volumeOut').textContent = `${Math.round(config.volume * 100)}%`; setRangeFill($('#volumeRange'));
  $('#bpmValue').textContent = config.bpm < 10 ? config.bpm.toFixed(1) : Math.round(config.bpm); $('#bpmUnit').textContent = RHYTHMS[config.rhythm].unit;
  $('#pitchSet').innerHTML = CHORDS[config.chord].notes.map(n => `<i>${n}</i>`).join('') + `<span>${config.rootMidi ? noteName(config.rootMidi) : ''} · ${CHORDS[config.chord].name}</span>`;
  $('#filePicker').hidden = config.source !== 'file';
  const sourceNotes = {synth: '以振荡器、噪声与包络生成声景，无需设备权限。', mic: '仅本地提取 RMS、频谱与音高置信度，驱动分析—重合成；原始声音不回放、不保存。切回“合成”即可撤回采集。', file: '本地文件仅用于特征分析与重合成，原声不外放、不上传；文件名不进入研究记录。'};
  $('#sourceNote').textContent = sourceNotes[config.source];
  syncRangeOutputs(); syncSoundUI(); updatePalette(); production.sync();
}
function syncSoundUI() {
  const active = audio.ready && !audio.muted && config.condition !== 'visual';
  $('#soundBtn').setAttribute('aria-pressed', String(active)); $('#soundBtn span').textContent = active ? '声音 ON' : '声音 OFF';
  $('#startBtn span').textContent = active ? '声音已开启' : '开始聆听';
  $('#transportState').textContent = !playing ? 'PAUSED' : config.condition === 'visual' ? 'VISUAL ONLY' : active ? 'AUDIO + VISUAL' : 'VISUAL RUNNING';
}
function setView(next) {
  if (!['experience', 'studio', 'lab'].includes(next)) return;
  view = next; document.body.dataset.view = next; organism.view = next === 'studio' ? 'lab' : next; if (!store.trial) config.synth.fullChord = next === 'studio';
  $$('[data-set-view]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.setView === next)));
  document.body.dataset.inspector = 'closed'; document.body.dataset.timeline = 'closed';
  if (next === 'lab') toast('研究模式 · 参数与体验共用同一状态内核；开始试次后配置会锁定。');
  if (next === 'studio') toast('制作台 · 合成器、鼓机、360° 空间矩阵与全参数监测共用实时音频引擎。');
}
function setTab(tab) {
  activeTab = tab;
  $$('[data-tab]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === tab)));
  ['sound', 'mapping', 'record'].forEach(name => $(`#panel${name[0].toUpperCase() + name.slice(1)}`).hidden = name !== tab);
}
function setMotion(value) {
  motion = value; document.body.dataset.motion = value ? 'on' : 'off'; organism.setMotion(value);
  $('#motionBtn').textContent = value ? '动效 ON' : '静态'; $('#motionBtn').setAttribute('aria-pressed', String(value));
  if (value && config.intensity === 'static') {config.intensity = 'natural'; syncUI();}
  save();
}
async function enableSound() {
  try {
    if (config.source === 'mic' && audio.activeSource !== 'mic') await audio.startMic();
    else if (config.source === 'file' && audio.activeSource !== 'file') {config.source = 'synth'; syncUI(); toast('请先选择本地音频文件'); return;}
    await audio.ensure(); audio.setMuted(false); audio.syncClock(engine.time);
    store.log('state', 'audio_enabled', engine.time, {origin: 'user', payload: {sampleRate: audio.ctx.sampleRate, source: config.source}});
    syncSoundUI(); toast('声音已开启 · 请从舒适音量开始，随时可以静音。');
  } catch (error) {toast(error.message || '音频无法启动，请检查浏览器权限');}
}
async function toggleSound() {
  if (!audio.ready || audio.muted) await enableSound();
  else {audio.setMuted(true); store.log('state', 'muted', engine.time, {origin: 'user'}); syncSoundUI();}
}
async function selectSource(source) {
  if (source === 'file') {$('#filePicker').hidden = false; $('#audioFile').click(); return;}
  try {
    audio.stopExternal(); latestFeatures = null;
    if (source === 'mic') {toast('即将请求麦克风权限；只提取低维特征，不回放原始声音。'); await audio.startMic();}
    config.source = source; audio.activeSource = source;
    store.log('state', 'source_changed', engine.time, {origin: 'researcher', payload: {source, rawAudioRecorded: false}});
    syncUI(); save();
  } catch (error) {config.source = 'synth'; audio.stopExternal(); syncUI(); toast(error.message || '无法启用麦克风，已保留合成声源');}
}
async function productionPlayNote(midi) {
  if (config.condition === 'visual') {toast('当前为无声视觉条件，请切换到有声条件后弹奏。'); return;}
  if (!audio.audible) await enableSound();
  const sound = engine.renderers().sound, result = audio.playEvent({at: engine.time, kind: 'touch', midi, pan: sound.pan, gain: 1}, sound);
  store.log('input', 'keyboard_note', engine.time, {origin: 'user', audible: result.audible, payload: {midi, frequencyHz: midiHz(midi), scheduledAudioTime: result.scheduledAudioTime}});
  organism.addEvent({kind: 'touch', x: sound.pan, y: 0});
}
async function productionPlayChord() {
  if (config.condition === 'visual') {toast('当前为无声视觉条件，请切换到有声条件后试听。'); return;}
  if (!audio.audible) await enableSound();
  const sound = engine.renderers().sound;
  sound.chord.forEach((frequency, i) => audio.playEvent({at: engine.time + i * .035, kind: 'harmonic', frequency: frequency * 2, gain: .55}, sound));
  store.log('input', 'chord_preview', engine.time, {origin: 'user', payload: {chord: config.chord, voicing: config.synth.voicing, frequenciesHz: sound.chord.map(f => f * 2)}});
}
function setPlaying(value) {
  playing = value; transport.playing = value;
  $('#playBtn').setAttribute('aria-pressed', String(value)); $('#playBtn').setAttribute('aria-label', value ? '暂停' : '播放');
  $('#playBtn').innerHTML = `<i class="${value ? 'pause-icon' : 'play-icon'}"></i>`;
  if (value) {audio.resume().then(() => audio.syncClock(engine.time)).catch(() => {});} else audio.suspend().catch(() => {});
  store.log('state', value ? 'resumed' : 'paused', engine.time, {origin: 'user'}); syncSoundUI();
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
  const inputEvent = store.log('input', 'touch', engine.time, {origin: 'user', payload: {x, y, velocity, scene: config.scene}});
  memory.eventId = inputEvent.eventId;
  const stateEvent = store.log('state', 'state_disturbed', engine.time, {origin: 'state_engine', parentEventId: inputEvent.eventId, payload: {activity: engine.state.activity, tension: engine.state.tension, growth: engine.state.growth, memoryId: memory.id, material: config.material, lightness: config.lightness, chroma: config.chroma, cutoffHz: engine.renderers().sound.cutoffHz, noise: engine.renderers().sound.noise, pitchBendCents: engine.renderers().sound.pitchBendCents}});
  organism.addEvent({kind: 'touch', x, y, sourceEventId: inputEvent.eventId});
  store.log('visual', 'local_deformation', engine.time, {origin: 'visual_engine', parentEventId: stateEvent.eventId, payload: {x, y, immediate: true}});
  transport.respond(memory, stateEvent);
  updateLiveUI();
}
function normalizePointer(event) {
  const rect = $('#organismCanvas').getBoundingClientRect(), c = organism.center(rect.width, rect.height), scale = Math.min(rect.width, rect.height) * .27;
  return {x: clamp((event.clientX - rect.left - c.x) / scale, -1, 1), y: clamp((event.clientY - rect.top - c.y) / scale, -1, 1), px: event.clientX - rect.left, py: event.clientY - rect.top};
}
function retuneTransport() {transport.nextBeat = Math.ceil(engine.phase); transport.nextBeatTime = engine.time + 60 / config.bpm;}
function tapTempo() {
  const now = performance.now(); taps = taps.filter(t => now - t < 2600); taps.push(now);
  if (taps.length >= 2) {const gaps = taps.slice(1).map((t, i) => t - taps[i]); const bpm = 60000 / (gaps.reduce((a, b) => a + b, 0) / gaps.length); const r = RHYTHMS[config.rhythm]; config.bpm = clamp(bpm, r.min, r.max);}
  engine.phase = Math.ceil(engine.phase - .5); transport.tap(); syncUI(); save();
  $('#beatLamp').classList.remove('hit'); void $('#beatLamp').offsetWidth; $('#beatLamp').classList.add('hit');
}
function lockRecording(locked) {document.body.dataset.recording = locked ? 'on' : 'off'; $$('[data-config]').forEach(el => el.disabled = locked); $('#importConfig').disabled = locked;}
function toggleRecording() {
  if (store.trial) {
    store.log('state', 'trial_end', engine.time, {origin: 'researcher'});
    const finished = store.stopTrial(); lockRecording(false);
    $('#recordStatus').textContent = `已保存 · ${finished.id}`; $('#recordMeta').textContent = `${finished.events.length} 个事件 · ${finished.states.length} 个状态采样 · ${finished.durationSec}s`;
    $('#recordBtn').textContent = '开始记录试次'; toast('试次已保存到当前浏览器，可导出完整 JSON 或 CSV。');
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
    store.log('visual', event.kind === 'recall' ? 'memory_reactivated' : event.kind === 'touch' ? 'response_visible' : 'rhythm_pulse', engine.time, {origin: event.kind === 'recall' ? 'history' : 'visual_engine', parentEventId: event.parentEventId, payload: {plannedEngineTime: event.at, transform: event.transform || null, sourceEventId: event.sourceEventId || null}});
    if (event.kind === 'pulse' || event.kind === 'touch') {const lamp = $('#beatLamp'); lamp.classList.remove('hit'); void lamp.offsetWidth; lamp.classList.add('hit');}
  }
}
function updateLiveUI() {
  const s = engine.state, render = engine.renderers(), c = config;
  $('#activityReading').textContent = s.activity.toFixed(2); $('#tensionReading').textContent = s.tension.toFixed(2); $('#memoryReading').textContent = s.memory.toFixed(2);
  $('#transportClock').textContent = formatTime(engine.time); $('#stateClock').textContent = formatTime(engine.time);
  $('#presenceDetail').textContent = `${CONDITIONS[c.condition].code} · ${c.bpm < 10 ? c.bpm.toFixed(1) : Math.round(c.bpm)} ${RHYTHMS[c.rhythm].unit}`;
  const idle = engine.time - engine.lastInteraction;
  let presence = SCENES[c.scene].label;
  if (!playing) presence = '时间已暂停';
  else if (engine.pointer.down) presence = c.scene === 'growth' ? '正在分化生长' : '触达正在承接';
  else if (idle < 1.2 && engine.time > 0) presence = '释放与恢复';
  else if (idle > 10) presence = '静息 · 自主延续';
  else if (store.events.length && engine.time - store.events[store.events.length - 1].engineTime < 1 && store.events[store.events.length - 1].type === 'motif_recall') presence = '记忆正在召回';
  $('#presenceLabel').textContent = presence;
  $('#roleIdentity').textContent = `${CHORDS[c.chord].name} · ${noteName(c.rootMidi)}`;
  $('#roleSpace').textContent = `${c.distance < .35 ? '近场' : c.distance < .7 ? '中场' : '远场'} · ${render.sound.pan < -.15 ? '左侧' : render.sound.pan > .15 ? '右侧' : '中央'}`;
  $('#roleRhythm').textContent = `${RHYTHMS[c.rhythm].name} · 脉/息/潮`; $('#roleMaterial').textContent = `${MATERIALS[c.material].name} · ${Math.round(render.sound.cutoffHz)} Hz`;
  $('#roleTrace').textContent = `${engine.memories.length} 个事件 · ${c.traceDecay}s`;
  $$('[data-state]').forEach(el => el.style.setProperty('--v', `${clamp(s[el.dataset.state]) * 100}%`));
  $$('[data-state-value]').forEach(el => el.textContent = s[el.dataset.stateValue].toFixed(2));
  $$('[data-layer]').forEach(el => el.style.setProperty('--v', `${render.sound.layers[el.dataset.layer] * 100}%`));
  $$('[data-layer-value]').forEach(el => el.textContent = `${Math.round(render.sound.layers[el.dataset.layerValue] * 100)}%`);
  if (store.trial) $('#recordMeta').textContent = `参数已锁定 · ${store.trial.events.length} 事件 · ${store.trial.states.length} 状态采样`;
  updateFeatureUI(render);
}
function updateFeatureUI(render) {
  const f = latestFeatures;
  $('#featureSource').textContent = f ? `${f.source.toUpperCase()} · 2048 FFT` : 'MODEL · 2048 FFT';
  $('#rmsFeature').textContent = f ? f.rms.toFixed(3) : '— · 无实时输入';
  $('#centroidFeature').textContent = f && f.centroid ? Math.round(f.centroid) : `${Math.round(380 + render.sound.centroidNorm * 2400)} · 模型`;
  $('#flatnessFeature').textContent = f ? f.flatness.toFixed(3) : `${render.sound.noise.toFixed(2)} · 代理`;
  $('#pitchFeature').textContent = f?.pitch ? `${f.pitch.toFixed(1)} Hz / ${Math.round(f.confidence * 100)}%` : config.source === 'synth' ? '复音 · 不强行判定' : '未判定';
  $('#chromaReading').textContent = f?.chroma?.length ? `音级候选 · ${f.chroma.map(c => `${c.name} ${Math.round(c.value * 100)}%`).join(' / ')} · 不作和弦判定` : `生成音集 · ${CHORDS[config.chord].name} [${CHORDS[config.chord].notes.join(', ')}]`;
}
function download(name, data, type = 'application/json') {
  const blob = data instanceof Blob ? data : new Blob([data], {type: `${type};charset=utf-8`}), url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const csvCell = value => `"${String(value ?? '').replace(/"/g, '""')}"`;
function exportEventCsv() {
  const pkg = store.package(), events = pkg.trials.flatMap(t => t.events.map(e => ({...e, trialId: e.trialId || t.id})));
  if (pkg.activeTrial) events.push(...pkg.activeTrial.events);
  const source = events.length ? events : pkg.recentEvents;
  const fields = ['eventId', 'sessionId', 'trialId', 'track', 'type', 'origin', 'engineTime', 'performanceTimeMs', 'conditionId', 'seed', 'parentEventId', 'plannedAudioTime', 'scheduledAudioTime', 'audible'];
  const rows = [fields.join(','), ...source.map(e => [...fields.map(k => csvCell(e[k])), csvCell(JSON.stringify(e.payload))].join(','))];
  download(`声音实验室-事件-${config.seed}.csv`, '\uFEFF' + rows.join('\n'), 'text/csv');
}
function exportResponseCsv() {
  const fields = ['responseId', 'trialId', 'createdAt', 'conditionId', 'scene', 'seed', 'configHash', 'aliveness', 'causality', 'continuity', 'autonomy', 'musicality', 'memory', 'note'];
  const rows = [fields.join(','), ...store.responses.map(r => fields.map(k => csvCell(k in r ? r[k] : r.ratings[k])).join(','))];
  download(`声音实验室-评价-${config.seed}.csv`, '\uFEFF' + rows.join('\n'), 'text/csv');
}
function openConcept(open) {$('#conceptSheet').dataset.open = String(open); $('#conceptSheet').setAttribute('aria-hidden', String(!open)); if (open) $('.sheet-close').focus(); else $('#conceptBtn').focus();}

buildControls(); bindRangeContainer($('#soundRanges')); bindRangeContainer($('#mappingRanges'));
$$('[data-set-view]').forEach(b => b.addEventListener('click', () => setView(b.dataset.setView)));
$$('.scene-card').forEach(b => b.addEventListener('click', () => setScene(b.dataset.scene)));
$$('[data-tab]').forEach(b => b.addEventListener('click', () => setTab(b.dataset.tab)));
$$('#sourceSeg button').forEach(b => b.addEventListener('click', () => selectSource(b.dataset.source)));
$$('#musicModeSeg button').forEach(b => b.addEventListener('click', () => {config.musicMode = b.dataset.musicMode; config.chord = config.musicMode === 'atonal' ? 'pitchset' : 'sus2'; syncUI(); save();}));
$$('#materialGrid button').forEach(b => b.addEventListener('click', () => {config.material = b.dataset.material; syncUI(); save();}));
$$('#rhythmSources button').forEach(b => b.addEventListener('click', () => {config.rhythm = b.dataset.rhythm; config.bpm = RHYTHMS[config.rhythm].bpm; retuneTransport(); syncUI(); save();}));
$$('#intensitySeg button').forEach(b => b.addEventListener('click', () => {config.intensity = b.dataset.intensity; setMotion(config.intensity !== 'static'); syncUI(); save();}));
$$('[data-mapping]').forEach(select => select.addEventListener('change', () => {config.mappings[select.dataset.mapping] = select.value; store.log('state', 'mapping_changed', engine.time, {origin: 'researcher', payload: {mapping: select.dataset.mapping, mode: select.value}}); save();}));
$('#chordSelect').addEventListener('change', e => {config.chord = e.target.value; config.musicMode = config.chord === 'pitchset' ? 'atonal' : 'tonal'; syncUI(); save();});
$('#conditionSelect').addEventListener('change', e => {const previous = config.condition; config.condition = e.target.value; if (config.condition === 'lag' && previous !== 'lag') config.soaMs = 180; store.log('state', 'condition_changed', engine.time, {origin: 'researcher', payload: {previous, condition: config.condition, soaMs: config.soaMs}}); audio.applyMaster(); syncUI(); save();});
$('#responseSelect').addEventListener('change', e => {config.response = e.target.value; save();});
$('#noiseSelect').addEventListener('change', e => {config.noiseModel = e.target.value; transport.ou = 0; save();});
$('#memorySelect').addEventListener('change', e => {config.memoryMode = e.target.value; save();});
$('#soaRange').addEventListener('input', e => {config.soaMs = Number(e.target.value); $('#soaOut').textContent = `${config.soaMs} ms`; setRangeFill(e.target); save();});
$('#seedInput').addEventListener('change', e => {config.seed = Math.round(clamp(Number(e.target.value) || 1, 1, 2147483646)); resetExperiment(); syncUI(); save();});
$('#resetTrial').addEventListener('click', () => {resetExperiment(); save();});
$('#volumeRange').addEventListener('input', e => {config.volume = Number(e.target.value); $('#volumeOut').textContent = `${Math.round(config.volume * 100)}%`; setRangeFill(e.target); audio.setVolume(); save();});
$('#bpmDown').addEventListener('click', () => {const r = RHYTHMS[config.rhythm]; config.bpm = clamp(config.bpm - (config.bpm < 10 ? .2 : 2), r.min, r.max); retuneTransport(); syncUI(); save();});
$('#bpmUp').addEventListener('click', () => {const r = RHYTHMS[config.rhythm]; config.bpm = clamp(config.bpm + (config.bpm < 10 ? .2 : 2), r.min, r.max); retuneTransport(); syncUI(); save();});
$('#tapBtn').addEventListener('click', tapTempo);
$('#playBtn').addEventListener('click', () => setPlaying(!playing));
$('#soundBtn').addEventListener('click', toggleSound); $('#startBtn').addEventListener('click', enableSound);
$('#motionBtn').addEventListener('click', () => setMotion(!motion));
$('#touchBtn').addEventListener('click', () => touchAt(0, 0));
$('#clearMemory').addEventListener('click', () => {engine.memories = []; store.log('state', 'memory_cleared', engine.time, {origin: 'researcher', payload: {tombstone: true}}); toast('当前痕迹已清除；清除操作本身已记录。');});
$('#recordBtn').addEventListener('click', toggleRecording);
$$('#scopeTabs button').forEach(b => b.addEventListener('click', () => {scope.mode = b.dataset.scope; $$('#scopeTabs button').forEach(x => x.setAttribute('aria-pressed', String(x === b)));}));
$$('[data-rating]').forEach(input => input.addEventListener('input', () => {ratings[input.dataset.rating] = Number(input.value); $(`#ratingOut_${input.dataset.rating}`).textContent = input.value; setRangeFill(input);}));
$('#saveResponse').addEventListener('click', () => {store.saveResponse(ratings, $('#responseNote').value); $('#responseStatus').textContent = `已保存 ${store.responses.length} 条本机评价 · ${new Date().toLocaleTimeString('zh-CN', {hour: '2-digit', minute: '2-digit'})}`; toast('评价已保存在当前浏览器，并关联条件、种子与配置哈希。');});
$('#audioFile').addEventListener('change', async e => {const file = e.target.files[0]; if (!file) return; try {await audio.startFile(file); config.source = 'file'; $('#fileName').textContent = file.name; store.log('state', 'file_analysis_started', engine.time, {origin: 'researcher', payload: {mime: file.type, bytes: file.size, fileNameRecorded: false, rawAudioRecorded: false}}); syncUI(); save(); toast('本地音频已载入 · 原声不外放，听见的是特征驱动的重合成。');} catch {config.source = 'synth'; syncUI(); toast('音频无法解码，请尝试 MP3、WAV 或 M4A 文件');}});
$('#inspectorToggle').addEventListener('click', () => document.body.dataset.inspector = document.body.dataset.inspector === 'open' ? 'closed' : 'open');
$('#inspectorClose').addEventListener('click', () => document.body.dataset.inspector = 'closed');
$('#timelineToggle').addEventListener('click', () => document.body.dataset.timeline = document.body.dataset.timeline === 'open' ? 'closed' : 'open');
$('#timelineClose').addEventListener('click', () => document.body.dataset.timeline = 'closed');
$('#conceptBtn').addEventListener('click', () => openConcept(true)); $$('[data-close-concept]').forEach(b => b.addEventListener('click', () => openConcept(false)));
$('#helpBtn').addEventListener('click', () => $('#helpDialog').showModal()); $('#helpClose').addEventListener('click', () => $('#helpDialog').close());
$('#videoMenuBtn').addEventListener('click', () => {recorder.open(); $('#exportMenu').open = false;}); $('#studioRecordBtn').addEventListener('click', () => recorder.open());
$('#videoClose').addEventListener('click', () => recorder.close()); $('#videoStart').addEventListener('click', () => recorder.start()); $('#videoStop').addEventListener('click', () => recorder.stop());
$('#helpDialog').addEventListener('click', e => {if (e.target === $('#helpDialog')) $('#helpDialog').close();});
$('#exportMenu').addEventListener('toggle', e => {if (e.target.open) $$('details.menu').filter(d => d !== e.target).forEach(d => d.open = false);});
$('#exportJson').addEventListener('click', () => {download(`声音实验室-研究记录-${config.seed}.json`, JSON.stringify(store.package(), null, 2)); $('#exportMenu').open = false;});
function exportProductionConfig() {download(`声音实验室-制作参数-${config.seed}.json`, JSON.stringify({schemaVersion: config.schemaVersion, engineVersion: config.engineVersion, workspace: view, module: production.module, config, configHash: SL.configHash(config)}, null, 2)); $('#exportMenu').open = false;}
$('#exportConfig').addEventListener('click', exportProductionConfig); $('#exportStudioConfig').addEventListener('click', exportProductionConfig);
$('#exportEvents').addEventListener('click', () => {exportEventCsv(); $('#exportMenu').open = false;}); $('#exportResponses').addEventListener('click', () => {exportResponseCsv(); $('#exportMenu').open = false;});
$('#clearRecords').addEventListener('click', () => {if (store.trial) {toast('请先结束当前试次，再清除研究记录。'); return;} if (window.confirm('清除当前浏览器中的全部试次与评价记录？此操作无法撤销，当前实验配置会保留。')) {store.clear(); $('#recordStatus').textContent = '本机研究记录已清除'; $('#recordMeta').textContent = '当前配置保留，事件时间线已清空。'; $('#responseStatus').textContent = '评价记录已清除。'; $('#exportMenu').open = false; toast('本机试次、评价与暂存事件已清除。');}});
$('#exportPng').addEventListener('click', () => {
  // 主体在 WebGL 层、叠加在 2D 层，导出时按屏幕顺序合成一张
  const src = $('#organismCanvas'), out = document.createElement('canvas');
  organism.render();
  out.width = src.width; out.height = src.height;
  const g = out.getContext('2d');
  g.fillStyle = '#F1F3EF'; g.fillRect(0, 0, out.width, out.height);
  if (pet && pet.ok) g.drawImage($('#petCanvas'), 0, 0, out.width, out.height);
  g.drawImage(src, 0, 0);
  out.toBlob(blob => {if (blob) download(`声音实验室-${SCENES[config.scene].name}-${config.seed}.png`, blob, 'image/png');}, 'image/png');
  $('#exportMenu').open = false;
});
$('#importConfig').addEventListener('change', async e => {const file = e.target.files[0]; if (!file) return; try {const data = JSON.parse(await file.text()), imported = sanitizeConfig(data.config || data.current?.config || data); Object.keys(config).forEach(k => delete config[k]); Object.assign(config, imported); audio.stopExternal(); if (config.source !== 'synth') config.source = 'synth'; resetExperiment(); setScene(config.scene, true); if (['experience', 'studio', 'lab'].includes(data.workspace)) setView(data.workspace); if (['synth', 'drums', 'space', 'monitor'].includes(data.module)) production.setModule(data.module); syncUI(); save(); toast('配置已导入，合成、鼓机、空间与工作区已恢复；外部声源不会自动开启。');} catch {toast('配置文件无法读取，请检查 JSON 格式');} e.target.value = '';});
$('#replayBtn').addEventListener('click', () => {
  const duration = organism.startReplay(store.events);
  if (!duration && !store.events.some(e => e.track === 'input')) {toast('先轻触或拖动生命体，再回看真实发生的历程。'); return;}
  let audibleCount = 0;
  if (organism.replay && audio.audible) {
    const replay = organism.replay, render = engine.renderers().sound;
    for (const e of replay.events.filter(e => e.track === 'sound' && e.audible === true)) {
      const kind = e.type === 'motif_recall' ? 'recall' : e.type === 'touch_response' ? 'touch' : 'pulse';
      audio.playEvent({at: engine.time + (e.engineTime - replay.origin) - config.soaMs / 1000, kind, frequency: e.payload.frequencyHz, midi: e.payload.midi, pan: e.payload.pan, gain: e.payload.gain, transform: e.payload.transform}, render);
      audibleCount++;
    }
  }
  toast(`${audibleCount ? `声画回看 · ${audibleCount} 个声音事件` : '静音视觉回看 · 开启声音后可听取历程'} · 最近 ${Math.max(1, duration).toFixed(1)} 秒，不改写当前状态。`);
});
window.addEventListener('sound-source-ended', () => {config.source = 'synth'; syncUI(); save(); toast('麦克风采集已停止，已切回合成声源。');});

const canvas = $('#organismCanvas');
canvas.addEventListener('pointerdown', e => {if (config.condition === 'audio') return; const p = normalizePointer(e); canvas.setPointerCapture(e.pointerId); pointer = {id: e.pointerId, lastX: p.x, lastY: p.y, lastTime: performance.now()}; dragLogged = false; stayLogged = false; engine.press(p.x, p.y); touchAt(p.x, p.y);});
canvas.addEventListener('pointermove', e => {
  if (config.condition === 'audio') return;
  const p = normalizePointer(e), now = performance.now(); let speed = 0;
  if (pointer) {speed = Math.hypot(p.x - pointer.lastX, p.y - pointer.lastY) / Math.max(.016, (now - pointer.lastTime) / 1000); engine.move(p.x, p.y, speed, true); engine.state.position.x = clamp(p.x * .8); engine.state.position.y = clamp(p.y * .7); pointer.lastX = p.x; pointer.lastY = p.y; pointer.lastTime = now; if (speed > .5 && !dragLogged) {dragLogged = true; store.log('input', 'drag_start', engine.time, {origin: 'user', payload: {x: p.x, y: p.y}});}}
  else engine.move(p.x, p.y, 0, false);
});
function endPointer(e) {
  if (!pointer) return;
  const p = normalizePointer(e); engine.release(); store.log('input', dragLogged ? 'drag_end' : 'release', engine.time, {origin: 'user', payload: {x: p.x, y: p.y, stayed: engine.time - engine.pointer.started}});
  store.log('state', 'recovery_started', engine.time, {origin: 'state_engine', payload: {compression: engine.state.compression, stability: engine.state.stability}});
  pointer = null;
}
canvas.addEventListener('pointerup', endPointer); canvas.addEventListener('pointercancel', endPointer); canvas.addEventListener('pointerleave', () => {if (!pointer) engine.leave();});
canvas.addEventListener('keydown', e => {
  if (e.key === 'Enter') {e.preventDefault(); touchAt(engine.state.position.x, engine.state.position.y);}
  const moves = {ArrowLeft: [-.1, 0], ArrowRight: [.1, 0], ArrowUp: [0, -.1], ArrowDown: [0, .1]};
  if (moves[e.key]) {e.preventDefault(); const [dx, dy] = moves[e.key]; engine.state.position.x = clamp(engine.state.position.x + dx, -1, 1); engine.state.position.y = clamp(engine.state.position.y + dy, -1, 1); store.log('input', 'keyboard_move', engine.time, {origin: 'user', payload: {x: engine.state.position.x, y: engine.state.position.y}});}
});
window.addEventListener('keydown', e => {
  if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.target.isContentEditable) return;
  if (e.code === 'Space' && !/BUTTON|A/.test(e.target.tagName)) {e.preventDefault(); setPlaying(!playing);}
  if (e.key.toLowerCase() === 'b') tapTempo();
  if (e.key.toLowerCase() === 'm') toggleSound();
  if (e.key.toLowerCase() === 'h') {const views = ['experience', 'studio', 'lab']; setView(views[(views.indexOf(view) + 1) % views.length]);}
  if (e.key === 'Escape') {openConcept(false); document.body.dataset.inspector = 'closed'; document.body.dataset.timeline = 'closed'; if ($('#helpDialog').open) $('#helpDialog').close();}
});
document.addEventListener('visibilitychange', () => {last = performance.now(); accumulator = 0; store.log('state', document.hidden ? 'page_hidden' : 'page_visible', engine.time, {origin: 'system'}); if (!document.hidden) audio.syncClock(engine.time);});
window.addEventListener('beforeunload', () => {audio.stopExternal(); if (store.trial) store.stopTrial(); if (recorder.active) recorder.stop();});

function frame(now) {
  const elapsed = Math.min(.1, Math.max(0, (now - last) / 1000)); last = now;
  if (playing) {
    accumulator += elapsed;
    while (accumulator >= 1 / 60) {engine.update(1 / 60); accumulator -= 1 / 60;}
    if (pointer && !stayLogged && engine.time - engine.pointer.started > .65) {stayLogged = true; store.log('input', 'stay', engine.time, {origin: 'user', payload: {duration: engine.time - engine.pointer.started, x: engine.pointer.x, y: engine.pointer.y}}); store.log('state', config.scene === 'growth' ? 'growth_sustained' : 'tension_sustained', engine.time, {origin: 'state_engine', payload: {growth: engine.state.growth, tension: engine.state.tension}});}
    store.sampleState(engine);
  }
  processVisualEvents();
  if (audio.ready && now - lastFeatures > 120) {lastFeatures = now; latestFeatures = audio.readFeatures(); if (config.source !== 'synth') engine.setExternalFeatures(latestFeatures);}
  if (audio.ready && now - lastAudioUpdate > 45) {lastAudioUpdate = now; audio.update(engine.renderers().sound, engine);}
  organism.render(); rhythmView.render(engine.rhythmSignals(), motion);
  if (view === 'lab' && activeTab === 'record' && (document.body.dataset.inspector === 'open' || innerWidth > 900)) scope.render(latestFeatures);
  if (view === 'lab' && now - lastTimeline > 100) {lastTimeline = now; const count = timeline.render(); $('#eventCount').textContent = `${count} EVENTS`; $('#timelineEmpty').hidden = count > 0;}
  if (now - lastUi > 100) {lastUi = now; updateLiveUI(); production.update(latestFeatures);}
  recorder.update(now);
  requestAnimationFrame(frame);
}
setInterval(() => transport.tick(), 25);
setScene(config.scene, true); setMotion(motion); syncUI(); setPlaying(true); updateLiveUI();
requestAnimationFrame(frame);
window.SoundLab = {config, engine, audio, store, transport, organism, pet, production, recorder, resetExperiment, touchAt, setScene, setView, exportEventCsv, productionPlayNote, productionPlayChord};
})();
