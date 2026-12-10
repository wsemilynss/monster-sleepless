(() => {
'use strict';
const SL = window.SL;
const {clamp, CHORDS, MATERIALS, MAPPING_OPTIONS, midiHz, formatTime, fitCanvas} = SL;
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const getPath = (object, path) => path.split('.').reduce((value, key) => value?.[key], object);
const setPath = (object, path, value) => {const keys = path.split('.'), last = keys.pop(), target = keys.reduce((v, key) => v[key], object); target[last] = value;};
const fmt = (value, digits = 2) => Number(value).toFixed(digits);

const RANGE_GROUPS = {
  oscControls: [
    ['synth.detune', 'OSC 2 失谐', -50, 50, .1, 'cents'], ['synth.oscMix', 'OSC 1 ↔ 2 混合', 0, 1, .01, 'percent'],
    ['synth.harmonics', '加法谐波数量', 1, 8, 1, 'integer'], ['synth.harmonicDecay', '谐波衰减斜率', .15, .95, .01, 'ratio'],
    ['synth.fmRatio', 'FM 调制频率比', .25, 8, .01, 'ratio'], ['synth.fmIndex', 'FM 调制指数', 0, 4, .01, 'ratio'], ['synth.width', '声部分散宽度', 0, 1, .01, 'percent']
  ],
  filterControls: [['synth.cutoff', '截止频率基准（2400 Hz = 1×）', 120, 12000, 1, 'xmul:2400:.5'], ['synth.resonance', '共振 Q', .1, 16, .05, 'ratio'], ['synth.filterEnv', '包络 → 滤波', 0, 1, .01, 'percent']],
  envelopeControls: [['synth.attack', 'Attack 起音倍率', .004, .12, .001, 'xmul:.02'], ['synth.decay', 'Decay 衰减倍率', .06, 1.6, .01, 'xmul:.28'], ['synth.sustain', 'Sustain 持续', 0, 1, .01, 'percent'], ['synth.release', 'Release 释放倍率', .2, 5, .01, 'xmul:.9'], ['synth.drive', '谐波驱动 Drive', 0, 1, .01, 'percent'], ['synth.limiter', '限制器阈值', -36, 0, 1, 'db']],
  gainControls: [['synth.sub', 'Sub 增益', 0, 1, .01, 'percent'], ['synth.pulse', 'Pulse 增益', 0, 1, .01, 'percent'], ['synth.breath', 'Breath 增益', 0, 1, .01, 'percent'], ['synth.harmonic', 'Harmonic 增益', 0, 1, .01, 'percent'], ['synth.texture', 'Texture 增益', 0, 1, .01, 'percent'], ['synth.memory', 'Memory 增益', 0, 1, .01, 'percent']],
  lfoControls: [['synth.lfoRate', 'LFO 速率', .02, 12, .01, 'hz2'], ['synth.lfoDepth', 'LFO 深度', 0, 1, .01, 'percent']],
  characterControls: [['synth.chorus', '合唱 Chorus', 0, 1, .01, 'percent'], ['synth.drift', '模拟漂移 Drift', 0, 1, .01, 'percent'], ['synth.glide', '滑音 Glide', 0, 1.5, .01, 'seconds'], ['synth.keyTrack', '键盘跟随 KeyTrack', 0, 1, .01, 'percent']],
  drumMixControls: [['drums.swing', 'Swing 摇摆', 0, .65, .01, 'percent'], ['drums.density', '事件密度', 0, 1, .01, 'percent'], ['drums.level', '鼓组输出', 0, 1, .01, 'percent']],
  drumToneControls: [['drums.kickTune', 'Kick 基频', 35, 110, 1, 'hz'], ['drums.kickDecay', 'Kick 衰减', .08, 1.4, .01, 'seconds'], ['drums.snareTune', 'Snare 音高', 90, 420, 1, 'hz'], ['drums.snareDecay', 'Snare 衰减', .04, .8, .01, 'seconds'], ['drums.hatTune', 'Hat 高通频率', 2800, 12000, 10, 'hz'], ['drums.hatDecay', 'Hat 衰减', .015, .5, .005, 'seconds'], ['drums.percTune', 'Perc 音高', 90, 1200, 1, 'hz'], ['drums.percDecay', 'Perc 衰减', .04, 1, .01, 'seconds']],
  spaceControls: [['space.spread', '声源扩散', 0, 1, .01, 'percent'], ['space.direct', '直达声比例', 0, 1, .01, 'percent'], ['space.reverb', '空间混响发送', 0, 1, .01, 'percent'], ['space.early', '早期反射', 0, .6, .01, 'percent'], ['space.roomSize', '房间尺度', .1, 1, .01, 'percent'], ['space.rotation', '全场景旋转', -180, 180, 1, 'degree']]
};
const SOURCE_NAMES = {body: '主体', harmonic: '和声', texture: '材料', memory: '记忆', drums: '鼓组'};
/* 合成器预设：只改「底层倍率」，声音仍由视觉推导后再乘以这些设定 */
const SYNTH_PRESETS = {
  clean: {name: '清透', p: {osc1: 'sine', osc2: 'triangle', detune: 4, oscMix: .3, cutoff: 3200, resonance: .6, filterSlope: '12', lfoTarget: 'filter', lfoDepth: .08, lfoSync: 'free', chorus: .12, drift: .08, glide: .08, drive: .02}},
  analog: {name: '模拟温暖', p: {osc1: 'sawtooth', osc2: 'square', detune: 9, oscMix: .45, cutoff: 1500, resonance: 2.2, filterSlope: '24', lfoTarget: 'filter', lfoDepth: .22, lfoSync: 'free', lfoRate: .25, chorus: .45, drift: .45, glide: .2, drive: .3}},
  breath: {name: '呼吸同步', p: {osc1: 'triangle', osc2: 'sine', detune: 6, oscMix: .4, cutoff: 2000, resonance: 1.2, filterSlope: '12', lfoTarget: 'amp', lfoDepth: .35, lfoSync: 'breath', chorus: .3, drift: .25, glide: .15, drive: .08}},
  spring: {name: '弹簧颤动', p: {osc1: 'sine', osc2: 'triangle', detune: 5, oscMix: .35, cutoff: 2600, resonance: 1.6, filterSlope: '12', lfoTarget: 'pitch', lfoDepth: .25, lfoSync: 'spring', chorus: .2, drift: .12, glide: .1, drive: .1}},
  dark: {name: '暗涌', p: {osc1: 'sawtooth', osc2: 'sawtooth', detune: 14, oscMix: .5, cutoff: 700, resonance: 4, filterSlope: '24', lfoTarget: 'filter', lfoDepth: .4, lfoSync: 'free', lfoRate: .09, chorus: .55, drift: .5, glide: .35, drive: .4}}
};
const MODULES = {arrange: ['分轨编曲', 'TRACKS · LIBRARY · SMART CONTROLS · PIANO ROLL'], synth: ['生命合成器', 'OSC · FILTER · ENVELOPE · LFO · ANALOG'], drums: ['16 步生命鼓机', 'STEP SEQUENCER · SYNTH DRUMS'], space: ['360° 声音空间矩阵', 'HRTF · VIRTUAL 8-CHANNEL DOWNMIX'], monitor: ['全参数实时监测', 'SET VALUES · RENDERED VALUES · HISTORY']};

function rangeHtml(path, label, min, max, step, format) {
  return `<div class="range-row"><label for="p_${path.replaceAll('.', '_')}">${label}</label><output data-pout="${path}"></output><input id="p_${path.replaceAll('.', '_')}" type="range" data-pkey="${path}" data-format="${format}" data-config min="${min}" max="${max}" step="${step}"></div>`;
}
function formatParam(value, format) {
  if (format === 'percent') return `${Math.round(value * 100)}%`;
  if (format === 'hz') return `${Math.round(value)} Hz`;
  if (format === 'hz2') return `${value < 1 ? value.toFixed(2) : value.toFixed(1)} Hz`;
  if (format === 'seconds') return `${value < .1 ? value.toFixed(3) : value.toFixed(2)} s`;
  if (format === 'degree') return `${Math.round(value)}°`;
  if (format === 'db') return `${Math.round(value)} dB`;
  if (format === 'cents') return `${value.toFixed(1)} ct`;
  if (format === 'integer') return `${Math.round(value)}`;
  if (String(format).startsWith('xmul:')) {const [, base, pow] = format.split(':'); return `${((value / Number(base)) ** Number(pow || 1)).toFixed(2)}×`;}
  return Number(value).toFixed(2);
}
function fillRange(input) {const min = Number(input.min), max = Number(input.max), v = Number(input.value); input.style.setProperty('--fill', `${clamp((v - min) / (max - min || 1)) * 100}%`);}

class ProductionUI {
  constructor(app) {
    Object.assign(this, app); this.module = 'arrange'; this.scope = new SL.ScopeRenderer($('#studioScopeCanvas'), this.engine, this.config); this.streamHistory = []; this.streamKey = 'rms'; this.lastStream = 0; this.dragSource = null; this.parameterRows = [];
    this.build(); this.bind(); this.sync();
    let last = 0;
    const loop = now => { requestAnimationFrame(loop); if (now - last < 33 || this.module !== 'synth' || document.body.dataset.deck !== 'open') return; last = now; this.drawSynth(); };
    requestAnimationFrame(loop);
  }
  build() {
    for (const [id, ranges] of Object.entries(RANGE_GROUPS)) $(`#${id}`).innerHTML = ranges.map(args => rangeHtml(...args)).join('');
    $('#sourceControls').innerHTML = [['azimuth', '方位角', -180, 180, 1, 'degree'], ['elevation', '高度角', -60, 60, 1, 'degree'], ['distance', '声源距离', .15, 4, .01, 'distance']].map(([key, label, min, max, step, format]) => rangeHtml(key, label, min, max, step, format)).join('');
    $('#studioChordSelect').innerHTML = Object.entries(CHORDS).map(([id, chord]) => `<option value="${id}">${chord.name} · [${chord.notes.join(', ')}]</option>`).join('');
    const names = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
    $('#synthKeyboard').innerHTML = names.map((name, i) => `<button type="button" data-note="${i}" class="${name.includes('♯') ? 'black' : ''}" aria-label="弹奏 ${name}">${name}</button>`).join('');
    $('#stepGrid').innerHTML = ['kick', 'snare', 'hat', 'perc'].map(track => `<div class="step-row step-row-${track}"><b>${track.toUpperCase()}<small>${{kick: '低频', snare: '噪声', hat: '高通', perc: '共振'}[track]}</small></b>${Array.from({length: 16}, (_, i) => `<button type="button" class="step-cell" data-track="${track}" data-step="${i}" data-config aria-pressed="false" aria-label="${track} 第 ${i + 1} 步"></button>`).join('')}</div>`).join('');
    $('#matrixReadout').innerHTML = ['F', 'FR', 'R', 'RR', 'B', 'RL', 'L', 'FL'].map((name, i) => `<div class="matrix-channel"><span>${String(i + 1).padStart(2, '0')} · ${name}</span><i data-matrix="${i}"></i><b data-matrix-value="${i}">0.000</b></div>`).join('');
    const streamOptions = [['rms', 'RMS 能量'], ['peak', '峰值'], ['centroid', '谱质心 Hz'], ['flatness', '谱平坦度'], ['cutoffHz', '实际滤波截止 Hz'], ['voiceCount', '持续声部数量'], ['oneShots', '瞬时声部数量'], ['masterGain', '主输出增益'], ['azimuth', '主体方位角 °'], ['elevation', '主体高度角 °'], ['distance', '主体距离'], ['reverbSend', '混响发送'], ['fmIndex', 'FM 指数'], ['drive', 'Drive'], ['pitchBendCents', '形变音高弯曲 ct'], ['motionRate', '运动速率倍率'], ['lightness', 'OKLCH 明度'], ['chroma', 'OKLCH 彩度'], ['roughness', '材料粗糙度'], ['drumBpm', '鼓机 BPM'], ['swing', 'Swing']];
    $('#streamParam').innerHTML = streamOptions.map(([key, label]) => `<option value="${key}">${label}</option>`).join('');
    this.buildParameterTable();
    /* 旋钮化：合成器 / 鼓机 / 空间的滑块转换为旋钮，原滑块仍是数据源 */
    if (SL.UI) for (const sel of ['#moduleSynth', '#moduleDrums', '#moduleSpace']) SL.UI.knobify($(sel));
  }
  bind() {
    $$('.module-button').forEach(button => button.addEventListener('click', () => this.setModule(button.dataset.module)));
    $$('.studio-deck').forEach(deck => {
      deck.addEventListener('input', event => {
        const input = event.target.closest('input[data-pkey]'); if (!input) return;
        const path = input.dataset.pkey, value = Number(input.value);
        if (['azimuth', 'elevation', 'distance'].includes(path)) this.config.space.sources[this.config.space.selected][path] = value;
        else setPath(this.config, path, value);
        fillRange(input); this.syncOutputs(); this.changed();
      });
      deck.addEventListener('change', event => {const input = event.target.closest('input[data-pkey]'); if (input) this.store.log('state', 'production_parameter', this.engine.time, {origin: 'user', payload: {parameter: input.dataset.pkey, value: Number(input.value), source: this.config.space.selected}});});
    });
    const select = (id, path, after = null) => $(id).addEventListener('change', event => {setPath(this.config, path, event.target.value); after?.(); this.changed();});
    select('#osc1Select', 'synth.osc1'); select('#osc2Select', 'synth.osc2'); select('#filterTypeSelect', 'synth.filterType'); select('#voicingSelect', 'synth.voicing');
    for (const [id, path] of [['#filterSlopeSelect', 'synth.filterSlope'], ['#lfoTargetSelect', 'synth.lfoTarget'], ['#lfoShapeSelect', 'synth.lfoShape'], ['#lfoSyncSelect', 'synth.lfoSync']]) if ($(id)) select(id, path);
    $$('[data-synth-preset]').forEach(b => b.addEventListener('click', () => { Object.assign(this.config.synth, SYNTH_PRESETS[b.dataset.synthPreset].p); this.changed(); this.toast?.(`合成器预设「${SYNTH_PRESETS[b.dataset.synthPreset].name}」`); }));
    $('#studioChordSelect').addEventListener('change', event => {this.config.chord = event.target.value; this.config.musicMode = event.target.value === 'pitchset' || event.target.value === 'cluster' ? 'atonal' : 'tonal'; this.changed();});
    $$('[data-studio-material]').forEach(button => button.addEventListener('click', () => {this.config.material = button.dataset.studioMaterial; this.changed();}));
    $$('[data-link-mapping]').forEach(select => select.addEventListener('change', () => {this.config.mappings[select.dataset.linkMapping] = select.value; this.changed();}));
    $('#spaceSourceSelect').addEventListener('change', event => {this.config.space.selected = event.target.value; this.changed();});
    $('#synthKeyboard').addEventListener('click', event => {const button = event.target.closest('[data-note]'); if (!button) return; this.playNote(this.config.rootMidi + 12 + Number(button.dataset.note)); button.classList.add('active'); setTimeout(() => button.classList.remove('active'), 150);});
    $('#playChordBtn').addEventListener('click', () => this.playChord());
    $('#drumToggle').addEventListener('click', () => {this.config.drums.enabled = !this.config.drums.enabled; this.changed();});
    $$('[data-pattern]').forEach(button => button.addEventListener('click', () => this.setPattern(button.dataset.pattern)));
    $('#stepGrid').addEventListener('click', event => {const button = event.target.closest('[data-track][data-step]'); if (!button) return; const {track, step} = button.dataset, steps = this.config.drums.steps[track]; steps[Number(step)] = steps[Number(step)] ? 0 : 1; button.setAttribute('aria-pressed', String(!!steps[Number(step)])); this.changed();});
    $('#spaceEnabled').addEventListener('click', () => {this.config.space.enabled = !this.config.space.enabled; this.changed();});
    $('#spaceLinkBody').addEventListener('click', () => {this.config.space.linkBody = !this.config.space.linkBody; this.changed();});
    $$('#studioScopeTabs button').forEach(button => button.addEventListener('click', () => {this.scope.mode = button.dataset.studioScope; $$('#studioScopeTabs button').forEach(b => b.setAttribute('aria-pressed', String(b === button)));}));
    $('#streamParam').addEventListener('change', event => {this.streamKey = event.target.value; this.streamHistory = [];});
    const canvas = $('#spaceCanvas');
    canvas.addEventListener('pointerdown', event => {const p = this.spacePointer(event), nearest = this.nearestSource(p); if (nearest) {this.config.space.selected = nearest; this.dragSource = nearest; canvas.setPointerCapture(event.pointerId); this.updateSpacePosition(p); this.changed();}});
    canvas.addEventListener('pointermove', event => {if (!this.dragSource) return; this.updateSpacePosition(this.spacePointer(event)); this.changed();});
    const end = () => this.dragSource = null; canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
    canvas.addEventListener('keydown', event => {const source = this.config.space.sources[this.config.space.selected], moves = {ArrowLeft: [-2, 0], ArrowRight: [2, 0], ArrowUp: [0, -.05], ArrowDown: [0, .05]}; if (!moves[event.key]) return; event.preventDefault(); const [a, d] = moves[event.key]; source.azimuth = clamp(source.azimuth + a, -180, 180); source.distance = clamp(source.distance + d, .15, 4); this.changed();});
  }
  changed() {this.sync(); this.onChange?.();}
  setModule(id) {
    if (!MODULES[id]) return; this.module = id;
    if (id === 'drums' && !this.store.trial) this.config.drums.enabled = true;
    this.applyModule(); this.sync(); this.onChange?.();
  }
  applyModule() {
    document.body.dataset.module = this.module;
    $$('.module-button').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.module === this.module)));
    $$('[data-module-view]').forEach(view => view.hidden = view.dataset.moduleView !== this.module);
    $('#studioTitle').textContent = MODULES[this.module][0]; $('#studioEyebrow').textContent = MODULES[this.module][1];
  }
  setPattern(id) {
    const steps = this.config.drums.steps;
    if (id === 'basic') Object.assign(steps, {kick: [1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0], snare: [0,0,0,0,1,0,0,0,0,0,0,0,1,0,0,0], hat: [1,0,1,0,1,0,1,0,1,0,1,0,1,0,1,0], perc: [0,0,0,1,0,0,1,0,0,0,0,1,0,1,0,0]});
    if (id === 'broken') Object.assign(steps, {kick: [1,0,0,1,0,0,1,0,0,1,0,0,1,0,1,0], snare: [0,0,0,0,1,0,0,1,0,0,1,0,1,0,0,1], hat: [1,1,0,1,1,0,1,1,1,0,1,1,0,1,1,0], perc: [0,1,0,0,0,1,0,0,1,0,0,1,0,0,1,0]});
    if (id === 'empty') for (const track of Object.keys(steps)) steps[track] = Array(16).fill(0);
    if (id === 'euclidean') {const counts = {kick: 5, snare: 4, hat: 8, perc: 3}; for (const [track, count] of Object.entries(counts)) steps[track] = Array.from({length: 16}, (_, i) => Math.floor((i + 1) * count / 16) !== Math.floor(i * count / 16) ? 1 : 0);}
    this.changed();
  }
  syncOutputs() {
    $$('input[data-pkey]').forEach(input => {
      const path = input.dataset.pkey, value = ['azimuth', 'elevation', 'distance'].includes(path) ? this.config.space.sources[this.config.space.selected][path] : getPath(this.config, path);
      if (document.activeElement !== input) input.value = value;
      input.dataset.format === 'distance' ? $(`[data-pout="${path}"]`).textContent = `${Number(value).toFixed(2)} m` : $(`[data-pout="${path}"]`).textContent = formatParam(value, input.dataset.format);
      fillRange(input);
    });
    SL.UI?.syncKnobs($('#studioDeck'));
  }
  sync() {
    $('#osc1Select').value = this.config.synth.osc1; $('#osc2Select').value = this.config.synth.osc2; $('#filterTypeSelect').value = this.config.synth.filterType; $('#studioChordSelect').value = this.config.chord; $('#voicingSelect').value = this.config.synth.voicing; $('#spaceSourceSelect').value = this.config.space.selected;
    for (const [id, key] of [['#filterSlopeSelect', 'filterSlope'], ['#lfoTargetSelect', 'lfoTarget'], ['#lfoShapeSelect', 'lfoShape'], ['#lfoSyncSelect', 'lfoSync']]) if ($(id)) $(id).value = this.config.synth[key];

    $('#drumToggle').setAttribute('aria-pressed', String(this.config.drums.enabled)); $('#drumToggle').innerHTML = `<i></i>鼓机 ${this.config.drums.enabled ? 'ON' : 'OFF'}`;
    $('#spaceEnabled').setAttribute('aria-pressed', String(this.config.space.enabled)); $('#spaceEnabled').innerHTML = `<i></i>360° ${this.config.space.enabled ? 'ON' : 'OFF'}`;
    $('#spaceLinkBody').setAttribute('aria-pressed', String(this.config.space.linkBody)); $('#spaceLinkBody').textContent = `生命位置联动 · ${this.config.space.linkBody ? 'ON' : 'OFF'}`;
    $$('[data-studio-material]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.studioMaterial === this.config.material)));
    $$('[data-link-mapping]').forEach(select => select.value = this.config.mappings[select.dataset.linkMapping]);
    $$('#stepGrid [data-track]').forEach(button => button.setAttribute('aria-pressed', String(!!this.config.drums.steps[button.dataset.track][Number(button.dataset.step)])));
    this.syncOutputs(); this.applyModule();
  }
  buildParameterTable() {
    const rows = [];
    const add = (group, key, label, get, norm = null, format = null) => rows.push({group, key, label, get, norm, format});
    add('声学分析', 'rms', 'RMS 能量', t => t.rms, v => clamp(v * 8), v => v.toFixed(4)); add('声学分析', 'peak', '峰值', t => t.peak, v => clamp(v), v => v.toFixed(4)); add('声学分析', 'centroid', '谱质心', t => t.centroid, v => clamp(v / 10000), v => `${Math.round(v)} Hz`); add('声学分析', 'flatness', '谱平坦度', t => t.flatness, v => clamp(v), v => v.toFixed(4)); add('声学分析', 'pitch', '基频估计', t => t.pitch, v => clamp(v / 1200), v => v ? `${v.toFixed(1)} Hz` : '未判定'); add('声学分析', 'sampleRate', '采样率', t => t.sampleRate, v => clamp(v / 96000), v => `${Math.round(v)} Hz`);
    add('音画同构', 'material', '光宠材料', (t, c) => MATERIALS[c.material].name);
    for (const [key, recipe] of Object.entries(SL.DNA_RECIPES)) add('声音基因 DNA', `dna_${key}`, `${recipe.name} · ${recipe.en}`, () => this.engine.renderers().dna.final[key], v => clamp(v), v => `${v.toFixed(2)}  (视觉 ${this.engine.renderers().dna.base[key].toFixed(2)})`);
    add('Q弹声音模型', 'model', '声音模型', t => t.model); add('Q弹声音模型', 'wobbleHz', '果冻颤音频率 = 画面弹簧', t => t.wobbleHz, v => clamp(v / 5), v => `${v.toFixed(2)} Hz`); add('Q弹声音模型', 'wobbleCents', '颤音深度', t => t.wobbleCents, v => clamp(v / 50), v => `${v.toFixed(1)} ct`); add('Q弹声音模型', 'dropSemis', '起音下滑', t => t.dropSemis, v => clamp(Math.abs(v) / 10), v => `${v.toFixed(2)} st`); add('Q弹声音模型', 'click', '点击瞬态', t => t.click, v => clamp(v), v => v.toFixed(2)); add('Q弹声音模型', 'airDb', '空气感搁架', t => t.airDb, v => clamp((v + 7) / 12), v => `${v.toFixed(1)} dB`); add('Q弹声音模型', 'bodyDb', '饱满搁架', t => t.bodyDb, v => clamp((v + 3) / 8), v => `${v.toFixed(1)} dB`); add('Q弹声音模型', 'doppler', '多普勒', t => t.doppler, v => clamp(Math.abs(v) / 60), v => `${v.toFixed(1)} ct`); add('音画同构', 'linkStrength', '联动强度', t => t.linkStrength, v => clamp(v), v => `${Math.round(v * 100)}%`); add('音画同构', 'lightness', 'OKLCH 明度', t => t.lightness, v => clamp(v), v => v.toFixed(3)); add('音画同构', 'chroma', 'OKLCH 彩度', t => t.chroma, v => clamp(v / .3), v => v.toFixed(3)); add('音画同构', 'roughness', '材料粗糙度代理', t => t.roughness, v => clamp(v), v => v.toFixed(3)); add('音画同构', 'deformation', '形变强度', t => t.deformation, v => clamp(v), v => v.toFixed(3)); add('音画同构', 'pitchBendCents', '形变音高弯曲', t => t.pitchBendCents, v => clamp(Math.abs(v) / 50), v => `${v.toFixed(1)} ct`); add('音画同构', 'motionRate', '运动速率倍率', t => t.motionRate, v => clamp(v / 2), v => `${v.toFixed(2)}×`);
    add('材料光学', 'transmission', '视觉透射率', t => t.transmission, v => clamp(v), v => `${Math.round(v * 100)}%`); add('材料光学', 'dispersion', '光谱色散', t => t.dispersion, v => clamp(v), v => v.toFixed(2)); add('材料光学', 'elasticity', '胶质弹性', t => t.elasticity, v => clamp(v), v => v.toFixed(2)); add('材料光学', 'partialSkew', '分音非谐波指数 β', t => t.partialSkew, v => clamp(Math.abs(v - 1) * 20), v => v.toFixed(3)); add('材料光学', 'air', '高频空气感', t => t.air, v => clamp(v / 1.3), v => v.toFixed(2)); add('材料光学', 'body', '低中频体量', t => t.body, v => clamp(v / 1.3), v => v.toFixed(2)); add('材料光学', 'noiseCenter', '材料噪声中心频率', t => t.noiseCenter, v => clamp(v / 5000), v => `${Math.round(v)} Hz`); add('材料光学', 'desaturate', '低饱和色彩约束', t => t.desaturate, v => clamp(v), v => `${Math.round(v * 100)}%`);
    add('音乐组织', 'chord', '和弦 / 音集', (t, c) => CHORDS[c.chord].name); add('音乐组织', 'voicing', '声部排列', (t, c) => c.synth.voicing); add('音乐组织', 'rootMidi', '根音 MIDI', (t, c) => c.rootMidi, v => clamp(v / 127), v => Math.round(v)); add('音乐组织', 'osc1', 'OSC 1 波形', (t, c) => c.synth.osc1); add('音乐组织', 'osc2', 'OSC 2 波形', (t, c) => c.synth.osc2); add('音乐组织', 'filterType', '滤波类型', (t, c) => c.synth.filterType);
    add('声部', 'voiceCount', '持续声部', t => t.voiceCount, v => clamp(v / 8), v => `${Math.round(v)}`); add('声部', 'oneShots', '瞬时声部', t => t.oneShots, v => clamp(v / 24), v => `${Math.round(v)}`); add('声部', 'frequencies', '实际和弦频率', (t, c) => engineFrequencies(this), null, null);
    add('合成 / 滤波', 'cutoffSet', '截止频率 · 设定', (t, c) => c.synth.cutoff, v => clamp(v / 12000), v => `${Math.round(v)} Hz`); add('合成 / 滤波', 'cutoffHz', '截止频率 · 实际', t => t.cutoffHz, v => clamp(v / 12000), v => `${Math.round(v)} Hz`); add('合成 / 滤波', 'resonance', '共振 Q', t => t.resonance, v => clamp(v / 16), v => v.toFixed(2));
    for (const key of ['attack', 'decay', 'sustain', 'release', 'fmIndex', 'fmRatio', 'harmonics', 'detune', 'drive', 'limiter']) add('合成 / 包络', key, {attack: 'Attack', decay: 'Decay', sustain: 'Sustain', release: 'Release', fmIndex: 'FM 指数', fmRatio: 'FM 频率比', harmonics: '谐波数量', detune: 'OSC 失谐 cents', drive: 'Drive', limiter: '限制器 dB'}[key], t => t[key], v => clamp(Math.abs(v) / (key === 'limiter' ? 36 : key === 'detune' ? 50 : key === 'release' ? 6 : key === 'fmRatio' ? 8 : key === 'harmonics' ? 8 : 4)), v => formatParam(v, key === 'limiter' ? 'db' : key === 'detune' ? 'cents' : key === 'release' || key === 'attack' || key === 'decay' ? 'seconds' : key === 'harmonics' ? 'integer' : 'ratio'));
    add('合成 / 包络', 'filterEnv', '包络 → 滤波', (t, c) => c.synth.filterEnv, v => clamp(v), v => `${Math.round(v * 100)}%`); add('合成 / 包络', 'harmonicDecay', '谐波衰减斜率', (t, c) => c.synth.harmonicDecay, v => clamp(v), v => v.toFixed(2));
    for (const key of ['oscMix', 'width', 'sub', 'pulse', 'breath', 'harmonic', 'texture', 'memory']) add('合成 / 混合', key, key.toUpperCase(), (t, c) => c.synth[key], v => clamp(v), v => `${Math.round(v * 100)}%`);
    add('输出', 'masterGain', '主输出增益', t => t.masterGain, v => clamp(v), v => v.toFixed(3)); add('输出', 'noise', '噪声 / 颗粒设定', (t, c) => c.noise, v => clamp(v), v => `${Math.round(v * 100)}%`);
    add('鼓机', 'drumEnabled', '鼓机开关', (t, c) => c.drums.enabled, null, v => v ? 'ON' : 'OFF'); add('鼓机', 'activeSteps', '启用步数', (t, c) => Object.values(c.drums.steps).flat().reduce((a, b) => a + b, 0), v => clamp(v / 64), v => `${v} / 64`);
    for (const key of ['swing', 'density', 'drumLevel']) add('鼓机', key, {swing: 'Swing', density: '事件密度', drumLevel: '鼓组输出'}[key], t => t[key], v => clamp(v), v => `${Math.round(v * 100)}%`);
    for (const key of ['kickTune', 'kickDecay', 'snareTune', 'snareDecay', 'hatTune', 'hatDecay', 'percTune', 'percDecay']) add('鼓机', key, key, (t, c) => c.drums[key], v => clamp(v / (key.toLowerCase().includes('tune') ? 12000 : 1.4), 0, 1), v => formatParam(v, key.toLowerCase().includes('tune') ? 'hz' : 'seconds'));
    add('360° 空间', 'spaceEnabled', '360° 开关', (t, c) => c.space.enabled, null, v => v ? 'ON' : 'OFF'); add('360° 空间', 'spread', '声源扩散', (t, c) => c.space.spread, v => clamp(v), v => `${Math.round(v * 100)}%`); add('360° 空间', 'rotation', '全场景旋转', (t, c) => c.space.rotation, v => clamp(Math.abs(v) / 180), v => `${Math.round(v)}°`);
    for (const key of ['direct', 'reverbSend', 'early', 'roomSize', 'azimuth', 'elevation', 'distance']) add('360° 空间', key, {direct: '直达声', reverbSend: '混响发送', early: '早期反射', roomSize: '房间尺度', azimuth: '主体方位角', elevation: '主体高度角', distance: '主体距离'}[key], t => t[key], v => clamp(Math.abs(v) / (key === 'azimuth' || key === 'elevation' ? 180 : key === 'distance' ? 4 : 1)), v => key === 'azimuth' || key === 'elevation' ? `${v.toFixed(1)}°` : v.toFixed(2));
    for (const id of Object.keys(SOURCE_NAMES)) for (const key of ['azimuth', 'elevation', 'distance']) add('声源坐标', `${id}.${key}`, `${SOURCE_NAMES[id]} · ${{azimuth: '方位', elevation: '高度', distance: '距离'}[key]}`, (t, c) => c.space.sources[id][key], v => clamp(Math.abs(v) / (key === 'distance' ? 4 : 180)), v => key === 'distance' ? `${v.toFixed(2)} m` : `${v.toFixed(1)}°`);
    for (let i = 0; i < 8; i++) add('8 声道矩阵', `matrix${i}`, `CH ${String(i + 1).padStart(2, '0')} 增益`, t => t.matrix[i], v => clamp(v), v => v.toFixed(3));
    this.parameterRows = rows;
    let group = '';
    $('#parameterTable').innerHTML = rows.map(row => {const heading = row.group !== group ? `<div class="parameter-group-title">${row.group}</div>` : ''; group = row.group; return `${heading}<div class="parameter-row"><span>${row.label}</span><b data-param="${row.key}">—</b><em data-param-bar="${row.key}"></em></div>`;}).join('');
  }
  update(features) {
    const telemetry = this.audio.getTelemetry(this.engine, features);
    if (this.module === 'monitor') {
      this.scope.render(features); $('#studioRms').textContent = telemetry.rms.toFixed(4); $('#studioPeak').textContent = telemetry.peak.toFixed(4); $('#studioCentroid').textContent = `${Math.round(telemetry.centroid)} Hz`; $('#studioFlatness').textContent = telemetry.flatness.toFixed(3); $('#studioFeatureSource').textContent = features ? `${features.source.toUpperCase()} · 2048 FFT` : 'MODEL · 2048 FFT';
      for (const row of this.parameterRows) {
        const value = row.get(telemetry, this.config), output = $(`[data-param="${row.key}"]`), bar = $(`[data-param-bar="${row.key}"]`);
        if (!output) continue;
        output.textContent = row.key === 'frequencies' ? value : row.format ? row.format(value) : String(value);
        if (bar && row.norm) bar.style.setProperty('--v', `${row.norm(value) * 100}%`);
      }
      const value = Number(telemetry[this.streamKey]) || 0, now = this.engine.time;
      if (now - this.lastStream >= .1 || now < this.lastStream) {this.lastStream = now; this.streamHistory.push({time: now, value}); if (this.streamHistory.length > 200) this.streamHistory.shift(); this.drawStream();}
    }
    if (this.module === 'space') this.drawSpace(telemetry);
    if (this.module === 'drums') {const step = ((Math.floor(this.engine.phase * 4) % 16) + 16) % 16; $('#drumPosition').textContent = `STEP ${String(step + 1).padStart(2, '0')} / 16`; $$('#stepGrid .step-cell').forEach(button => button.classList.toggle('current', Number(button.dataset.step) === step));}
    const render = this.engine.renderers();
    $('#voicingReadout').textContent = `${CHORDS[this.config.chord].name} · ${render.sound.intervals.map(n => `${n} / ${Math.round(midiHz(n))}Hz`).join(' · ')}`;
    $('#engineBadge').textContent = `声音模型 ${render.sound.modelName} · `+`${this.audio.ctx?.sampleRate || '—'} Hz · ${this.audio.activeOneShots} ONE-SHOTS`;
  }
  /* 合成器可视化：波形 / 实时滤波频响（读真实节点，含 LFO 与画面带来的变化）/ ADSR（标出最近一个音的位置）/ LFO 相位 / 信号流电平 */
  drawSynth(t) {
    if (!SL.UI) return;
    const p = this.config.synth, sound = this.engine.renderers().sound, color = getComputedStyle(document.documentElement).getPropertyValue('--identity').trim() || '#b48fd8';
    SL.UI.drawOsc($('#synthOscVis'), [p.osc1, p.osc2], p.oscMix, p.detune, color, '#9590a3');
    if (this.audio.padFilter) SL.UI.drawFilter($('#synthFilterVis'), [this.audio.padFilter, this.audio.padFilter2], color, this.audio.padFilter.frequency.value);
    else SL.UI.drawFilter($('#synthFilterVis'), [], color, sound.cutoffHz);
    const ev = this.audio.lastEvent, phase = ev && this.audio.ctx ? this.audio.ctx.currentTime - ev.when : null;
    SL.UI.drawADSR($('#synthEnvVis'), {a: sound.attack, d: sound.decay, s: sound.sustain, r: sound.release}, color, phase);
    const rate = p.lfoSync === 'breath' ? Math.max(.03, this.config.bpm / 60) : p.lfoSync === 'spring' ? sound.wobbleHz : p.lfoRate;
    SL.UI.drawLFO($('#synthLfoVis'), p.lfoShape, rate, p.lfoDepth, color, this.engine.time);
    $('#lfoReadout') && ($('#lfoReadout').textContent = `${rate.toFixed(2)} Hz · → ${{pitch: '音高', filter: '滤波', amp: '音量', pan: '声像'}[p.lfoTarget]}${p.lfoSync !== 'free' ? ` · 锁定${p.lfoSync === 'breath' ? '呼吸' : '弹簧'}` : ''}`);
    for (const el of $$('[data-flow-meter]')) { const id = el.dataset.flowMeter, lv = this.audio.ctx ? this.audio.stripLevel(id) : 0; el.style.setProperty('--v', `${clamp(Math.sqrt(lv) * 2.4) * 100}%`); }
    $('#flowCutoff') && ($('#flowCutoff').textContent = `${Math.round(this.audio.padFilter?.frequency.value || sound.cutoffHz)} Hz`);
    $('#flowEnv') && ($('#flowEnv').textContent = `A ${(sound.attack * 1000).toFixed(0)}ms · R ${sound.release.toFixed(2)}s`);
  }
  drawStream() {
    const canvas = $('#parameterStream'), ctx = canvas.getContext('2d'), {w, h} = fitCanvas(canvas, ctx, 1.4); ctx.fillStyle = '#142321'; ctx.fillRect(0, 0, w, h);
    const values = this.streamHistory.map(p => p.value), min = Math.min(...values, 0), max = Math.max(...values, 1e-6), span = max - min || 1;
    ctx.strokeStyle = 'rgba(183,220,205,.12)'; for (let i = 1; i < 4; i++) {ctx.beginPath();ctx.moveTo(0, i * h / 4);ctx.lineTo(w, i * h / 4);ctx.stroke();}
    const gradient = ctx.createLinearGradient(0, 0, w, 0); gradient.addColorStop(0, '#7FA99D'); gradient.addColorStop(1, '#D5B88D'); ctx.strokeStyle = gradient; ctx.lineWidth = 1.4; ctx.beginPath();
    this.streamHistory.forEach((point, i) => {const x = i / 199 * w, y = h - 8 - (point.value - min) / span * (h - 24); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);}); ctx.stroke();
    ctx.fillStyle = 'rgba(225,239,230,.68)'; ctx.font = '8px monospace'; ctx.fillText(`MAX ${max.toFixed(3)}`, 6, 11); ctx.fillText(`MIN ${min.toFixed(3)}`, 6, h - 6); ctx.textAlign = 'right'; ctx.fillText('−20 s', w - 38, h - 6); ctx.fillText('NOW', w - 6, h - 6); ctx.textAlign = 'left';
  }
  spacePointer(event) {const rect = $('#spaceCanvas').getBoundingClientRect(); return {x: event.clientX - rect.left, y: event.clientY - rect.top, w: rect.width, h: rect.height};}
  sourcePoint(source, w, h) {const cx = w / 2, cy = h / 2, radius = Math.min(w, h) * .36, d = clamp(source.distance / 1.8, .08, .94), a = source.azimuth * Math.PI / 180; return {x: cx + Math.sin(a) * radius * d, y: cy - Math.cos(a) * radius * d};}
  nearestSource(p) {let best = null, distance = 36; for (const id of Object.keys(SOURCE_NAMES)) {const source = this.audio.spatialSource(id, this.engine.renderers().sound), point = this.sourcePoint(source, p.w, p.h), d = Math.hypot(point.x - p.x, point.y - p.y); if (d < distance) {best = id; distance = d;}} return best;}
  updateSpacePosition(p) {const source = this.config.space.sources[this.config.space.selected], cx = p.w / 2, cy = p.h / 2, radius = Math.min(p.w, p.h) * .36; source.azimuth = clamp(Math.atan2(p.x - cx, -(p.y - cy)) * 180 / Math.PI - this.config.space.rotation, -180, 180); source.distance = clamp(Math.hypot(p.x - cx, p.y - cy) / radius * 1.8, .15, 4);}
  drawSpace(telemetry) {
    const canvas = $('#spaceCanvas'), ctx = canvas.getContext('2d'), {w, h} = fitCanvas(canvas, ctx, 1.5), cx = w / 2, cy = h / 2, radius = Math.min(w, h) * .36;
    ctx.fillStyle = '#142321'; ctx.fillRect(0, 0, w, h); const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius * 1.2); glow.addColorStop(0, 'rgba(126,177,158,.12)'); glow.addColorStop(1, 'rgba(20,35,33,0)'); ctx.fillStyle = glow; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(180,216,200,.1)'; for (let i = 1; i <= 3; i++) {ctx.beginPath();ctx.arc(cx, cy, radius * i / 3, 0, Math.PI * 2);ctx.stroke();} for (let i = 0; i < 24; i++) {const a = i / 24 * Math.PI * 2;ctx.beginPath();ctx.moveTo(cx + Math.sin(a) * radius * .94, cy - Math.cos(a) * radius * .94);ctx.lineTo(cx + Math.sin(a) * radius, cy - Math.cos(a) * radius);ctx.stroke();}
    const selected = this.config.space.selected, sound = this.engine.renderers().sound, matrix = this.audio.matrix(selected, sound), speakers = [0,45,90,135,180,-135,-90,-45], names = ['F','FR','R','RR','B','RL','L','FL'];
    speakers.forEach((angle, i) => {const a = angle * Math.PI / 180, x = cx + Math.sin(a) * radius, y = cy - Math.cos(a) * radius;ctx.fillStyle = `rgba(177,216,199,${.22 + matrix[i] * .7})`;ctx.beginPath();ctx.arc(x, y, 5 + matrix[i] * 7, 0, Math.PI * 2);ctx.fill();ctx.font = '8px monospace';ctx.textAlign = 'center';ctx.fillStyle = 'rgba(220,235,226,.55)';ctx.fillText(names[i], x, y + 19);});
    for (const id of Object.keys(SOURCE_NAMES)) {const source = this.audio.spatialSource(id, sound), point = this.sourcePoint(source, w, h), selectedSource = id === selected;ctx.strokeStyle = selectedSource ? '#D6B38C' : 'rgba(190,221,207,.35)';ctx.lineWidth = selectedSource ? 1.5 : .7;ctx.beginPath();ctx.moveTo(cx, cy);ctx.lineTo(point.x, point.y);ctx.stroke();ctx.fillStyle = selectedSource ? '#D6B38C' : '#83B4A3';ctx.beginPath();ctx.arc(point.x, point.y, selectedSource ? 7 : 4.5, 0, Math.PI * 2);ctx.fill();ctx.fillStyle = 'rgba(230,240,233,.74)';ctx.font = '9px sans-serif';ctx.textAlign = 'center';ctx.fillText(SOURCE_NAMES[id], point.x, point.y - 12);}
    ctx.fillStyle = '#D8E8DF';ctx.beginPath();ctx.arc(cx, cy, 5, 0, Math.PI * 2);ctx.fill();ctx.strokeStyle = 'rgba(216,232,223,.4)';ctx.beginPath();ctx.arc(cx, cy, 12, 0, Math.PI * 2);ctx.stroke();ctx.fillStyle = 'rgba(216,232,223,.55)';ctx.font = '8px monospace';ctx.textAlign = 'center';ctx.fillText('LISTENER', cx, cy + 24);
    for (let i = 0; i < 8; i++) {const value = matrix[i]; $(`[data-matrix="${i}"]`).style.setProperty('--v', `${clamp(value) * 100}%`); $(`[data-matrix-value="${i}"]`).textContent = value.toFixed(3);}
  }
}
function engineFrequencies(production) {const frequencies = production.engine.renderers().sound.chord; return frequencies.map(f => `${Math.round(f)}Hz`).join(' · ');}
Object.assign(SL, {ProductionUI});
})();
