(() => {
'use strict';
const SL = window.SL;
const {clamp, lerp, midiHz, randomEvent, RNG, CHORDS} = SL;

class FeatureAnalyser {
  constructor() { this.output = null; this.input = null; this.time = new Float32Array(2048); this.freq = new Uint8Array(2048); this.mag = new Float32Array(1024); }
  create(ctx) { const node = ctx.createAnalyser(); node.fftSize = 2048; node.smoothingTimeConstant = .78; return node; }
  select(source) { return source !== 'synth' && this.input ? this.input : this.output; }
  read(source = 'synth') {
    const node = this.select(source); if (!node) return null;
    const n = node.fftSize;
    if (this.time.length !== n) this.time = new Float32Array(n);
    if (this.freq.length !== n) this.freq = new Uint8Array(n);
    node.getFloatTimeDomainData(this.time); node.getByteFrequencyData(this.freq);
    const bins = node.frequencyBinCount;
    if (this.mag.length !== bins) this.mag = new Float32Array(bins);
    let sumSquares = 0, peak = 0;
    for (let i = 0; i < n; i++) { const v = this.time[i]; sumSquares += v * v; peak = Math.max(peak, Math.abs(v)); }
    const rms = Math.sqrt(sumSquares / n);
    let weighted = 0, energy = 0, logSum = 0, linearSum = 0;
    const nyquist = node.context.sampleRate / 2;
    for (let i = 1; i < bins; i++) { const m = this.freq[i] / 255; this.mag[i] = m; weighted += i / bins * nyquist * m; energy += m; logSum += Math.log(m + 1e-7); linearSum += m; }
    const centroid = energy > .02 ? weighted / energy : 0;
    const flatness = linearSum > .02 ? Math.exp(logSum / (bins - 1)) / (linearSum / (bins - 1) + 1e-7) : 0;
    let bestLag = 0, bestCorrelation = 0;
    if (rms > .006) {
      const minLag = Math.floor(node.context.sampleRate / 1000), maxLag = Math.min(Math.floor(node.context.sampleRate / 70), Math.floor(n / 2));
      for (let lag = minLag; lag <= maxLag; lag++) {
        let xy = 0, xx = 0, yy = 0;
        for (let i = 0; i < n - maxLag; i += 2) { const a = this.time[i], b = this.time[i + lag]; xy += a * b; xx += a * a; yy += b * b; }
        const correlation = xy / (Math.sqrt(xx * yy) + 1e-9);
        if (correlation > bestCorrelation) { bestCorrelation = correlation; bestLag = lag; }
      }
    }
    const pitch = bestLag && bestCorrelation > .54 ? node.context.sampleRate / bestLag : 0;
    const chroma = new Float32Array(12);
    for (let i = 1; i < bins; i++) { const hz = i / bins * nyquist; if (hz < 65 || hz > 2200 || this.freq[i] < 20) continue; const midi = Math.round(69 + 12 * Math.log2(hz / 440)); chroma[((midi % 12) + 12) % 12] += (this.freq[i] / 255) ** 2; }
    const maxChroma = Math.max(...chroma), names = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
    const candidates = maxChroma > .04 ? [...chroma].map((v, i) => ({name: names[i], value: v / maxChroma})).sort((a, b) => b.value - a.value).slice(0, 3) : [];
    return {rms, peak, centroid, flatness, pitch, confidence: bestCorrelation, chroma: candidates, waveform: this.time, spectrum: this.mag, sampleRate: node.context.sampleRate, source: this.input && source !== 'synth' ? source : 'synth'};
  }
}

/* PCM 抽头：录制 WAV 时把主输出逐块复制出来（AudioWorklet，旧浏览器回退 ScriptProcessor） */
const TAP_WORKLET = `class Tap extends AudioWorkletProcessor{constructor(){super();this.on=false;this.port.onmessage=e=>{this.on=!!e.data.on}}process(inputs){const i=inputs[0];if(this.on&&i&&i.length){const l=i[0],r=i[1]||i[0];this.port.postMessage([l.slice(0),r.slice(0)])}return true}}registerProcessor('sl-tap',Tap);`;
const STEM_WORKLET = `class Stems extends AudioWorkletProcessor{constructor(o){super();this.n=o.processorOptions.n;this.on=false;this.size=2048;this.alloc();this.port.onmessage=e=>{if('on' in e.data)this.on=!!e.data.on;if(e.data.flush){this.flush();this.port.postMessage({done:true})}}}alloc(){this.buf=[];for(let i=0;i<this.n;i++)this.buf.push([new Float32Array(this.size),new Float32Array(this.size)]);this.pos=0}flush(){if(!this.pos)return;const out=this.buf.map(([l,r])=>[l.slice(0,this.pos),r.slice(0,this.pos)]);this.port.postMessage({blocks:out});this.alloc()}process(inputs){if(!this.on)return true;let len=128;for(let i=0;i<this.n;i++){const inp=inputs[i]||[];if(inp[0]){len=inp[0].length;break}}for(let i=0;i<this.n;i++){const inp=inputs[i]||[],b=this.buf[i],l=inp[0],r=inp[1]||inp[0];if(l){b[0].set(l,this.pos);b[1].set(r,this.pos)}else{b[0].fill(0,this.pos,this.pos+len);b[1].fill(0,this.pos,this.pos+len)}}this.pos+=len;if(this.pos>=this.size){const out=this.buf;this.port.postMessage({blocks:out},out.flatMap(x=>[x[0].buffer,x[1].buffer]));this.alloc()}return true}}registerProcessor('sl-stems',Stems);`;
const EVENT_STRIP = kind => kind === 'recall' ? 'memory' : kind === 'field' ? 'field' : 'voice';

class AudioEngine {
  constructor(config) {
    this.config = config; this.ctx = null; this.muted = true; this.features = new FeatureAnalyser(); this.origin = 0; this.clockMode = 'fallback';
    this.mediaStream = null; this.mediaElement = null; this.mediaSource = null; this.objectUrl = null; this.activeSource = 'synth'; this.voices = [];
    this.activeOneShots = 0; this.lastDrive = -1; this.lastImpulseSize = -1; this.capture = null; this.lastSound = null; this.strips = {}; this.stemCap = null;
  }
  get ready() { return !!this.ctx; }
  get audible() { return !!this.ctx && !this.muted && this.config.condition !== 'visual' && this.ctx.state === 'running'; }
  async ensure() {
    if (!this.ctx) { const AC = window.AudioContext || window.webkitAudioContext; if (!AC) throw new Error('当前浏览器不支持 Web Audio API'); this.ctx = new AC({latencyHint: 'interactive'}); this.build(); }
    if (this.ctx.state !== 'running') await this.ctx.resume();
    this.muted = false; this.applyMaster(.04); return this.ctx;
  }
  build() {
    const c = this.ctx;
    this.master = c.createGain(); this.master.gain.value = .0001; this.preMaster = c.createGain();
    this.bodyShelf = c.createBiquadFilter(); this.bodyShelf.type = 'lowshelf'; this.bodyShelf.frequency.value = 220;
    this.airShelf = c.createBiquadFilter(); this.airShelf.type = 'highshelf'; this.airShelf.frequency.value = 5200;
    this.driveNode = c.createWaveShaper(); this.driveNode.oversample = '2x';
    this.features.output = this.features.create(c); this.compressor = c.createDynamicsCompressor();
    this.compressor.threshold.value = this.config.synth.limiter; this.compressor.knee.value = 14; this.compressor.ratio.value = 4; this.compressor.attack.value = .004; this.compressor.release.value = .16;
    this.preMaster.connect(this.bodyShelf); this.bodyShelf.connect(this.airShelf); this.airShelf.connect(this.driveNode); this.driveNode.connect(this.master);
    this.master.connect(this.features.output); this.features.output.connect(this.compressor); this.compressor.connect(c.destination);
    this.recordDestination = c.createMediaStreamDestination(); this.compressor.connect(this.recordDestination);
    /* 温润房间混响：时间越久越暗的尾音，尺寸来自「空间」 */
    this.reverbPre = c.createDelay(.2); this.reverbPre.delayTime.value = .018;
    this.reverb = c.createConvolver(); this.lastImpulseSize = this.config.space.roomSize; this.reverb.buffer = this.makeImpulse(this.lastImpulseSize);
    this.reverbGain = c.createGain(); this.reverbGain.gain.value = .1; this.reverbPre.connect(this.reverb); this.reverb.connect(this.reverbGain); this.reverbGain.connect(this.port('fx', this.preMaster));
    this.delay = c.createDelay(1.5); this.delay.delayTime.value = .31; this.feedback = c.createGain(); this.feedback.gain.value = .26; this.delayTone = c.createBiquadFilter(); this.delayTone.type = 'lowpass'; this.delayTone.frequency.value = 2600;
    this.delayGain = c.createGain(); this.delayGain.gain.value = .08;
    this.delay.connect(this.delayTone); this.delayTone.connect(this.feedback); this.feedback.connect(this.delay); this.delayTone.connect(this.delayGain); this.delayGain.connect(this.port('fx', this.preMaster));
    this.earlyDelay = c.createDelay(.3); this.earlyDelay.delayTime.value = .07; this.earlyGain = c.createGain(); this.earlyGain.gain.value = 0; this.earlyDelay.connect(this.earlyGain); this.earlyGain.connect(this.port('fx', this.preMaster));
    /* 主体声音总线：持续的声垫与触达事件共用同一个空间位置——拖动、推远、转动时，正在发声的声音会一起移动 */
    this.objectBus = c.createGain(); this.airAbsorb = c.createBiquadFilter(); this.airAbsorb.type = 'lowpass'; this.airAbsorb.frequency.value = 16000; this.airAbsorb.Q.value = .5;
    this.objectPanner = this.makePanner(); this.objectDirect = c.createGain(); this.objectSend = c.createGain(); this.objectSend.gain.value = .2;
    this.objectBus.connect(this.airAbsorb); this.airAbsorb.connect(this.objectPanner); this.objectPanner.connect(this.objectDirect); this.objectDirect.connect(this.preMaster);
    this.airAbsorb.connect(this.objectSend); this.objectSend.connect(this.reverbPre); this.objectPanner.connect(this.earlyDelay);
    /* 声垫：两级滤波（12 / 24 dB）→ LFO 颤音门 → LFO 声像 → 增益；合唱效果并联在增益之后 */
    this.padFilter = c.createBiquadFilter(); this.padFilter.type = this.config.synth.filterType; this.padFilter.Q.value = this.config.synth.resonance;
    this.padFilter2 = c.createBiquadFilter(); this.padFilter2.type = 'allpass'; this.padFilter2.Q.value = .7;
    this.padTrem = c.createGain(); this.padPan = c.createStereoPanner();
    this.padGain = c.createGain(); this.padGain.gain.value = .0001; this.padFilter.connect(this.padFilter2); this.padFilter2.connect(this.padTrem); this.padTrem.connect(this.padPan); this.padPan.connect(this.padGain);
    const padPort = this.port('pad', this.objectBus); this.padGain.connect(padPort);
    this.chorusWet = c.createGain(); this.chorusWet.gain.value = 0; this.chorusWet.connect(padPort);
    this.chorus = [[.012, .31, -.7], [.019, .47, .7]].map(([base, rate, side]) => {
      const d = c.createDelay(.05), l = c.createOscillator(), lg = c.createGain(), pn = c.createStereoPanner();
      d.delayTime.value = base; l.frequency.value = rate; lg.gain.value = .0025; pn.pan.value = side;
      l.connect(lg); lg.connect(d.delayTime); this.padGain.connect(d); d.connect(pn); pn.connect(this.chorusWet); l.start(); return {d, lg};
    });
    this.lfo = c.createOscillator(); this.lfo.frequency.value = .35; this.lfo.start();
    this.lfoPitch = c.createGain(); this.lfoFilter = c.createGain(); this.lfoAmp = c.createGain(); this.lfoPanG = c.createGain();
    for (const g of [this.lfoPitch, this.lfoFilter, this.lfoAmp, this.lfoPanG]) { g.gain.value = 0; this.lfo.connect(g); }
    this.lfoFilter.connect(this.padFilter.detune); this.lfoFilter.connect(this.padFilter2.detune); this.lfoAmp.connect(this.padTrem.gain); this.lfoPanG.connect(this.padPan.pan);
    for (let i = 0; i < 6; i++) {
      const osc = c.createOscillator(), gain = c.createGain(), pan = c.createStereoPanner();
      osc.type = 'sine'; osc.frequency.value = midiHz(this.config.rootMidi + i * 3); gain.gain.value = .0001;
      osc.connect(gain); gain.connect(pan); pan.connect(this.padFilter); this.lfoPitch.connect(osc.detune); osc.start(); this.voices.push({osc, gain, pan});
    }
    this.sub = c.createOscillator(); this.subGain = c.createGain(); this.sub.type = 'sine'; this.sub.frequency.value = midiHz(this.config.rootMidi - 12); this.subGain.gain.value = .0001;
    this.sub.connect(this.subGain); this.subGain.connect(this.port('sub', this.objectBus)); this.sub.start();
    this.noiseBuffer = this.makeNoise(2.4); this.noise = c.createBufferSource(); this.noise.buffer = this.noiseBuffer; this.noise.loop = true;
    this.noiseFilter = c.createBiquadFilter(); this.noiseFilter.type = 'bandpass'; this.noiseFilter.Q.value = .6; this.noiseGain = c.createGain(); this.noiseGain.gain.value = .0001;
    this.noise.connect(this.noiseFilter); this.noiseFilter.connect(this.noiseGain); this.noiseGain.connect(this.port('texture', this.objectBus)); this.noise.start();
    /* 运动气流：主体被拖动 / 推远时出现的柔和风声，速度越快越亮 */
    this.whoosh = c.createBufferSource(); this.whoosh.buffer = this.noiseBuffer; this.whoosh.loop = true; this.whoosh.playbackRate.value = 1.13;
    this.whooshFilter = c.createBiquadFilter(); this.whooshFilter.type = 'bandpass'; this.whooshFilter.Q.value = 1.4; this.whooshGain = c.createGain(); this.whooshGain.gain.value = .0001;
    this.whoosh.connect(this.whooshFilter); this.whooshFilter.connect(this.whooshGain); this.whooshGain.connect(this.port('texture', this.objectBus)); this.whoosh.start();
    /* 氛围床：调式持续音 + 风 + 叶声。场景感越强越显，风的声像随画面流向移动 */
    this.ambBus = c.createGain(); this.ambBus.gain.value = .0001; this.ambSend = c.createGain(); this.ambSend.gain.value = .5;
    const ambPort = this.port('ambience', this.preMaster); this.ambBus.connect(ambPort); ambPort.connect(this.ambSend); this.ambSend.connect(this.reverbPre);
    this.ambFilter = c.createBiquadFilter(); this.ambFilter.type = 'lowpass'; this.ambFilter.frequency.value = 900; this.ambFilter.Q.value = .4; this.ambFilter.connect(this.ambBus);
    this.ambDrone = [0, 1, 2, 3].map(i => {
      const o = c.createOscillator(), g = c.createGain(), pn = c.createStereoPanner();
      o.type = i === 3 ? 'triangle' : 'sine'; o.frequency.value = 110; g.gain.value = [.07, .045, .03, .012][i]; pn.pan.value = [-.25, .3, -.4, .45][i];
      o.connect(g); g.connect(pn); pn.connect(this.ambFilter); o.start(); return {o, g};
    });
    this.ambLfo = c.createOscillator(); this.ambLfoGain = c.createGain(); this.ambLfo.frequency.value = .07; this.ambLfoGain.gain.value = 260;
    this.ambLfo.connect(this.ambLfoGain); this.ambLfoGain.connect(this.ambFilter.frequency); this.ambLfo.start();
    this.wind = c.createBufferSource(); this.wind.buffer = this.noiseBuffer; this.wind.loop = true; this.wind.playbackRate.value = .83;
    this.windBP = c.createBiquadFilter(); this.windBP.type = 'bandpass'; this.windBP.Q.value = .7; this.windPan = c.createStereoPanner(); this.windGain = c.createGain(); this.windGain.gain.value = .0001;
    this.wind.connect(this.windBP); this.windBP.connect(this.windGain); this.windGain.connect(this.windPan); this.windPan.connect(this.ambBus); this.wind.start(0, .7);
    this.leaf = c.createBufferSource(); this.leaf.buffer = this.noiseBuffer; this.leaf.loop = true; this.leaf.playbackRate.value = 2.3;
    this.leafHP = c.createBiquadFilter(); this.leafHP.type = 'highpass'; this.leafHP.frequency.value = 3800; this.leafGain = c.createGain(); this.leafGain.gain.value = .0001;
    this.leaf.connect(this.leafHP); this.leafHP.connect(this.leafGain); this.leafGain.connect(this.windPan); this.leaf.start(0, 1.3);
    this.setupTap();
  }
  async setupTap() {
    const c = this.ctx;
    try {
      if (!c.audioWorklet) throw new Error('no worklet');
      const url = URL.createObjectURL(new Blob([TAP_WORKLET], {type: 'text/javascript'}));
      await c.audioWorklet.addModule(url); URL.revokeObjectURL(url);
      this.tapNode = new AudioWorkletNode(c, 'sl-tap', {numberOfInputs: 1, numberOfOutputs: 0, channelCount: 2, channelCountMode: 'explicit'});
      this.tapNode.port.onmessage = e => { if (this.capture) this.capture.push(e.data); };
      this.compressor.connect(this.tapNode); this.tapMode = 'worklet';
    } catch {
      const sp = c.createScriptProcessor(4096, 2, 2);
      sp.onaudioprocess = e => { if (this.capture) this.capture.push([e.inputBuffer.getChannelData(0).slice(0), e.inputBuffer.getChannelData(1).slice(0)]); };
      const mute = c.createGain(); mute.gain.value = 0; this.compressor.connect(sp); sp.connect(mute); mute.connect(c.destination);
      this.tapNode = sp; this.tapMode = 'script';
    }
  }
  startCapture() { this.capture = {chunks: [], frames: 0, push(block) { this.chunks.push(block); this.frames += block[0].length; }}; if (this.tapMode === 'worklet') this.tapNode.port.postMessage({on: true}); }
  stopCapture() { const cap = this.capture; this.capture = null; if (this.tapMode === 'worklet') this.tapNode?.port.postMessage({on: false}); return cap; }
  /* ---------- 调音台：每个视觉推导层 / 乐器轨 = 一条通道 ----------
     port(id, dest)：通道在某个去向上的推子增益；tap = true 时同时汇入该通道的电平表与分轨录音抽头。
     发送（混响 / 延迟）用 tap = false，避免把效果返回重复计入干声分轨。 */
  strip(id) {
    let s = this.strips[id]; if (s) return s;
    const c = this.ctx, sum = c.createGain(), meter = c.createAnalyser(); meter.fftSize = 512; meter.smoothingTimeConstant = .4; sum.connect(meter);
    s = this.strips[id] = {id, level: 1, sum, meter, ports: new Map(), gains: [], buf: new Float32Array(512), peak: 0};
    return s;
  }
  port(id, dest, tap = true) {
    const s = this.strip(id); let m = s.ports.get(dest); if (!m) s.ports.set(dest, m = {});
    const k = tap ? 'tap' : 'send'; if (m[k]) return m[k];
    const g = m[k] = this.ctx.createGain(); g.gain.value = s.level; g.connect(dest); if (tap) g.connect(s.sum);
    s.gains.push(g); return g;
  }
  setStrip(id, level, tau = .02) {
    const s = this.strips[id]; if (!s || !this.ctx) return; s.level = level;
    for (const g of s.gains) g.gain.setTargetAtTime(level, this.ctx.currentTime, tau);
  }
  stripLevel(id) {
    const s = this.strips[id]; if (!s) return 0;
    s.meter.getFloatTimeDomainData(s.buf); let sum = 0, pk = 0;
    for (let i = 0; i < s.buf.length; i++) { const v = s.buf[i]; sum += v * v; if (Math.abs(v) > pk) pk = Math.abs(v); }
    s.peak = Math.max(pk, s.peak * .92);
    return Math.sqrt(sum / s.buf.length);
  }
  /* 乐器轨：输入 → 声像 → 推子（干声）＋ 混响发送 */
  trackStrip(id) {
    const s = this.strip(id); if (s.input) return s;
    const c = this.ctx; s.input = c.createGain(); s.pan = c.createStereoPanner(); s.send = c.createGain(); s.send.gain.value = .2;
    s.input.connect(s.pan); s.pan.connect(this.port(id, this.preMaster)); s.pan.connect(s.send); s.send.connect(this.port(id, this.reverbPre, false));
    return s;
  }
  removeStrip(id) {
    const s = this.strips[id]; if (!s) return;
    for (const n of [s.input, s.pan, s.send, s.sum, ...s.gains]) { try { n?.disconnect(); } catch {} }
    delete this.strips[id];
  }
  /* 分轨录音：一个多输入 AudioWorklet 同时抽取总线与各通道，按 2048 帧打包传回 */
  async startStems(ids) {
    const c = this.ctx; if (!c) throw new Error('请先开启声音');
    if (!c.audioWorklet) throw new Error('当前浏览器不支持 AudioWorklet，无法分轨录音');
    if (!this.stemReady) { const url = URL.createObjectURL(new Blob([STEM_WORKLET], {type: 'text/javascript'})); await c.audioWorklet.addModule(url); URL.revokeObjectURL(url); this.stemReady = true; }
    if (this.stemCap) await this.stopStems();
    const list = ['mix', ...ids.filter(id => this.strips[id])], n = list.length;
    const node = new AudioWorkletNode(c, 'sl-stems', {numberOfInputs: n, numberOfOutputs: 0, channelCount: 2, channelCountMode: 'explicit', processorOptions: {n}});
    const cap = {list, chunks: list.map(() => []), frames: 0, sampleRate: c.sampleRate, startedAt: c.currentTime};
    node.port.onmessage = e => {
      if (e.data.blocks) { e.data.blocks.forEach((b, i) => cap.chunks[i].push(b)); cap.frames += e.data.blocks[0][0].length; }
      if (e.data.done) cap.resolve?.();
    };
    this.compressor.connect(node, 0, 0); list.slice(1).forEach((id, i) => this.strips[id].sum.connect(node, 0, i + 1));
    node.port.postMessage({on: true}); this.stemCap = {node, cap}; return cap;
  }
  async stopStems() {
    const st = this.stemCap; if (!st) return null; this.stemCap = null;
    const done = new Promise(r => { st.cap.resolve = r; setTimeout(r, 800); });
    st.node.port.postMessage({on: false, flush: true}); await done;
    try { this.compressor.disconnect(st.node); } catch {}
    for (const id of st.cap.list.slice(1)) { try { this.strips[id]?.sum.disconnect(st.node); } catch {} }
    return st.cap;
  }
  makePanner() {
    const c = this.ctx, node = c.createPanner(); node.panningModel = 'HRTF'; node.distanceModel = 'inverse'; node.refDistance = 1; node.maxDistance = 30; node.rolloffFactor = .8;
    if (node.positionX) {node.positionX.value = 0; node.positionY.value = 0; node.positionZ.value = -1;} else node.setPosition(0, 0, -1);
    return node;
  }
  setPosition(node, x, y, z, now = null, tau = .05) {
    if (node.positionX) { if (now === null) {node.positionX.value = x; node.positionY.value = y; node.positionZ.value = z;} else {node.positionX.setTargetAtTime(x, now, tau); node.positionY.setTargetAtTime(y, now, tau); node.positionZ.setTargetAtTime(z, now, tau);} }
    else node.setPosition(x, y, z);
  }
  /* 主体在听者前方：x → 左右，y → 上下，纵深 → 距离（refDistance = 1） */
  objectCoords(sound) {
    const sp = this.config.space, rot = (sp.rotation || 0) * Math.PI / 180, x0 = sp.linkBody ? sound.pan * 2.4 : 0, z0 = -(1.05 + sound.distance * 6.5);
    return [x0 * Math.cos(rot) - z0 * Math.sin(rot), (sound.elevation || 0) * -1.3, x0 * Math.sin(rot) + z0 * Math.cos(rot)];
  }
  spatialSource(kind, sound) {
    const c = this.config.space, key = kind.startsWith('drum') ? 'drums' : kind === 'recall' || kind === 'memory' ? 'memory' : kind === 'texture' ? 'texture' : kind === 'harmonic' ? 'harmonic' : 'body';
    const source = {...(c.sources[key] || c.sources.body)};
    if (key === 'body' && sound) { const [x, , z] = this.objectCoords(sound); source.azimuth = Math.atan2(x, -z) * 180 / Math.PI; source.distance = clamp(Math.hypot(x, z) / 2.2, .15, 4); source.elevation = clamp((sound.elevation || 0) * -30, -60, 60); return source; }
    source.azimuth += c.rotation; return source;
  }
  coordinates(source) {
    const a = source.azimuth * Math.PI / 180, e = source.elevation * Math.PI / 180, d = source.distance * (.75 + this.config.distance * .5);
    return [Math.sin(a) * Math.cos(e) * d, Math.sin(e) * d, -Math.cos(a) * Math.cos(e) * d];
  }
  spatialNode(kind, sound, stereoPan = 0) {
    if (!this.config.space.enabled) { const node = this.ctx.createStereoPanner(); node.pan.value = clamp(stereoPan, -1, 1); return node; }
    const node = this.makePanner(); this.setPosition(node, ...this.coordinates(this.spatialSource(kind, sound))); return node;
  }
  matrix(kind, sound) {
    const c = this.config.space, source = this.spatialSource(kind, sound), speakers = [0, 45, 90, 135, 180, -135, -90, -45];
    const raw = speakers.map(angle => { const diff = (angle - source.azimuth) * Math.PI / 180; return Math.max(0, Math.cos(diff / 2)) ** (1 + c.spread * 5) * (1 - Math.min(.35, Math.abs(source.elevation) / 180)); });
    const norm = Math.sqrt(raw.reduce((sum, v) => sum + v * v, 0)) || 1, distanceGain = 1 / (1 + source.distance * 1.2) * (.35 + c.direct * .65);
    return raw.map(v => v / norm * distanceGain);
  }
  makeNoise(seconds) {
    const c = this.ctx, length = Math.floor(c.sampleRate * seconds), buffer = c.createBuffer(1, length, c.sampleRate), data = buffer.getChannelData(0), rng = new RNG(this.config.seed + 71); let previous = 0;
    for (let i = 0; i < length; i++) { const white = rng.next() * 2 - 1; previous = (previous + .018 * white) / 1.018; data[i] = clamp(previous * 3.2 + white * .08, -1, 1); }
    return buffer;
  }
  makeImpulse(room) {
    const c = this.ctx, seconds = .7 + room * 2.8, length = Math.floor(c.sampleRate * seconds), buffer = c.createBuffer(2, length, c.sampleRate), rng = new RNG(this.config.seed + 131);
    for (let channel = 0; channel < 2; channel++) {
      const data = buffer.getChannelData(channel); let lp = 0;
      for (let i = 0; i < length; i++) {
        const t = i / length, k = lerp(.55, .06, t);
        lp += k * ((rng.next() * 2 - 1) - lp);
        data[i] = lp * (1 - t) ** (2.4 + (1 - room) * 1.6) * .62 * (i < c.sampleRate * .004 ? i / (c.sampleRate * .004) : 1);
      }
    }
    return buffer;
  }
  makeDrive(amount) {
    const n = 512, curve = new Float32Array(n), k = amount * 6;
    for (let i = 0; i < n; i++) { const x = i * 2 / (n - 1) - 1; curve[i] = k ? Math.tanh(x * (1 + k)) / Math.tanh(1 + k) + .04 * amount * x * x : x; }
    return curve;
  }
  syncClock(engineTime) {
    if (!this.ctx) return;
    let audioNow = this.ctx.currentTime;
    if (this.ctx.getOutputTimestamp) { const stamp = this.ctx.getOutputTimestamp(); if (Number.isFinite(stamp.contextTime) && Number.isFinite(stamp.performanceTime) && stamp.contextTime > 0) { audioNow = stamp.contextTime + (performance.now() - stamp.performanceTime) / 1000; this.clockMode = 'output_timestamp'; } }
    this.origin = audioNow - engineTime;
  }
  targetMaster() { return this.muted || this.config.condition === 'visual' ? .0001 : Math.max(.0001, this.config.volume); }
  applyMaster(time = .05) { if (this.ctx) this.master.gain.setTargetAtTime(this.targetMaster(), this.ctx.currentTime, time); }
  setMuted(value) { this.muted = value; this.applyMaster(.035); }
  setVolume() { this.applyMaster(.04); }
  async suspend() { if (this.ctx?.state === 'running') await this.ctx.suspend(); }
  async resume() { if (this.ctx && this.ctx.state !== 'running') await this.ctx.resume(); }
  effectiveReverb(sound) { return sound.reverb * (this.config.space.enabled ? .45 + this.config.space.reverb * 1.6 : 1); }
  /* 每帧调用：持续声随视觉连续变化（τ 15–40 ms），保证拖动 / 转动 / 推远时声音即时跟随 */
  update(sound, engine) {
    if (!this.ctx) return;
    this.lastSound = sound;
    const c = this.ctx, now = c.currentTime, state = engine.state, p = this.config.synth, sp = this.config.space, f = sound.dna;
    const set = (param, value, tau = .06) => param.setTargetAtTime(value, now, tau);
    const drive = Math.round(sound.drive * 50) / 50;
    if (this.lastDrive !== drive) {this.lastDrive = drive; this.driveNode.curve = this.makeDrive(drive);}
    if (Math.abs(this.lastImpulseSize - sound.roomSize) > .04) {this.lastImpulseSize = sound.roomSize; this.reverb.buffer = this.makeImpulse(sound.roomSize);}
    set(this.compressor.threshold, p.limiter, .05);
    set(this.bodyShelf.gain, sound.bodyDb, .08); set(this.airShelf.gain, sound.airDb, .08);
    const activeGain = this.config.condition === 'onset' ? .16 : .46, breathLevel = this.config.condition === 'onset' ? .5 : state.breath;
    set(this.padGain.gain, Math.max(.0001, activeGain * (.32 + breathLevel * .45) * sound.gain * p.harmonic * (.6 + f.body * .5) * (1 - sound.field * .55)), .12);
    const key = clamp((sound.rootHz / 261.6) ** (p.keyTrack ?? 0), .35, 2.8);
    this.padFilter.type = p.filterType; set(this.padFilter.frequency, clamp(sound.cutoffHz * .85 * key, 120, 12000), .03); set(this.padFilter.Q, sound.resonance, .06);
    const slope24 = p.filterSlope === '24'; this.padFilter2.type = slope24 ? p.filterType : 'allpass'; set(this.padFilter2.frequency, clamp(sound.cutoffHz * .85 * key, 120, 12000), .03);
    /* LFO：速率可自由，也可锁定到画面的呼吸或弹簧频率——同一个时钟同时驱动画面与声音 */
    const lfoHz = p.lfoSync === 'breath' ? Math.max(.03, (this.config.bpm || 12) / 60) : p.lfoSync === 'spring' ? sound.wobbleHz : p.lfoRate ?? .35;
    set(this.lfo.frequency, clamp(lfoHz, .02, 20), .1); if (this.lfo.type !== (p.lfoShape || 'sine')) this.lfo.type = p.lfoShape || 'sine';
    const depth = p.lfoDepth ?? 0, tgt = p.lfoTarget || 'filter';
    set(this.lfoPitch.gain, tgt === 'pitch' ? depth * 60 : 0, .05); set(this.lfoFilter.gain, tgt === 'filter' ? depth * 2400 : 0, .05);
    set(this.lfoAmp.gain, tgt === 'amp' ? depth * .5 : 0, .05); set(this.padTrem.gain, tgt === 'amp' ? 1 - depth * .5 : 1, .05); set(this.lfoPanG.gain, tgt === 'pan' ? depth * .9 : 0, .05);
    set(this.chorusWet.gain, (p.chorus ?? 0) * .75, .1); for (const ch of this.chorus) set(ch.lg.gain, .0008 + (p.chorus ?? 0) * .0035, .1);
    const bend = sound.pitchBendCents, glideTau = Math.max(.012, (p.glide ?? .12) / 3), t = engine.time, drift = (p.drift ?? 0) * 9;
    for (let i = 0; i < this.voices.length; i++) {
      const v = this.voices[i], active = i < sound.chord.length, freq = sound.chord[Math.min(i, sound.chord.length - 1)] || sound.rootHz;
      set(v.osc.frequency, freq * (this.config.musicMode === 'atonal' && i === sound.chord.length - 1 ? 1.006 : 1), glideTau);
      const wander = drift * (Math.sin(t * (.11 + i * .037) + i * 1.7) * .7 + Math.sin(t * (.31 + i * .05) + i * 4.1) * .3);
      set(v.osc.detune, (i % 2 ? 1 : -.4) * p.detune * (.4 + f.width) + bend * (1 - i * .06) + wander, .014);
      set(v.gain.gain, active ? .03 * (i % 2 ? p.oscMix : 1 - p.oscMix) * (i > 2 ? sound.air : 1) / Math.sqrt(sound.voiceCount) : .0001, .14);
      set(v.pan.pan, clamp((i - (sound.voiceCount - 1) / 2) * .22 * (p.width * .5 + f.width * .7), -1, 1), .05);
      const type = sound.eastern ? 'sine' : i % 2 ? p.osc2 : this.config.linkStrength > .5 ? sound.wave : p.osc1;
      if (v.osc.type !== type) v.osc.type = type;
    }
    set(this.sub.frequency, sound.rootHz / 2, .12); set(this.sub.detune, bend * .6, .016); set(this.subGain.gain, .024 * sound.layers.Sub * sound.gain * sound.sub, .14);
    set(this.noiseGain.gain, .016 * sound.noise * (.2 + state.breath * .65) * sound.gain * p.breath, .12); set(this.noiseFilter.frequency, clamp(sound.noiseCenter * (.65 + state.breath * .4), 280, 10000), .1);
    const speed = engine.motion.speed;
    set(this.whooshGain.gain, Math.max(.0001, clamp(speed * .9) * .03 * (.4 + f.air)), .03); set(this.whooshFilter.frequency, clamp(500 + speed * 2600, 300, 7000), .03);
    const [x, y, z] = this.objectCoords(sound);
    if (sp.enabled) this.setPosition(this.objectPanner, x, y, z, now, .02); else this.setPosition(this.objectPanner, sound.pan * .9, 0, -1, now, .02);
    set(this.airAbsorb.frequency, clamp(18000 * (1 - sound.distance * .78), 1800, 18000), .03);
    const direct = (sp.enabled ? .55 + sp.direct * .6 : 1) * (1 - sound.distance * .3);
    set(this.objectDirect.gain, direct, .03);
    set(this.objectSend.gain, this.effectiveReverb(sound) * .55, .05);
    set(this.reverbGain.gain, .34, .2); set(this.reverbPre.delayTime, .008 + sound.roomSize * .05, .1);
    set(this.delayGain.gain, sound.layers.Memory * .2 * p.memory, .2);
    set(this.earlyGain.gain, sp.enabled ? sp.early * .26 : 0, .1); set(this.earlyDelay.delayTime, .016 + sound.roomSize * .13, .1);
    const amb = this.config.condition === 'visual' ? 0 : f.ambience ?? 0, drone = sound.eastern ? [0, 702, 1200, 1200 + (sound.scale?.[1] ?? 204)] : [0, 700, 1200, 1900];
    set(this.ambBus.gain, Math.max(.0001, amb * .62 * (.75 + state.breath * .35)), .4);
    this.ambDrone.forEach((d, i) => { set(d.o.frequency, sound.rootHz / 2 * 2 ** (drone[i] / 1200), .6); set(d.o.detune, (i - 1.5) * 3 + bend * .2, .3); });
    set(this.ambFilter.frequency, clamp(260 + f.air * 1400 + state.breath * 300, 180, 4000), .5);
    const field = sound.field, act = clamp(engine.state.activity + (sound.swarm || 0) * .6);
    set(this.windGain.gain, Math.max(.0001, (.22 + act * .9 + sound.texture * .5) * .045), .25);
    set(this.windBP.frequency, clamp(320 + act * 1600 + sound.texture * 700 + (1 - f.warmth) * 300, 200, 5000), .3);
    set(this.windPan.pan, clamp(sound.flowX * .8 + Math.sin(engine.time * .13) * .25 * field, -1, 1), .3);
    set(this.leafGain.gain, Math.max(.0001, sound.texture * act * .05), .2);
    this.applyMaster();
  }
  /* 一次触达 / 节拍事件：按声音模型合成。Q弹 = 起音下滑 + 与画面弹簧同频的颤音 */
  playEvent(event, sound) {
    if (!this.ctx || this.muted || this.config.condition === 'visual') return {audible: false, scheduledAudioTime: null};
    const c = this.ctx, p = this.config.synth, ov = event.model && SL.VOICE_MODELS[event.model], model = ov || sound.modelDef || SL.VOICE_MODELS.bloop, f = sound.dna, east = model.slide !== undefined || !!model.beat;
    const planned = this.origin + event.at + this.config.soaMs / 1000, when = Math.max(c.currentTime + .004, planned);
    const kind = event.kind || 'pulse', tick = kind === 'tick', soft = kind === 'sub' || tick;
    const frequency = event.frequency || midiHz(event.midi || sound.rootMidi + 12);
    let attack = clamp(sound.attack * (kind === 'touch' ? .7 : 1) * (kind === 'recall' ? 1.6 : 1), .002, 2);
    let decay = sound.decay * (tick ? .5 : 1), release = clamp(sound.release * (kind === 'recall' ? 1.35 : tick ? .45 : 1), .05, 6);
    /* 东方音色：琴 / 磬 起音干脆、余韵很长；箫 缓起缓收 */
    if (east) { attack = model.breath ? clamp(.14 + sound.attack * .8, .14, .6) : clamp(sound.attack * .25, .003, .015); decay = Math.max(decay, .35) * (model.decay || 1); release = clamp(Math.max(release, model.tail * 1.3 + .5) * (event.long || 1), .3, 7); }
    const end = when + attack + decay + release + .08;
    this.lastEvent = {when, kind};
    const intensity = clamp(event.gain ?? 1, .05, 1.4);
    const layer = kind === 'recall' ? p.memory : kind === 'texture' ? p.texture : p.pulse;
    const peak = clamp(.085 * intensity * layer * (this.config.condition === 'onset' ? 1.15 : .85) * (soft ? .7 : 1), .0004, .16);
    const out = c.createGain(), tone = c.createBiquadFilter(), nodes = [out, tone];
    tone.type = 'lowpass'; tone.Q.value = .5 + f.bounce * .6;
    const bright = clamp(sound.cutoffHz * (1.4 + f.sparkle * 1.2) * (kind === 'recall' && event.transform === 'age' ? .5 : 1), 400, 16000);
    tone.frequency.setValueAtTime(bright * 1.4, when); tone.frequency.exponentialRampToValueAtTime(Math.max(300, bright * .7), when + attack + decay + release * .6);
    out.gain.setValueAtTime(.0001, when); out.gain.exponentialRampToValueAtTime(peak, when + attack); out.gain.exponentialRampToValueAtTime(Math.max(.0001, peak * sound.sustain), when + attack + decay); out.gain.exponentialRampToValueAtTime(.0001, when + attack + decay + release);
    tone.connect(out);
    let dest; const sid = event.strip || EVENT_STRIP(kind), objPort = this.port(sid, this.objectBus), dryPort = this.port(sid, this.preMaster), revPort = this.port(sid, this.reverbPre, false);
    if (['recall', 'texture'].includes(kind) && this.config.space.enabled) { dest = this.spatialNode(kind, sound, event.pan ?? sound.pan); dest.connect(dryPort); const send = c.createGain(); send.gain.value = this.effectiveReverb(sound) * .5; dest.connect(send); send.connect(revPort); nodes.push(dest, send); }
    else if (event.pan != null && Math.abs(event.pan - sound.pan) > .05) { dest = c.createStereoPanner(); dest.pan.value = clamp(event.pan - sound.pan, -1, 1) * .7; dest.connect(objPort); nodes.push(dest); }
    else dest = objPort;
    out.connect(dest);
    if (kind === 'recall' || this.config.scene === 'memory') { const ms = c.createGain(); ms.gain.value = .22 * p.memory; out.connect(ms); ms.connect(this.port(sid, this.delay, false)); nodes.push(ms); }
    const sources = [];
    const osc = (type, freq) => { const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, when); sources.push(o); return o; };
    const detune = (event.transform === 'age' ? -9 : 0) + (sound.doppler || 0) + p.detune * .1;
    /* 主体：起音下滑（drop > 0）或气泡上扬（drop < 0） */
    const body = osc(model.wave === 'triangle' && f.warmth > .55 ? 'triangle' : model.wave, frequency), bodyGain = c.createGain();
    const drop = east || ov ? (model.drop || 0) * 4 : sound.dropSemis * (tick ? .4 : 1) * (kind === 'touch' ? 1.2 : 1);
    if (Math.abs(drop) > .05) { body.frequency.setValueAtTime(frequency * 2 ** (drop / 12), when); body.frequency.exponentialRampToValueAtTime(frequency, when + sound.dropTime * (drop < 0 ? 1.8 : 1)); }
    body.detune.setValueAtTime(detune, when);
    /* 绰：从下方滑入目标音；吟：迟到、渐强再消退的颤音（腔韵） */
    if (model.slide) { body.detune.setValueAtTime(detune + model.slide * (.6 + (event.ornament ?? .5) * .8), when); body.detune.linearRampToValueAtTime(detune, when + .07 + attack * .6); }
    if (model.vib && !tick) { const lfo = osc('sine', model.vib.hz * (.9 + (event.ornament ?? .5) * .2)), dg = c.createGain(), t0 = when + model.vib.delay; dg.gain.setValueAtTime(0, when); dg.gain.setValueAtTime(0, t0); dg.gain.linearRampToValueAtTime(model.vib.depth, t0 + .35); dg.gain.setTargetAtTime(0, t0 + .6, release * .4); lfo.connect(dg); dg.connect(body.detune); nodes.push(dg); }
    if (model.breath) { const n = c.createBufferSource(), nf = c.createBiquadFilter(), ng = c.createGain(); n.buffer = this.noiseBuffer; n.loop = true; nf.type = 'bandpass'; nf.frequency.value = clamp(frequency * 1.6, 300, 8000); nf.Q.value = 2.2; ng.gain.setValueAtTime(.0001, when); ng.gain.exponentialRampToValueAtTime(1.6 * (.5 + f.air * .6), when + attack * .7 + .01); ng.gain.exponentialRampToValueAtTime(.0001, when + attack + decay + release * .6); n.connect(nf); nf.connect(ng); ng.connect(tone); n.start(when, randomEvent(this.config.seed, event.at, 'br') * 2); n.stop(end); nodes.push(nf, ng); sources.push(n); }
    bodyGain.gain.value = 1; body.connect(bodyGain); bodyGain.connect(tone); nodes.push(bodyGain);
    /* 果冻颤音：频率 = 画面弹簧频率，衰减 = 画面阻尼；Q弹越高越深 */
    if (f.bounce > .12 && !tick && !east) {
      const lfo = osc('sine', sound.wobbleHz * (1 + (model.vibrato || 0))), depth = c.createGain();
      depth.gain.setValueAtTime(0, when); depth.gain.linearRampToValueAtTime(sound.wobbleCents * (kind === 'touch' ? 1.3 : .8), when + sound.dropTime * .8);
      depth.gain.setTargetAtTime(0, when + sound.dropTime, sound.wobbleDecay * .45);
      lfo.connect(depth); depth.connect(body.detune); nodes.push(depth);
    }
    /* 分音：玻璃 / 钟 / 瓷 / 木琴的指纹；光泽越高越清晰，并偏向光源一侧（高光声像） */
    const harmonicGain = (.35 + f.sparkle * 1.1) * (tick ? .6 : 1);
    const glint = c.createStereoPanner(), glintSend = c.createGain();
    glint.pan.value = sound.sparklePan ?? 0; glintSend.gain.value = this.effectiveReverb(sound) * .45;
    glint.connect(dryPort); glint.connect(glintSend); glintSend.connect(revPort); nodes.push(glint, glintSend);
    model.partials.slice(1, 1 + Math.max(1, Math.round(sound.harmonics / 2))).forEach(([ratio, g, dmul]) => {
      const pf = frequency * ratio * sound.partialSkew; if (pf > 15000) return;
      const o = osc('sine', pf), pg = c.createGain(), lvl = g * harmonicGain * peak * (1 - sound.distance * .5);
      pg.gain.setValueAtTime(.0001, when); pg.gain.exponentialRampToValueAtTime(Math.max(.0002, lvl), when + Math.min(attack, .01) + .002);
      pg.gain.exponentialRampToValueAtTime(.0001, when + (attack + decay + release) * dmul * (.5 + f.sparkle * .5) + .02);
      o.connect(pg); pg.connect(glint); nodes.push(pg);
      if (model.beat) { const o2 = osc('sine', pf + model.beat * ratio * .5), pg2 = c.createGain(); pg2.gain.setValueAtTime(.0001, when); pg2.gain.exponentialRampToValueAtTime(Math.max(.0002, lvl * .7), when + .012); pg2.gain.exponentialRampToValueAtTime(.0001, when + (attack + decay + release) * dmul + .02); o2.connect(pg2); pg2.connect(glint); nodes.push(pg2); }
    });
    /* 饱满：低八度 Sub，起音略慢，承托身体感 */
    if (sound.sub > .05 && !tick) {
      const so = osc('sine', frequency / 2), sg = c.createGain();
      if (Math.abs(drop) > .05) { so.frequency.setValueAtTime(frequency / 2 * 2 ** (drop / 24), when); so.frequency.exponentialRampToValueAtTime(frequency / 2, when + sound.dropTime); }
      sg.gain.setValueAtTime(.0001, when); sg.gain.exponentialRampToValueAtTime(.55 * sound.sub, when + attack + .012); sg.gain.exponentialRampToValueAtTime(.0001, when + attack + decay + release * .7);
      so.connect(sg); sg.connect(out); nodes.push(sg);
    }
    /* 点击感：平面按钮的利落瞬态；越立体越软 */
    if (sound.click > .04) {
      const n = c.createBufferSource(), nf = c.createBiquadFilter(), ng = c.createGain();
      n.buffer = this.noiseBuffer; n.playbackRate.value = 2.4; nf.type = 'bandpass'; nf.frequency.value = clamp(frequency * 6, 1800, 9000); nf.Q.value = 1.2;
      ng.gain.setValueAtTime(.0001, when); ng.gain.exponentialRampToValueAtTime(.9 * sound.click * (tick ? .5 : 1), when + .0015); ng.gain.exponentialRampToValueAtTime(.0001, when + .012 + (1 - f.attack) * .01);
      n.connect(nf); nf.connect(ng); ng.connect(out); n.start(when, (randomEvent(this.config.seed, event.at, 'click') * 2) % 2); n.stop(when + .05); nodes.push(nf, ng); sources.push(n);
    }
    /* 气息 / 颗粒 / 瓶口共鸣 */
    const breathAmt = sound.noise * .5 + (model.blow ? .9 : 0);
    if (breathAmt > .06) {
      const n = c.createBufferSource(), nf = c.createBiquadFilter(), ng = c.createGain();
      n.buffer = this.noiseBuffer; n.loop = true; nf.type = 'bandpass'; nf.frequency.value = model.blow ? frequency : sound.noiseCenter; nf.Q.value = model.blow ? 28 : 1.1;
      const lvl = model.blow ? 2.6 : breathAmt * .5;
      ng.gain.setValueAtTime(.0001, when); ng.gain.exponentialRampToValueAtTime(Math.max(.0002, lvl), when + attack * (model.blow ? 2.2 : 1) + .006); ng.gain.exponentialRampToValueAtTime(.0001, when + attack + decay + release * .8);
      n.connect(nf); nf.connect(ng); ng.connect(tone); n.start(when, randomEvent(this.config.seed, event.at, 'n') * 2); n.stop(end); nodes.push(nf, ng); sources.push(n);
    }
    /* 呼噜：低频幅度调制 */
    if (model.am) {
      const am = osc('sine', model.am), ag = c.createGain(); ag.gain.value = .45; am.connect(ag); ag.connect(bodyGain.gain); nodes.push(ag);
    }
    /* 色散：左右各一条微失谐声部，宽度来自色散 / 转动 */
    if (f.width > .35 && !tick) {
      for (const side of [-1, 1]) {
        const o = osc('sine', frequency * (1 + side * .0035 * f.width)), g = c.createGain(), pn = c.createStereoPanner();
        pn.pan.value = side * .8 * f.width; g.gain.setValueAtTime(.0001, when); g.gain.exponentialRampToValueAtTime(peak * .18 * f.width, when + attack + .01); g.gain.exponentialRampToValueAtTime(.0001, when + attack + decay + release);
        o.connect(g); g.connect(pn); pn.connect(dest); nodes.push(g, pn);
      }
    }
    if (sound.fmIndex > .02 && !tick) {
      const m = osc(p.osc2, frequency * p.fmRatio), mg = c.createGain(); mg.gain.setValueAtTime(frequency * sound.fmIndex * .5, when); mg.gain.exponentialRampToValueAtTime(.01, when + attack + decay);
      m.connect(mg); mg.connect(body.frequency); nodes.push(mg);
    }
    for (const s of sources) { if (s instanceof OscillatorNode) { s.start(when); s.stop(end); } }
    this.activeOneShots++;
    body.onended = () => { this.activeOneShots = Math.max(0, this.activeOneShots - 1); try { sources.forEach(s => s.disconnect()); nodes.forEach(n => n.disconnect()); } catch {} };
    return {audible: true, scheduledAudioTime: when, plannedAudioTime: planned, lateMs: Math.max(0, (c.currentTime - planned) * 1000)};
  }
  playDrum(type, at) {
    if (!this.ctx || this.muted || this.config.condition === 'visual') return {audible: false, scheduledAudioTime: null};
    const c = this.ctx, d = this.config.drums, planned = this.origin + at + this.config.soaMs / 1000, when = Math.max(c.currentTime + .004, planned);
    const gain = c.createGain(), pan = this.spatialNode(`drum_${type}`, this.lastSound || {pan: 0}), sources = [];
    const duration = type === 'kick' ? d.kickDecay : type === 'snare' ? d.snareDecay : type === 'hat' ? d.hatDecay : d.percDecay;
    const peak = .12 * d.level * (this.config.space.enabled ? .55 + this.config.space.direct * .65 : 1);
    gain.gain.setValueAtTime(.0001, when); gain.gain.exponentialRampToValueAtTime(peak, when + .003); gain.gain.exponentialRampToValueAtTime(.0001, when + duration);
    if (type === 'kick') {
      const osc = c.createOscillator(); osc.type = 'sine'; osc.frequency.setValueAtTime(d.kickTune * 2.6, when); osc.frequency.exponentialRampToValueAtTime(d.kickTune, when + .065); osc.connect(gain); osc.start(when); osc.stop(when + duration + .02); sources.push(osc);
    } else if (type === 'snare') {
      const noise = c.createBufferSource(), filter = c.createBiquadFilter(), osc = c.createOscillator(), oscGain = c.createGain(); noise.buffer = this.noiseBuffer; filter.type = 'bandpass'; filter.frequency.value = d.snareTune * 6; filter.Q.value = .7; osc.type = 'triangle'; osc.frequency.value = d.snareTune; oscGain.gain.value = .35;
      noise.connect(filter); filter.connect(gain); osc.connect(oscGain); oscGain.connect(gain); noise.start(when); noise.stop(when + duration + .02); osc.start(when); osc.stop(when + duration + .02); sources.push(noise, osc);
    } else if (type === 'hat') {
      const noise = c.createBufferSource(), filter = c.createBiquadFilter(); noise.buffer = this.noiseBuffer; noise.playbackRate.value = 2; filter.type = 'highpass'; filter.frequency.value = d.hatTune; noise.connect(filter); filter.connect(gain); noise.start(when); noise.stop(when + duration + .02); sources.push(noise);
    } else {
      const osc = c.createOscillator(); osc.type = 'triangle'; osc.frequency.setValueAtTime(d.percTune * 1.5, when); osc.frequency.exponentialRampToValueAtTime(d.percTune, when + .04); osc.connect(gain); osc.start(when); osc.stop(when + duration + .02); sources.push(osc);
    }
    gain.connect(pan); pan.connect(this.port('drums', this.preMaster)); const send = c.createGain(); send.gain.value = this.config.space.reverb * .25; pan.connect(send); send.connect(this.port('drums', this.reverbPre, false)); if (this.config.space.enabled) pan.connect(this.port('drums', this.earlyDelay, false));
    this.activeOneShots++;
    if (sources[0]) sources[0].onended = () => {this.activeOneShots = Math.max(0, this.activeOneShots - 1); try {sources.forEach(s => s.disconnect()); gain.disconnect(); pan.disconnect(); send.disconnect();} catch {}};
    return {audible: true, scheduledAudioTime: when, plannedAudioTime: planned, lateMs: Math.max(0, (c.currentTime - planned) * 1000)};
  }
  getTelemetry(engine, features = null) {
    const render = engine.renderers(), sound = render.sound, p = this.config.synth, d = this.config.drums, sp = this.config.space, source = this.spatialSource('body', sound);
    return {rms: features?.rms || 0, peak: features?.peak || 0, centroid: features?.centroid || 0, flatness: features?.flatness || 0, pitch: features?.pitch || 0, confidence: features?.confidence || 0,
      cutoffHz: sound.cutoffHz, resonance: sound.resonance, fmIndex: sound.fmIndex, fmRatio: p.fmRatio, attack: sound.attack, decay: sound.decay, sustain: sound.sustain, release: sound.release, harmonics: sound.harmonics, detune: p.detune, pitchBendCents: sound.pitchBendCents, motionRate: sound.motionRate, roughness: sound.roughness, deformation: sound.deformation, lightness: render.visual.L, chroma: render.visual.C, linkStrength: this.config.linkStrength, dispersion: sound.dispersion, elasticity: sound.elasticity, partialSkew: sound.partialSkew, air: sound.air, body: sound.body, noiseCenter: sound.noiseCenter, transmission: sound.transmission, desaturate: 0,
      wobbleHz: sound.wobbleHz, wobbleCents: sound.wobbleCents, dropSemis: sound.dropSemis, click: sound.click, airDb: sound.airDb, bodyDb: sound.bodyDb, doppler: sound.doppler, model: sound.modelName,
      voiceCount: sound.voiceCount, oneShots: this.activeOneShots, frequencies: sound.chord, masterGain: this.targetMaster(), drive: sound.drive, limiter: p.limiter, pan: sound.pan,
      azimuth: source.azimuth, elevation: source.elevation, distance: source.distance, direct: sp.direct, reverbSend: this.effectiveReverb(sound), early: sp.early, roomSize: sound.roomSize,
      drumBpm: this.config.bpm, swing: d.swing, density: d.density, drumLevel: d.level, matrix: this.matrix('body', sound), sampleRate: this.ctx?.sampleRate || 0};
  }
  async startMic() {
    await this.ensure(); if (!navigator.mediaDevices?.getUserMedia) throw new Error('当前环境不支持麦克风权限；请使用 HTTPS 或 localhost'); this.stopExternal();
    const stream = await navigator.mediaDevices.getUserMedia({audio: {echoCancellation: true, noiseSuppression: true, autoGainControl: false}, video: false});
    this.mediaStream = stream; this.features.input = this.features.create(this.ctx); this.mediaSource = this.ctx.createMediaStreamSource(stream); this.mediaSource.connect(this.features.input); this.activeSource = 'mic';
    stream.getAudioTracks().forEach(track => track.addEventListener('ended', () => {if (this.activeSource === 'mic') {this.activeSource = 'synth'; window.dispatchEvent(new CustomEvent('sound-source-ended'));}})); return stream;
  }
  async startFile(file) {
    await this.ensure(); this.stopExternal(); this.objectUrl = URL.createObjectURL(file); this.mediaElement = new Audio(); this.mediaElement.src = this.objectUrl; this.mediaElement.loop = true; this.mediaElement.crossOrigin = 'anonymous';
    this.features.input = this.features.create(this.ctx); this.mediaSource = this.ctx.createMediaElementSource(this.mediaElement); this.mediaSource.connect(this.features.input); this.activeSource = 'file'; await this.mediaElement.play();
  }
  stopExternal() {
    if (this.mediaStream) for (const track of this.mediaStream.getTracks()) track.stop();
    if (this.mediaElement) this.mediaElement.pause();
    try {this.mediaSource?.disconnect();} catch {}
    if (this.objectUrl) URL.revokeObjectURL(this.objectUrl);
    this.mediaStream = null; this.mediaElement = null; this.mediaSource = null; this.objectUrl = null; this.activeSource = 'synth';
  }
  readFeatures() { return this.features.read(this.activeSource); }
}

/* 调度：节拍源的起音点 → 声音事件；动态节拍源（萤火同步 / 耦合振荡）即时产生 */
class Transport {
  constructor(engine, audio, store, config) { this.engine = engine; this.audio = audio; this.store = store; this.config = config; this.playing = true; this.queue = []; this.reset(); }
  reset() { this.ou = 0; this.queue = []; this.lastBeat = Math.floor(this.engine.clock.beats); this.engine.clock.resync(); this.drumBeat = Math.ceil(this.engine.clock.beats); }
  tap() { this.engine.clock.tap(); this.drumBeat = Math.ceil(this.engine.clock.beats); }
  retune() { this.engine.clock.build(); this.engine.clock.resync(); this.drumBeat = Math.ceil(this.engine.clock.beats); }
  pickNote(index, kind) {
    const sound = this.engine.renderers().sound, iv = sound.intervals, r = randomEvent(this.config.seed, index, 'note');
    if (sound.eastern) {
      /* 五声取音 + 微分音偏移（不落在十二平均律上），无主和弦、无解决 */
      const sc = sound.scale, deg = sc[Math.floor(r * sc.length)], oct = kind === 'tick' ? 24 : kind === 'sub' ? 12 : r > .7 ? 12 : 0;
      return sound.rootMidi + oct + deg / 100 + (randomEvent(this.config.seed, index, 'micro') * 2 - 1) * .1;
    }
    if (kind === 'tick') return iv[Math.floor(r * iv.length)] + 12;
    if (kind === 'sub') return iv[Math.min(iv.length - 1, 1 + Math.floor(r * Math.max(1, iv.length - 1)))];
    return iv[Math.floor(r * Math.min(iv.length, 3))] + (this.config.scene === 'growth' && r > .6 ? 12 : 0);
  }
  jitter(index) {
    if (this.config.noiseModel === 'white') return (randomEvent(this.config.seed, index, 'timing') * 2 - 1) * this.config.noiseLevel * .06;
    if (this.config.noiseModel === 'ou') { const u = Math.max(1e-8, randomEvent(this.config.seed, index, 'ou_u')), v = randomEvent(this.config.seed, index, 'ou_v'), g = Math.sqrt(-2 * Math.log(u)) * Math.cos(Math.PI * 2 * v); this.ou = this.ou * .86 + g * Math.sqrt(1 - .86 ** 2); return clamp(this.ou * this.config.noiseLevel * .028, -.1, .1); }
    return 0;
  }
  eventSound(at, index, kind = 'pulse', gain = 1, pan = null) {
    const render = this.engine.renderers(), c = this.config, midi = this.pickNote(index, kind);
    const event = {at, beat: index, kind, midi, pan: pan ?? render.sound.pan, gain: gain * (.6 + render.sound.activity * .5)}, result = this.audio.playEvent(event, render.sound);
    const logged = this.store.log('sound', kind === 'recall' ? 'motif_recall' : 'voice_onset', at, {origin: kind === 'touch' ? 'user' : 'internal_clock', plannedAudioTime: result.plannedAudioTime ?? null, scheduledAudioTime: result.scheduledAudioTime, audible: result.audible, payload: {beat: index, voice: kind, model: render.sound.model, midi, frequencyHz: midiHz(midi), pan: event.pan, gain: event.gain, cutoffHz: render.sound.cutoffHz, wobbleHz: render.sound.wobbleHz, pitchBendCents: render.sound.pitchBendCents, lateMs: result.lateMs || 0, mutedReason: result.audible ? null : (this.audio.ready ? 'muted_or_visual_condition' : 'audio_not_enabled'), clockMode: this.audio.clockMode}});
    if (c.condition !== 'audio') this.queue.push({at, kind, parentEventId: logged.eventId, midi, pan: event.pan, gain}); return logged;
  }
  scheduleDrums(beatTime, beat, period) {
    const d = this.config.drums; if (!d.enabled) return;
    for (let step = 0; step < 4; step++) {
      const index = (beat * 4 + step) % 16, at = Math.max(0, beatTime + step * period / 4 + (step % 2 ? period / 4 * d.swing * .5 : 0));
      for (const track of ['kick', 'snare', 'hat', 'perc']) {
        if (!d.steps[track][index] || randomEvent(this.config.seed, `${beat}:${index}`, `drum_${track}`) > d.density) continue;
        const result = this.audio.playDrum(track, at), logged = this.store.log('sound', `drum_${track}`, at, {origin: 'step_sequencer', plannedAudioTime: result.plannedAudioTime ?? null, scheduledAudioTime: result.scheduledAudioTime, audible: result.audible, payload: {beat, step: index, track, swing: d.swing, lateMs: result.lateMs || 0}});
        if (this.config.condition !== 'audio') this.queue.push({at, kind: 'drum', track, parentEventId: logged.eventId});
      }
    }
  }
  tick() {
    if (!this.playing) return;
    const engine = this.engine, clock = engine.clock, c = this.config;
    this.audio.syncClock(engine.time);
    const render = engine.renderers();
    for (const o of clock.onsetsAhead(engine.time, .12)) {
      const fld = render.sound.field, r = randomEvent(c.seed, o.index, 'rubato');
      /* 散板：连续画面里节拍退为呼吸般的背景，起音带自由的提前 / 延后 */
      if (fld > .3 && r < fld * .6) continue;
      const at = Math.max(engine.time, o.at + this.jitter(o.index) + (r - .5) * clock.beatPeriod * .35 * fld);
      const gate = o.kind === 'main' || randomEvent(c.seed, o.index, 'gate') < render.sound.pulseDensity;
      if (!c.drums.enabled && gate) this.eventSound(at, o.index, o.kind === 'main' ? (c.scene === 'growth' ? 'texture' : 'pulse') : o.kind, o.a * (1 - fld * .4), o.pan);
      else if (c.condition !== 'audio') this.queue.push({at, kind: 'pulse', parentEventId: null, gain: o.a * .5});
    }
    this.fieldTick(render);
    for (const o of clock.drainDynamic()) {
      const idx = Math.round(engine.time * 1000);
      if (!c.drums.enabled && (o.kind === 'main' || randomEvent(c.seed, idx, 'gate') < render.sound.pulseDensity)) this.eventSound(engine.time + .02, idx, o.kind === 'main' ? 'pulse' : 'tick', o.a);
      else if (c.condition !== 'audio') this.queue.push({at: engine.time + .02, kind: 'pulse', gain: o.a * .5});
    }
    const period = clock.beatPeriod;
    let safety = 0;
    while (this.drumBeat < clock.beats + .12 / period && safety++ < 8) {
      const beat = this.drumBeat, at = engine.time + (beat - clock.beats) * period;
      if (at >= engine.time - .05) this.scheduleDrums(Math.max(engine.time, at), beat, period);
      if (c.scene === 'memory' && c.condition !== 'independent' && beat > 0 && beat % 8 === 4) {
        const recall = engine.recall(beat);
        if (recall) {
          const event = {at: Math.max(engine.time, at), beat, kind: 'recall', midi: recall.midi, pan: recall.memory.x, gain: recall.gain, transform: recall.transform}, result = this.audio.playEvent(event, render.sound);
          const logged = this.store.log('sound', 'motif_recall', event.at, {origin: 'history', parentEventId: recall.parentEventId, plannedAudioTime: result.plannedAudioTime ?? null, scheduledAudioTime: result.scheduledAudioTime, audible: result.audible, payload: {beat, transform: recall.transform, sourceMemoryId: recall.memory.id, midi: recall.midi, frequencyHz: midiHz(recall.midi), pan: recall.memory.x, gain: recall.gain, lateMs: result.lateMs || 0}});
          if (c.condition !== 'audio') this.queue.push({at: event.at, kind: 'recall', parentEventId: logged.eventId, sourceEventId: recall.parentEventId, x: recall.memory.x, y: recall.memory.y, transform: recall.transform});
        }
      }
      this.drumBeat++;
    }
    if (this.drumBeat < clock.beats - 2) { this.drumBeat = Math.ceil(clock.beats); clock.resync(); this.store.log('state', 'transport_resync', engine.time, {origin: 'system', payload: {reason: 'late_or_background'}}); }
  }
  /* 场景事件：画面被分为 8 × 4 个区域，局部活动突增处发声——声像 = 区域左右，音高 = 区域高低。
     预算控制密度（留白），流向一致时加入延迟的支声（齐奏中的细微差异），画面突变时以磬标记转场。 */
  fieldTick(render) {
    const imp = this.engine.imported, f = imp?.active ? imp.features : null, s = render.sound;
    if (!f?.regions || !f.base || s.field < .25 || this.config.condition === 'visual') return;
    const now = this.engine.time, c = this.config, cool = this.regionCool ||= new Float32Array(32);
    const rate = (.35 + s.dna.motion * 1.7 + s.swarm * 1.4) * s.field;
    this.fieldBudget = Math.min(2.5, (this.fieldBudget || 0) + rate * .025);
    if (f.cutAt && f.cutAt !== this.lastCut) { this.lastCut = f.cutAt; this.fieldNote(now + .02, 3, 3, .9, 'bowl', s, true); }
    if (this.fieldBudget < 1) return;
    const cand = [];
    for (let i = 0; i < 32; i++) { const spike = f.regions[i] - f.base[i] * 1.15; if (spike > .004 && now > cool[i]) cand.push({i, spike}); }
    cand.sort((a, b) => b.spike - a.spike);
    for (const {i, spike} of cand) {
      if (this.fieldBudget < 1) break;
      const col = i % 8, row = i >> 3, r = randomEvent(c.seed, Math.round(now * 100) + i, 'field');
      const model = row >= 2 && s.swarm < .5 ? (r < .65 ? 'xiao' : 'qin') : spike > .05 && r < .25 ? 'bowl' : 'qin';
      this.fieldNote(now + .015 + r * .12, col, row, clamp(spike * 28, .25, 1), model, s);
      if (s.coherence > .45 && r > .35) this.fieldNote(now + .08 + r * .14, col, row, clamp(spike * 16, .15, .55), 'qin', s, false, 1);
      this.fieldBudget -= 1; cool[i] = now + 1 + randomEvent(c.seed, i, 'cool') * 1.8 / (.5 + s.dna.motion);
    }
  }
  fieldNote(at, col, row, gain, model, s, low = false, neighbor = 0) {
    const sc = s.eastern ? s.scale : [0, 200, 400, 700, 900], notes = [];
    for (let o = 0; o < 3; o++) for (const cents of sc) notes.push(o * 12 + cents / 100);
    const r = randomEvent(this.config.seed, Math.round(at * 1000), 'fn');
    let idx = clamp(Math.round((1 - (row + .5) / 4) * (notes.length - 1) + (r - .5) * 2.4), 0, notes.length - 1);
    if (neighbor) idx = clamp(idx + 1, 0, notes.length - 1);
    const midi = s.rootMidi - 12 + (low ? 0 : notes[idx]) + (r * 2 - 1) * .08, pan = ((col + .5) / 8 * 2 - 1) * .9;
    const event = {at, kind: 'field', midi, pan, gain: gain * (model === 'xiao' ? .7 : 1), model, ornament: r, long: model === 'bowl' ? 1.6 : 1};
    const result = this.audio.playEvent(event, s);
    (this.flashes ||= []).push({col, row, model, gain, born: performance.now() + Math.max(0, at - this.engine.time) * 1000}); if (this.flashes.length > 40) this.flashes.shift(); (this.fieldTimes ||= []).push(this.engine.time); if (this.fieldTimes.length > 60) this.fieldTimes.shift();
    this.store.log('sound', 'field_note', at, {origin: 'image_region', audible: result.audible, scheduledAudioTime: result.scheduledAudioTime, payload: {col, row, model, midi: +midi.toFixed(2), frequencyHz: midiHz(midi), pan, gain, heterophony: !!neighbor, mode: s.modeName}});
  }
  fieldRate() { const t = this.engine.time; return (this.fieldTimes || []).filter(x => t - x < 5).length / 5; }
  respond(memory, inputEvent) {
    const clock = this.engine.clock, wait = (Math.ceil(clock.beats + 1e-6) - clock.beats) * clock.beatPeriod;
    const at = this.config.response === 'next' ? this.engine.time + Math.min(wait, .6) : this.engine.time, render = this.engine.renderers();
    const event = {at, beat: Math.floor(clock.beats), kind: 'touch', midi: render.sound.eastern ? this.pickNote(this.engine.memories.length * 7 + 3, 'sub') : memory.midi + 12, pan: render.sound.pan, gain: .95}, result = this.audio.playEvent(event, render.sound);
    const soundEvent = this.store.log('sound', 'touch_response', at, {origin: 'user', parentEventId: inputEvent.eventId, plannedAudioTime: result.plannedAudioTime ?? null, scheduledAudioTime: result.scheduledAudioTime, audible: result.audible, payload: {midi: event.midi, frequencyHz: midiHz(event.midi), model: render.sound.model, pan: event.pan, gain: .95, responseMode: this.config.response, soaMs: this.config.soaMs, lateMs: result.lateMs || 0, mutedReason: result.audible ? null : (this.audio.ready ? 'muted_or_visual_condition' : 'audio_not_enabled')}});
    this.queue.push({at, kind: 'touch', parentEventId: soundEvent.eventId, sourceEventId: inputEvent.eventId, x: memory.x, y: memory.y}); return soundEvent;
  }
  consume() { const due = this.queue.filter(e => e.at <= this.engine.time + .002); this.queue = this.queue.filter(e => e.at > this.engine.time + .002); return due; }
}

Object.assign(SL, {FeatureAnalyser, AudioEngine, Transport});
})();
