/**
 * SkyThunder 2.5D — 高臨場感 Web Audio API 音效與交響電子 BGM 引擎
 * 具備動態壓縮防爆音、空間回聲、多層次街機爆炸、FM 電漿電弧，
 * 並支援交響電子合成 BGM 或選配外部 MP3/OGG 音軌。
 */

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.compressor = null;
    this.masterGain = null;
    this.sfxGain = null;
    this.bgmGain = null;
    this.delayNode = null;
    this.delayFeedback = null;

    this.muted = false;
    this.paused = false;
    this.unlocked = false;

    this.bgmMode = 'none'; // 'none' | 'stage' | 'boss'
    this.bgmTimer = null;
    this.stepIndex = 0;

    // 外部音軌選配（若使用者想換成 MP3/OGG 只要呼叫 setExternalTracks）
    this.externalTracks = { stage: null, boss: null };
    this.externalAudioEl = null;

    // 節流計時
    this.lastShotTime = 0;
    this.lastHitTime = 0;
    this.lastPlasmaTime = 0;

    this.noiseBuffer = null;
  }

  init() {
    if (this.ctx) {
      if (!this.paused && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      this.unlocked = true;
      return;
    }

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();

    // 動態壓縮器：讓高密度爆炸與交響銅管並存時震撼飽滿且不破音
    this.compressor = this.ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -16;
    this.compressor.knee.value = 18;
    this.compressor.ratio.value = 6;
    this.compressor.attack.value = 0.004;
    this.compressor.release.value = 0.16;

    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : 0.78;
    this.compressor.connect(this.masterGain);
    this.masterGain.connect(this.ctx.destination);

    // 空間感短延遲回聲（供銅管旋律與爆炸尾韻使用）
    this.delayNode = this.ctx.createDelay(0.5);
    this.delayNode.delayTime.value = 0.16;
    this.delayFeedback = this.ctx.createGain();
    this.delayFeedback.gain.value = 0.24;
    const delayFilter = this.ctx.createBiquadFilter();
    delayFilter.type = 'lowpass';
    delayFilter.frequency.value = 2200;

    this.delayNode.connect(delayFilter);
    delayFilter.connect(this.delayFeedback);
    this.delayFeedback.connect(this.delayNode);
    delayFilter.connect(this.compressor);

    this.sfxGain = this.ctx.createGain();
    this.sfxGain.gain.value = 0.72;
    this.sfxGain.connect(this.compressor);

    this.bgmGain = this.ctx.createGain();
    this.bgmGain.gain.value = 0.36;
    this.bgmGain.connect(this.compressor);
    this.bgmGain.connect(this.delayNode);

    // 2 秒高品質白噪音 Buffer
    const bufferSize = this.ctx.sampleRate * 2.0;
    this.noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    this.unlocked = true;
  }

  /**
   * 選配：載入外部 MP3/OGG 音軌取代內建合成 BGM
   */
  setExternalTracks(stageUrl, bossUrl) {
    this.externalTracks.stage = stageUrl || null;
    this.externalTracks.boss = bossUrl || null;
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.78, this.ctx.currentTime, 0.03);
    }
    if (this.externalAudioEl) {
      this.externalAudioEl.muted = muted;
    }
  }

  /**
   * 遊戲暫停／恢復時立即靜音暫停或恢復所有音效與 BGM
   */
  setSuspended(suspended) {
    this.paused = Boolean(suspended);
    if (this.externalAudioEl) {
      if (this.paused) this.externalAudioEl.pause();
      else if (this.bgmMode !== 'none' && !this.muted) this.externalAudioEl.play().catch(() => {});
    }
    if (!this.ctx) return;
    if (this.paused) {
      if (this.masterGain) this.masterGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.015);
      if (this.ctx.state === 'running') this.ctx.suspend().catch(() => {});
    } else {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      if (this.masterGain) this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.78, this.ctx.currentTime, 0.02);
    }
  }

  toggleMute() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  /* ================== 高臨場感戰鬥與武器音效 ================== */

  playShot(weaponType) {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    if (now - this.lastShotTime < 0.052) return;
    this.lastShotTime = now;

    if (weaponType === 'red') {
      // 火神砲：雙層機械撞擊 + 高能脈衝
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(620 + Math.random() * 70, now);
      osc.frequency.exponentialRampToValueAtTime(135, now + 0.055);
      gain.gain.setValueAtTime(0.15, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.065);
    } else if (weaponType === 'blue') {
      // 藍直線雷射：清脆高頻雷射貫穿 + 泛音
      const osc = this.ctx.createOscillator();
      const osc2 = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc2.type = 'sine';
      osc.frequency.setValueAtTime(1480, now);
      osc.frequency.exponentialRampToValueAtTime(360, now + 0.095);
      osc2.frequency.setValueAtTime(2200, now);
      osc2.frequency.exponentialRampToValueAtTime(680, now + 0.08);
      gain.gain.setValueAtTime(0.16, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
      osc.connect(gain);
      osc2.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(now);
      osc2.start(now);
      osc.stop(now + 0.105);
      osc2.stop(now + 0.105);
    }
  }

  playPlasmaHum() {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    if (now - this.lastPlasmaTime < 0.11) return;
    this.lastPlasmaTime = now;

    // FM 調變電漿高壓電弧聲
    const carrier = this.ctx.createOscillator();
    const mod = this.ctx.createOscillator();
    const modGain = this.ctx.createGain();
    const gain = this.ctx.createGain();

    const base = 260 + Math.random() * 80;
    carrier.type = 'sawtooth';
    carrier.frequency.setValueAtTime(base, now);
    carrier.frequency.linearRampToValueAtTime(base * 1.35, now + 0.1);

    mod.type = 'sine';
    mod.frequency.setValueAtTime(55 + Math.random() * 25, now);
    modGain.gain.setValueAtTime(140, now);

    gain.gain.setValueAtTime(0.095, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.115);

    mod.connect(modGain);
    modGain.connect(carrier.frequency);
    carrier.connect(gain);
    gain.connect(this.sfxGain);

    carrier.start(now);
    mod.start(now);
    carrier.stop(now + 0.12);
    mod.stop(now + 0.12);
  }

  playMissile() {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(210, now);
    osc.frequency.exponentialRampToValueAtTime(640, now + 0.085);
    gain.gain.setValueAtTime(0.085, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  playHit() {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    if (now - this.lastHitTime < 0.038) return;
    this.lastHitTime = now;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(1040, now);
    osc.frequency.exponentialRampToValueAtTime(310, now + 0.034);
    gain.gain.setValueAtTime(0.075, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.038);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.042);
  }

  /**
   * 多層次街機爆炸聲（低頻衝擊 + 中頻火球轟鳴 + 高頻金屬碎裂）
   */
  playExplosion(size = 'small') {
    if (!this.ctx || this.muted || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const dur = size === 'boss' ? 1.15 : size === 'large' ? 0.65 : size === 'medium' ? 0.4 : 0.24;
    const vol = size === 'boss' ? 0.65 : size === 'large' ? 0.46 : size === 'medium' ? 0.3 : 0.2;
    const cutoff = size === 'boss' ? 820 : size === 'large' ? 1150 : 1650;

    // 1. 低通主爆破噪音
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff, now);
    filter.frequency.exponentialRampToValueAtTime(85, now + dur);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);
    if (size === 'boss' || size === 'large') {
      gain.connect(this.delayNode);
    }
    src.start(now);
    src.stop(now + dur + 0.03);

    // 2. 次低頻震波（Sub Punch）
    const sub = this.ctx.createOscillator();
    const subGain = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(size === 'boss' ? 125 : 170, now);
    sub.frequency.exponentialRampToValueAtTime(28, now + dur * 0.85);
    subGain.gain.setValueAtTime(vol * 1.05, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + dur * 0.9);
    sub.connect(subGain);
    subGain.connect(this.sfxGain);
    sub.start(now);
    sub.stop(now + dur);

    // 3. 大爆炸額外金屬脆響層
    if (size === 'large' || size === 'boss') {
      const crack = this.ctx.createBufferSource();
      crack.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2400, now);
      bp.Q.value = 1.6;
      const cg = this.ctx.createGain();
      cg.gain.setValueAtTime(vol * 0.42, now);
      cg.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      crack.connect(bp);
      bp.connect(cg);
      cg.connect(this.sfxGain);
      crack.start(now);
      crack.stop(now + 0.2);
    }
  }

  playBombLaunch() {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(300, now);
    osc.frequency.exponentialRampToValueAtTime(980, now + 0.54);
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.58);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    gain.connect(this.delayNode);
    osc.start(now);
    osc.stop(now + 0.6);
  }

  playBombClusterBurst() {
    if (!this.ctx || this.muted) return;
    this.playExplosion('large');
  }

  playPickup(isPowerup = true) {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = isPowerup ? [523.25, 659.25, 783.99, 1046.5] : [659.25, 987.77];
    notes.forEach((freq, idx) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      const t = now + idx * 0.05;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.22, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      gain.connect(this.delayNode);
      osc.start(t);
      osc.stop(t + 0.17);
    });
  }

  playSelect() {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(680, now);
    osc.frequency.exponentialRampToValueAtTime(1020, now + 0.07);
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.085);
  }

  playWarning() {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    for (let i = 0; i < 3; i++) {
      const t = now + i * 0.45;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(440, t);
      osc.frequency.linearRampToValueAtTime(660, t + 0.22);
      osc.frequency.linearRampToValueAtTime(440, t + 0.4);
      gain.gain.setValueAtTime(0.24, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.43);
    }
  }

  /* ================== 交響／史詩電子 BGM 合成器 ================== */

  startBGM(mode = 'stage') {
    if (!this.ctx) return;
    if (this.bgmMode === mode && (this.bgmTimer || this.externalAudioEl)) return;
    this.stopBGM();
    this.bgmMode = mode;

    // 若使用者有設定外部 MP3/OGG 音軌則優先播放
    const extUrl = this.externalTracks[mode];
    if (extUrl) {
      this.externalAudioEl = new Audio(extUrl);
      this.externalAudioEl.loop = true;
      this.externalAudioEl.volume = 0.55;
      this.externalAudioEl.muted = this.muted;
      this.externalAudioEl.play().catch(() => {});
      return;
    }

    this.stepIndex = 0;
    const stepMs = mode === 'boss' ? 92 : 106;
    this.bgmTimer = window.setInterval(() => {
      if (!this.ctx || this.muted || this.ctx.state !== 'running') return;
      if (this.bgmMode === 'stage') {
        this._stepStageBGM(this.stepIndex++);
      } else if (this.bgmMode === 'boss') {
        this._stepBossBGM(this.stepIndex++);
      }
    }, stepMs);
  }

  stopBGM() {
    if (this.bgmTimer) {
      clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
    if (this.externalAudioEl) {
      this.externalAudioEl.pause();
      this.externalAudioEl = null;
    }
    this.bgmMode = 'none';
  }

  _midiToFreq(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  _playSynthVoice(midi, duration, type, vol, cutoff = 2800, detune = 0) {
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(this._midiToFreq(midi), now);
    osc.detune.value = detune;

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff, now);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.bgmGain);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  _playKick() {
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(150, now);
    osc.frequency.exponentialRampToValueAtTime(36, now + 0.11);
    gain.gain.setValueAtTime(0.48, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(gain);
    gain.connect(this.bgmGain);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  _playSnare() {
    if (!this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1350;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.2, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    src.connect(hp);
    hp.connect(gain);
    gain.connect(this.bgmGain);
    src.start(now);
    src.stop(now + 0.11);
  }

  _playHiHat(open = false) {
    if (!this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 6200;
    const gain = this.ctx.createGain();
    const dur = open ? 0.09 : 0.032;
    gain.gain.setValueAtTime(open ? 0.09 : 0.055, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(hp);
    hp.connect(gain);
    gain.connect(this.bgmGain);
    src.start(now);
    src.stop(now + dur + 0.01);
  }

  /**
   * 關卡交響電子 BGM：D 小調英雄進行曲（加入 Hi-Hat、電子琶音與雙層銅管合唱）
   */
  _stepStageBGM(step) {
    const barStep = step % 64;

    if (barStep % 4 === 0) this._playKick();
    if (barStep % 8 === 4) this._playSnare();
    if (barStep % 2 === 1) this._playHiHat(barStep % 8 === 7);

    const roots = [38, 34, 36, 33]; // Dm -> Bb -> C -> A
    const chords = [
      [62, 65, 69],
      [58, 62, 65],
      [60, 64, 67],
      [57, 61, 64],
    ];
    const chordIdx = Math.floor(barStep / 16);
    const root = roots[chordIdx];

    // 八分推進貝斯
    if (barStep % 2 === 0) {
      const octaveShift = barStep % 4 === 2 ? 12 : 0;
      this._playSynthVoice(root + octaveShift, 0.16, 'sawtooth', 0.24, 980);
    }

    // 16 分音符史詩電子琶音（Arpeggio）
    const arpNote = chords[chordIdx][barStep % 3] + (barStep % 6 >= 3 ? 12 : 0);
    this._playSynthVoice(arpNote, 0.09, 'triangle', 0.065, 3400);

    // 交響弦樂寬廣墊音
    if (barStep % 16 === 0) {
      chords[chordIdx].forEach((n) => {
        this._playSynthVoice(n, 1.58, 'sawtooth', 0.075, 1750, 7);
        this._playSynthVoice(n, 1.58, 'sawtooth', 0.065, 1750, -7);
      });
    }

    // 英雄式銅管主旋律
    const leadPattern = [
      74, 0, 74, 77, 81, 0, 79, 77, 76, 0, 74, 0, 72, 0, 74, 0,
      70, 0, 70, 74, 77, 0, 76, 74, 72, 0, 74, 0, 76, 0, 0, 0,
      72, 0, 72, 76, 79, 0, 77, 76, 74, 0, 72, 0, 76, 0, 79, 0,
      81, 0, 79, 77, 76, 0, 74, 73, 74, 0, 0, 0, 69, 0, 73, 0,
    ];
    const leadNote = leadPattern[barStep];
    if (leadNote > 0) {
      this._playSynthVoice(leadNote, 0.23, 'sawtooth', 0.16, 3600, 6);
      this._playSynthVoice(leadNote, 0.23, 'sawtooth', 0.11, 3600, -6);
      this._playSynthVoice(leadNote - 12, 0.23, 'square', 0.07, 1900);
    }
  }

  /**
   * Boss 戰緊迫交響電子 BGM：E 小調高速雙踩＋銅管齊奏＋緊迫 Hi-Hat
   */
  _stepBossBGM(step) {
    const s = step % 32;

    if (s % 2 === 0) this._playKick();
    if (s % 4 === 2) this._playSnare();
    this._playHiHat(s % 4 === 3);

    const bassRiff = [
      40, 40, 43, 40, 45, 40, 43, 42,
      40, 40, 43, 40, 47, 46, 45, 43,
      36, 36, 39, 36, 43, 36, 41, 39,
      38, 38, 41, 38, 46, 45, 43, 42,
    ];
    this._playSynthVoice(bassRiff[s], 0.12, 'sawtooth', 0.25, 1200);

    const lead = [
      76, 0, 79, 0, 83, 82, 83, 0,
      79, 0, 76, 74, 76, 0, 0, 0,
      72, 0, 76, 0, 79, 78, 79, 0,
      81, 0, 83, 0, 86, 0, 83, 0,
    ];
    if (lead[s] > 0) {
      this._playSynthVoice(lead[s], 0.2, 'sawtooth', 0.18, 4000, 8);
      this._playSynthVoice(lead[s], 0.2, 'sawtooth', 0.13, 4000, -8);
      this._playSynthVoice(lead[s] - 12, 0.2, 'sawtooth', 0.1, 2200);
    }
  }
}
