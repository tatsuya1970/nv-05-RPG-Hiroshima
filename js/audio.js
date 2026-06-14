'use strict';
/* ヒロシマクエスト — サウンド
 * Web Audio API で生成するチップチューン戦闘BGM。音源ファイル不要。
 * ブラウザの自動再生制限のため、最初のキー入力で unlock() してから鳴らす。
 */

var Sound = (function () {
  const EIGHTH = 0.2;        // 150BPM の8分音符
  const LOOP = EIGHTH * 32;  // 4小節ループ
  const f = n => 440 * Math.pow(2, (n - 69) / 12); // MIDIノート→周波数

  /* イ短調(+G#の緊張音)の駆け足ベースライン */
  const BASS = [
    33, 45, 33, 45, 33, 45, 31, 43,
    29, 41, 29, 41, 31, 43, 28, 40,
    33, 45, 33, 45, 33, 45, 31, 43,
    34, 46, 34, 46, 28, 40, 28, 28,
  ];
  /* 切り込むリードフレーズ(0は休符) */
  const LEAD = [
    69, 72, 71, 69, 76,  0, 74, 72,
    71,  0, 68,  0, 69, 71, 72, 74,
    76,  0, 72, 69, 77, 76, 74, 72,
    71, 72, 74, 71, 68,  0, 64,  0,
  ];

  let ctx = null, master = null, noiseBuf = null;
  let musicGain = null, timer = null, loopAt = 0;
  let muted = false;

  function unlock() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try {
        ctx = new AC();
        master = ctx.createGain();
        master.gain.value = muted ? 0 : 0.16;
        master.connect(ctx.destination);
        noiseBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.2), ctx.sampleRate);
        const d = noiseBuf.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      } catch (e) { ctx = null; return; }
    }
    if (ctx.state === 'suspended') ctx.resume();
  }

  function tone(t, freq, dur, type, vol) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(musicGain);
    o.start(t); o.stop(t + dur + 0.02);
  }

  function noise(t, dur, vol) {
    const s = ctx.createBufferSource();
    s.buffer = noiseBuf;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(g); g.connect(musicGain);
    s.start(t); s.stop(t + dur + 0.02);
  }

  function kick(t) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(45, t + 0.1);
    g.gain.setValueAtTime(0.9, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    o.connect(g); g.connect(musicGain);
    o.start(t); o.stop(t + 0.14);
  }

  function scheduleLoop(t0) {
    for (let i = 0; i < 32; i++) {
      const t = t0 + i * EIGHTH;
      if (BASS[i]) tone(t, f(BASS[i]), EIGHTH * 0.9, 'sawtooth', 0.30);
      if (LEAD[i]) tone(t, f(LEAD[i]), EIGHTH * 0.8, 'square', 0.13);
      noise(t, 0.03, 0.10);                                   // ハイハット
      if (i % 8 === 0 || i % 8 === 4) kick(t);                // キック(1・3拍)
      if (i % 8 === 2 || i % 8 === 6) noise(t, 0.09, 0.35);   // スネア(2・4拍)
    }
  }

  function startBattle() {
    unlock();
    if (!ctx || timer) return;
    musicGain = ctx.createGain();
    musicGain.gain.value = 1;
    musicGain.connect(master);
    loopAt = ctx.currentTime + 0.05;
    const tick = () => {
      while (loopAt < ctx.currentTime + 1.0) {
        scheduleLoop(loopAt);
        loopAt += LOOP;
      }
    };
    tick();
    timer = setInterval(tick, 300);
  }

  function stopMusic() {
    if (timer) { clearInterval(timer); timer = null; }
    if (ctx && musicGain) {
      const g = musicGain;
      g.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.06); // フェードアウト
      setTimeout(() => { try { g.disconnect(); } catch (e) {} }, 500);
      musicGain = null;
    }
  }

  function toggleMute() {
    muted = !muted;
    if (master) master.gain.value = muted ? 0 : 0.16;
    return muted;
  }

  return { unlock, startBattle, stopMusic, toggleMute, isMuted: () => muted };
})();
