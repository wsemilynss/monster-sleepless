/* ============================================================
   声音实验室 · 文件（打开 / 保存项目）
   一个 .soundlab 项目文件（JSON）完整复原当前效果：
   全部实验 / 声音设计参数（视觉对象、材质微调、色彩透明度、声音基因、节拍、合成器、鼓机、空间…）、
   视图 / 制作模块 / 版式与面板位置、分轨编曲（含外部音频轨的音频数据）、导入的视觉交互对象（源码或图像 / 视频数据）、
   背景（图像 / 视频数据与识别选项）、参考音频（音频数据 + 识别结果 + 对视觉推导层的调整）、记忆痕迹、体验评价与试次记录。
   文件只在本机生成与读取，不上传。
   ============================================================ */
(() => {
'use strict';
const SL = window.SL, APP = window.SoundLab;
if (!APP) return;
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const META = 'living-sound-project-meta';
const clone = v => JSON.parse(JSON.stringify(v));

class Project {
  constructor() {
    let m = null; try { m = JSON.parse(localStorage.getItem(META) || 'null'); } catch {}
    this.title = m?.title || '未命名项目'; this.savedAt = m?.savedAt || null; this.busy = false;
    $('#projectSave')?.addEventListener('click', () => { this.close(); this.save(); });
    $('#projectOpen')?.addEventListener('click', () => { this.close(); $('#projectFile').click(); });
    $('#projectFile')?.addEventListener('change', async e => { const f = e.target.files[0]; e.target.value = ''; if (f) this.open(f); });
    $('#projectTitle')?.addEventListener('input', e => this.setTitle(e.target.value, false));
    window.addEventListener('keydown', e => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 's') { e.preventDefault(); this.save(); }
      if (k === 'o') { e.preventDefault(); $('#projectFile').click(); }
    });
    window.addEventListener('dragover', e => { if ([...(e.dataTransfer?.items || [])].some(i => i.kind === 'file') && !e.target.closest?.('.arr-main')) e.preventDefault(); });
    window.addEventListener('drop', e => { const f = [...(e.dataTransfer?.files || [])].find(x => /\.soundlab$/i.test(x.name)); if (!f) return; e.preventDefault(); this.open(f); });
    this.syncTitle();
  }
  close() { $$('details.menu').forEach(d => d.open = false); }
  setTitle(v, sync = true) { this.title = String(v || '').trim().slice(0, 40) || '未命名项目'; this.persist(); if (sync) this.syncTitle(); else for (const el of $$('[data-project-title]')) if (document.activeElement !== el) el.value = this.title; }
  syncTitle() { for (const el of $$('[data-project-title]')) el.value = this.title; const t = $('#projectStatus'); if (t) t.textContent = this.savedAt ? `上次保存 ${new Date(this.savedAt).toLocaleString()}` : '尚未保存为文件'; }
  persist() { try { localStorage.setItem(META, JSON.stringify({title: this.title, savedAt: this.savedAt})); } catch {} }
  async collect() {
    const A = APP, arr = A.arranger, clips = [], seen = new Set();
    for (const t of arr?.p.tracks || []) if (t.kind === 'audio') for (const r of t.regions) if (r.clip && !seen.has(r.clip)) { seen.add(r.clip); const c = await SL.Clips.serialize(r.clip); if (c) clips.push(c); }
    const imp = A.importer;
    return {
      kind: 'living-sound-project', version: 1, app: '声音实验室 · Living Audiovisual Lab', savedAt: new Date().toISOString(), title: this.title,
      config: clone(A.config), configHash: SL.configHash(A.config),
      ui: {view: A.view, motion: A.motion, module: A.production.module, deck: document.body.dataset.deck, tool: document.body.dataset.tool, sheet: document.body.dataset.sheet, paletteUi: $('#paletteUi')?.checked !== false},
      layout: SL.Layout.getState?.() || null,
      arrangement: arr?.getProject() || null, clips,
      importObject: imp.active && imp.source ? {...imp.source, blend: A.engine.imported?.blend ?? 1, overlay: A.engine.imported?.showOverlay !== false} : null,
      backdrop: await A.backdrop?.serialize() || null,
      reference: await A.reference?.serialize(seen) || null,
      state: {memories: A.engine.memories.map(m => ({...m})), anchor: {...A.config.anchor}},
      research: {ratings: {...A.ratings}, note: $('#responseNote')?.value || '', trialId: $('#trialId')?.value || '', device: $('#deviceSelect')?.value || '', responses: A.store.responses, trials: A.store.trials.slice(-10)}
    };
  }
  async save() {
    if (this.busy) return; this.busy = true;
    try {
      APP.toast('正在打包项目…');
      const data = await this.collect(), json = JSON.stringify(data), stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, ''), name = `${SL.Pack.safe(this.title)}-${stamp}.soundlab`;
      let done = false;
      if (window.showSaveFilePicker) {
        try { const h = await window.showSaveFilePicker({suggestedName: name, types: [{description: '声音实验室项目', accept: {'application/json': ['.soundlab']}}]}); const w = await h.createWritable(); await w.write(json); await w.close(); done = true; }
        catch (e) { if (e.name === 'AbortError') { this.busy = false; return; } }
      }
      if (!done) APP.download(name, json, 'application/json');
      this.savedAt = data.savedAt; this.persist(); this.syncTitle();
      APP.store.log('state', 'project_saved', APP.engine.time, {origin: 'user', payload: {bytes: json.length, tracks: data.arrangement?.tracks?.length || 0, clips: data.clips.length, backdrop: !!data.backdrop, reference: !!data.reference, object: !!data.importObject}});
      APP.toast(`项目已保存 · ${(json.length / 1048576).toFixed(json.length > 1048576 ? 1 : 2)} MB · 「文件 → 打开」可完整复原当前效果`);
    } catch (err) { console.error(err); APP.toast(`保存失败：${err.message || err}`); }
    this.busy = false;
  }
  async open(file) {
    if (this.busy) return;
    if (APP.store.trial) { APP.toast('请先结束当前试次，再打开项目。'); return; }
    this.busy = true;
    try {
      const data = JSON.parse(await file.text());
      if (data?.kind !== 'living-sound-project') throw new Error('这不是声音实验室项目文件（.soundlab）');
      APP.toast(`正在打开「${data.title || file.name}」…`);
      const A = APP;
      for (const c of data.clips || []) await SL.Clips.restore(c);
      if (A.arranger?.playing) A.arranger.stop();
      const cfg = SL.sanitizeConfig(data.config || {});
      Object.keys(A.config).forEach(k => delete A.config[k]); Object.assign(A.config, cfg); A.config.source = 'synth'; A.audio.stopExternal();
      A.resetExperiment();
      if (data.layout) SL.Layout.setState?.(data.layout);
      const ui = data.ui || {};
      if (['experience', 'studio', 'lab'].includes(ui.view)) A.setView(ui.view);
      if (typeof ui.motion === 'boolean') A.setMotion(ui.motion);
      if (['arrange', 'synth', 'drums', 'space', 'monitor'].includes(ui.module)) A.production.setModule(ui.module);
      document.body.dataset.deck = ui.deck === 'open' && ui.view === 'studio' ? 'open' : 'closed';
      if (['squeeze', 'move', 'rotate', 'light'].includes(ui.tool)) A.setTool(ui.tool);
      if ($('#paletteUi') && typeof ui.paletteUi === 'boolean') $('#paletteUi').checked = ui.paletteUi;
      if (data.arrangement) A.arranger?.setProject(data.arrangement);
      if (data.importObject?.raw) {
        A.importer.loadSource(data.importObject);
        A.engine.imported.blend = Number(data.importObject.blend ?? 1); A.engine.imported.showOverlay = data.importObject.overlay !== false;
        if ($('#importBlend')) { $('#importBlend').value = A.engine.imported.blend; $('#importBlendOut').textContent = `${Math.round(A.engine.imported.blend * 100)}%`; }
        if ($('#importOverlay')) $('#importOverlay').checked = A.engine.imported.showOverlay;
      } else if (A.importer.active) A.importer.unload();
      await A.backdrop?.restore(data.backdrop);
      await A.reference?.restore(data.reference);
      if (Array.isArray(data.state?.memories)) A.engine.memories = data.state.memories.slice(-48);
      const R = data.research || {};
      for (const [k, v] of Object.entries(R.ratings || {})) { if (!(k in A.ratings)) continue; A.ratings[k] = Number(v) || 4; const el = $(`#rating_${k}`); if (el) { el.value = A.ratings[k]; $(`#ratingOut_${k}`).textContent = el.value; } }
      if ($('#responseNote')) $('#responseNote').value = R.note || '';
      if (R.trialId && $('#trialId')) $('#trialId').value = R.trialId;
      if (R.device && $('#deviceSelect')) $('#deviceSelect').value = R.device;
      if (Array.isArray(R.responses)) A.store.responses = R.responses.slice(-40);
      if (Array.isArray(R.trials)) A.store.trials = R.trials.slice(-10);
      A.store.persist();
      this.title = data.title || file.name.replace(/\.soundlab$/i, ''); this.savedAt = data.savedAt || null; this.persist(); this.syncTitle();
      A.transport.retune(); A.audio.applyMaster(); A.changed(); A.syncUI();
      A.store.log('state', 'project_opened', A.engine.time, {origin: 'user', payload: {configHash: SL.configHash(A.config), savedAt: data.savedAt}});
      A.toast(`已打开项目「${this.title}」· 参数、编曲、背景、参考音频与版式已复原`);
    } catch (err) { console.error(err); APP.toast(`无法打开：${err.message || err}`); }
    this.busy = false;
  }
}

const boot = () => { try { APP.project = new Project(); } catch (e) { console.error('Project', e); } };
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
