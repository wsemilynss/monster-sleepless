(() => {
'use strict';
const SL = window.SL;
const {clamp, midiHz, randomEvent, RNG, MATERIALS, CHORDS} = SL;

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
    const chroma = new Float32Array(12), nyquistHz = node.context.sampleRate / 2;
    for (let i = 1; i < bins; i++) { const hz = i / bins * nyquistHz; if (hz < 65 || hz > 2200 || this.freq[i] < 20) continue; const midi = Math.round(69 + 12 * Math.log2(hz / 440)); chroma[((midi % 12) + 12) % 12] += (this.freq[i] / 255) ** 2; }
    const maxChroma = Math.max(...chroma), names = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
    const candidates = maxChroma > .04 ? [...chroma].map((v, i) => ({name: names[i], value: v / maxChroma})).sort((a, b) => b.value - a.value).slice(0, 3) : [];
    return {rms, peak, centroid, flatness, pitch, confidence: bestCorrelation, chroma: candidates, waveform: this.time, spectrum: this.mag, sampleRate: node.context.sampleRate, source: this.input && source !== 'synth' ? source : 'synth'};
  }
}

class AudioEngine {
  constructor(config) {
    this.config = config; this.ctx = null; this.muted = true; this.features = new FeatureAnalyser(); this.origin = 0; this.clockMode = 'fallback';
    this.mediaStream = null; this.mediaElement = null; this.mediaSource = null; this.objectUrl = null; this.activeSource = 'synth'; this.voices = [];
    this.activeOneShots = 0; this.lastDrive = -1; this.lastImpulseSize = -1;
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
    this.master = c.createGain(); this.master.gain.value = .0001; this.preMaster = c.createGain(); this.driveNode = c.createWaveShaper(); this.driveNode.oversample = '2x';
    this.features.output = this.features.create(c); this.compressor = c.createDynamicsCompressor();
    this.compressor.threshold.value = this.config.synth.limiter; this.compressor.knee.value = 16; this.compressor.ratio.value = 5; this.compressor.attack.value = .006; this.compressor.release.value = .18;
    this.preMaster.connect(this.driveNode); this.driveNode.connect(this.master); this.master.connect(this.features.output); this.features.output.connect(this.compressor); this.compressor.connect(c.destination);
    this.recordDestination = c.createMediaStreamDestination(); this.compressor.connect(this.recordDestination);
    this.reverb = c.createConvolver(); this.lastImpulseSize = this.config.space.roomSize; this.reverb.buffer = this.makeImpulse(.6 + this.lastImpulseSize * 3.2);
    this.reverbGain = c.createGain(); this.reverbGain.gain.value = .1; this.reverb.connect(this.reverbGain); this.reverbGain.connect(this.preMaster);
    this.delay = c.createDelay(1.5); this.delay.delayTime.value = .31; this.feedback = c.createGain(); this.feedback.gain.value = .24; this.delayGain = c.createGain(); this.delayGain.gain.value = .08;
    this.delay.connect(this.feedback); this.feedback.connect(this.delay); this.delay.connect(this.delayGain); this.delayGain.connect(this.preMaster);
    this.earlyDelay = c.createDelay(.3); this.earlyDelay.delayTime.value = .07; this.earlyGain = c.createGain(); this.earlyGain.gain.value = 0; this.earlyDelay.connect(this.earlyGain); this.earlyGain.connect(this.preMaster);
    this.droneFilter = c.createBiquadFilter(); this.droneFilter.type = this.config.synth.filterType; this.droneFilter.Q.value = this.config.synth.resonance;
    this.droneGain = c.createGain(); this.droneGain.gain.value = .0001; this.droneFilter.connect(this.droneGain); this.droneGain.connect(this.preMaster); this.droneGain.connect(this.reverb); this.droneGain.connect(this.earlyDelay);
    for (let i = 0; i < 6; i++) {
      const osc = c.createOscillator(), gain = c.createGain(), pan = c.createStereoPanner(), spatial = this.makePanner();
      osc.type = 'sine'; osc.frequency.value = midiHz(this.config.rootMidi + i * 3); gain.gain.value = .0001;
      osc.connect(gain); gain.connect(pan); pan.connect(spatial); spatial.connect(this.droneFilter); osc.start(); this.voices.push({osc, gain, pan, spatial});
    }
    this.sub = c.createOscillator(); this.subGain = c.createGain(); this.sub.type = 'sine'; this.sub.frequency.value = midiHz(this.config.rootMidi - 12); this.subGain.gain.value = .0001;
    this.sub.connect(this.subGain); this.subGain.connect(this.preMaster); this.sub.start();
    this.noiseBuffer = this.makeNoise(2.4); this.noise = c.createBufferSource(); this.noise.buffer = this.noiseBuffer; this.noise.loop = true;
    this.noiseFilter = c.createBiquadFilter(); this.noiseFilter.type = 'bandpass'; this.noiseFilter.Q.value = .5; this.noiseGain = c.createGain(); this.noiseGain.gain.value = .0001;
    this.noise.connect(this.noiseFilter); this.noiseFilter.connect(this.noiseGain); this.noiseGain.connect(this.preMaster); this.noiseGain.connect(this.reverb); this.noise.start();
  }
  makePanner() {
    const c = this.ctx, node = c.createPanner(); node.panningModel = 'HRTF'; node.distanceModel = 'inverse'; node.refDistance = .8; node.maxDistance = 20; node.rolloffFactor = .65;
    if (node.positionX) {node.positionX.value = 0; node.positionY.value = 0; node.positionZ.value = -1;} else node.setPosition(0, 0, -1);
    return node;
  }
  setPosition(node, x, y, z, now = null) {
    if (node.positionX) { if (now === null) {node.positionX.value = x; node.positionY.value = y; node.positionZ.value = z;} else {node.positionX.setTargetAtTime(x, now, .05); node.positionY.setTargetAtTime(y, now, .05); node.positionZ.setTargetAtTime(z, now, .05);} }
    else node.setPosition(x, y, z);
  }
  spatialSource(kind, sound) {
    const c = this.config.space, key = kind.startsWith('drum') ? 'drums' : kind === 'recall' || kind === 'memory' ? 'memory' : kind === 'texture' ? 'texture' : kind === 'harmonic' ? 'harmonic' : 'body';
    const source = {...(c.sources[key] || c.sources.body)};
    if (c.linkBody && key === 'body') source.azimuth += sound.pan * 110;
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
  makeImpulse(seconds) {
    const c = this.ctx, length = Math.floor(c.sampleRate * seconds), buffer = c.createBuffer(2, length, c.sampleRate), rng = new RNG(this.config.seed + 131);
    for (let channel = 0; channel < 2; channel++) { const data = buffer.getChannelData(channel); for (let i = 0; i < length; i++) data[i] = (rng.next() * 2 - 1) * (1 - i / length) ** 3.2 * .48; }
    return buffer;
  }
  makeDrive(amount) {
    const n = 512, curve = new Float32Array(n), k = amount * 90;
    for (let i = 0; i < n; i++) { const x = i * 2 / (n - 1) - 1; curve[i] = k ? (1 + k) * x / (1 + k * Math.abs(x)) : x; }
    return curve;
  }
  syncClock(engineTime) {
    if (!this.ctx) return;
    let audioNow = this.ctx.currentTime;
    if (this.ctx.getOutputTimestamp) { const stamp = this.ctx.getOutputTimestamp(); if (Number.isFinite(stamp.contextTime) && Number.isFinite(stamp.performanceTime)) { audioNow = stamp.contextTime + (performance.now() - stamp.performanceTime) / 1000; this.clockMode = 'output_timestamp'; } }
    this.origin = audioNow - engineTime;
  }
  targetMaster() { return this.muted || this.config.condition === 'visual' ? .0001 : Math.max(.0001, this.config.volume); }
  applyMaster(time = .05) { if (this.ctx) this.master.gain.setTargetAtTime(this.targetMaster(), this.ctx.currentTime, time); }
  setMuted(value) { this.muted = value; this.applyMaster(.035); }
  setVolume() { this.applyMaster(.04); }
  async suspend() { if (this.ctx?.state === 'running') await this.ctx.suspend(); }
  async resume() { if (this.ctx && this.ctx.state !== 'running') await this.ctx.resume(); }
  effectiveReverb(sound) { return sound.reverb * (this.config.space.enabled ? .4 + this.config.space.reverb * 1.8 : 1); }
  update(sound, engine) {
    if (!this.ctx) return;
    const c = this.ctx, now = c.currentTime, state = engine.state, p = this.config.synth, sp = this.config.space;
    const set = (param, value, tau = .08) => param.setTargetAtTime(value, now, tau);
    if (this.lastDrive !== p.drive) {this.lastDrive = p.drive; this.driveNode.curve = this.makeDrive(p.drive);}
    if (Math.abs(this.lastImpulseSize - sp.roomSize) > .025) {this.lastImpulseSize = sp.roomSize; this.reverb.buffer = this.makeImpulse(.6 + sp.roomSize * 3.2);}
    set(this.compressor.threshold, p.limiter, .05);
    const activeGain = this.config.condition === 'onset' ? .16 : .52, breathLevel = this.config.condition === 'onset' ? .5 : state.breath, direct = sp.enabled ? .55 + sp.direct * .65 : 1;
    set(this.droneGain.gain, Math.max(.0001, activeGain * (.35 + breathLevel * .42) * sound.gain * p.harmonic * direct), .16);
    this.droneFilter.type = p.filterType; set(this.droneFilter.frequency, clamp(sound.cutoffHz, 80, 12000), .13); set(this.droneFilter.Q, sound.resonance ?? p.resonance, .08);
    for (let i = 0; i < this.voices.length; i++) {
      const v = this.voices[i], active = i < sound.chord.length, freq = sound.chord[Math.min(i, sound.chord.length - 1)] || sound.rootHz;
      set(v.osc.frequency, freq * (this.config.musicMode === 'atonal' && i === sound.chord.length - 1 ? 1.006 : 1), .16);
      set(v.osc.detune, (i % 2 ? 1 : -.35) * p.detune + (sound.pitchBendCents || 0), .12);
      set(v.gain.gain, active ? .034 * (i % 2 ? p.oscMix : 1 - p.oscMix) * (i > 2 ? sound.air : 1) / Math.sqrt(sound.voiceCount) : .0001, .16);
      set(v.pan.pan, sp.enabled ? 0 : clamp(sound.pan + (i - (sound.voiceCount - 1) / 2) * .13 * p.width, -1, 1), .12);
      v.osc.type = i % 2 ? p.osc2 : this.config.linkStrength > .5 ? sound.wave : p.osc1;
      if (sp.enabled) {const source = this.spatialSource('harmonic', sound); source.azimuth += (i - (sound.voiceCount - 1) / 2) * p.width * 13; this.setPosition(v.spatial, ...this.coordinates(source), now);}
      else this.setPosition(v.spatial, 0, 0, -1, now);
    }
    set(this.sub.frequency, sound.rootHz / 2, .18); set(this.subGain.gain, .025 * sound.layers.Sub * sound.gain * p.sub * sound.body, .18);
    set(this.noiseGain.gain, .018 * sound.noise * (.2 + state.breath * .65) * sound.gain * p.breath, .15); set(this.noiseFilter.frequency, clamp(sound.noiseCenter * (.65 + state.breath * .4), 280, 10000), .16);
    set(this.reverbGain.gain, this.effectiveReverb(sound) * .32, .2); set(this.delayGain.gain, sound.layers.Memory * .19 * p.memory, .2);
    set(this.earlyGain.gain, sp.enabled ? sp.early * .28 : 0, .12); set(this.earlyDelay.delayTime, .018 + sp.roomSize * .14, .1);
    this.applyMaster();
  }
  playEvent(event, sound) {
    if (!this.ctx || this.muted || this.config.condition === 'visual') return {audible: false, scheduledAudioTime: null};
    const c = this.ctx, p = this.config.synth, sp = this.config.space, planned = this.origin + event.at + this.config.soaMs / 1000, when = Math.max(c.currentTime + .004, planned);
    const osc = c.createOscillator(), gain = c.createGain(), filter = c.createBiquadFilter(), pan = this.spatialNode(event.kind, sound, event.pan ?? sound.pan);
    const frequency = event.frequency || midiHz(event.midi || this.config.rootMidi + 12);
    osc.type = p.osc1; osc.frequency.setValueAtTime(frequency, when); osc.detune.setValueAtTime(p.detune * .15 + (sound.pitchBendCents || 0) + (event.kind === 'recall' && event.transform === 'age' ? -9 : 0), when);
    filter.type = p.filterType; filter.Q.value = sound.resonance ?? p.resonance;
    const baseCutoff = clamp(sound.cutoffHz * (event.kind === 'texture' ? 1.4 : 1), 100, 12000);
    filter.frequency.setValueAtTime(baseCutoff * .55, when);
    const attack = clamp((sound.attack ?? p.attack) * (event.kind === 'touch' ? .65 : 1), .005, 2), decay = p.decay, release = clamp((sound.release ?? p.release) * (event.kind === 'recall' ? 1.3 : 1), .05, 6);
    if (sound.elasticity > .01) {
      osc.frequency.setValueAtTime(frequency * (1 + .025 * sound.elasticity), when);
      osc.frequency.exponentialRampToValueAtTime(frequency, when + attack + decay * .65);
      osc.frequency.setTargetAtTime(frequency * (1 + .006 * sound.elasticity), when + attack + decay + release * .35, .08);
      osc.frequency.setTargetAtTime(frequency, when + attack + decay + release * .72, .09);
    }
    filter.frequency.exponentialRampToValueAtTime(clamp(baseCutoff * (1 + p.filterEnv * 2), 110, 12000), when + attack);
    filter.frequency.exponentialRampToValueAtTime(baseCutoff, when + attack + decay);
    const layerGain = event.kind === 'recall' ? p.memory : event.kind === 'texture' ? p.texture : p.pulse, direct = sp.enabled ? .55 + sp.direct * .65 : 1;
    const peak = clamp(.065 * (event.gain ?? 1) * layerGain * direct * (this.config.condition === 'onset' ? 1.15 : .82), .0005, .14);
    gain.gain.setValueAtTime(.0001, when); gain.gain.exponentialRampToValueAtTime(peak, when + attack); gain.gain.exponentialRampToValueAtTime(Math.max(.0001, peak * p.sustain), when + attack + decay); gain.gain.exponentialRampToValueAtTime(.0001, when + attack + decay + release);
    osc.connect(filter); filter.connect(gain); gain.connect(pan); pan.connect(this.preMaster);
    const partials = [], harmonicCount = Math.max(1, Math.round(sound.harmonics ?? p.harmonics));
    for (let h = 2; h <= harmonicCount; h++) { const partial = c.createOscillator(), pg = c.createGain(); partial.type = h % 2 ? sound.wave : p.osc1; partial.frequency.value = frequency * h ** (sound.partialSkew || 1); pg.gain.value = p.harmonicDecay ** (h - 1) / h * .75 * (sound.air || 1) ** (h - 1); partial.connect(pg); pg.connect(filter); partial.start(when); partial.stop(when + attack + decay + release + .06); partials.push({partial, pg}); }
    const send = c.createGain(); send.gain.value = this.effectiveReverb(sound) * .4; pan.connect(send); send.connect(this.reverb); if (sp.enabled) pan.connect(this.earlyDelay);
    let memorySend = null;
    if (event.kind === 'recall' || this.config.scene === 'memory') {memorySend = c.createGain(); memorySend.gain.value = .2 * p.memory; pan.connect(memorySend); memorySend.connect(this.delay);}
    const spectral = [];
    if (sound.dispersion > .05) {
      for (const side of [-1, 1]) {
        const split = c.createOscillator(), splitGain = c.createGain(), splitPan = c.createStereoPanner();
        split.type = 'sine'; split.frequency.value = frequency * (1 + side * .004 * sound.dispersion); splitPan.pan.value = side * .7 * sound.dispersion;
        splitGain.gain.setValueAtTime(.0001, when); splitGain.gain.exponentialRampToValueAtTime(peak * .14 * sound.dispersion, when + attack); splitGain.gain.exponentialRampToValueAtTime(.0001, when + attack + decay + release);
        split.connect(splitGain); splitGain.connect(splitPan); splitPan.connect(this.preMaster); split.start(when); split.stop(when + attack + decay + release + .06); spectral.push({split, splitGain, splitPan});
      }
    }
    let mod = null, modGain = null;
    if ((sound.fmIndex ?? p.fmIndex) > .001) {mod = c.createOscillator(); modGain = c.createGain(); mod.type = p.osc2; mod.frequency.value = frequency * p.fmRatio; modGain.gain.value = frequency * (sound.fmIndex ?? p.fmIndex) * (.25 + sound.noise * .75); mod.connect(modGain); modGain.connect(osc.frequency); mod.start(when); mod.stop(when + attack + decay + release + .06);}
    this.activeOneShots++;
    osc.onended = () => {this.activeOneShots = Math.max(0, this.activeOneShots - 1); try {osc.disconnect(); filter.disconnect(); gain.disconnect(); pan.disconnect(); send.disconnect(); memorySend?.disconnect(); mod?.disconnect(); modGain?.disconnect(); for (const {partial, pg} of partials) {partial.disconnect(); pg.disconnect();} for (const {split, splitGain, splitPan} of spectral) {split.disconnect(); splitGain.disconnect(); splitPan.disconnect();}} catch {}};
    mod && (mod.onended = () => {try {mod.disconnect(); modGain.disconnect();} catch {}});
    osc.start(when); osc.stop(when + attack + decay + release + .06);
    return {audible: true, scheduledAudioTime: when, plannedAudioTime: planned, lateMs: Math.max(0, (c.currentTime - planned) * 1000)};
  }
  playDrum(type, at) {
    if (!this.ctx || this.muted || this.config.condition === 'visual') return {audible: false, scheduledAudioTime: null};
    const c = this.ctx, d = this.config.drums, planned = this.origin + at + this.config.soaMs / 1000, when = Math.max(c.currentTime + .004, planned);
    const gain = c.createGain(), pan = this.spatialNode(`drum_${type}`, this.engineSound || {pan: 0}), sources = [];
    const duration = type === 'kick' ? d.kickDecay : type === 'snare' ? d.snareDecay : type === 'hat' ? d.hatDecay : d.percDecay;
    const peak = .13 * d.level * (this.config.space.enabled ? .55 + this.config.space.direct * .65 : 1);
    gain.gain.setValueAtTime(.0001, when); gain.gain.exponentialRampToValueAtTime(peak, when + .003); gain.gain.exponentialRampToValueAtTime(.0001, when + duration);
    if (type === 'kick') {
      const osc = c.createOscillator(); osc.type = 'sine'; osc.frequency.setValueAtTime(d.kickTune * 2.6, when); osc.frequency.exponentialRampToValueAtTime(d.kickTune, when + .065); osc.connect(gain); osc.start(when); osc.stop(when + duration + .02); sources.push(osc);
    } else if (type === 'snare') {
      const noise = c.createBufferSource(), filter = c.createBiquadFilter(), osc = c.createOscillator(), oscGain = c.createGain(); noise.buffer = this.noiseBuffer; filter.type = 'bandpass'; filter.frequency.value = d.snareTune * 6; filter.Q.value = .7; osc.type = 'triangle'; osc.frequency.value = d.snareTune; oscGain.gain.value = .35;
      noise.connect(filter); filter.connect(gain); osc.connect(oscGain); oscGain.connect(gain); noise.start(when); noise.stop(when + duration + .02); osc.start(when); osc.stop(when + duration + .02); sources.push(noise, osc);
    } else if (type === 'hat') {
      const noise = c.createBufferSource(), filter = c.createBiquadFilter(); noise.buffer = this.noiseBuffer; filter.type = 'highpass'; filter.frequency.value = d.hatTune; noise.connect(filter); filter.connect(gain); noise.start(when); noise.stop(when + duration + .02); sources.push(noise);
    } else {
      const osc = c.createOscillator(); osc.type = 'triangle'; osc.frequency.setValueAtTime(d.percTune * 1.5, when); osc.frequency.exponentialRampToValueAtTime(d.percTune, when + .04); osc.connect(gain); osc.start(when); osc.stop(when + duration + .02); sources.push(osc);
    }
    gain.connect(pan); pan.connect(this.preMaster); const send = c.createGain(); send.gain.value = this.config.space.reverb * .25; pan.connect(send); send.connect(this.reverb); if (this.config.space.enabled) pan.connect(this.earlyDelay);
    this.activeOneShots++;
    if (sources[0]) sources[0].onended = () => {this.activeOneShots = Math.max(0, this.activeOneShots - 1); try {sources.forEach(s => s.disconnect()); gain.disconnect(); pan.disconnect(); send.disconnect();} catch {}};
    return {audible: true, scheduledAudioTime: when, plannedAudioTime: planned, lateMs: Math.max(0, (c.currentTime - planned) * 1000)};
  }
  getTelemetry(engine, features = null) {
    const sound = engine.renderers().sound, p = this.config.synth, d = this.config.drums, sp = this.config.space, source = this.spatialSource('body', sound);
    return {rms: features?.rms || 0, peak: features?.peak || 0, centroid: features?.centroid || 0, flatness: features?.flatness || 0, pitch: features?.pitch || 0, confidence: features?.confidence || 0,
      cutoffHz: sound.cutoffHz, resonance: sound.resonance, fmIndex: sound.fmIndex, fmRatio: p.fmRatio, attack: sound.attack, decay: p.decay, sustain: p.sustain, release: sound.release, harmonics: sound.harmonics, detune: p.detune, pitchBendCents: sound.pitchBendCents, motionRate: sound.motionRate, roughness: sound.roughness, deformation: sound.deformation, lightness: engine.renderers().visual.L, chroma: engine.renderers().visual.C, linkStrength: this.config.linkStrength, dispersion: sound.dispersion, elasticity: sound.elasticity, partialSkew: sound.partialSkew, air: sound.air, body: sound.body, noiseCenter: sound.noiseCenter, transmission: sound.transmission, desaturate: sound.desaturate,
      voiceCount: sound.voiceCount, oneShots: this.activeOneShots, frequencies: sound.chord, masterGain: this.targetMaster(), drive: p.drive, limiter: p.limiter, pan: sound.pan,
      azimuth: source.azimuth, elevation: source.elevation, distance: source.distance, direct: sp.direct, reverbSend: this.effectiveReverb(sound), early: sp.early, roomSize: sp.roomSize,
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

class Transport {
  constructor(engine, audio, store, config, onVisualEvent) { this.engine = engine; this.audio = audio; this.store = store; this.config = config; this.onVisualEvent = onVisualEvent; this.playing = true; this.queue = []; this.reset(); }
  reset() { this.nextBeat = 0; this.nextBeatTime = 0; this.ou = 0; this.queue = []; }
  tap() { this.nextBeat = Math.ceil(this.engine.phase); this.nextBeatTime = this.engine.time; }
  eventSound(at, beat, kind = 'pulse') {
    const render = this.engine.renderers(), c = this.config, notes = CHORDS[c.chord].notes, midi = c.rootMidi + 12 + notes[Math.floor(randomEvent(c.seed, beat, 'note') * notes.length)];
    const event = {at, beat, kind, midi, pan: render.sound.pan, gain: .65 + render.sound.activity * .45}, result = this.audio.playEvent(event, render.sound);
    const logged = this.store.log('sound', kind === 'recall' ? 'motif_recall' : 'voice_onset', at, {origin: kind === 'touch' ? 'user' : 'internal_clock', plannedAudioTime: result.plannedAudioTime ?? null, scheduledAudioTime: result.scheduledAudioTime, audible: result.audible, payload: {beat, voice: kind, midi, frequencyHz: midiHz(midi), pan: event.pan, gain: event.gain, cutoffHz: render.sound.cutoffHz, fmIndex: render.sound.fmIndex, pitchBendCents: render.sound.pitchBendCents, lateMs: result.lateMs || 0, mutedReason: result.audible ? null : (this.audio.ready ? 'muted_or_visual_condition' : 'audio_not_enabled'), clockMode: this.audio.clockMode}});
    if (c.condition !== 'audio') this.queue.push({at, kind, parentEventId: logged.eventId, midi, pan: event.pan}); return logged;
  }
  scheduleDrums(period, beat, jitter) {
    const d = this.config.drums; if (!d.enabled) return;
    for (let step = 0; step < 4; step++) {
      const index = (beat * 4 + step) % 16, at = Math.max(0, this.nextBeatTime + step * period / 4 + (step % 2 ? period / 4 * d.swing * .5 : 0) + jitter * .15);
      for (const track of ['kick', 'snare', 'hat', 'perc']) {
        if (!d.steps[track][index] || randomEvent(this.config.seed, `${beat}:${index}`, `drum_${track}`) > d.density) continue;
        const result = this.audio.playDrum(track, at), logged = this.store.log('sound', `drum_${track}`, at, {origin: 'step_sequencer', plannedAudioTime: result.plannedAudioTime ?? null, scheduledAudioTime: result.scheduledAudioTime, audible: result.audible, payload: {beat, step: index, track, frequencyHz: track === 'kick' ? d.kickTune : track === 'snare' ? d.snareTune : track === 'hat' ? d.hatTune : d.percTune, swing: d.swing, lateMs: result.lateMs || 0}});
        if (this.config.condition !== 'audio') this.queue.push({at, kind: 'drum', track, parentEventId: logged.eventId});
      }
    }
  }
  tick() {
    if (!this.playing) return;
    this.audio.syncClock(this.engine.time);
    if (this.nextBeatTime < this.engine.time - .5) {this.nextBeat = Math.ceil(this.engine.phase); this.nextBeatTime = this.engine.time + .03; this.store.log('state', 'transport_resync', this.engine.time, {origin: 'system', payload: {reason: 'late_or_background'}});}
    let safety = 0;
    while (this.nextBeatTime < this.engine.time + .12 && safety++ < 8) {
      const beat = this.nextBeat, period = 60 / this.config.bpm; let jitter = 0;
      if (this.config.noiseModel === 'white') jitter = (randomEvent(this.config.seed, beat, 'timing') * 2 - 1) * this.config.noiseLevel * .075;
      if (this.config.noiseModel === 'ou') {const u = Math.max(1e-8, randomEvent(this.config.seed, beat, 'ou_u')), v = randomEvent(this.config.seed, beat, 'ou_v'), gaussian = Math.sqrt(-2 * Math.log(u)) * Math.cos(Math.PI * 2 * v); this.ou = this.ou * .86 + gaussian * Math.sqrt(1 - .86 ** 2); jitter = clamp(this.ou * this.config.noiseLevel * .032, -.12, .12);}
      const at = Math.max(0, this.nextBeatTime + jitter), render = this.engine.renderers(), gate = randomEvent(this.config.seed, beat, 'gate') < render.sound.pulseDensity, sceneAllows = this.config.scene !== 'growth' || beat % 2 === 0 || render.sound.voiceCount > 3;
      if (!this.config.drums.enabled && gate && sceneAllows) this.eventSound(at, beat, this.config.scene === 'growth' ? 'texture' : 'pulse');
      else if (this.config.condition !== 'audio') this.queue.push({at, kind: 'pulse', parentEventId: null, gain: .35});
      this.scheduleDrums(period, beat, jitter);
      if (this.config.scene === 'memory' && this.config.condition !== 'independent' && beat > 0 && beat % 8 === 4) {
        const recall = this.engine.recall(beat);
        if (recall) {
          const event = {at, beat, kind: 'recall', midi: recall.midi, pan: recall.memory.x, gain: recall.gain, transform: recall.transform}, result = this.audio.playEvent(event, render.sound);
          const logged = this.store.log('sound', 'motif_recall', at, {origin: 'history', parentEventId: recall.parentEventId, plannedAudioTime: result.plannedAudioTime ?? null, scheduledAudioTime: result.scheduledAudioTime, audible: result.audible, payload: {beat, transform: recall.transform, sourceMemoryId: recall.memory.id, midi: recall.midi, frequencyHz: midiHz(recall.midi), pan: recall.memory.x, gain: recall.gain, lateMs: result.lateMs || 0}});
          if (this.config.condition !== 'audio') this.queue.push({at, kind: 'recall', parentEventId: logged.eventId, sourceEventId: recall.parentEventId, x: recall.memory.x, y: recall.memory.y, transform: recall.transform});
        }
      }
      this.nextBeat++; this.nextBeatTime += period;
    }
  }
  respond(memory, inputEvent) {
    const at = this.config.response === 'next' ? Math.max(this.engine.time, this.nextBeatTime) : this.engine.time, render = this.engine.renderers();
    const event = {at, beat: Math.floor(this.engine.phase), kind: 'touch', midi: memory.midi, pan: memory.x, gain: .9}, result = this.audio.playEvent(event, render.sound);
    const soundEvent = this.store.log('sound', 'touch_response', at, {origin: 'user', parentEventId: inputEvent.eventId, plannedAudioTime: result.plannedAudioTime ?? null, scheduledAudioTime: result.scheduledAudioTime, audible: result.audible, payload: {midi: memory.midi, frequencyHz: midiHz(memory.midi), pan: memory.x, gain: .9, responseMode: this.config.response, soaMs: this.config.soaMs, lateMs: result.lateMs || 0, mutedReason: result.audible ? null : (this.audio.ready ? 'muted_or_visual_condition' : 'audio_not_enabled')}});
    this.queue.push({at, kind: 'touch', parentEventId: soundEvent.eventId, sourceEventId: inputEvent.eventId, x: memory.x, y: memory.y}); return soundEvent;
  }
  consume() { const due = this.queue.filter(e => e.at <= this.engine.time + .002); this.queue = this.queue.filter(e => e.at > this.engine.time + .002); return due; }
}

Object.assign(SL, {FeatureAnalyser, AudioEngine, Transport});
})();
