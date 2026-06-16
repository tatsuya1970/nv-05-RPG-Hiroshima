'use strict';
/* ヒロシマクエスト — サウンド
 * Web Audio API で生成するチップチューンBGM＋効果音。音源ファイル不要。
 * ブラウザの自動再生制限のため、最初のキー入力で unlock() してから鳴らす。
 *   - フィールドBGM(playField) / 戦闘BGM(startBattle) を常時ループ＆切替
 *   - sfx(name) で戦闘・イベントの効果音を再生
 */

var Sound = (function () {
  const EIGHTH = 0.2;        // 8分音符
  const LOOP = EIGHTH * 32;  // 4小節ループ
  const f = n => 440 * Math.pow(2, (n - 69) / 12); // MIDIノート→周波数

  /* --- 戦闘トラック: イ短調の駆け足 --- */
  const B_BASS = [
    33, 45, 33, 45, 33, 45, 31, 43,
    29, 41, 29, 41, 31, 43, 28, 40,
    33, 45, 33, 45, 33, 45, 31, 43,
    34, 46, 34, 46, 28, 40, 28, 28,
  ];
  const B_LEAD = [
    69, 72, 71, 69, 76,  0, 74, 72,
    71,  0, 68,  0, 69, 71, 72, 74,
    76,  0, 72, 69, 77, 76, 74, 72,
    71, 72, 74, 71, 68,  0, 64,  0,
  ];
  /* --- フィールドトラック: ニ長調の勇壮な序曲マーチ(ドラクエ風) --- */
  const F_BASS = [
    38, 0, 45, 0, 38, 0, 45, 0,   // D
    38, 0, 45, 0, 38, 0, 42, 0,   // D
    47, 0, 42, 0, 43, 0, 38, 0,   // Bm→G
    45, 0, 40, 0, 45, 0, 38, 0,   // A→D
  ];
  const F_LEAD = [
    74, 0, 69, 74, 78, 0, 76, 74, // 勇ましい上昇のファンファーレ
    73, 0, 71, 73, 74, 0,  0,  0,
    71, 73, 74, 76, 78, 0, 79, 78, // 高揚していく旋律
    76, 74, 73, 71, 74, 0,  0,  0, // 凱旋のカデンツ
  ];
  const F_HARM = [ // 各小節の頭で和音をのばす厚み(管楽器パッド)
    66, 0, 0, 0, 0, 0, 0, 0,
    69, 0, 0, 0, 0, 0, 0, 0,
    71, 0, 0, 0, 0, 0, 0, 0,
    69, 0, 0, 0, 0, 0, 0, 0,
  ];

  const BATTLE = { bass: B_BASS, lead: B_LEAD, harm: null,
                   bassType: 'sawtooth', leadType: 'square', harmType: 'triangle',
                   bassVol: 0.30, leadVol: 0.13, harmVol: 0,
                   eighth: EIGHTH, drums: 'battle' };
  const FIELD  = { bass: F_BASS, lead: F_LEAD, harm: F_HARM,
                   bassType: 'triangle', leadType: 'square', harmType: 'triangle',
                   bassVol: 0.26, leadVol: 0.16, harmVol: 0.08,
                   eighth: 0.26, drums: 'march' }; // ゆったり堂々とした行進テンポ

  let ctx = null, master = null, sfxGain = null, noiseBuf = null;
  let musicGain = null, timer = null, loopAt = 0, curTrack = null;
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
        sfxGain = ctx.createGain();   // 効果音はBGMのフェードに影響されない別系統
        sfxGain.gain.value = 0.9;
        sfxGain.connect(master);
        noiseBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.2), ctx.sampleRate);
        const d = noiseBuf.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      } catch (e) { ctx = null; return; }
    }
    if (ctx.state === 'suspended') ctx.resume();
  }

  /* --- 基本波形(dest にミックス) --- */
  function tone(dest, t, freq, dur, type, vol) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest);
    o.start(t); o.stop(t + dur + 0.02);
  }

  function noise(dest, t, dur, vol) {
    const s = ctx.createBufferSource();
    s.buffer = noiseBuf;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(g); g.connect(dest);
    s.start(t); s.stop(t + dur + 0.02);
  }

  function kick(dest, t) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(45, t + 0.1);
    g.gain.setValueAtTime(0.9, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    o.connect(g); g.connect(dest);
    o.start(t); o.stop(t + 0.14);
  }

  /* ピッチを滑らかに動かす単発音(効果音用) */
  function sweep(t, type, fromHz, toHz, dur, vol) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(fromHz, t);
    o.frequency.exponentialRampToValueAtTime(toHz, t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(sfxGain);
    o.start(t); o.stop(t + dur + 0.02);
  }

  /* --- BGM --- */
  function scheduleTrack(tr, t0) {
    const n = tr.bass.length, e = tr.eighth;
    for (let i = 0; i < n; i++) {
      const t = t0 + i * e;
      if (tr.bass[i]) tone(musicGain, t, f(tr.bass[i]), e * 0.9, tr.bassType, tr.bassVol);
      if (tr.lead[i]) tone(musicGain, t, f(tr.lead[i]), e * 0.85, tr.leadType, tr.leadVol);
      if (tr.harm && tr.harm[i]) tone(musicGain, t, f(tr.harm[i]), e * 6, tr.harmType, tr.harmVol); // のばしの和音
      if (tr.drums === 'battle') {
        noise(musicGain, t, 0.03, 0.10);                      // ハイハット
        if (i % 8 === 0 || i % 8 === 4) kick(musicGain, t);   // キック
        if (i % 8 === 2 || i % 8 === 6) noise(musicGain, t, 0.09, 0.35); // スネア
      } else if (tr.drums === 'march') {
        if (i % 4 === 0) kick(musicGain, t);                  // 行進のキック(各拍)
        if (i % 8 === 4) noise(musicGain, t, 0.07, 0.22);     // バックビートのスネア
        if (i % 2 === 1) noise(musicGain, t, 0.02, 0.04);     // 軽いハット
      } else if (tr.drums === 'field') {
        if (i % 4 === 2) noise(musicGain, t, 0.025, 0.05);    // 軽いハット
        if (i % 16 === 0) kick(musicGain, t);                 // 控えめキック
      }
    }
  }

  function stopScheduling() { if (timer) { clearInterval(timer); timer = null; } }

  function fadeOut(g, tc) {
    if (!g) return;
    g.gain.setTargetAtTime(0.0001, ctx.currentTime, tc);
    setTimeout(() => { try { g.disconnect(); } catch (e) {} }, 500);
  }

  function startMusic(track) {
    if (!ctx || ctx.state !== 'running') return; // ユーザー操作で unlock されるまで待つ
    if (curTrack === track && timer) return;     // 既に同じ曲が流れている
    stopScheduling();
    fadeOut(musicGain, 0.05);                     // 旧トラックを素早くフェード
    curTrack = track;
    musicGain = ctx.createGain();
    musicGain.gain.value = 1;
    musicGain.connect(master);
    const loopLen = track.eighth * track.bass.length;
    loopAt = ctx.currentTime + 0.05;
    const tick = () => {
      while (loopAt < ctx.currentTime + 1.0) {
        scheduleTrack(track, loopAt);
        loopAt += loopLen;
      }
    };
    tick();
    timer = setInterval(tick, 300);
  }

  function playField() { startMusic(FIELD); }
  function startBattle() { startMusic(BATTLE); }

  function stopMusic() {
    stopScheduling();
    curTrack = null;
    if (ctx && musicGain) { fadeOut(musicGain, 0.06); musicGain = null; }
  }

  /* --- 効果音 --- */
  function sfx(name) {
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    switch (name) {
      case 'encounter': // 敵出現: 警報のような上昇＋ヒット
        tone(sfxGain, t,        f(72), 0.08, 'square', 0.5);
        tone(sfxGain, t + 0.09, f(79), 0.08, 'square', 0.5);
        tone(sfxGain, t + 0.18, f(84), 0.16, 'square', 0.5);
        noise(sfxGain, t + 0.18, 0.18, 0.4);
        break;
      case 'attack': // 通常攻撃: 激しい振り抜き
        noise(sfxGain, t, 0.18, 0.95);                 // 大きく鋭い斬撃ノイズ
        sweep(t, 'sawtooth', f(100), f(34), 0.20, 0.6); // 鋭く深い下降
        tone(sfxGain, t, f(33), 0.14, 'square', 0.6);  // 重い低音の衝撃
        noise(sfxGain, t + 0.05, 0.12, 0.6);           // 追い打ちの一撃
        tone(sfxGain, t + 0.02, f(90), 0.05, 'square', 0.4); // 金属的なヒット感
        break;
      case 'hit': // 命中: 強い衝撃
        noise(sfxGain, t, 0.14, 0.9);
        kick(sfxGain, t);
        tone(sfxGain, t, f(45), 0.14, 'square', 0.55);
        tone(sfxGain, t, f(33), 0.16, 'sawtooth', 0.45);
        break;
      case 'hurt': // 被弾: 下降するうなり
        sweep(t, 'sawtooth', f(55), f(36), 0.25, 0.5);
        noise(sfxGain, t, 0.08, 0.3);
        break;
      case 'heal': // 回復: 上昇アルペジオ
        [69, 73, 76, 81].forEach((n, i) => tone(sfxGain, t + i * 0.06, f(n), 0.18, 'sine', 0.4));
        break;
      case 'skill': // 必殺技: まばゆい一撃
        tone(sfxGain, t,        f(84), 0.05, 'square', 0.5);
        tone(sfxGain, t + 0.05, f(88), 0.05, 'square', 0.5);
        noise(sfxGain, t + 0.02, 0.22, 0.5);
        sweep(t, 'sawtooth', f(96), f(48), 0.25, 0.4);
        break;
      case 'win': // 勝利ファンファーレ
        [72, 76, 79, 84].forEach((n, i) => tone(sfxGain, t + i * 0.12, f(n), 0.16, 'square', 0.45));
        break;
      case 'levelup': // レベルアップ: 上昇チャイム
        [72, 74, 76, 77, 79].forEach((n, i) => tone(sfxGain, t + i * 0.07, f(n), 0.2, 'triangle', 0.4));
        break;
      case 'flee': // 逃走: 上昇する口笛
        sweep(t, 'sine', f(60), f(96), 0.20, 0.4);
        break;
      case 'lose': // 敗北: 下降する哀しい音
        [60, 57, 53, 48].forEach((n, i) => tone(sfxGain, t + i * 0.14, f(n), 0.3, 'triangle', 0.4));
        break;
      case 'select': // カーソル移動
        tone(sfxGain, t, f(84), 0.05, 'square', 0.3);
        break;
      case 'beating': // 袋叩き: 連打の衝撃
        for (let k = 0; k < 5; k++) {
          const tt = t + k * 0.12;
          noise(sfxGain, tt, 0.09, 0.6);
          kick(sfxGain, tt);
          tone(sfxGain, tt, f(45 + (k % 3) * 3), 0.08, 'square', 0.35);
        }
        break;
    }
  }

  function toggleMute() {
    muted = !muted;
    if (master) master.gain.value = muted ? 0 : 0.16;
    return muted;
  }

  return { unlock, playField, startBattle, stopMusic, sfx, toggleMute, isMuted: () => muted };
})();
