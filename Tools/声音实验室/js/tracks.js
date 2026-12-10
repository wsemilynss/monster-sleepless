/* ============================================================
   声音实验室 · 分轨编曲（参照 GarageBand / Logic Pro 的音轨系统）
   · 视觉推导层：画面实时生成的九个声层各成一轨（主体音符 / 声垫 / 低频 / 材料 / 氛围 / 区域音 / 记忆 / 鼓机 / 空间），
     可混音、静音、独奏、分轨导出；轨道里实时绘出电平，与最上方的「交互输入」轨按时间对齐——
     你在舞台上的每一次捏、拖、转，都能在下方各轨找到它引起的变化。
   · 乐器轨：从乐器库加载音色（含古筝、琵琶、古琴、二胡、笛子、箫、笙、唢呐、编钟…），在片段里写音符；
     「视觉联动」让音色参数跟随画面推导值，「视觉回馈」让每个音符回到画面里成为一次涟漪与弹动。
   · 视觉推导编曲：由当前画面一次生成 旋律 / 和声 / 低音 / 节奏 四轨（音阶、速度、音色、句法全部可追溯）。
   ============================================================ */
(() => {
'use strict';
const SL = window.SL, APP = window.SoundLab;
if (!APP) return;
const {clamp, lerp, CHORDS, MATERIALS, escapeHtml} = SL;
const INS = SL.Instruments;
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const STORE = 'living-sound-arrangement-v1';
const HEAD_W = 224, ROW = {inst: 60, engine: 36, input: 36, folder: 28, section: 28};
const uid = (p = 't') => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
/* 片段里实际发声的音符（展开循环）：t 为相对片段起点的拍；超出片段长度的部分被裁掉 */
function regionNotes(r) {
  const u = r.loop ? clamp(r.ll || r.len, .25, r.len) : r.len, out = [];
  for (let j = 0, off = 0; off < r.len - 1e-6; j++, off = j * u) {
    for (const n of r.notes) { if (n.t >= u - 1e-6) continue; const t = off + n.t; if (t >= r.len - 1e-6) continue; out.push({...n, t, d: Math.min(n.d, u - n.t, r.len - t)}); }
    if (!r.loop) break;
  }
  return out;
}
SL.regionNotes = regionNotes;

/* 视觉推导层 = 调音台通道（与 audio.js 的 strip id 一致） */
const LAYERS = [
  {id: 'voice', name: '主体音符', en: 'BODY NOTES', drivers: ['触达', '节拍'], dna: ['bounce', 'attack'], desc: '触达回应与节拍起音：由材质选择发声模型（啵 / 玻璃 / 瓷 / 琴…），Q弹决定下滑音高与颤音。', edit: 'synth'},
  {id: 'pad', name: '主体声垫', en: 'BODY PAD', drivers: ['呼吸', '和声', '温润'], dna: ['harmony', 'warmth'], desc: '持续的和声声垫：彩度与生长 → 声部数；暖色 → 低通；呼吸 → 音量起伏；LFO / 合唱 / 漂移来自合成器。', edit: 'synth'},
  {id: 'sub', name: '低频身体', en: 'SUB', drivers: ['饱满', '尺寸'], dna: ['body'], desc: '低八度的身体感：立体膨胀与尺寸越大越饱满。', edit: 'synth'},
  {id: 'texture', name: '材料 · 气流', en: 'TEXTURE', drivers: ['颗粒', '运动速度'], dna: ['grain', 'motion'], desc: '粗糙与颗粒 → 噪声纹理；拖动 / 推远的速度 → 气流声。', edit: 'synth'},
  {id: 'ambience', name: '氛围床', en: 'AMBIENCE', drivers: ['场景感', '流向'], dna: ['ambience'], desc: '连续画面时出现：调式持续音 + 风 + 叶声，风的声像随画面流向移动。', edit: null},
  {id: 'field', name: '区域音 · 散板', en: 'FIELD', drivers: ['8×4 区域运动'], dna: ['motion'], desc: '导入画面的局部运动 → 该位置的琴 / 箫 / 磬音：声像 = 区域左右，音高 = 区域高低。', edit: null},
  {id: 'memory', name: '记忆回声', en: 'MEMORY', drivers: ['痕迹', '召回'], dna: ['space'], desc: '过去的触达以原样或变形回来（记忆场景）。', edit: null},
  {id: 'drums', name: '生命鼓机', en: 'STEP DRUMS', drivers: ['16 步音序', '生命节拍'], dna: ['motion'], desc: '随生命节拍运行的 16 步合成鼓机。', edit: 'drums'},
  {id: 'fx', name: '空间返回', en: 'SPACE FX', drivers: ['纵深', '空间尺度'], dna: ['space'], desc: '混响 / 延迟 / 早期反射的返回：纵深越远、空间越大越湿。', edit: 'space'}
];
const DNA_NAMES = Object.fromEntries(Object.entries(SL.DNA_RECIPES || {}).map(([k, v]) => [k, v.name]));
const AUDIO_COLOR = '#6fa3b8';
const isAudio = t => t?.kind === 'audio';

/* ---------- 工程数据 ---------- */
function defaultProject() {
  return {v: 1, bpm: 84, sig: 4, bars: 8, zoom: 22, snap: 1, cycle: {on: true, start: 0, end: 32}, metronome: false, followLife: false, quantize: true, folderOpen: true, sel: null,
    engine: Object.fromEntries(LAYERS.map(l => [l.id, {vol: 1, mute: false, solo: false}])), tracks: [], derivation: null};
}
function sanitize(p) {
  const d = defaultProject(); if (!p || p.v !== 1) return d;
  const out = {...d, ...p, cycle: {...d.cycle, ...(p.cycle || {})}, engine: {...d.engine}};
  for (const [id, e] of Object.entries(p.engine || {})) out.engine[id] = {...(d.engine[id] || {vol: 1, mute: false, solo: false}), ...(e || {})};
  out.tracks = (Array.isArray(p.tracks) ? p.tracks : []).filter(t => isAudio(t) || INS.BY_ID[t.inst]).map(t => {
    const audio = isAudio(t), inst = audio ? null : INS.BY_ID[t.inst];
    return {
      id: String(t.id || uid()), kind: audio ? 'audio' : 'inst', name: String(t.name || (audio ? '音频' : inst.name)).slice(0, 40), inst: audio ? 'audio' : t.inst, color: t.color || (audio ? AUDIO_COLOR : inst.color),
      params: audio ? {} : {...inst.p, ...(t.params || {})}, vol: clamp(Number(t.vol ?? .8), 0, 1.5), pan: clamp(Number(t.pan ?? 0), -1, 1), send: clamp(Number(t.send ?? .2), 0, 1),
      link: clamp(Number(t.link ?? .4), 0, 1), react: clamp(Number(t.react ?? .5), 0, 1), mute: !!t.mute, solo: !!t.solo, role: t.role || '', derived: !!t.derived, group: String(t.group || ''),
      profile: t.profile && typeof t.profile === 'object' ? t.profile : null,
      eq: Array.isArray(t.eq) ? t.eq.filter(x => Array.isArray(x) && Number.isFinite(+x[0]) && Number.isFinite(+x[1])).slice(0, 12).map(([f, g]) => [clamp(+f, 20, 20000), clamp(+g, -18, 18)]) : null,
      regions: (t.regions || []).map(r => ({id: String(r.id || uid('r')), start: Math.max(0, Number(r.start) || 0), len: Math.max(.25, Number(r.len) || 4), name: String(r.name || '').slice(0, 40),
        loop: !!r.loop, ll: clamp(Number(r.ll) || Math.max(.25, Number(r.len) || 4), .25, Math.max(.25, Number(r.len) || 4)),
        notes: audio ? [] : (r.notes || []).filter(n => Number.isFinite(n.m)).map(n => ({t: Math.max(0, +n.t || 0), d: Math.max(.03, +n.d || .25), m: clamp(+n.m, 12, 120), v: clamp(+n.v || .8, .02, 1), ...(Number.isInteger(n.k) ? {k: n.k} : {})})),
        ...(audio ? {clip: String(r.clip || ''), offset: Math.max(0, Number(r.offset) || 0), gain: clamp(Number(r.gain ?? 1), 0, 2)} : {})}))
    };
  });
  out.bpm = clamp(Number(out.bpm) || 84, 30, 220); out.zoom = clamp(Number(out.zoom) || 22, 8, 90);
  return out;
}

class Arranger {
  constructor() {
    Object.assign(this, {app: APP, audio: APP.audio, engine: APP.engine, config: APP.config, organism: APP.organism});
    let saved = null; try { saved = JSON.parse(localStorage.getItem(STORE) || 'null'); } catch {}
    this.p = sanitize(saved); this.fresh = !saved;
    this.playing = false; this.recording = false; this.pos = 0; this.t0 = 0; this.b0 = 0; this.schedE = 0; this.timer = 0;
    this.history = {}; this.visQueue = []; this.live = new Map(); this.undo = []; this.redo = []; this.typing = false; this.octave = 0; this.vel = .8;
    this.rec = null; this.selRegion = null; this.editorTab = 'smart'; this.fp = null; this.fpKey = ''; this.lastCurve = 0; this.lastMod = 0; this.audioSrcs = []; this._lastEnd = null;
    this.build(); this.bind(); this.render(); this.renderLibrary(); this.renderEditor(); this.loadClips();
    window.addEventListener('clip-ready', e => { for (const t of this.p.tracks) if (isAudio(t)) for (const r of t.regions) if (r.clip === e.detail.id) this.renderRegion(r.id); if (isAudio(this.track())) this.renderEditor(); });
    if (this.fresh) setTimeout(() => this.derive(true), 400);
    if (['arrange', 'compare'].includes(SL.Layout?.workspace) && document.body.dataset.view === 'studio') document.body.dataset.deck = 'open';
    requestAnimationFrame(t => this.tick(t));
  }
  /* ---------- 结构 ---------- */
  build() {
    const host = $('#moduleArrange');
    host.innerHTML = `
    <div class="arr-toolbar" role="toolbar" aria-label="编曲走带">
      <div class="arr-transport">
        <button type="button" class="tb-btn" id="arrHome" title="回到开头 / 循环起点（Home）"><svg viewBox="0 0 24 24"><path d="M6 5v14M18 6l-9 6 9 6V6z"/></svg></button>
        <button type="button" class="tb-btn tb-play" id="arrPlay" title="播放 / 停止编曲（Space，焦点在制作台内）" aria-pressed="false"><svg viewBox="0 0 24 24"><path class="ic-play" d="m8 5 11 7-11 7V5z"/><path class="ic-stop" d="M7 7h10v10H7z"/></svg></button>
        <button type="button" class="tb-btn tb-rec" id="arrRec" title="录制：用键盘弹奏或屏幕键盘录入所选乐器轨（R）" aria-pressed="false"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="6"/></svg></button>
        <button type="button" class="tb-btn" id="arrCycle" title="循环区域（C）· 在标尺顶部拖动设定" aria-pressed="true"><svg viewBox="0 0 24 24"><path d="M4 12a6 6 0 0 1 6-6h8m-3-3 3 3-3 3M20 12a6 6 0 0 1-6 6H6m3 3-3-3 3-3"/></svg></button>
        <button type="button" class="tb-btn" id="arrMetro" title="节拍器" aria-pressed="false"><svg viewBox="0 0 24 24"><path d="M8 21h8l-2.6-16h-2.8L8 21zm4-6 5-9"/></svg></button>
      </div>
      <div class="arr-lcd" aria-live="off"><b id="arrPos">1 . 1 . 1</b><small id="arrTime">00:00.0</small><span class="lcd-sep"></span><label class="lcd-tempo"><input id="arrBpm" type="number" min="30" max="220" step="1" aria-label="速度 BPM"><small>BPM</small></label><span class="lcd-sep"></span><b id="arrKey">—</b><small>4/4 · 调式</small></div>
      <div class="arr-tools">
        <button type="button" class="chip-btn" id="arrFollow" aria-pressed="false" title="速度跟随左侧生命节拍（加倍到 56–140 BPM）">跟随<span class="lg">生命节拍</span></button>
        <button type="button" class="chip-btn" id="arrTyping" aria-pressed="false" title="电脑键盘弹奏（A–K 白键，W E T Y U 黑键，Z / X 移八度，C / V 力度）">⌨<span class="lg"> 键盘弹奏</span></button>
        <label class="arr-snap"><span class="lg">吸附</span><select id="arrSnap"><option value="4">小节</option><option value="1">拍</option><option value=".5">1/8</option><option value=".25">1/16</option><option value="0">关</option></select></label>
        <label class="arr-zoom" title="水平缩放"><span>−</span><input id="arrZoom" type="range" min="8" max="90" step="1" data-no-num aria-label="水平缩放"><span>＋</span></label>
        <button type="button" class="chip-btn" id="arrUndo" title="撤销（Ctrl+Z）">↶</button><button type="button" class="chip-btn" id="arrRedo" title="重做（Ctrl+Shift+Z）">↷</button>
        <button type="button" class="chip-btn accent" id="arrDerive" title="由当前画面生成 旋律 / 和声 / 低音 / 节奏 四轨（替换上一次推导的轨道，保留你自建的轨道）">✦ <span class="lg">视觉推导</span>编曲</button>
        <button type="button" class="chip-btn" id="arrLibToggle" aria-pressed="true" title="乐器库">乐器库</button>
        <details class="menu arr-export" id="stemMenu"><summary class="chip-btn" title="分轨导出">分轨<span class="lg">导出</span> ⤓</summary><div class="menu-pop glass stem-pop">
          <p class="eyebrow">STEMS · 分轨打包</p>
          <div class="seg full" id="stemRange"><button type="button" data-range="cycle" aria-pressed="true">循环区域</button><button type="button" data-range="song" aria-pressed="false">全曲</button><button type="button" data-range="manual" aria-pressed="false">手动停止</button></div>
          <label class="check"><input type="checkbox" id="stemEngine" checked> 视觉推导层（9 轨，实时生成）</label>
          <label class="check"><input type="checkbox" id="stemInst" checked> 乐器轨</label>
          <label class="check"><input type="checkbox" id="stemMidi" checked> MIDI（乐器轨音符）</label>
          <label class="check"><input type="checkbox" id="stemSkip" checked> 跳过静音分轨</label>
          <p class="note">按真实播放实时录制：你在舞台上的交互也会被录进对应分轨。每轨为推子后的 24-bit 干声，空间效果单独成「空间返回」轨，另附完整混音。</p>
          <button type="button" class="primary wide-button" id="stemStart">开始分轨录制</button>
        </div></details>
        <span class="stem-status" id="stemStatus" hidden><i></i><b>00:00</b><button type="button" id="stemStop" class="chip-btn">停止并打包</button></span>
      </div>
    </div>
    <div class="arr-main">
      <aside class="arr-library" id="arrLibrary" aria-label="乐器库">
        <div class="lib-head"><input id="libSearch" type="search" placeholder="搜索音色 · 古筝 / Guzheng…" aria-label="搜索音色"></div>
        <div class="lib-list" id="libList"></div>
        <p class="lib-foot">单击：为所选乐器轨载入音色并试听 · ＋：新建轨道</p>
      </aside>
      <div class="arr-scroll" id="arrScroll" tabindex="0" aria-label="分轨编曲区">
        <div class="arr-grid" id="arrGrid">
          <div class="arr-ruler"><div class="arr-corner"><span>TRACKS</span><button type="button" class="mini-btn" id="arrAdd" title="新建乐器轨">＋ 轨道</button><button type="button" class="mini-btn" id="arrAddAudio" title="导入外部音频轨（WAV / MP3 / M4A / OGG…，也可直接拖入编曲区）">＋ 音频</button></div><div class="arr-ruler-lane" id="arrRuler"><div class="arr-cycle" id="arrCycleBand"></div><div class="arr-bars" id="arrBars"></div></div></div>
          <div class="arr-rows" id="arrRows"></div>
          <div class="arr-cycle-shade" id="arrCycleShade"></div>
          <div class="arr-playhead" id="arrPlayhead"><i></i></div>
        </div>
      </div>
      <div class="arr-drop" id="arrDrop" hidden><b>松开导入外部音频轨</b><small>WAV · MP3 · M4A · OGG · FLAC — 放在指针所在的小节</small></div>
      <input type="file" id="arrAudioFile" accept="audio/*,.wav,.mp3,.m4a,.aac,.ogg,.flac,.aif,.aiff" multiple hidden>
    </div>
    <div class="arr-split" id="arrSplit" role="separator" aria-orientation="horizontal" tabindex="0" title="拖动调整编辑区高度 · 双击收起 / 展开" aria-label="编辑区高度"></div>
    <div class="arr-editor" id="arrEditor">
      <div class="ed-tabs" role="tablist"><button type="button" role="tab" data-ed="smart" aria-selected="true">音色编辑</button><button type="button" role="tab" data-ed="roll" aria-selected="false">钢琴卷帘</button>
        <div class="ed-roll-tools" id="rollTools"><label>网格<select id="rollGrid"><option value="1">1/4</option><option value=".5">1/8</option><option value=".25" selected>1/16</option><option value=".3333333">1/8 三连</option></select></label><button type="button" class="mini-btn" id="rollQuant">量化</button><button type="button" class="mini-btn" data-tr="-12">−8va</button><button type="button" class="mini-btn" data-tr="-1">−1</button><button type="button" class="mini-btn" data-tr="1">＋1</button><button type="button" class="mini-btn" data-tr="12">＋8va</button><span class="roll-hint">单击添加 · 拖动移动 · 拖右缘改时值 · 双击删除 · 底栏拖力度</span></div>
        <div class="ed-loop" id="edLoopBox" hidden><label class="check" title="把片段内容在片段长度内重复播放；也可拖动片段右上角的 ↻ 句柄"><input type="checkbox" id="edLoop"> ↻ 循环片段</label><label class="ed-ll">单元<input type="number" id="edLoopLen" min=".25" step=".25"> 拍</label></div>
        <span class="ed-title" id="edTitle"></span></div>
      <div class="ed-body"><div class="ed-smart" id="edSmart"></div><canvas class="ed-roll" id="edRoll" hidden aria-label="钢琴卷帘"></canvas></div>
    </div>`;
    this.roll = new SL.PianoRoll($('#edRoll'), {
      getRegion: () => { const r = isAudio(this.track()) ? null : this.region(); return r && r.loop ? new Proxy(r, {get: (o, k) => k === 'len' ? this.loopUnit(o) : o[k], set: (o, k, v) => { o[k] = v; return true; }}) : r; }, getTrack: () => this.track(), audition: (m, v) => this.audition(this.track(), m, v),
      beforeEdit: () => this.snapshot(), cancelEdit: () => this.undo.pop(),
      onEdit: commit => { if (commit) this.save(); this.renderRegion(this.selRegion); }, scaleInfo: () => this.scale(), locate: b => this.locate(b)
    });
  }
  bind() {
    $('#arrPlay').addEventListener('click', () => this.toggle());
    $('#arrHome').addEventListener('click', () => this.locate(this.p.cycle.on ? this.p.cycle.start : 0));
    $('#arrRec').addEventListener('click', () => this.toggleRecord());
    $('#arrCycle').addEventListener('click', () => { this.p.cycle.on = !this.p.cycle.on; this.save(); this.syncTransport(); this.layoutCycle(); });
    $('#arrMetro').addEventListener('click', () => { this.p.metronome = !this.p.metronome; this.save(); this.syncTransport(); });
    $('#arrBpm').addEventListener('change', e => { this.setBpm(Number(e.target.value)); });
    $('#arrFollow').addEventListener('click', () => { this.p.followLife = !this.p.followLife; this.save(); this.syncTransport(); });
    $('#arrTyping').addEventListener('click', () => this.setTyping(!this.typing));
    $('#arrSnap').addEventListener('change', e => { this.p.snap = Number(e.target.value); this.save(); });
    $('#arrZoom').addEventListener('input', e => { const sc = $('#arrScroll'), mid = (sc.scrollLeft + (sc.clientWidth - HEAD_W) / 2) / this.p.zoom; this.p.zoom = Number(e.target.value); this.layout(); sc.scrollLeft = mid * this.p.zoom - (sc.clientWidth - HEAD_W) / 2; this.save(); });
    $('#arrUndo').addEventListener('click', () => this.doUndo()); $('#arrRedo').addEventListener('click', () => this.doRedo());
    $('#arrDerive').addEventListener('click', () => this.derive());
    $('#arrLibToggle').addEventListener('click', () => { const on = $('#arrLibrary').hidden; $('#arrLibrary').hidden = !on; $('#arrLibToggle').setAttribute('aria-pressed', String(on)); });
    $('#arrAdd').addEventListener('click', () => { $('#arrLibrary').hidden = false; $('#arrLibToggle').setAttribute('aria-pressed', 'true'); this.addTrack('guzheng'); });
    $('#arrAddAudio').addEventListener('click', () => { this._dropBeat = null; $('#arrAudioFile').click(); });
    $('#arrAudioFile').addEventListener('change', e => { this.importAudioFiles([...e.target.files], this._dropBeat); e.target.value = ''; });
    const main = $('.arr-main'), hasAudio = e => [...(e.dataTransfer?.items || [])].some(i => i.kind === 'file' && (i.type.startsWith('audio/') || !i.type));
    main.addEventListener('dragover', e => { if (!hasAudio(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; $('#arrDrop').hidden = false; });
    main.addEventListener('dragleave', e => { if (!main.contains(e.relatedTarget)) $('#arrDrop').hidden = true; });
    main.addEventListener('drop', e => {
      $('#arrDrop').hidden = true; const files = [...(e.dataTransfer?.files || [])].filter(f => f.type.startsWith('audio/') || /\.(wav|mp3|m4a|aac|ogg|flac|aiff?)$/i.test(f.name)); if (!files.length) return;
      e.preventDefault(); const lane = $('#arrRuler').getBoundingClientRect();
      this.importAudioFiles(files, Math.max(0, this.snapB((e.clientX - lane.left) / this.p.zoom, 'floor')));
    });
    $('#libSearch').addEventListener('input', () => this.renderLibrary());
    $('#libList').addEventListener('click', e => {
      const add = e.target.closest('[data-lib-add]'), item = e.target.closest('[data-lib]'), cat = e.target.closest('[data-cat-toggle]');
      if (cat) { cat.parentElement.toggleAttribute('data-closed'); return; }
      if (add) { this.addTrack(add.dataset.libAdd); return; }
      if (item) this.loadInstrument(item.dataset.lib);
    });
    $$('[data-ed]').forEach(b => b.addEventListener('click', () => this.setEditor(b.dataset.ed)));
    $('#edLoop').addEventListener('change', e => this.setLoop(e.target.checked));
    $('#edLoopLen').addEventListener('change', e => { const r = this.region(); if (!r) return; this.snapshot(); r.ll = clamp(Number(e.target.value) || r.ll || r.len, .25, r.len); this.renderRegion(r.id); this.save(); this.syncLoopUI(); this.roll.draw(); });
    $('#rollGrid').addEventListener('change', e => { this.roll.grid = Number(e.target.value); this.roll.draw(); });
    $('#rollQuant').addEventListener('click', () => this.roll.quantize());
    $$('[data-tr]').forEach(b => b.addEventListener('click', () => this.roll.transpose(Number(b.dataset.tr))));
    $$('#stemRange button').forEach(b => b.addEventListener('click', () => $$('#stemRange button').forEach(x => x.setAttribute('aria-pressed', String(x === b)))));
    $('#stemStart').addEventListener('click', () => { $('#stemMenu').open = false; this.exportStems(); });
    $('#stemStop').addEventListener('click', () => this.finishStems());
    $('#exportStems')?.addEventListener('click', () => { $$('details.menu').forEach(d => d.open = false); this.openArrange(); setTimeout(() => { $('#stemMenu').open = true; }, 80); });
    $('#importAudioTrack')?.addEventListener('click', () => { $$('details.menu').forEach(d => d.open = false); this._dropBeat = null; $('#arrAudioFile').click(); });
    $('#exportArrangement')?.addEventListener('click', () => { $$('details.menu').forEach(d => d.open = false); SL.Pack.download(`声音实验室-编曲工程-${this.p.bpm}bpm.json`, new Blob([JSON.stringify({kind: 'living-sound-arrangement', project: this.p, config: this.config}, null, 2)], {type: 'application/json'})); });
    $('#importArrangement')?.addEventListener('change', async e => { const f = e.target.files[0]; if (!f) return; try { const d = JSON.parse(await f.text()); this.snapshot(); this.p = sanitize(d.project || d); this.render(); this.renderEditor(); this.save(); this.loadClips(); this.toast('编曲工程已导入'); } catch { this.toast('编曲工程无法读取'); } e.target.value = ''; });
    /* 舞台（编曲区）指针：片段的选择 / 移动 / 改长 / 新建；标尺：定位与循环区域 */
    $('#arrRows').addEventListener('pointerdown', e => this.lanePointer(e));
    $('#arrRows').addEventListener('dblclick', e => this.laneDouble(e));
    $('#arrRows').addEventListener('click', e => this.headClick(e));
    $('#arrRuler').addEventListener('pointerdown', e => this.rulerPointer(e));
    this.bindSplit();
    window.addEventListener('keydown', e => this.keys(e), true);
    window.addEventListener('keyup', e => this.keyUp(e), true);
    window.addEventListener('blur', () => this.allOff());
  }
  /* 编曲区 ⇅ 编辑区 分隔条：拖动伸缩，双击收起 / 展开 */
  bindSplit() {
    const host = $('#moduleArrange'), split = $('#arrSplit');
    const apply = this.applySplit = () => { if (this.p.edCollapsed) host.style.setProperty('--ed-h', '34px'); else if (this.p.edH) host.style.setProperty('--ed-h', `${clamp(this.p.edH, 120, 520)}px`); else host.style.removeProperty('--ed-h'); };
    apply();
    split.addEventListener('pointerdown', e => {
      if (e.button !== 0) return; e.preventDefault(); split.setPointerCapture(e.pointerId);
      const y0 = e.clientY, h0 = this.p.edCollapsed ? 34 : $('#arrEditor').offsetHeight, max = host.clientHeight - 150;
      const move = ev => { this.p.edCollapsed = false; this.p.edH = clamp(h0 + (y0 - ev.clientY), 120, Math.max(140, max)); apply(); if (this.editorTab === 'roll') this.roll.draw(); };
      const up = () => { split.removeEventListener('pointermove', move); split.removeEventListener('pointerup', up); this.save(); this.fpKey = ''; };
      split.addEventListener('pointermove', move); split.addEventListener('pointerup', up);
    });
    split.addEventListener('dblclick', () => { this.p.edCollapsed = !this.p.edCollapsed; apply(); this.save(); });
    split.addEventListener('keydown', e => { const d = {ArrowUp: 16, ArrowDown: -16}[e.key]; if (!d) return; e.preventDefault(); this.p.edCollapsed = false; this.p.edH = clamp($('#arrEditor').offsetHeight + d, 120, 520); apply(); this.save(); });
  }
  toast(m) { const el = $('#toast'); if (!el) return; el.textContent = m; el.classList.add('show'); clearTimeout(this._t); this._t = setTimeout(() => el.classList.remove('show'), 3400); }
  openArrange() { document.body.dataset.deck = 'open'; if (document.body.dataset.view !== 'studio') APP.setView('studio'); APP.production.setModule('arrange'); }
  save() { clearTimeout(this._s); this._s = setTimeout(() => { try { localStorage.setItem(STORE, JSON.stringify(this.p)); } catch {} }, 350); }
  snapshot() { this.undo.push(JSON.stringify(this.p.tracks)); if (this.undo.length > 60) this.undo.shift(); this.redo = []; }
  commit() { this.snapshot(); this.save(); }
  doUndo() { if (!this.undo.length) return; this.redo.push(JSON.stringify(this.p.tracks)); this.p.tracks = sanitize({...this.p, tracks: JSON.parse(this.undo.pop())}).tracks; this.after(); this.toast('已撤销'); }
  doRedo() { if (!this.redo.length) return; this.undo.push(JSON.stringify(this.p.tracks)); this.p.tracks = sanitize({...this.p, tracks: JSON.parse(this.redo.pop())}).tracks; this.after(); this.toast('已重做'); }
  after() { if (!this.findRegion(this.selRegion)) this.selRegion = null; this.render(); this.renderEditor(); this.applyMix(); this.save(); }

  /* ---------- 查询 ---------- */
  track(id = this.p.sel) { return this.p.tracks.find(t => t.id === id) || null; }
  /* 视觉推导层：九个固定声层 + 背景导入后动态增加的「背景氛围 / 背景和弦」 */
  layers() { return [...LAYERS, ...(APP.backdrop?.layers?.() || [])]; }
  engineOf(id) { return this.p.engine[id] ||= {vol: 1, mute: false, solo: false}; }
  anySolo() { return this.p.tracks.some(t => t.solo) || this.layers().some(l => this.engineOf(l.id).solo); }
  region() { const t = this.track(); return t?.regions.find(r => r.id === this.selRegion) || null; }
  songEnd() { let e = this.p.bars * 4; for (const t of this.p.tracks) for (const r of t.regions) e = Math.max(e, r.start + r.len); return e; }
  totalBeats() { return Math.max(64, Math.ceil((this.songEnd() + 16) / 4) * 4); }
  snapB(b, mode = 'round') { const s = this.p.snap; return s ? Math[mode](b / s) * s : b; }
  scale() {
    const s = this.engine.renderers().sound, root = s.rootMidi;
    if (s.eastern) return {root, pcs: s.scale.map(c => root + c / 100), label: `${s.modeName} · 五声（三分损益，音分）`, degrees: s.scale.map(c => c / 100)};
    const ch = CHORDS[this.config.chord]?.notes || [0, 4, 7], minor = ch.some(n => n % 12 === 3);
    const degrees = this.config.musicMode === 'atonal' ? [...new Set(ch.map(n => n % 12))].sort((a, b) => a - b) : [...new Set([...(minor ? [0, 3, 5, 7, 10] : [0, 2, 4, 7, 9]), ...ch.map(n => n % 12)])].sort((a, b) => a - b);
    return {root, pcs: degrees.map(d => root + d), degrees, label: `${SL.noteName(root).replace(/\d+$/, '')} ${this.config.musicMode === 'atonal' ? '非调性音集' : minor ? '小调五声 + 和弦音' : '大调五声 + 和弦音'}`};
  }

  /* ---------- 渲染 ---------- */
  layout() {
    const beats = this.totalBeats(), z = this.p.zoom, grid = $('#arrGrid');
    grid.style.setProperty('--ppb', `${z}px`); grid.style.width = `${HEAD_W + beats * z}px`; grid.style.setProperty('--head', `${HEAD_W}px`);
    $('#arrBars').innerHTML = Array.from({length: beats / 4}, (_, i) => `<span style="left:${i * 4 * z}px">${i + 1}</span>`).join('');
    for (const el of $$('.arr-region', grid)) { const r = this.findRegion(el.dataset.region)?.r; if (r) { el.style.left = `${r.start * z}px`; el.style.width = `${Math.max(6, r.len * z)}px`; } }
    for (const svg of $$('.lane-curve', grid)) svg.setAttribute('viewBox', `0 0 ${beats * 4} 100`);
    $('#arrZoom').value = z; this.layoutCycle(); this.placePlayhead();
  }
  layoutCycle() {
    const c = this.p.cycle, z = this.p.zoom, band = $('#arrCycleBand'), shade = $('#arrCycleShade');
    for (const el of [band, shade]) { el.style.left = `${(el === shade ? HEAD_W : 0) + c.start * z}px`; el.style.width = `${Math.max(0, c.end - c.start) * z}px`; el.dataset.on = String(c.on); }
    $('#arrCycle').setAttribute('aria-pressed', String(c.on));
  }
  render() {
    const p = this.p, any = this.anySolo();
    const rows = [];
    rows.push(`<div class="arr-row arr-section" style="height:${ROW.section}px"><div class="arr-head"><b>乐器轨</b><small>INSTRUMENTS · 音符 / 外部音频</small><button type="button" class="mini-btn" data-act="add-audio" title="导入外部音频轨">＋音频</button><button type="button" class="mini-btn" data-act="add" title="新建乐器轨">＋</button></div><div class="arr-lane"></div></div>`);
    if (!p.tracks.length) rows.push(`<div class="arr-row arr-empty" style="height:${ROW.inst}px"><div class="arr-head"><small>还没有乐器轨</small></div><div class="arr-lane"><span>点「✦ 视觉推导编曲」由画面生成四轨，从左侧乐器库添加，或把音频文件拖进来。</span></div></div>`);
    for (const t of p.tracks) {
      const audio = isAudio(t), inst = audio ? null : INS.BY_ID[t.inst], cat = audio ? null : INS.CATEGORIES.find(c => c.id === inst.cat);
      const clip = audio ? SL.Clips.get(t.regions[0]?.clip) : null, sub = audio ? `外部音频 · ${clip ? `${clip.duration.toFixed(1)} s · ${Math.round(clip.sampleRate / 100) / 10} kHz` : '载入中…'}` : `${inst.name} · ${cat?.name || ''}`;
      rows.push(`<div class="arr-row arr-inst${audio ? ' arr-audio' : ''}${t.group === 'ref' ? ' arr-ref' : ''}" data-track="${t.id}" data-sel="${t.id === p.sel}" data-dim="${any && !t.solo}" style="height:${ROW.inst}px;--c:${t.color}">
        <div class="arr-head"><i class="th-color"></i><div class="th-main"><b class="th-name" title="双击重命名">${escapeHtml(t.name)}</b><small>${escapeHtml(sub)}</small></div>
          <div class="th-btns"><button type="button" data-act="mute" aria-pressed="${t.mute}" title="静音">M</button><button type="button" data-act="solo" aria-pressed="${t.solo}" title="独奏">S</button>${audio ? '' : `<button type="button" data-act="arm" aria-pressed="${this.rec?.track === t.id || (this.p.sel === t.id && this.recording)}" title="选为录音轨">●</button>`}</div>
          <div class="th-knobs" data-knobs="${t.id}"></div><canvas class="th-meter" data-meter="${t.id}"></canvas><button type="button" class="th-del" data-act="delete" title="删除轨道" aria-label="删除轨道">×</button></div>
        <div class="arr-lane" data-lane="${t.id}">${t.regions.map(r => this.regionHtml(t, r)).join('')}</div></div>`);
    }
    rows.push(`<div class="arr-row arr-folder" data-folder style="height:${ROW.folder}px"><div class="arr-head"><button type="button" class="fold" data-act="fold" aria-expanded="${p.folderOpen}">▸</button><b>视觉推导层</b><small>LIVE · 由画面实时生成${APP.backdrop?.active ? ' · 含背景' : ''}</small></div><div class="arr-lane"><span>不可写音符 · 可混音 / 静音 / 独奏 / 分轨导出 · 播放时记录各层电平，与交互输入按时间对齐</span></div></div>`);
    if (p.folderOpen) {
      rows.push(`<div class="arr-row arr-input" data-track="input" style="height:${ROW.input}px"><div class="arr-head"><i class="th-color"></i><div class="th-main"><b>交互输入</b><small>捏 · 拖 · 转 · 推远 → 状态扰动</small></div><canvas class="th-meter" data-meter="input"></canvas></div><div class="arr-lane"><svg class="lane-curve" preserveAspectRatio="none" data-curve="input"><path/></svg></div></div>`);
      for (const l of this.layers()) {
        const e = this.engineOf(l.id);
        rows.push(`<div class="arr-row arr-engine${l.bg ? ' arr-bg' : ''}" data-track="eng:${l.id}" data-sel="${p.sel === `eng:${l.id}`}" data-dim="${any && !e.solo}" style="height:${ROW.engine}px">
          <div class="arr-head"><i class="th-color"></i><div class="th-main"><b>${l.name}</b><small>← ${l.drivers.join(' · ')}</small></div>
            <div class="th-btns"><button type="button" data-act="mute" aria-pressed="${e.mute}" title="静音">M</button><button type="button" data-act="solo" aria-pressed="${e.solo}" title="独奏">S</button></div>
            <div class="th-knobs" data-knobs="eng:${l.id}"></div><canvas class="th-meter" data-meter="eng:${l.id}"></canvas></div>
          <div class="arr-lane"><svg class="lane-curve" preserveAspectRatio="none" data-curve="${l.id}"><path/></svg><span class="lane-dna" data-dna="${l.id}"></span></div></div>`);
      }
    }
    $('#arrRows').innerHTML = rows.join('');
    for (const host of $$('[data-knobs]')) this.headKnobs(host);
    this.layout(); this.applyMix(); this.syncTransport();
  }
  headKnobs(host) {
    const id = host.dataset.knobs, eng = id.startsWith('eng:'), t = eng ? this.engineOf(id.slice(4)) : this.track(id); if (!t) return;
    host.append(SL.UI.knob({label: '音量', size: 'sm', min: 0, max: 1.5, value: t.vol, def: eng ? 1 : .8, step: .01, format: v => `${Math.round(20 * Math.log10(Math.max(v, .001)))}dB`, onInput: v => { t.vol = v; this.applyMix(); }, onChange: () => this.save()}));
    if (!eng) host.closest('.arr-head').title = '声像、空间发送与视觉联动在下方「音色编辑」';
  }
  /* 循环：unit = 循环单元（拍）；iters = 重复次数；内容在每个单元里重复 */
  loopUnit(r) { return r.loop ? clamp(r.ll || r.len, .25, r.len) : r.len; }
  loopMarks(r) { if (!r.loop) return ''; const u = this.loopUnit(r); let h = ''; for (let j = 1; j * u < r.len - .01; j++) h += `<i class="rg-sep" style="left:${(j * u / r.len * 100).toFixed(3)}%"></i>`; return h; }
  regionHtml(t, r) {
    const z = this.p.zoom, u = this.loopUnit(r), flags = `${r.loop ? ' rg-looped' : ''}`, handles = `<i class="rg-loop" data-loop title="拖动设定循环：把片段内容重复到指定长度">↻</i><i class="rg-edge" data-edge></i>`;
    if (isAudio(t)) {
      const clip = SL.Clips.get(r.clip), secs = u / this.bps, frac = clip ? clamp((clip.duration - r.offset) / secs, 0, 1) : 1, pts = SL.Clips.window(clip, r.offset, secs * frac, 96), N = pts.length, g = r.gain ?? 1, iters = r.loop ? Math.ceil(r.len / u - 1e-6) : 1;
      let d = ''; if (clip) for (let j = 0; j < iters; j++) { const x0 = j * u, X = i => ((x0 + i / (N - 1) * u * frac) / r.len * 100).toFixed(2); for (let i = 0; i < N; i++) d += `${i ? 'L' : 'M'}${X(i)} ${(50 - Math.min(1, pts[i] * g) * 46).toFixed(1)}`; for (let i = N - 1; i >= 0; i--) d += `L${X(i)} ${(50 + Math.min(1, pts[i] * g) * 46).toFixed(1)}`; d += 'Z'; }
      return `<div class="arr-region rg-audio${flags}" data-region="${r.id}" data-sel="${r.id === this.selRegion}" style="left:${r.start * z}px;width:${Math.max(6, r.len * z)}px"><span class="rg-name">${escapeHtml(r.name || t.name)}${clip ? '' : ' · 载入中…'}</span><svg class="rg-wave" viewBox="0 0 100 100" preserveAspectRatio="none"><path d="${d}"/></svg>${this.loopMarks(r)}${handles}</div>`;
    }
    const ms = r.notes.map(n => n.m), lo = ms.length ? Math.min(...ms) - 1 : 0, hi = ms.length ? Math.max(...ms) + 1 : 1, span = Math.max(6, hi - lo);
    const notes = regionNotes(r).map(n => `<rect x="${(n.t / r.len * 100).toFixed(2)}" y="${((hi - n.m) / span * 100).toFixed(2)}" width="${Math.max(.6, n.d / r.len * 100).toFixed(2)}" height="${Math.max(3, 100 / span).toFixed(2)}" opacity="${(.45 + n.v * .55).toFixed(2)}"/>`).join('');
    return `<div class="arr-region${flags}" data-region="${r.id}" data-sel="${r.id === this.selRegion}" style="left:${r.start * z}px;width:${Math.max(6, r.len * z)}px"><span class="rg-name">${escapeHtml(r.name || t.name)}</span><svg class="rg-notes" viewBox="0 0 100 100" preserveAspectRatio="none">${notes}</svg>${this.loopMarks(r)}${handles}</div>`;
  }
  renderRegion(id) {
    const f = this.findRegion(id); if (!f) return; const el = $(`[data-region="${id}"]`); if (!el) return;
    const tmp = document.createElement('div'); tmp.innerHTML = this.regionHtml(f.t, f.r); el.replaceWith(tmp.firstElementChild);
  }
  findRegion(id) { for (const t of this.p.tracks) { const r = t.regions.find(x => x.id === id); if (r) return {t, r}; } return null; }
  renderLibrary() {
    const q = ($('#libSearch')?.value || '').trim().toLowerCase(), cur = this.track()?.inst;
    $('#libList').innerHTML = INS.CATEGORIES.map(c => {
      const list = INS.LIST.filter(i => !i.hidden && i.cat === c.id && (!q || `${i.name}${i.en}${c.name}`.toLowerCase().includes(q)));
      if (!list.length) return '';
      return `<section class="lib-cat${c.id.startsWith('east') ? ' east' : ''}"><button type="button" class="lib-cat-head" data-cat-toggle><b>${c.name}</b><small>${c.en}</small></button>
        ${list.map(i => `<div class="lib-item" data-lib="${i.id}" data-cur="${i.id === cur}" style="--c:${i.color}" title="${escapeHtml(i.note)}" role="button" tabindex="0"><i></i><span><b>${i.name}</b><small>${i.en}</small></span><button type="button" class="lib-add" data-lib-add="${i.id}" title="以「${i.name}」新建轨道" aria-label="新建 ${i.name} 轨道">＋</button></div>`).join('')}</section>`;
    }).join('');
  }

  /* ---------- 轨道操作 ---------- */
  addTrack(instId, extra = {}) {
    const inst = INS.BY_ID[instId]; if (!inst) return null;
    this.snapshot();
    const t = {id: uid(), name: extra.name || inst.name, inst: instId, color: inst.color, params: {...inst.p}, vol: .8, pan: 0, send: .2, link: .4, react: .5, mute: false, solo: false, role: extra.role || '', derived: !!extra.derived, regions: extra.regions || []};
    if (!t.regions.length && !extra.empty) t.regions.push({id: uid('r'), start: this.snapB(this.p.cycle.on ? this.p.cycle.start : 0, 'floor'), len: 16, name: '', notes: []});
    Object.assign(t, extra.mix || {});
    this.p.tracks.push(t); this.p.sel = t.id; this.selRegion = t.regions[0]?.id || null;
    this.ensureStrips(); this.render(); this.renderLibrary(); this.renderEditor(); this.save();
    if (!extra.silent) { this.toast(`新建轨道「${inst.name}」· 双击片段写音符，或打开「⌨ 键盘弹奏」录制`); this.audition(t, this.previewNote(t), .8); }
    return t;
  }
  loadInstrument(instId) {
    const t = this.track(), inst = INS.BY_ID[instId];
    if (!t || isAudio(t)) { this.addTrack(instId); return; }
    this.snapshot(); t.inst = instId; t.params = {...inst.p}; t.color = inst.color; t.profile = instId === 'resynth' ? t.profile : null; if (!t.role) t.name = inst.name; else t.name = `${t.role} · ${inst.name}`;
    this.fpKey = ''; this.render(); this.renderLibrary(); this.renderEditor(); this.save();
    this.audition(t, this.previewNote(t), .85); this.toast(`已载入「${inst.name}」· ${inst.note.split('。')[0]}`);
  }
  previewNote(t) { const inst = INS.BY_ID[t.inst]; if (!inst) return 60; if (INS.isDrum(t.inst)) return 36; const [lo, hi] = inst.range; return clamp(this.scale().root + 12 * Math.round(((lo + hi) / 2 - this.scale().root) / 12), lo, hi); }
  /* ---------- 外部音频轨 ---------- */
  async importAudioFiles(files, atBeat = null) {
    if (!files?.length) return;
    let start = atBeat ?? this.snapB(this.positionNow(), 'floor'), last = null;
    for (const f of files) {
      try { this.toast(`正在解码「${f.name}」…`); const clip = await SL.Clips.add(f); last = this.addAudioTrack(clip, {start}); }
      catch (err) { this.toast(`「${f.name}」无法解码：请尝试 WAV / MP3 / M4A`); }
    }
    if (last) { this.openArrange(); this.toast(`已导入外部音频轨「${last.name}」· 可拖动 / 改长 / 静音 / 独奏，并随分轨一起导出`); }
  }
  addAudioTrack(clip, {start = 0, name, group = '', role = '', mute = false, vol = .9, silent = false} = {}) {
    if (!silent) this.snapshot();
    const t = {id: uid(), kind: 'audio', name: name || clip.name.replace(/\.[^.]+$/, '').slice(0, 40), inst: 'audio', color: AUDIO_COLOR, params: {}, vol, pan: 0, send: .1, link: 0, react: 0, mute, solo: false, role, derived: false, group, profile: null,
      regions: [{id: uid('r'), start: Math.max(0, start), len: Math.max(.25, clip.duration * this.bps), name: '', notes: [], clip: clip.id, offset: 0, gain: 1}]};
    this.p.tracks.push(t); this.p.sel = t.id; this.selRegion = t.regions[0].id;
    this.ensureStrips(); this.render(); this.renderEditor(); this.save();
    return t;
  }
  loadClips() { const ids = new Set(); for (const t of this.p.tracks) if (isAudio(t)) for (const r of t.regions) if (r.clip && !SL.Clips.get(r.clip)) ids.add(r.clip); ids.forEach(id => SL.Clips.ensure(id)); }
  stopAudio(fade = .015) { const c = this.audio.ctx; if (!c) return; for (const a of this.audioSrcs) { try { a.g.gain.cancelScheduledValues(c.currentTime); a.g.gain.setTargetAtTime(0, c.currentTime, fade); a.src.stop(c.currentTime + fade * 6); } catch {} } this.audioSrcs = []; }
  playAudioRegion(t, r, fromB, when, untilB) {
    const clip = SL.Clips.get(r.clip), s = this.audio.strips[t.id]; if (!clip || !s) return;
    const bps = this.bps, offset = r.offset + fromB / bps, dur = Math.min((untilB - fromB) / bps, clip.duration - offset);
    if (dur <= .012 || offset < 0) return;
    const c = this.audio.ctx, src = c.createBufferSource(), g = c.createGain(), gain = r.gain ?? 1;
    src.buffer = clip.buffer; g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(gain, when + .006); g.gain.setValueAtTime(gain, when + Math.max(.007, dur - .012)); g.gain.linearRampToValueAtTime(0, when + dur);
    src.connect(g); g.connect(s.input); src.start(when, offset, dur + .01);
    const rec = {src, g, end: when + dur}; this.audioSrcs.push(rec);
    src.onended = () => { this.audioSrcs = this.audioSrcs.filter(x => x !== rec); try { g.disconnect(); } catch {} };
  }
  /* ---------- 参考音频 → 分轨模拟（由 reference.js 调用） ---------- */
  applyReference(sim, clip) {
    this.snapshot();
    this.p.tracks = this.p.tracks.filter(t => t.group !== 'ref');
    if (this.p.sel && !this.track()) this.p.sel = null;
    this.p.bpm = clamp(Math.round(sim.bpm), 30, 220);
    const beats = Math.max(4, Math.ceil((sim.offsetBeats + sim.beats) / 4) * 4);
    if (clip) { const o = this.addAudioTrack(clip, {start: sim.offsetBeats, name: '参考 · 原声', group: 'ref', role: '原声', mute: sim.ab !== 'orig' && sim.ab !== 'both', vol: .9, silent: true}); o.regions[0].len = Math.max(.25, clip.duration * this.bps); }
    for (const s of sim.tracks) {
      if (!s.notes.length) continue;
      const inst = INS.BY_ID[s.inst]; if (!inst) continue;
      const t = {id: uid(), kind: 'inst', name: s.name, inst: s.inst, color: s.color || inst.color, params: {...inst.p, ...(s.params || {})}, vol: s.vol ?? .8, pan: s.pan ?? 0, send: s.send ?? .2, link: 0, react: s.react ?? .3,
        mute: sim.ab === 'orig', solo: false, role: s.role, derived: false, group: 'ref', profile: s.profile || null, eq: sim.eq || null,
        regions: [{id: uid('r'), start: 0, len: beats, name: s.role, notes: s.notes.filter(n => n.t < beats)}]};
      this.p.tracks.push(t);
    }
    this.p.bars = beats / 4; this.p.cycle = {on: true, start: 0, end: beats};
    this.p.sel = this.p.tracks.find(t => t.group === 'ref' && t.role === '旋律')?.id || this.p.sel; this.selRegion = this.track()?.regions[0]?.id || null;
    this.ensureStrips(); this.render(); this.renderLibrary(); this.renderEditor(); this.save();
  }
  /* A / B：原声 ⇄ 模拟 ⇄ 叠听 */
  setReferenceAB(mode) {
    for (const t of this.p.tracks) if (t.group === 'ref') t.mute = isAudio(t) ? mode === 'sim' : mode === 'orig';
    this.applyMix(); this.render(); this.save();
  }
  removeGroup(group) { this.snapshot(); this.p.tracks = this.p.tracks.filter(t => t.group !== group); if (!this.track()) { this.p.sel = null; this.selRegion = null; } this.render(); this.renderEditor(); this.save(); }
  hasGroup(group) { return this.p.tracks.some(t => t.group === group); }
  /* 工程存取（「文件 → 保存 / 打开」） */
  getProject() { return JSON.parse(JSON.stringify(this.p)); }
  setProject(p) { if (this.playing) this.stop(); this.p = sanitize(p); this.selRegion = this.track()?.regions[0]?.id || null; this.undo = []; this.redo = []; this.applySplit?.(); this.render(); this.renderLibrary(); this.renderEditor(); this.save(); this.loadClips(); }
  removeTrack(id) {
    const i = this.p.tracks.findIndex(t => t.id === id); if (i < 0) return;
    this.snapshot(); this.p.tracks.splice(i, 1); this.audio.removeStrip?.(id);
    if (this.p.sel === id) { this.p.sel = this.p.tracks[Math.min(i, this.p.tracks.length - 1)]?.id || null; this.selRegion = null; }
    this.render(); this.renderEditor(); this.save();
  }
  select(id, regionId = undefined) {
    const changed = this.p.sel !== id; this.p.sel = id;
    if (regionId !== undefined) this.selRegion = regionId; else if (changed) this.selRegion = this.track()?.regions[0]?.id || null;
    $$('#arrRows .arr-row[data-track]').forEach(r => r.dataset.sel = String(r.dataset.track === id));
    $$('.arr-region').forEach(r => r.dataset.sel = String(r.dataset.region === this.selRegion));
    if (changed) { this.fpKey = ''; this.renderLibrary(); }
    this.renderEditor(); this.save();
  }
  headClick(e) {
    const row = e.target.closest('.arr-row'); if (!row) return;
    const act = e.target.closest('[data-act]')?.dataset.act, id = row.dataset.track;
    if (act === 'add') { $('#arrLibrary').hidden = false; $('#arrLibToggle').setAttribute('aria-pressed', 'true'); this.addTrack(isAudio(this.track()) ? 'guzheng' : this.track()?.inst || 'guzheng'); return; }
    if (act === 'add-audio') { this._dropBeat = null; $('#arrAudioFile').click(); return; }
    if (act === 'fold') { this.p.folderOpen = !this.p.folderOpen; this.render(); this.save(); return; }
    if (!id || id === 'input') return;
    const eng = id.startsWith('eng:'), t = eng ? this.engineOf(id.slice(4)) : this.track(id);
    if (act === 'mute' || act === 'solo') { t[act] = !t[act]; e.target.setAttribute('aria-pressed', String(t[act])); this.applyMix(); this.refreshDim(); this.save(); return; }
    if (act === 'arm') { this.select(id); this.toggleRecord(true); return; }
    if (act === 'delete') { if (confirm(`删除轨道「${t.name}」？（可撤销）`)) this.removeTrack(id); return; }
    if (e.target.closest('.arr-head') && !e.target.closest('.knob')) this.select(id, eng ? null : undefined);
  }
  refreshDim() {
    const any = this.anySolo();
    for (const row of $$('#arrRows .arr-row[data-track]')) { const id = row.dataset.track; if (id === 'input') continue; const t = id.startsWith('eng:') ? this.engineOf(id.slice(4)) : this.track(id); if (t) row.dataset.dim = String(any && !t.solo); }
  }
  /* 混音：静音 / 独奏 / 推子 → 各通道增益 */
  applyMix() {
    if (!this.audio.ctx) return;
    this.ensureStrips();
    const any = this.anySolo();
    const lvl = t => t.mute || (any && !t.solo) ? 0 : t.vol;
    for (const l of this.layers()) this.audio.setStrip(l.id, lvl(this.engineOf(l.id)));
    for (const t of this.p.tracks) { const s = this.audio.strips[t.id]; if (!s) continue; this.audio.setStrip(t.id, lvl(t)); s.pan.pan.setTargetAtTime(t.pan, this.audio.ctx.currentTime, .03); s.send.gain.setTargetAtTime(t.send * .6, this.audio.ctx.currentTime, .05); }
  }
  ensureStrips() { if (!this.audio.ctx) return; for (const t of this.p.tracks) { this.audio.trackStrip(t.id); this.syncEq(t); } }
  /* 轨道 EQ（参考模拟的「频谱包络匹配」）：输入 → 搁架 / 峰值滤波链 → 声像 */
  syncEq(t) {
    const s = this.audio.strips[t.id]; if (!s?.input) return;
    const key = JSON.stringify(t.eq || null); if (s.eqKey === key) return; s.eqKey = key;
    try { s.input.disconnect(); } catch {} for (const f of s.eqNodes || []) { try { f.disconnect(); } catch {} }
    s.eqNodes = (t.eq || []).map(([f, g], i, a) => { const b = this.audio.ctx.createBiquadFilter(); b.type = i === 0 ? 'lowshelf' : i === a.length - 1 ? 'highshelf' : 'peaking'; b.frequency.value = f; b.Q.value = 1.1; b.gain.value = g; return b; });
    let node = s.input; for (const b of s.eqNodes) { node.connect(b); node = b; } node.connect(s.pan);
  }
  setGroupEq(group, eq) { for (const t of this.p.tracks) if (t.group === group && !isAudio(t)) t.eq = eq ? eq.map(x => [...x]) : null; this.ensureStrips(); this.save(); }

  /* ---------- 编曲区指针 ---------- */
  laneX(lane, e) { return (e.clientX - lane.getBoundingClientRect().left) / this.p.zoom; }
  lanePointer(e) {
    if (e.button !== 0) return;
    const regEl = e.target.closest('.arr-region'), lane = e.target.closest('.arr-lane[data-lane]');
    if (!regEl && lane) { this.select(lane.dataset.lane, null); return; }
    if (!regEl || !lane) return;
    const f = this.findRegion(regEl.dataset.region); if (!f) return;
    e.preventDefault(); this.select(f.t.id, f.r.id); $('#arrScroll').focus({preventScroll: true});
    const edge = !!e.target.closest('[data-edge]'), loopH = !!e.target.closest('[data-loop]'), b = this.laneX(lane, e);
    let target = f;
    if (e.altKey && !edge && !loopH) { const copy = {...JSON.parse(JSON.stringify(f.r)), id: uid('r')}; this.snapshot(); f.t.regions.push(copy); target = {t: f.t, r: copy}; this.render(); this.select(f.t.id, copy.id); }
    else this.snapshot();
    const d = {f: target, edge, loopH, b, start: target.r.start, len: target.r.len, unit: this.loopUnit(target.r), wasLoop: !!target.r.loop, moved: false};
    const move = ev => {
      const l2 = $(`[data-lane="${d.f.t.id}"]`) || lane, nb = this.laneX(l2, ev), db = nb - d.b, r = d.f.r;
      if (Math.abs(db) * this.p.zoom > 2) d.moved = true;
      if (d.loopH) {
        const nl = Math.max(.25, this.snapB(d.len + db) || .25);
        if (nl > d.unit + .01) { r.loop = true; r.ll = d.unit; r.len = nl; } else { r.len = nl; r.ll = Math.min(d.unit, nl); r.loop = d.wasLoop; }
      } else if (d.edge) { r.len = Math.max(this.p.snap || .25, this.snapB(d.len + db) || .25); if (isAudio(d.f.t) && !r.loop) { const clip = SL.Clips.get(r.clip); if (clip) r.len = Math.max(.25, Math.min(r.len, (clip.duration - r.offset) * this.bps)); } }
      else {
        d.f.r.start = Math.max(0, this.snapB(d.start + db));
        const over = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.arr-lane[data-lane]');
        if (over && over.dataset.lane !== d.f.t.id) { const nt = this.track(over.dataset.lane); if (nt && isAudio(nt) === isAudio(d.f.t)) { d.f.t.regions = d.f.t.regions.filter(r => r !== d.f.r); nt.regions.push(d.f.r); d.f = {t: nt, r: d.f.r}; this.p.sel = nt.id; this.render(); } }
      }
      const el = $(`[data-region="${d.f.r.id}"]`); if (el) { el.style.left = `${d.f.r.start * this.p.zoom}px`; el.style.width = `${d.f.r.len * this.p.zoom}px`; }
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); if (!d.moved && !e.altKey) this.undo.pop(); else { this.renderRegion(d.f.r.id); this.layout(); this.save(); this.renderEditor(); } };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  }
  laneDouble(e) {
    const regEl = e.target.closest('.arr-region');
    if (regEl) { const f = this.findRegion(regEl.dataset.region); if (f) { this.select(f.t.id, f.r.id); if (isAudio(f.t)) { this.setEditor('smart'); return; } this.setEditor('roll'); this.roll.focusNotes(); this.roll.draw(); } return; }
    const lane = e.target.closest('.arr-lane[data-lane]'); if (!lane) return;
    const t = this.track(lane.dataset.lane); if (!t || isAudio(t)) return;
    this.snapshot();
    const r = {id: uid('r'), start: Math.max(0, Math.floor(this.laneX(lane, e) / 4) * 4), len: 4, name: '', notes: []};
    t.regions.push(r); this.render(); this.select(t.id, r.id); this.setEditor('roll'); this.roll.focusNotes(); this.roll.draw(); this.save();
  }
  rulerPointer(e) {
    const lane = $('#arrRuler'), rect = lane.getBoundingClientRect(), b0 = (e.clientX - rect.left) / this.p.zoom, top = e.clientY - rect.top < rect.height * .45;
    if (!top) { this.locate(Math.max(0, this.snapB(b0))); return; }
    e.preventDefault();
    const c = this.p.cycle, onBand = b0 >= c.start && b0 <= c.end && c.on, nearS = Math.abs(b0 - c.start) * this.p.zoom < 6, nearE = Math.abs(b0 - c.end) * this.p.zoom < 6;
    const d = {mode: nearS ? 's' : nearE ? 'e' : onBand ? 'm' : 'new', b0, s: c.start, e: c.end};
    const move = ev => {
      const b = Math.max(0, (ev.clientX - rect.left) / this.p.zoom), sb = v => Math.max(0, Math.round(v / Math.max(1, this.p.snap || 1)) * Math.max(1, this.p.snap || 1));
      if (d.mode === 's') c.start = Math.min(sb(b), c.end - 1); else if (d.mode === 'e') c.end = Math.max(sb(b), c.start + 1);
      else if (d.mode === 'm') { const len = d.e - d.s, s = sb(d.s + b - d.b0); c.start = s; c.end = s + len; }
      else { const a = sb(Math.min(b, d.b0)), z = sb(Math.max(b, d.b0)); if (z - a >= 1) { c.start = a; c.end = z; } }
      c.on = true; this.layoutCycle();
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); this.save(); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  }

  /* ---------- 编辑区：音色编辑 / 钢琴卷帘 ---------- */
  setEditor(tab) {
    if (tab === 'roll' && isAudio(this.track())) tab = 'smart';
    if (tab === 'roll' && this.editorTab !== 'roll' && this.applySplit && (this.p.edCollapsed || (this.p.edH || 200) < 260)) { this.p.edCollapsed = false; this.p.edH = clamp(($('#moduleArrange').clientHeight || 600) * .5, 200, 340); this.applySplit(); }
    this.editorTab = tab; $$('[data-ed]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.ed === tab)));
    $('#edSmart').hidden = tab !== 'smart'; $('#edRoll').hidden = tab !== 'roll'; $('#rollTools').hidden = tab !== 'roll';
    if (tab === 'roll') requestAnimationFrame(() => this.roll.draw());
  }
  /* 片段循环：开启时以当前长度为循环单元，并铺满到循环区终点（或 4 倍长度）；关闭时回到单元长度 */
  setLoop(on) {
    const r = this.region(); if (!r) return; this.snapshot();
    if (on && !r.loop) { const u = r.len, target = this.p.cycle.on && this.p.cycle.end - r.start > u * 1.5 ? this.p.cycle.end - r.start : u * 4; r.loop = true; r.ll = u; r.len = Math.ceil(target / u - 1e-6) * u; }
    else if (!on && r.loop) { r.len = this.loopUnit(r); r.loop = false; }
    this.renderRegion(r.id); this.layout(); this.save(); this.syncLoopUI(); this.roll.draw();
    this.toast(r.loop ? `片段已设为循环 · 单元 ${r.ll} 拍 × ${Math.ceil(r.len / r.ll - 1e-6)}` : '片段循环已关闭');
  }
  syncLoopUI() {
    const r = this.p.sel?.startsWith('eng:') ? null : this.region(), box = $('#edLoopBox'); if (!box) return;
    box.hidden = !r; if (!r) return;
    $('#edLoop').checked = !!r.loop; const ll = $('#edLoopLen'); ll.disabled = !r.loop; ll.max = r.len; if (document.activeElement !== ll) ll.value = r.loop ? +this.loopUnit(r).toFixed(3) : +r.len.toFixed(3);
  }
  renderEditor() {
    this.syncLoopUI();
    const host = $('#edSmart'), sel = this.p.sel;
    this.setEditor(this.editorTab);
    if (sel?.startsWith('eng:')) { const l = this.layers().find(x => `eng:${x.id}` === sel); if (l) return this.renderEngineEditor(host, l); this.p.sel = null; }
    const t = this.track();
    if (isAudio(t)) return this.renderAudioEditor(host, t);
    $('#edTitle').textContent = t ? `${t.name}${this.region() ? ` · 片段 ${Math.floor(this.region().start / 4) + 1}–${Math.floor((this.region().start + this.region().len - .01) / 4) + 1} 小节` : ''}` : '';
    if (!t) { host.innerHTML = `<div class="ed-empty"><b>选择一条轨道</b><p>点击左侧轨道头，在这里编辑它的音色（旋钮）、试听并查看「音色指纹」。视觉推导层显示它由哪些视觉量驱动。</p></div>`; this.roll.draw(); return; }
    const inst = INS.BY_ID[t.inst], cat = INS.CATEGORIES.find(c => c.id === inst.cat), engName = {pluck: 'Karplus–Strong 拨弦', modal: '模态合成', fm: '两算子 FM', bowed: '弓弦激励 + 共振峰', wind: '谐波 + 气息 + 簧 / 膜', synth: '减法合成 · 模拟', perc: '打击乐合成', life: '视觉推导音色', sampler: '参考采样 · 分离出的真实音符', resynth: t.profile ? `加法重合成 · ${t.profile.label || '参考音频识别'}` : '加法重合成'}[inst.engine];
    host.innerHTML = `<div class="sc" style="--c:${t.color}">
      <div class="sc-id"><div class="sc-inst"><i></i><div><b>${inst.name}</b><small>${cat?.name || ''} · ${engName}</small></div><button type="button" class="mini-btn" id="scLib">更换音色</button></div>
        <p class="sc-note">${escapeHtml(inst.note)}</p>
        <div class="sc-track" id="scTrack"></div></div>
      <div class="sc-params"><div class="sc-cap"><span>音色参数</span><small>外圈彩弧 = 视觉联动后的实际值</small></div><div class="sc-knobs" id="scKnobs"></div></div>
      <div class="sc-vis"><canvas id="scPrint" aria-label="音色指纹：声谱图与波形"></canvas><div class="sc-kb" id="scKeys" aria-label="试听键盘"></div></div></div>`;
    $('#scLib').addEventListener('click', () => { $('#arrLibrary').hidden = false; $('#arrLibToggle').setAttribute('aria-pressed', 'true'); $('#libSearch').focus(); });
    const tk = $('#scTrack');
    const tKnob = (key, label, min, max, def, fmt, after) => tk.append(SL.UI.knob({label, min, max, value: t[key], def, step: .01, format: fmt, color: t.color, onInput: v => { t[key] = v; after?.(); }, onChange: () => this.save()}));
    tKnob('vol', '音量', 0, 1.5, .8, v => `${Math.round(v * 100)}%`, () => this.applyMix());
    tKnob('pan', '声像', -1, 1, 0, v => Math.abs(v) < .02 ? 'C' : `${v < 0 ? 'L' : 'R'}${Math.round(Math.abs(v) * 100)}`, () => this.applyMix());
    tKnob('send', '空间发送', 0, 1, .2, v => `${Math.round(v * 100)}%`, () => this.applyMix());
    tKnob('link', '视觉联动', 0, 1, .4, v => `${Math.round(v * 100)}%`, () => { this.lastMod = 0; });
    tKnob('react', '视觉回馈', 0, 1, .5, v => `${Math.round(v * 100)}%`);
    const kh = $('#scKnobs');
    this.paramKnobs = {};
    for (const [k, v] of Object.entries(t.params)) {
      const s = INS.SPEC[k]; if (!s) continue;
      const el = SL.UI.knob({label: s.name, title: `${s.name} · ${s.en}${s.vis ? ` ← 视觉：${DNA_NAMES[s.vis[0]] || s.vis[0]}${s.vis[1] < 0 ? '（反向）' : ''}` : ''}`, min: s.min, max: s.max, value: v, def: inst.p[k], step: s.steps ? 1 : (s.max - s.min) / 200, steps: s.steps, color: t.color, size: 'lg',
        format: x => s.unit === '%' ? `${Math.round(x * 100)}` : s.unit === 'st' ? `${x > 0 ? '+' : ''}${x.toFixed(1)}` : s.unit === 'ct' ? `${x.toFixed(0)}¢` : s.unit === 'pos' ? `1/${Math.round(1 / x)}` : s.unit === 'strike' ? (x < .5 ? '正鼓' : '侧鼓') : x.toFixed(2),
        onInput: x => { t.params[k] = x; this.fpKey = ''; }, onChange: () => { this.save(); this.audition(t, this.previewNote(t), .8); }});
      if (s.vis) el.classList.add('has-vis');
      kh.append(el); this.paramKnobs[k] = el;
    }
    this.buildKeys($('#scKeys'), t); this.fpKey = ''; this.updateFingerprint(t); this.roll.draw();
  }
  renderEngineEditor(host, l) {
    $('#edTitle').textContent = `视觉推导层 · ${l.name}`;
    const e = this.engineOf(l.id);
    host.innerHTML = `<div class="sc sc-engine"><div class="sc-id"><div class="sc-inst"><i></i><div><b>${l.name}</b><small>${l.en} · 由画面实时生成</small></div>${l.edit ? `<button type="button" class="mini-btn" data-goto="${l.edit}">在${{synth: '合成器', drums: '鼓机', space: '360° 空间'}[l.edit]}中编辑</button>` : ''}</div><p class="sc-note">${l.desc}</p><div class="sc-track" id="scTrack"></div></div>
      <div class="sc-params"><div class="sc-cap"><span>驱动这条轨的视觉量</span><small>实时 · 与舞台同一时刻</small></div><div class="sc-drivers" id="scDrivers">${l.dna.map(k => `<div class="drv"><span>${DNA_NAMES[k] || k}</span><i><b data-drv="${k}"></b></i><em data-drv-v="${k}">—</em></div>`).join('')}
        <div class="drv-terms" id="scTerms"></div></div></div>
      <div class="sc-vis"><canvas id="scLane" aria-label="该层最近电平"></canvas><p class="note">捏、拖、转动或推远舞台上的主体，观察这里的驱动值与上方轨道电平如何同时变化。</p></div></div>`;
    $('#scTrack').append(SL.UI.knob({label: '音量', min: 0, max: 1.5, value: e.vol, def: 1, step: .01, format: v => `${Math.round(v * 100)}%`, onInput: v => { e.vol = v; this.applyMix(); }, onChange: () => this.save()}));
    host.querySelector('[data-goto]')?.addEventListener('click', b => APP.production.setModule(b.currentTarget.dataset.goto));
    this.engineSel = l;
  }
  renderAudioEditor(host, t) {
    const r = t.regions.find(x => x.id === this.selRegion) || t.regions[0], clip = SL.Clips.get(r?.clip);
    $('#edTitle').textContent = `外部音频 · ${t.name}`;
    host.innerHTML = `<div class="sc sc-audio" style="--c:${t.color}">
      <div class="sc-id"><div class="sc-inst"><i></i><div><b>${escapeHtml(t.name)}</b><small>${clip ? `${escapeHtml(clip.name)} · ${clip.duration.toFixed(2)} s · ${clip.sampleRate} Hz · ${clip.channels === 1 ? '单声道' : '立体声'}` : '音频载入中…'}</small></div></div>
        <p class="sc-note">外部音频轨按真实时间播放（不随速度伸缩）：改变 BPM 时片段长度自动换算。拖动片段移动，拖右缘裁短；与乐器轨一起混音、独奏与分轨导出。</p>
        <div class="sc-track" id="scTrack"></div></div>
      <div class="sc-params"><div class="sc-cap"><span>片段</span><small>${r ? `起点第 ${(r.start / 4 + 1).toFixed(2)} 小节 · 偏移 ${r.offset.toFixed(2)} s` : ''}</small></div><div class="sc-knobs" id="scKnobs"></div>
        <div class="button-row"><button type="button" class="wide-button" id="scAudioReplace">替换音频…</button><button type="button" class="wide-button" id="scAudioRef" title="在「实验检查器 → 输入」中识别这段音频：速度、调式、和弦、旋律、低音、打击与音色，并分轨模拟">识别为参考音频 →</button></div></div>
      <div class="sc-vis"><canvas id="scWave" aria-label="整段音频波形与当前片段范围"></canvas><p class="note">深色区域 = 片段实际播放的部分。</p></div></div>`;
    const tk = $('#scTrack'), knob = (o, key, label, min, max, def, fmt) => o && tk.append(SL.UI.knob({label, min, max, value: o[key], def, step: .01, format: fmt, color: t.color, onInput: v => { o[key] = v; this.applyMix(); }, onChange: () => this.save()}));
    knob(t, 'vol', '音量', 0, 1.5, .9, v => `${Math.round(v * 100)}%`);
    knob(t, 'pan', '声像', -1, 1, 0, v => Math.abs(v) < .02 ? 'C' : `${v < 0 ? 'L' : 'R'}${Math.round(Math.abs(v) * 100)}`);
    knob(t, 'send', '空间发送', 0, 1, .1, v => `${Math.round(v * 100)}%`);
    if (r) $('#scKnobs').append(SL.UI.knob({label: '片段增益', size: 'lg', min: 0, max: 2, value: r.gain ?? 1, def: 1, step: .01, color: t.color, format: v => `${(20 * Math.log10(Math.max(v, .001))).toFixed(1)}dB`, onInput: v => { r.gain = v; }, onChange: () => { this.renderRegion(r.id); this.save(); }}),
      SL.UI.knob({label: '起始偏移', size: 'lg', min: 0, max: Math.max(.1, (clip?.duration || 1) - .1), value: r.offset, def: 0, step: .01, color: t.color, format: v => `${v.toFixed(2)}s`, onInput: v => { r.offset = v; if (clip) r.len = Math.min(r.len, Math.max(.25, (clip.duration - v) * this.bps)); }, onChange: () => { this.renderRegion(r.id); this.layout(); this.save(); this.renderAudioEditor(host, t); }}));
    $('#scAudioReplace').addEventListener('click', () => { const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'audio/*'; inp.onchange = async () => { const f = inp.files[0]; if (!f) return; try { const c2 = await SL.Clips.add(f); this.snapshot(); for (const x of t.regions) { x.clip = c2.id; x.offset = 0; x.len = Math.max(.25, c2.duration * this.bps); } t.name = c2.name.replace(/\.[^.]+$/, '').slice(0, 40); this.render(); this.renderEditor(); this.save(); } catch { this.toast('音频无法解码'); } }; inp.click(); });
    $('#scAudioRef').addEventListener('click', () => { if (clip && APP.reference) APP.reference.analyzeClip(clip, {fromTrack: t.id}); else this.toast('音频尚未载入'); });
    const cv = $('#scWave'), f = SL.UI.fit(cv);
    if (f && clip) {
      const {ctx, w, h} = f, pts = SL.Clips.window(clip, 0, clip.duration, Math.max(60, Math.floor(w)));
      const a = r ? r.offset / clip.duration : 0, b = r ? Math.min(1, (r.offset + r.len / this.bps) / clip.duration) : 1;
      for (let i = 0; i < pts.length; i++) { const x = i / pts.length * w, u = i / pts.length, v = pts[i] * h * .46; ctx.fillStyle = u >= a && u <= b ? t.color : 'rgba(35,32,50,.18)'; ctx.fillRect(x, h / 2 - v, Math.max(1, w / pts.length), v * 2); }
      ctx.strokeStyle = 'rgba(35,32,50,.5)'; ctx.setLineDash([3, 3]); for (const u of [a, b]) { ctx.beginPath(); ctx.moveTo(u * w, 0); ctx.lineTo(u * w, h); ctx.stroke(); } ctx.setLineDash([]);
    }
    this.roll.draw();
  }
  buildKeys(host, t) {
    const inst = INS.BY_ID[t.inst], perc = INS.isDrum(t.inst);
    if (perc) { host.innerHTML = Object.entries(INS.PIECES[inst.kit]).map(([m, [n]]) => `<button type="button" class="pad" data-m="${m}">${n}</button>`).join(''); host.classList.add('pads'); }
    else {
      host.classList.remove('pads');
      const base = clamp(Math.round((this.previewNote(t) - 12) / 12) * 12, inst.range[0] - 11, inst.range[1] - 23), white = [0, 2, 4, 5, 7, 9, 11];
      let html = '<div class="kb-white">'; for (let o = 0; o < 2; o++) for (const s of white) html += `<button type="button" data-m="${base + o * 12 + s}" aria-label="${SL.noteName(base + o * 12 + s)}">${s === 0 ? SL.noteName(base + o * 12) : ''}</button>`;
      html += '</div><div class="kb-black">'; for (let o = 0; o < 2; o++) for (const [s, pos] of [[1, 1], [3, 2], [6, 4], [8, 5], [10, 6]]) html += `<button type="button" data-m="${base + o * 12 + s}" style="left:calc(${(o * 7 + pos) / 14 * 100}% - 3.4%)" aria-label="${SL.noteName(base + o * 12 + s)}"></button>`;
      host.innerHTML = html + '</div>';
    }
    let down = null;
    host.onpointerdown = e => { const b = e.target.closest('[data-m]'); if (!b) return; e.preventDefault(); host.setPointerCapture(e.pointerId); down = Number(b.dataset.m); b.dataset.on = 'true'; this.noteOn(t, down, .85, 'kb'); };
    host.onpointermove = e => { if (down == null) return; const b = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-m]'); if (b && host.contains(b) && Number(b.dataset.m) !== down) { this.noteOff('kb'); $$('[data-on]', host).forEach(x => delete x.dataset.on); down = Number(b.dataset.m); b.dataset.on = 'true'; this.noteOn(t, down, .8, 'kb'); } };
    host.onpointerup = host.onpointercancel = () => { down = null; $$('[data-on]', host).forEach(x => delete x.dataset.on); this.noteOff('kb'); };
  }
  updateFingerprint(t) {
    if (isAudio(t)) return;
    const key = `${t.inst}|${JSON.stringify(t.params)}|${t.profile ? t.profile.label || 'p' : ''}`; if (key === this.fpKey || !$('#scPrint')?.clientWidth) return; this.fpKey = key;
    clearTimeout(this._fp);
    this._fp = setTimeout(async () => {
      const fp = await INS.fingerprint(t.inst, t.params, this.previewNote(t), 1.6, {profile: t.profile}).catch(() => null);
      if (this.track()?.id === t.id) SL.UI.drawFingerprint($('#scPrint'), fp, t.color);
    }, 160);
  }

  /* ---------- 声音 ---------- */
  async ready() { if (!this.audio.audible) await APP.enableSound?.(); if (!this.audio.ctx) return false; this.ensureStrips(); this.applyMix(); return true; }
  extra(t) { return {dna: this.engine.renderers().dna.final, link: t.link, key: this.scale().root, prev: t._prev, prevEnd: t._prevEnd, profile: t.profile, life: (n, p) => this.lifeNote(t, n, p)}; }
  lifeNote(t, n, p) {
    const sound = this.engine.renderers().sound;
    this.audio.playEvent({at: n.when - this.audio.origin - this.config.soaMs / 1000, kind: 'touch', midi: n.m, gain: n.vel * (p.level ?? .85) * 1.1, pan: sound.pan, strip: t.id}, sound);
  }
  play(t, n) {
    const s = this.audio.strips[t.id]; if (!s || isAudio(t)) return;
    const end = INS.play(this.audio.ctx, s.input, t.inst, t.params, n, this.extra(t));
    t._prev = n.m; t._prevEnd = n.when + n.dur;
    if (t.react > .02) this.visQueue.push({at: n.when, t, m: n.m, v: n.vel});
    return end;
  }
  async audition(t, m, v = .8) {
    if (!t || isAudio(t) || !(await this.ready())) return;
    const inst = INS.BY_ID[t.inst], dur = ['bowed', 'wind', 'synth'].includes(inst.engine) ? .6 : .9;
    this.play(t, {m, when: this.audio.ctx.currentTime + .01, dur, vel: v});
  }
  /* 实时弹奏：持续类音色在松键时释放，拨弦 / 敲击类自然衰减 */
  async noteOn(t, m, v, key) {
    if (!t || isAudio(t) || !(await this.ready())) return;
    this.noteOff(key);
    const inst = INS.BY_ID[t.inst], s = this.audio.strips[t.id], c = this.audio.ctx, g = c.createGain(), held = ['bowed', 'wind', 'synth'].includes(inst.engine);
    g.connect(s.input); const n = {m, when: c.currentTime + .005, dur: held ? 12 : 1.2, vel: v};
    if (inst.engine === 'life') this.lifeNote(t, n, t.params); else INS.play(c, g, t.inst, t.params, n, this.extra(t));
    if (t.react > .02) this.visQueue.push({at: n.when, t, m, v});
    this.live.set(key, {g, held, t, m, start: this.positionNow(), when: n.when});
  }
  noteOff(key) {
    const h = this.live.get(key); if (!h) return; this.live.delete(key);
    const c = this.audio.ctx; if (h.held) { h.g.gain.setTargetAtTime(0, c.currentTime, .09); setTimeout(() => { try { h.g.disconnect(); } catch {} }, 900); }
    else setTimeout(() => { try { h.g.disconnect(); } catch {} }, 6000);
    if (this.rec && this.playing && this.rec.track === h.t.id) {
      const end = this.positionNow(), start = h.start;
      if (end > start - .01) this.rec.notes.push({abs: start, d: Math.max(.06, end - start), m: h.m, v: this.vel});
    }
  }
  allOff() { for (const k of [...this.live.keys()]) this.noteOff(k); }

  /* ---------- 走带与调度 ---------- */
  get bps() { return this.p.bpm / 60; }
  cycleActive() { const c = this.p.cycle; return c.on && c.end - c.start >= .25 && this.b0 < c.end; }
  posOfE(E) { const c = this.p.cycle; let p = this.b0 + E; if (this.cycleActive() && p >= c.end) p = c.start + ((p - c.end) % (c.end - c.start)); return p; }
  positionNow() { if (!this.playing || !this.audio.ctx) return this.pos; return this.posOfE(Math.max(0, (this.audio.ctx.currentTime - this.t0) * this.bps)); }
  setBpm(v) {
    if (!Number.isFinite(v)) return; const pos = this.positionNow(), nb = clamp(Math.round(v), 30, 220), k = nb / this.p.bpm;
    /* 外部音频不伸缩：速度改变时按真实时长换算片段长度 */
    if (k !== 1) for (const t of this.p.tracks) if (isAudio(t)) for (const r of t.regions) { r.len = Math.max(.25, r.len * k); r.ll = Math.max(.25, (r.ll || r.len) * k); }
    this.p.bpm = nb; if (this.playing) { this.stopAudio(.01); this.b0 = pos; this.t0 = this.audio.ctx.currentTime; this.schedE = 0; this._lastEnd = null; }
    if (k !== 1 && this.p.tracks.some(isAudio)) { for (const t of this.p.tracks) if (isAudio(t)) for (const r of t.regions) this.renderRegion(r.id); }
    this.syncTransport(); this.save();
  }
  async toggle() { if (this.playing) this.stop(); else await this.start(); }
  async start(from = this.pos) {
    if (!(await this.ready())) return;
    this.allOff(); this.stopAudio(.01); this.b0 = from; this.t0 = this.audio.ctx.currentTime + .06; this.schedE = 0; this._lastEnd = null; this.playing = true;
    for (const t of this.p.tracks) { t._prev = null; t._prevEnd = null; }
    for (const id of Object.keys(this.history)) delete this.history[id];
    clearInterval(this.timer); this.timer = setInterval(() => this.schedule(), 25); this.schedule();
    if (this.recording) this.beginTake();
    this.syncTransport();
  }
  stop() {
    if (!this.playing) return;
    this.pos = this.positionNow(); this.playing = false; clearInterval(this.timer);
    if (this.rec) this.endTake();
    this.allOff(); this.stopAudio(); this.syncTransport();
  }
  locate(b) { const was = this.playing; if (was) this.stop(); this.pos = Math.max(0, b); this.placePlayhead(); if (was) this.start(this.pos); }
  schedule() {
    const c = this.audio.ctx; if (!c || !this.playing) return;
    const bps = this.bps, now = c.currentTime, E1 = (now + .14 - this.t0) * bps; let E = this.schedE, guard = 0;
    while (E < E1 - 1e-9 && guard++ < 32) {
      const p = this.posOfE(E); let span = E1 - E;
      if (this.cycleActive()) span = Math.min(span, this.p.cycle.end - p);
      const jump = this._lastEnd == null || Math.abs(p - this._lastEnd) > 1e-6;
      this.scheduleRange(p, p + span, this.t0 + E / bps, jump); E += span; this._lastEnd = p + span;
    }
    this.schedE = Math.max(this.schedE, E1);
    if (!this.cycleActive() && this.positionNow() > this.songEnd() + .5 && !this.stemRun) this.stop();
    if (this.p.followLife) { let b = this.config.bpm || 60; while (b < 56) b *= 2; while (b > 140) b /= 2; if (Math.abs(b - this.p.bpm) > .6) this.setBpm(b); }
  }
  scheduleRange(p0, p1, tAt, jump = false) {
    const bps = this.bps, cEnd = this.cycleActive() ? this.p.cycle.end : Infinity;
    for (const t of this.p.tracks) {
      if (isAudio(t)) {
        for (const r of t.regions) {
          const u = this.loopUnit(r), iters = r.loop ? Math.ceil(r.len / u - 1e-6) : 1;
          for (let j = 0; j < iters; j++) {
            const a = r.start + j * u, un = Math.min(u, r.len - j * u), until = Math.min(un, cEnd - a);
            if (a >= p0 && a < p1) this.playAudioRegion(t, r, 0, tAt + (a - p0) / bps, until);
            else if (jump && a < p0 && a + un > p0) this.playAudioRegion(t, r, p0 - a, tAt, until);
          }
        }
        continue;
      }
      for (const r of t.regions) {
        if (r.start >= p1 || r.start + r.len <= p0) continue;
        const u = this.loopUnit(r), iters = r.loop ? Math.ceil(r.len / u - 1e-6) : 1;
        for (let j = 0; j < iters; j++) {
          const off = j * u, a = r.start + off, un = Math.min(u, r.len - off); if (a >= p1 || a + un <= p0) continue;
          for (const n of r.notes) {
            if (n.t >= un - 1e-6) continue; const s = a + n.t; if (s < p0 || s >= p1) continue;
            const end = Math.min(s + n.d, a + un, cEnd);
            this.play(t, {m: n.m, when: tAt + (s - p0) / bps, dur: Math.max(.03, (end - s) / bps), vel: n.v, k: n.k});
          }
        }
      }
    }
    if (this.p.metronome) for (let b = Math.ceil(p0 - 1e-9); b < p1; b++) this.click(tAt + (b - p0) / bps, b % 4 === 0);
  }
  click(when, accent) {
    const c = this.audio.ctx, o = c.createOscillator(), g = c.createGain(); o.frequency.value = accent ? 1760 : 1320;
    g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(accent ? .12 : .07, when + .001); g.gain.exponentialRampToValueAtTime(.0001, when + .05);
    o.connect(g); g.connect(this.audio.master); o.start(when); o.stop(when + .06);
  }
  syncTransport() {
    $('#arrPlay').setAttribute('aria-pressed', String(this.playing)); $('#arrRec').setAttribute('aria-pressed', String(this.recording));
    $('#arrMetro').setAttribute('aria-pressed', String(this.p.metronome)); $('#arrFollow').setAttribute('aria-pressed', String(this.p.followLife));
    $('#arrCycle').setAttribute('aria-pressed', String(this.p.cycle.on)); if (document.activeElement !== $('#arrBpm')) $('#arrBpm').value = this.p.bpm;
    $('#arrSnap').value = String(this.p.snap); $('#arrTyping').setAttribute('aria-pressed', String(this.typing));
    document.body.dataset.arrPlaying = String(this.playing);
  }
  placePlayhead(pos = this.positionNow()) {
    $('#arrPlayhead').style.transform = `translateX(${HEAD_W + pos * this.p.zoom}px)`;
    const bar = Math.floor(pos / 4) + 1, beat = Math.floor(pos % 4) + 1, six = Math.floor((pos % 1) * 4) + 1, sec = pos / this.bps;
    $('#arrPos').textContent = `${bar} . ${beat} . ${six}`; $('#arrTime').textContent = `${String(Math.floor(sec / 60)).padStart(2, '0')}:${(sec % 60).toFixed(1).padStart(4, '0')}`;
  }
  /* ---------- 录音（MIDI） ---------- */
  toggleRecord(force) {
    const on = typeof force === 'boolean' ? force : !this.recording;
    const t = this.track();
    if (on && !t) { this.toast('先选择或新建一条乐器轨，再录音。'); return; }
    this.recording = on;
    if (on) { if (!this.typing) this.setTyping(true); this.toast(`录音轨：「${t.name}」· 按播放开始，用键盘 A–K 或屏幕键盘弹奏`); if (this.playing) this.beginTake(); }
    else if (this.rec) this.endTake();
    this.syncTransport(); $$('[data-act="arm"]').forEach(b => b.setAttribute('aria-pressed', String(on && b.closest('[data-track]')?.dataset.track === this.p.sel)));
  }
  beginTake() { const t = this.track(); if (!t) return; this.rec = {track: t.id, start: this.positionNow(), notes: []}; }
  endTake() {
    const rec = this.rec; this.rec = null; if (!rec || !rec.notes.length) return;
    const t = this.track(rec.track); if (!t) return;
    const lo = Math.floor(Math.min(...rec.notes.map(n => n.abs)) / 4) * 4, hi = Math.ceil(Math.max(...rec.notes.map(n => n.abs + n.d)) / 4) * 4;
    const q = v => this.p.quantize ? Math.round(v * 4) / 4 : v;
    this.snapshot();
    const r = {id: uid('r'), start: lo, len: Math.max(4, hi - lo), name: '录音', notes: rec.notes.map(n => ({t: Math.max(0, q(n.abs - lo)), d: Math.max(.125, q(n.d)), m: n.m, v: n.v}))};
    t.regions.push(r); this.selRegion = r.id; this.render(); this.renderEditor(); this.save();
    this.toast(`已录入 ${r.notes.length} 个音符（已量化到 1/16）· 可在钢琴卷帘中修改`);
  }
  /* ---------- 键盘 ---------- */
  setTyping(on) { this.typing = on; if (!on) this.allOff(); this.syncTransport(); if (on) this.toast('键盘弹奏已开启：A–K 白键 · W E T Y U 黑键 · Z / X 八度 · C / V 力度'); }
  inDeck() { return !!document.activeElement?.closest?.('#studioDeck') || document.body.dataset.deck === 'open' && APP.production.module === 'arrange' && $('#studioDeck')?.matches(':hover'); }
  keys(e) {
    if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.target.isContentEditable) return;
    const k = e.key.toLowerCase(), deckOpen = document.body.dataset.deck === 'open' && APP.production.module === 'arrange';
    if (!deckOpen) return;
    const typingMap = {a: 0, w: 1, s: 2, e: 3, d: 4, f: 5, t: 6, g: 7, y: 8, h: 9, u: 10, j: 11, k: 12, o: 13, l: 14, p: 15, ';': 16};
    if (this.typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (k in typingMap) { e.preventDefault(); e.stopImmediatePropagation(); if (e.repeat) return; const t = this.track(); if (!t) { this.toast('先选择一条乐器轨'); return; } if (isAudio(t)) { this.toast('外部音频轨不能弹奏 · 请选择乐器轨'); return; } const inst = INS.BY_ID[t.inst]; const base = INS.isDrum(t.inst) ? 36 : this.scale().root + this.octave * 12; this.noteOn(t, base + typingMap[k], this.vel, `key:${k}`); return; }
      if (k === 'z' || k === 'x') { e.preventDefault(); e.stopImmediatePropagation(); this.octave = clamp(this.octave + (k === 'z' ? -1 : 1), -3, 3); this.toast(`八度 ${this.octave >= 0 ? '+' : ''}${this.octave}`); return; }
      if (k === 'c' || k === 'v') { e.preventDefault(); e.stopImmediatePropagation(); this.vel = clamp(this.vel + (k === 'c' ? -.1 : .1), .1, 1); this.toast(`力度 ${Math.round(this.vel * 127)}`); return; }
    }
    if (!this.typing && !this.inDeck()) return;
    if (e.code === 'Space') { e.preventDefault(); e.stopImmediatePropagation(); this.toggle(); return; }
    if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); e.stopImmediatePropagation(); e.shiftKey ? this.doRedo() : this.doUndo(); return; }
    if ((e.ctrlKey || e.metaKey) && k === 'd' && this.region()) { e.preventDefault(); e.stopImmediatePropagation(); const t = this.track(), r = this.region(), copy = {...JSON.parse(JSON.stringify(r)), id: uid('r'), start: r.start + r.len}; this.snapshot(); t.regions.push(copy); this.selRegion = copy.id; this.render(); this.save(); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && this.region() && document.activeElement !== $('#edRoll')) { e.preventDefault(); e.stopImmediatePropagation(); const t = this.track(); this.snapshot(); t.regions = t.regions.filter(r => r.id !== this.selRegion); this.selRegion = null; this.render(); this.renderEditor(); this.save(); return; }
    if (e.key === 'Home') { e.preventDefault(); this.locate(this.p.cycle.on ? this.p.cycle.start : 0); return; }
    if (!this.typing && k === 'r') { e.preventDefault(); e.stopImmediatePropagation(); this.toggleRecord(); return; }
    if (!this.typing && k === 'c') { e.preventDefault(); e.stopImmediatePropagation(); this.p.cycle.on = !this.p.cycle.on; this.layoutCycle(); this.save(); }
  }
  keyUp(e) { const k = e.key.toLowerCase(); if (this.live.has(`key:${k}`)) { e.stopImmediatePropagation(); this.noteOff(`key:${k}`); } }

  /* ---------- 视觉推导编曲 ---------- */
  derive(initial = false) {
    const r = this.engine.renderers(), s = r.sound, f = r.dna.final, cfg = this.config, rng = new SL.RNG(cfg.seed + 101), sc = this.scale();
    const deg = sc.degrees, L = deg.length, note = (i, base) => base + Math.floor(i / L) * 12 + deg[((i % L) + L) % L];
    const eastern = s.eastern, model = s.model;
    const LEAD = {bloop: 'q-bounce', glass: 'celesta', bell: 'bianzhong', muted: 'vibes', bubble: 'vibes', ceramic: 'qing', felt: 'guqin', stone: 'marimba', silk: 'guzheng', marimba: 'marimba', bottle: 'xun', purr: 'cello', pad: 'warm-pad', qin: 'guqin', xiao: 'xiao', bowl: 'qing'};
    let lead = LEAD[model] || 'q-bounce';
    if (eastern && !INS.BY_ID[lead].cat.startsWith('east')) lead = f.air > .6 ? 'dizi' : f.warmth > .55 ? 'guzheng' : 'guqin';
    const pad = eastern ? 'sheng' : f.ambience > .45 || cfg.scene === 'breath' ? 'frost-pad' : 'warm-pad', bass = eastern ? 'ruan' : f.body > .62 ? 'analog-bass' : 'sub-bass', perc = eastern ? 'cn-perc' : 'drum-kit';
    const bpm = eastern ? Math.round(clamp(50 + f.motion * 38, 48, 96)) : Math.round(clamp(66 + f.motion * 54 + f.bounce * 12, 60, 132));
    const beats = 32, step = f.motion > .62 ? .5 : f.motion > .32 ? null : 1, gate = lerp(.95, .5, f.bounce), restP = .1 + f.space * .25;
    const leadInst = INS.BY_ID[lead], [lo, hi] = leadInst.range;
    let leadBase = sc.root + (f.pitch > .55 ? 12 : 0); while (leadBase < lo) leadBase += 12; while (leadBase > hi - 12 && leadBase - 12 >= lo - 2) leadBase -= 12;
    /* 旋律：音阶随机游走；呼吸 = 两小节一句、句尾留白；生长 = 越来越密；记忆 = 后半段是前半段的变形召回 */
    const melody = []; let i = L, b = 0;
    while (b < beats) {
      const phrasePos = b % 8, dens = cfg.scene === 'growth' ? b / beats : .5;
      if (cfg.scene === 'breath' && phrasePos >= 6) { b = Math.ceil((b + .001) / 8) * 8; continue; }
      const st = step ?? (rng.next() < .5 ? .5 : 1), dur = st * (rng.next() < f.attack * .45 ? 2 : 1);
      if (rng.next() < restP * (1.2 - dens)) { b += st; continue; }
      const r2 = rng.next(), dir = phrasePos < 4 ? (rng.next() < .62 ? 1 : -1) : (rng.next() < .62 ? -1 : 1);
      const mv = r2 < .5 ? 1 : r2 < .74 ? 2 : r2 < .74 + f.bounce * .18 ? 0 : 3 + Math.floor(rng.next() * 2 * (.5 + f.bounce));
      i = clamp(i + dir * mv, 0, L * 2 + 2); if (i > L * 2 - 1 && dir > 0) i -= 2;
      melody.push({t: b, d: Math.min(dur * gate, beats - b), m: note(i, leadBase), v: clamp(.6 + (b % 4 === 0 ? .2 : 0) + rng.next() * .12, .3, 1)});
      b += dur;
    }
    if (cfg.scene === 'memory') {
      const first = melody.filter(n => n.t < 16), echo = first.filter((_, k) => k % 3 !== 2).map(n => { const idx = deg.findIndex(d => Math.abs(((n.m - leadBase) % 12 + 12) % 12 - d) < .5); return {...n, t: n.t + 16, m: n.m + (idx >= 0 ? (deg[(idx + 1) % L] - deg[idx] + 12) % 12 : 2), v: n.v * .85}; });
      melody.splice(0, melody.length, ...first, ...echo);
    }
    /* 和声：两小节一个和弦；调性 = I · IV · I · V，东方 = 持续的空五度音簇换色（不解决） */
    const chordBase = s.intervals.map(x => x - (s.intervals[0] >= 60 ? 12 : 0));
    const fit = ms => ms.map(m => { while (m < 50) m += 12; while (m > 76) m -= 12; return m; }).sort((a, b) => a - b);
    const shifts = eastern ? [0, 0, 0, 0] : [0, 5, 0, 7];
    const bgCh = APP.backdrop?.active && APP.backdrop.opts.chords ? APP.backdrop.progression() : null;
    const padNotes = [], bassNotes = [];
    shifts.forEach((sh, k) => {
      let tones = fit(chordBase.slice(0, 4).map(m => m + sh));
      if (eastern && k % 2) tones = fit([...tones.slice(0, 3), sc.root + deg[(k + 1) % L] + 12]);
      if (bgCh?.length) tones = fit(bgCh[k % bgCh.length].notes.slice(0, 4));
      tones = [...new Set(tones.map(m => +m.toFixed(2)))];
      for (const m of tones) padNotes.push({t: k * 8, d: 7.9, m, v: .55});
      const root = Math.min(...tones); let bm = root; while (bm > 50) bm -= 12; while (bm < 33) bm += 12;
      if (eastern) { bassNotes.push({t: k * 8, d: 3.8, m: bm, v: .75}); bassNotes.push({t: k * 8 + 6, d: 1.8, m: bm + 7.02, v: .6}); }
      else if (f.bounce > .5) for (const off of [0, 1.5, 2, 4, 5.5, 6]) bassNotes.push({t: k * 8 + off, d: .4, m: bm + (off === 5.5 ? 12 : 0), v: off % 4 === 0 ? .85 : .65});
      else { bassNotes.push({t: k * 8, d: 3.6, m: bm, v: .8}); bassNotes.push({t: k * 8 + 4, d: 3.6, m: bm + (rng.next() < .5 ? 7 : 0), v: .7}); }
    });
    /* 节奏：东方用「板眼」（一板三眼：板落在强拍，眼落在弱拍），西方用鼓组；密度来自「律动」 */
    const hits = [], hit = (t, m, v) => hits.push({t, d: .2, m, v});
    for (let bar = 0; bar < 8; bar++) {
      const t0 = bar * 4;
      if (eastern) {
        hit(t0, 39, .85); if (bar % 2 === 0) hit(t0, 36, .8);
        for (const e of [1, 2, 3]) if (rng.next() < .35 + f.motion * .6) hit(t0 + e, 41, .55 + rng.next() * .2);
        if (f.motion > .55) hit(t0 + 2.5, 36, .55);
        if (bar % 2 === 1) hit(t0 + 2, 51, .6);
        if (bar === 0 || bar === 4) hit(t0, 49, .7);
        if (bar === 7) hit(t0 + 3, 46, .6);
      } else {
        hit(t0, 36, .95); hit(t0 + 2, 36, .8); if (f.motion > .6) hit(t0 + 2.5, 36, .6);
        hit(t0 + 1, 38, .8); hit(t0 + 3, 38, .85);
        const hs = f.motion > .35 ? .5 : 1; for (let x = 0; x < 4; x += hs) hit(t0 + x, 42, x % 1 ? .45 : .65);
        if (bar % 2 === 1 && rng.next() < .6) hit(t0 + 3.5, 39, .6);
        if (bar === 0) hit(t0, 49, .7);
      }
    }
    const reg = (notes, name) => [{id: uid('r'), start: 0, len: beats, name, notes}];
    this.snapshot();
    this.p.tracks = this.p.tracks.filter(t => !t.derived);
    const mk = (inst, role, notes, mix) => { const t = this.addTrack(inst, {role, name: `${role} · ${INS.BY_ID[inst].name}`, derived: true, regions: reg(notes, role), silent: true, mix}); this.undo.pop(); return t; };
    mk(lead, '旋律', melody, {link: .6, react: .75, vol: .85});
    mk(pad, '和声', padNotes, {link: .5, react: .15, vol: .55, send: .35});
    mk(bass, '低音', bassNotes, {link: .35, react: .35, vol: .7, send: .1});
    mk(perc, '节奏', hits, {link: .3, react: .55, vol: .6, send: .15});
    this.p.bpm = bpm; this.p.bars = 8; this.p.cycle = {on: true, start: 0, end: beats};
    this.p.derivation = {at: new Date().toISOString(), material: cfg.material, model, modelName: s.modelName, scale: sc.label, root: sc.root, bpm, scene: cfg.scene, dna: Object.fromEntries(Object.entries(f).map(([k, v]) => [k, +v.toFixed(3)])), rules: {lead: `${cfg.voice !== 'auto' && SL.VOICE_PRESETS?.[cfg.voice] ? `音色配方「${SL.VOICE_PRESETS[cfg.voice].name}」` : `材质「${MATERIALS[cfg.material]?.name}」`} → 发声模型「${s.modelName}」→ ${INS.BY_ID[lead].name}`, tempo: `律动 ${f.motion.toFixed(2)} · Q弹 ${f.bounce.toFixed(2)} → ${bpm} BPM`, phrase: {breath: '呼吸：两小节一句、句尾留白', growth: '生长：音符逐渐加密', memory: '记忆：后四小节为前四小节的变形召回'}[cfg.scene], gate: `Q弹 → 断奏比例 ${gate.toFixed(2)}`, harmony: bgCh?.length ? `背景和弦：${bgCh.map(c => c.name).join(' → ')}（由背景色彩识别）` : eastern ? '东方：空五度持续 + 换色，不设解决' : '调性：I · IV · I · V（两小节一换）'}};
    this.p.sel = this.p.tracks.find(t => t.role === '旋律')?.id || this.p.sel; this.selRegion = this.track()?.regions[0]?.id || null;
    this.render(); this.renderLibrary(); this.renderEditor(); this.save();
    if (!initial) this.toast(`视觉推导编曲 · ${INS.BY_ID[lead].name} 旋律 / ${INS.BY_ID[pad].name} 和声 / ${INS.BY_ID[bass].name} 低音 / ${INS.BY_ID[perc].name} · ${bpm} BPM · ${sc.label}`);
  }

  /* ---------- 分轨导出 ---------- */
  async exportStems() {
    if (this.stemRun) return;
    if (!(await this.ready())) { this.toast('请先开启声音'); return; }
    const range = $('#stemRange [aria-pressed="true"]')?.dataset.range || 'cycle', ids = [];
    if ($('#stemEngine').checked) ids.push(...this.layers().map(l => l.id));
    if ($('#stemInst').checked) ids.push(...this.p.tracks.map(t => t.id));
    let from = 0, beats = null;
    if (range === 'cycle') { from = this.p.cycle.start; beats = this.p.cycle.end - this.p.cycle.start; }
    if (range === 'song') { from = 0; beats = this.songEnd(); }
    if (range === 'manual') from = this.positionNow();
    try {
      if (this.playing) this.stop();
      const cycleWas = this.p.cycle.on; if (range === 'song') this.p.cycle.on = false;
      this.stemRun = {range, from, beats, ids, cycleWas, started: performance.now()};
      await this.audio.startStems(ids);
      await this.start(from);
      if (range === 'cycle') this.p.cycle.on = false;
      $('#stemStatus').hidden = false; document.body.dataset.stems = 'on';
      if (beats != null) this.stemRun.timer = setTimeout(() => this.finishStems(), (beats / this.bps + 2.2) * 1000 + 60);
      this.toast(beats != null ? `分轨录制中 · ${Math.round(beats / this.bps)} 秒 + 2 秒余韵，可以继续与舞台交互` : '分轨录制中 · 按「停止并打包」结束');
    } catch (err) { this.stemRun = null; this.toast(err.message || '无法开始分轨录制'); }
  }
  async finishStems() {
    const run = this.stemRun; if (!run || run.finishing) return; run.finishing = true; clearTimeout(run.timer);
    this.stop(); this.p.cycle.on = run.cycleWas; this.layoutCycle();
    const cap = await this.audio.stopStems(); this.stemRun = null; $('#stemStatus').hidden = true; delete document.body.dataset.stems;
    if (!cap || !cap.frames) { this.toast('没有录到声音'); return; }
    this.toast('正在打包分轨…');
    const files = [], P = SL.Pack, skip = $('#stemSkip').checked, lines = [], sr = cap.sampleRate, names = {};
    for (const l of this.layers()) names[l.id] = [l.en.replace(/\s+/g, '-'), l.name];
    for (const t of this.p.tracks) names[t.id] = [isAudio(t) ? 'Audio' : INS.BY_ID[t.inst].en.replace(/\s+/g, '-'), t.name];
    let idx = 0;
    cap.list.forEach((id, i) => {
      const chunks = cap.chunks[i], peak = P.peakOf(chunks);
      if (id !== 'mix' && skip && peak < 1e-4) { lines.push(`  (静音，已跳过) ${names[id]?.[1] || id}`); return; }
      const [en, zh] = id === 'mix' ? ['Mix', '总混音'] : names[id] || [id, id];
      const file = `${String(id === 'mix' ? 0 : ++idx).padStart(2, '0')}_${P.safe(en)}_${P.safe(zh)}.wav`;
      files.push({name: `stems/${file}`, data: P.wav24(chunks, cap.frames, sr)});
      lines.push(`  ${file}  峰值 ${(20 * Math.log10(Math.max(peak, 1e-6))).toFixed(1)} dBFS`);
    });
    if ($('#stemMidi').checked && this.p.tracks.some(t => !isAudio(t))) {
      const mt = this.p.tracks.filter(t => !isAudio(t)).map(t => ({name: t.name, program: INS.GM[t.inst] || 0, drum: INS.isDrum(t.inst), notes: t.regions.flatMap(r => regionNotes(r).map(n => ({beat: r.start + n.t - run.from, len: n.d, m: n.m, v: n.v}))).filter(n => n.beat >= 0)}));
      files.push({name: 'arrangement.mid', data: P.midi({bpm: this.p.bpm, name: '声音实验室 · 视觉推导编曲', tracks: mt})});
    }
    const s = this.engine.renderers().sound;
    files.push({name: 'project.json', data: JSON.stringify({kind: 'living-sound-stems', exportedAt: new Date().toISOString(), sampleRate: sr, seconds: +(cap.frames / sr).toFixed(3), bpm: this.p.bpm, startBeat: run.from, project: this.p, config: this.config, soundDesign: {model: s.modelName, mode: s.modeName, rootMidi: s.rootMidi, dna: this.engine.renderers().dna.final}}, null, 2)});
    files.push({name: 'README.txt', data: `\ufeff声音实验室 · 分轨包\r\n\r\n速度 ${this.p.bpm} BPM · 4/4 · 采样率 ${sr} Hz · 24-bit · 时长 ${(cap.frames / sr).toFixed(2)} 秒 · 起点第 ${(run.from / 4 + 1).toFixed(2)} 小节\r\n所有分轨从同一时刻开始、长度一致，可直接拖入 Logic Pro / GarageBand 对齐到起点。\r\n\r\n· 分轨为推子后的干声（含静音 / 独奏状态）；混响、延迟与早期反射合并在「Space FX 空间返回」轨。\r\n· 00_Mix 为经过总线处理（温润搁架 EQ、驱动、限制器、主音量）的完整混音，因此各分轨相加与 Mix 不完全相同。\r\n· 视觉推导层由画面实时生成：录制期间你在舞台上的交互已录入对应分轨。\r\n· arrangement.mid 含乐器轨音符；东方五声的微分音（音分）以最近半音导出。\r\n\r\n文件：\r\n${lines.join('\r\n')}\r\n`});
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '');
    P.download(`声音实验室-分轨包-${this.p.bpm}bpm-${stamp}.zip`, P.zip(files));
    this.toast(`分轨包已导出 · ${files.filter(f => f.name.endsWith('.wav')).length} 条 WAV${files.some(f => f.name.endsWith('.mid')) ? ' + MIDI' : ''}`);
  }

  /* ---------- 帧更新 ---------- */
  tick(now) {
    requestAnimationFrame(t => this.tick(t));
    const open = document.body.dataset.deck === 'open' && APP.production.module === 'arrange' && !$('#studioDeck')?.hidden;
    const c = this.audio.ctx;
    /* 视觉回馈：音符在发声的同一时刻回到画面 */
    if (c && this.visQueue.length) {
      const due = this.visQueue.filter(q => q.at <= c.currentTime + .01); this.visQueue = this.visQueue.filter(q => q.at > c.currentTime + .01);
      for (const q of due.slice(-6)) {
        const k = q.t.react * q.v;
        this.organism.addEvent({kind: 'track', color: q.t.color, x: clamp(q.t.pan * .8 + Math.sin(q.m * 1.7) * .25, -1, 1), y: clamp((66 - q.m) / 36, -.9, .9), strength: k});
        if (k > .08) this.engine.kick(-k * 1.6);
        const head = $(`.arr-row[data-track="${q.t.id}"] .th-color`); if (head) { head.classList.remove('flash'); void head.offsetWidth; head.classList.add('flash'); }
      }
    }
    if (this.stemRun) { const s = (performance.now() - this.stemRun.started) / 1000; $('#stemStatus b').textContent = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`; }
    if (!open) return;
    const pos = this.positionNow();
    if (this.playing) { this.placePlayhead(pos); if (this.editorTab === 'roll') this.roll.draw(pos); }
    if (now - (this._m || 0) > 50) {
      this._m = now;
      const inter = clamp((this.engine.pointer.down ? .4 : 0) + this.engine.motion.speed * .45 + Math.abs(this.engine.state.compression) * 1.4 + this.engine.state.stretch * .6 + Math.abs(this.engine.state.jelly) * .4);
      const levels = {input: inter};
      if (c) { for (const l of this.layers()) levels[l.id] = this.audio.stripLevel(l.id); for (const t of this.p.tracks) levels[t.id] = this.audio.stripLevel(t.id); }
      for (const cv of $$('#arrRows .th-meter')) {
        const id = cv.dataset.meter.replace(/^eng:/, ''), lv = levels[id] || 0, s = this.audio.strips[id];
        SL.UI.meter(cv, id === 'input' ? inter * .55 : lv, id === 'input' ? inter : s?.peak || 0, cv.closest('.arr-row').classList.contains('arr-inst') ? cv.closest('.arr-row').style.getPropertyValue('--c') || '#b48fd8' : '#8fb7a9');
      }
      if (this.playing) {
        const slot = Math.floor(pos * 4), total = this.totalBeats() * 4;
        for (const [id, v] of Object.entries(levels)) { if (this.p.tracks.some(t => t.id === id)) continue; let h = this.history[id]; if (!h || h.length !== total) h = this.history[id] = new Float32Array(total); if (slot >= 0 && slot < total) h[slot] = Math.max(h[slot] * (this._slot === slot ? 1 : 0), id === 'input' ? v : clamp(Math.sqrt(v) * 2.2)); }
        this._slot = slot;
      }
      const dna = this.engine.renderers().dna.final;
      const key = this.scale().label.split(' · ')[0].replace(/ \+ 和弦音$/, ''); if ($('#arrKey').textContent !== key) $('#arrKey').textContent = key;
      for (const el of $$('#arrRows .lane-dna[data-dna]')) { const l = this.layers().find(x => x.id === el.dataset.dna); if (l) el.textContent = l.readout ? l.readout() : l.dna.map(k => `${DNA_NAMES[k] || k} ${dna[k].toFixed(2)}`).join(' · '); }
      if (this.engineSel && this.p.sel === `eng:${this.engineSel.id}`) this.updateEngineEditor(dna);
    }
    if (now - this.lastCurve > 140) {
      this.lastCurve = now;
      for (const svg of $$('#arrRows .lane-curve')) {
        const h = this.history[svg.dataset.curve], path = svg.firstElementChild; if (!h) { path.setAttribute('d', ''); continue; }
        let d = '', open = false;
        for (let i = 0; i < h.length; i++) { const v = h[i]; if (v > .004) { d += `${open ? 'L' : `M${i} 100L`}${i} ${(100 - v * 96).toFixed(1)}`; open = true; } else if (open) { d += `L${i} 100Z`; open = false; } }
        if (open) d += `L${h.length} 100Z`;
        path.setAttribute('d', d);
      }
    }
    if (now - this.lastMod > 160) {
      this.lastMod = now; const t = this.track();
      if (t && !isAudio(t) && this.paramKnobs && this.p.sel === t.id) {
        const m = INS.modulate(INS.BY_ID[t.inst], t.params, this.engine.renderers().dna.final, t.link);
        for (const [k, el] of Object.entries(this.paramKnobs)) el.knob.setMod(INS.SPEC[k]?.vis ? m[k] : null);
        this.updateFingerprint(t);
      }
    }
  }
  updateEngineEditor(dna) {
    const l = this.engineSel, render = this.engine.renderers();
    for (const k of l.dna) { const b = $(`[data-drv="${k}"]`), v = $(`[data-drv-v="${k}"]`); if (b) b.style.width = `${dna[k] * 100}%`; if (v) v.textContent = dna[k].toFixed(2); }
    const terms = $('#scTerms');
    if (terms) terms.innerHTML = l.dna.map(k => (render.dna.terms?.[k] || []).slice(0, 3).map(tm => `<span>${(SL.VD_META[tm.field]?.name || tm.field)} <b>${tm.push >= 0 ? '+' : ''}${tm.push.toFixed(2)}</b></span>`).join('')).join('');
    const h = this.history[l.id], cv = $('#scLane');
    if (cv) { const f = SL.UI.fit(cv); if (f) { const {ctx, w, h: H} = f, lv = this.audio.stripLevel?.(l.id) || 0; (this._eh ||= []).push(lv); if (this._eh.length > 240) this._eh.shift(); ctx.beginPath(); this._eh.forEach((v, i) => { const x = i / 239 * w, y = H - clamp(Math.sqrt(v) * 2.2) * (H - 6) - 3; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.strokeStyle = '#6f9e8f'; ctx.lineWidth = 1.5; ctx.stroke(); } }
  }
}

SL.Arranger = Arranger;
const boot = () => { try { APP.arranger = new Arranger(); } catch (e) { console.error('Arranger', e); } };
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
