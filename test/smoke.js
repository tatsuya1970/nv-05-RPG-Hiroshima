'use strict';
/* ヘッドレス・スモークテスト
 * Canvas / DOM をスタブ化してゲーム全編を自動プレイする。
 * 実行: node test/smoke.js
 */

const fs = require('fs');
const path = require('path');
const assert = require('assert');

/* ---------- DOM / Canvas スタブ ---------- */

const ctxStub = new Proxy({}, {
  get(target, prop) {
    if (prop === 'measureText') return s => ({ width: String(s).length * 17 });
    if (prop === 'createLinearGradient') return () => ({ addColorStop() {} });
    if (typeof target[prop] !== 'undefined') return target[prop];
    return () => {};
  },
  set(target, prop, v) { target[prop] = v; return true; },
});

const listeners = {};
const documentStub = {
  getElementById: () => ({ getContext: () => ctxStub, width: 640, height: 480 }),
  createElement: () => ({ width: 0, height: 0, getContext: () => ctxStub }),
  addEventListener: (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); },
};

let rafCb = null;
const sandbox = {
  window: {},
  requestAnimationFrame: cb => { rafCb = cb; },
};

/* ---------- スクリプト読み込み(連結して同一スコープで実行) ---------- */

const src = ['js/audio.js', 'js/sprites.js', 'js/data.js', 'js/battle.js', 'js/game.js']
  .map(f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8'))
  .join('\n;\n');

const run = new Function('window', 'document', 'requestAnimationFrame', src +
  '\nreturn { G, MAPS, Battle, ITEMS, ENEMIES, TILES, TILE, TRAM_STOPS, camera, yakuzaEvent, objectiveShort, objective, YAKUZA_GRID, YAKUZA_PAL, ENEMY_SPRITES, Sound,' +
  ' SPRITE_PARTS: { HERO_HEAD_D, HERO_HEAD_U, HERO_HEAD_S, HERO_BODY, HERO_BODY_S, HERO_LEGS_0, HERO_LEGS_1, HERO_LEGS_2, HERO_LEGS_S0, HERO_LEGS_S1 } };');
const { G, MAPS, Battle, ITEMS, ENEMIES, TILES, TILE, TRAM_STOPS, camera, yakuzaEvent,
        objectiveShort, objective, YAKUZA_GRID, YAKUZA_PAL, ENEMY_SPRITES, Sound, SPRITE_PARTS } =
  run(sandbox.window, documentStub, sandbox.requestAnimationFrame);

// 偶発イベントで他のテストがフレーキーにならないよう、専用テスト以外では無効化
const YAKUZA_CHANCE = MAPS.machi.event.chance;
MAPS.machi.event.chance = 0;

/* ---------- 操作ヘルパー ---------- */

let now = 0;
function frames(n, step = 50) {
  for (let i = 0; i < n; i++) {
    now += step;
    const cb = rafCb;
    rafCb = null;
    cb(now);
    assert(rafCb, 'requestAnimationFrame が再登録されていない');
  }
}
function key(k) {
  for (const fn of listeners.keydown) fn({ key: k, preventDefault() {} });
  for (const fn of listeners.keyup) fn({ key: k });
  frames(1);
}
function hold(k, n) {
  for (const fn of listeners.keydown) fn({ key: k, preventDefault() {} });
  frames(n * 4, 50); // 1歩 ≒ 140ms
  for (const fn of listeners.keyup) fn({ key: k });
  frames(1);
}
function drainDialog(max = 60) {
  for (let i = 0; i < max && (G.state === 'dialog' || (G.state === 'battle' && G.battle.mode === 'msg')); i++) {
    key('z');
  }
}
function teleport(map, x, y) {
  G.mapId = map; G.px = x; G.py = y;
  G.moving = false; G.wx = x * TILE; G.wy = y * TILE;
  frames(1);
}
function npcByName(mapId, name) {
  const n = MAPS[mapId].npcs.find(n => n.name === name);
  assert(n, `NPC ${name} が ${mapId} にいない`);
  return n;
}
/* NPC の隣の通行可能タイルに立って話しかける */
function talkTo(mapId, npc) {
  const m = MAPS[mapId];
  for (const [dx, dy] of [[0, 1], [0, -1], [-1, 0], [1, 0]]) {
    const x = npc.x + dx, y = npc.y + dy;
    const row = m.grid[y];
    if (!row || !TILES[row[x]] || !TILES[row[x]].walk) continue;
    teleport(mapId, x, y);
    G.fx = -dx; G.fy = -dy;
    key('z');
    return;
  }
  throw new Error(`NPC ${npc.name} に隣接できない`);
}

/* ---------- マップデータ検証 ---------- */

for (const [id, m] of Object.entries(MAPS)) {
  const w = m.grid[0].length;
  m.grid.forEach((row, y) => {
    assert.strictEqual(row.length, w, `${id} 行${y}: 長さが${w}ではない (${row.length})`);
    for (const ch of row) assert(TILES[ch], `${id} 行${y}: 未定義タイル '${ch}'`);
  });
  for (const n of m.npcs) {
    const reachable = [[0, 1], [0, -1], [-1, 0], [1, 0]].some(([dx, dy]) => {
      const row = m.grid[n.y + dy];
      return row && TILES[row[n.x + dx]] && TILES[row[n.x + dx]].walk;
    });
    assert(reachable, `${id}: NPC ${n.name} (${n.x},${n.y}) に隣接できる通行可能タイルがない`);
  }
  for (const p of m.portals) {
    assert(MAPS[p.map], `${id}: ポータル先 ${p.map} が存在しない`);
  }
}
console.log('OK: マップデータ検証');

/* ---------- 到達可能性検証(BFS): すべてのNPCに歩いて隣接できるか ---------- */

const seeds = { machi: [32, 6], miyajima: [22, 4] }; // 開始地点 / 宮島到着地点
for (const [mid, m] of Object.entries(MAPS)) {
  const w = m.grid[0].length, h = m.grid.length;
  const blocked = (x, y) =>
    x < 0 || y < 0 || x >= w || y >= h || !TILES[m.grid[y][x]].walk ||
    m.npcs.some(n => !(n.hidden && n.hidden({ flags: {} })) && n.x === x && n.y === y);
  const seen = new Set();
  const queue = [seeds[mid]];
  seen.add(seeds[mid][0] + ',' + seeds[mid][1]);
  while (queue.length) {
    const [x, y] = queue.shift();
    for (const [dx, dy] of [[0, 1], [0, -1], [-1, 0], [1, 0]]) {
      const nx = x + dx, ny = y + dy, k = nx + ',' + ny;
      if (seen.has(k) || blocked(nx, ny)) continue;
      seen.add(k);
      queue.push([nx, ny]);
    }
  }
  for (const n of m.npcs) {
    const ok = [[0, 1], [0, -1], [-1, 0], [1, 0]].some(([dx, dy]) => seen.has((n.x + dx) + ',' + (n.y + dy)));
    assert(ok, `${mid}: NPC ${n.name} (${n.x},${n.y}) まで歩いて行けない`);
  }
}
console.log('OK: 到達可能性検証(全NPCまで徒歩で到達可能)');

/* ---------- スプライトデータ検証 ---------- */

for (const [name, part] of Object.entries(SPRITE_PARTS)) {
  part.forEach((row, y) => {
    assert.strictEqual(row.length, 16, `${name} 行${y}: 長さが16ではない (${row.length})`);
  });
}
assert.strictEqual(SPRITE_PARTS.HERO_HEAD_D.length + SPRITE_PARTS.HERO_BODY.length + SPRITE_PARTS.HERO_LEGS_0.length, 16, 'スプライト合成後が16行ではない');

// やくざスプライト: 24x24・未定義パレット文字なし・敵定義と紐づいている
assert.strictEqual(YAKUZA_GRID.length, 24, 'やくざスプライトが24行ではない');
YAKUZA_GRID.forEach((row, y) => {
  assert.strictEqual(row.length, 24, `やくざスプライト行${y}: 長さが24ではない (${row.length})`);
  for (const ch of row) {
    assert(ch === '.' || YAKUZA_PAL[ch], `やくざスプライト行${y}: パレットにない文字 '${ch}'`);
  }
});
for (const [id, e] of Object.entries(ENEMIES)) {
  if (e.sprite) assert(ENEMY_SPRITES[e.sprite], `敵 ${id} のスプライト '${e.sprite}' が未登録`);
}
console.log('OK: スプライトデータ検証(主人公・やくざ)');

/* ---------- タイトル → フィールド ---------- */

frames(3);
assert.strictEqual(G.state, 'title');
key('Enter');
assert.strictEqual(G.state, 'dialog', 'オープニング会話が出ていない');
drainDialog();
assert.strictEqual(G.state, 'explore');
assert.strictEqual(G.mapId, 'machi');
console.log('OK: タイトル → オープニング → フィールド(広島駅前スタート)');

/* ---------- スムーズ移動とカメラ ---------- */

const sx = G.px;
for (const fn of listeners.keydown) fn({ key: 'ArrowLeft', preventDefault() {} });
frames(2, 30); // 1フレーム目で移動開始、2フレーム目から補間
assert.strictEqual(G.px, sx - 1, '一歩目の論理座標が進んでいない');
assert(G.wx > (sx - 1) * TILE && G.wx < sx * TILE, `wx が補間されていない (wx=${G.wx})`);
for (const fn of listeners.keyup) fn({ key: 'ArrowLeft' });
frames(10, 30);
assert.strictEqual(G.wx, G.px * TILE, '到着後に wx がタイルにスナップしない');
assert(!G.moving, '到着後も moving のまま');
hold('ArrowLeft', 2);
assert(G.px < sx - 1, '連続移動できていない');

// カメラ: マップ右端付近では右端にクランプ、左上では 0 にクランプ
teleport('machi', 38, 6);
const camR = camera();
assert.strictEqual(camR.x, MAPS.machi.grid[0].length * TILE - 640, 'カメラが右端にクランプされない');
teleport('machi', 2, 2);
const camL = camera();
assert.strictEqual(camL.x, 0, 'カメラが左端にクランプされない');
assert.strictEqual(camL.y, 0, 'カメラが上端にクランプされない');
console.log('OK: スムーズ移動・カメラスクロール');

/* ---------- 路面電車と船 ---------- */

// 広島駅の電停から宮島口(宮島ゆき)へ
talkTo('machi', npcByName('machi', '電停(広島駅)'));
drainDialog();
assert.strictEqual(G.state, 'choice', '電停で行き先選択が出ない');
key('ArrowDown'); key('ArrowDown'); key('ArrowDown'); // 宮島口(宮島ゆき)
key('z');
drainDialog();
assert.strictEqual(G.mapId, 'miyajima', '電車+フェリーで宮島に着かない');
assert.strictEqual(G.px, 22);
assert.strictEqual(G.py, 4);

// 宮島桟橋の連絡船で広島(元安桟橋)へ戻る
talkTo('miyajima', npcByName('miyajima', '連絡船'));
drainDialog();
assert.strictEqual(G.state, 'choice', '連絡船で選択肢が出ない');
key('z'); // 広島へもどる
drainDialog();
assert.strictEqual(G.mapId, 'machi', '船で広島に戻れない');
assert.strictEqual(G.px, 14);
assert.strictEqual(G.py, 11);

// 元安桟橋(世界遺産航路)で宮島へ
talkTo('machi', npcByName('machi', '元安桟橋'));
drainDialog();
assert.strictEqual(G.state, 'choice', '元安桟橋で選択肢が出ない');
key('z'); // 宮島へわたる
drainDialog();
assert.strictEqual(G.mapId, 'miyajima', '世界遺産航路で宮島に着かない');

// 電停間の市内移動(原爆ドーム前 → 紙屋町)
teleport('machi', 16, 9);
talkTo('machi', npcByName('machi', '電停(原爆ドーム前)'));
drainDialog();
assert.strictEqual(G.state, 'choice');
key('ArrowDown'); key('ArrowDown'); // 紙屋町 (=[広島駅,八丁堀,紙屋町,宮島口]の3番目)
key('z');
drainDialog();
assert.strictEqual(G.mapId, 'machi');
assert.strictEqual(G.px, 18, '紙屋町に移動していない');
console.log('OK: 路面電車・世界遺産航路・連絡船');

/* ---------- 目標表示 ---------- */

// クリアまでは常に「うみぼうずをたおせ」、クリア後はクリアメッセージ
for (const f of [{}, { quest: true }, { quest: true, kaki: true, manju: true },
                 { quest: true, kaki: true, manju: true, shamoji: true }]) {
  G.flags = f;
  assert(objective().includes('うみぼうずを たおせ'), `目標が単一の討伐目標になっていない: ${objective()}`);
  assert.strictEqual(objectiveShort(), objective());
}
G.flags = { boss: true };
assert(objective().includes('クリア'), 'クリア後の目標表示がおかしい');
G.flags = {};
teleport('machi', 32, 6);
console.log('OK: 目標表示(常に討伐目標・クリア後はクリア表示)');

/* ---------- 全NPCの会話を全フラグ状態で叩く(クラッシュ検出) ---------- */

function drainAll(max = 80) {
  for (let i = 0; i < max && G.state !== 'explore'; i++) {
    if (G.state === 'dialog') key('z');
    else if (G.state === 'choice') key('Escape');
    else if (G.state === 'battle') { G.battle = null; G.state = 'explore'; frames(1); }
    else if (G.state === 'ending') key('Enter');
    else break;
  }
  assert.strictEqual(G.state, 'explore', `会話後に explore に戻らない (state=${G.state})`);
}

const flagSets = [
  {},
  { quest: true },
  { quest: true, kaki: true },
  { quest: true, manju: true },
  { quest: true, kaki: true, manju: true },
  { quest: true, kaki: true, manju: true, shamoji: true },
  { quest: true, kaki: true, manju: true, shamoji: true, boss: true, oriduru: true },
];
const savedPlayer = JSON.stringify(G.player);
for (const fs2 of flagSets) {
  for (const [mid, m] of Object.entries(MAPS)) {
    for (const npc of m.npcs) {
      G.flags = { ...fs2 };
      G.player = JSON.parse(savedPlayer);
      G.player.gold = 9999;
      if (npc.hidden && npc.hidden(G)) continue;
      teleport(mid, npc.x, npc.y);
      npc.talk(G);
      frames(1);
      drainAll();
    }
  }
}
console.log('OK: 全NPC会話 × 全フラグ状態');

/* ---------- 通常バトル: 攻撃で勝つまで ---------- */

G.flags = {};
G.player = JSON.parse(savedPlayer);
G.player.atk = 50; // すぐ勝てるように
teleport('miyajima', 5, 9);
Battle.start(G, 'kamome');
frames(1);
assert.strictEqual(G.state, 'battle');
drainDialog();
assert.strictEqual(G.battle.mode, 'cmd');
for (let i = 0; i < 10 && G.state === 'battle'; i++) {
  key('z'); // たたかう
  drainDialog();
}
assert.strictEqual(G.state, 'explore', 'バトルに勝利して explore に戻らない');
assert(G.player.gold > 200, '勝利後にゴールドが増えていない');
console.log('OK: 通常バトル勝利・報酬');

/* ---------- バトル: スキル・どうぐ・にげる・敗北 ---------- */

G.player.atk = 50;
Battle.start(G, 'kamome');
drainDialog();
key('ArrowDown'); key('z'); // カープだましい
drainDialog();
if (G.state === 'battle') { while (G.state === 'battle') { key('z'); drainDialog(); } }
assert.strictEqual(G.state, 'explore');

G.player.atk = 1; G.player.hp = G.player.maxhp;
G.inv.onigiri = 2;
Battle.start(G, 'kamome');
drainDialog();
key('ArrowDown'); key('ArrowDown'); key('z'); // どうぐ
assert.strictEqual(G.battle.mode, 'item');
key('z'); // おにぎり使用
drainDialog();
assert.strictEqual(G.inv.onigiri, 1, 'どうぐが消費されていない');
// にげる(成功するまで)
G.player.hp = 200; G.player.maxhp = 200;
for (let i = 0; i < 30 && G.state === 'battle'; i++) {
  if (G.battle.mode === 'cmd') { G.battle.cmd = 3; key('z'); } // にげる
  drainDialog();
}
assert.strictEqual(G.state, 'explore', 'にげられない');

// 敗北
G.player.atk = 1; G.player.hp = 1; G.player.gold = 100;
Battle.start(G, 'umibozu');
drainDialog();
key('z'); // たたかう → 反撃で死ぬ
drainDialog(); // 敗北メッセージ＋復活メッセージを送り切る
drainDialog();
assert.strictEqual(G.state, 'explore', '敗北処理後に explore に戻らない');
assert.strictEqual(G.mapId, 'machi', '敗北後にまちへ戻らない');
assert.strictEqual(G.px, 32, '敗北後に広島駅前に戻らない');
assert.strictEqual(G.player.gold, 50, '敗北でゴールドが半減していない');
assert.strictEqual(G.player.hp, G.player.maxhp, '敗北後にHPが回復していない');
console.log('OK: スキル・どうぐ・にげる・敗北処理');

/* ---------- クエスト全編 ---------- */

G.flags = {};
G.player = JSON.parse(savedPlayer);
G.player.gold = 500;
const kannushi = npcByName('miyajima', '神主');
const kaki = npcByName('miyajima', 'なにかが光っている');
const boss = npcByName('miyajima', 'うみぼうず');
const miyage = npcByName('machi', 'みやげ物屋');

// 1. 神主からクエスト受注
talkTo('miyajima', kannushi);
drainDialog();
assert(G.flags.quest, 'クエストフラグが立たない');

// 2. ひがしの浜で牡蠣を拾う
talkTo('miyajima', kaki);
drainDialog();
assert(G.flags.kaki, '牡蠣フラグが立たない');
assert(kaki.hidden(G), '牡蠣スポットが消えない');

// 3. 広島駅minamoaのみやげ物屋でもみじ饅頭購入
talkTo('machi', miyage);
drainDialog();
assert.strictEqual(G.state, 'choice', 'ショップ選択肢が開かない');
key('z'); // 先頭 = もみじ饅頭
drainDialog();
assert(G.flags.manju, 'もみじ饅頭フラグが立たない');
assert.strictEqual(G.player.gold, 200, '代金が引かれていない');
key('Escape'); // ショップを閉じる
drainDialog();
assert.strictEqual(G.state, 'explore');

// 4. 神主に届けて御神剣しゃもじ
const atkBefore = G.player.atk;
talkTo('miyajima', kannushi);
drainDialog();
assert(G.flags.shamoji, 'しゃもじフラグが立たない');
assert.strictEqual(G.player.atk, atkBefore + 10, '攻撃力が上がらない');

// 5. 大鳥居のボス戦 → エンディング
G.player.atk = 60; G.player.hp = 999; G.player.maxhp = 999;
talkTo('miyajima', boss);
drainDialog();
assert.strictEqual(G.state, 'choice', 'ボス戦確認の選択肢が出ない');
key('z'); // たたかう
frames(1);
assert.strictEqual(G.state, 'battle', 'ボス戦が始まらない');
drainDialog();
for (let i = 0; i < 20 && G.state === 'battle'; i++) {
  if (G.battle.mode === 'cmd') key('z');
  drainDialog();
}
assert(G.flags.boss, 'ボス撃破フラグが立たない');
drainDialog(); // 撃破後の演出
assert.strictEqual(G.state, 'ending', 'エンディングに入らない');
key('Enter');
assert.strictEqual(G.state, 'explore', 'エンディング後に戻れない');
assert(boss.hidden(G), 'ボスが消えない');

// 6. クリア後の神主
talkTo('miyajima', kannushi);
drainDialog();
console.log('OK: クエスト全編(受注→収集→購入→納品→ボス→エンディング)');

/* ---------- やくざイベント ---------- */

const realRandom = Math.random;

// 歩くと発生する(確率1で強制発生)
MAPS.machi.event.chance = 1;
teleport('machi', 20, 3);
hold('ArrowRight', 1);
assert.strictEqual(G.state, 'dialog', '歩行でやくざイベントが発生しない');
key('z'); key('z'); // 「からまれた！」まで送る
assert.strictEqual(G.state, 'choice', 'やくざの選択肢が出ない');
assert.strictEqual(G.choiceBox.opts.length, 4, '選択肢が4つではない');
G.player.gold = 100;
key('z'); // お金をあげる
drainDialog();
assert.strictEqual(G.player.gold, 50, 'みかじめ料50Gが引かれていない');
assert.strictEqual(G.state, 'explore');

// 平和記念公園の中州では発生しない
teleport('machi', 9, 6);
hold('ArrowDown', 1);
assert.strictEqual(G.state, 'explore', '公園内でやくざイベントが発生してしまう');
MAPS.machi.event.chance = 0;

// お金が足りないと見逃される
G.player.gold = 10;
yakuzaEvent(G); frames(1);
drainDialog();
key('z'); // お金をあげる
drainDialog();
assert.strictEqual(G.player.gold, 10, '所持金不足なのにお金が減った');
assert.strictEqual(G.state, 'explore');

// 土下座(成功)
Math.random = () => 0.5;
yakuzaEvent(G); frames(1);
drainDialog();
key('ArrowDown'); key('z'); // 土下座する
drainDialog();
assert.strictEqual(G.state, 'explore', '土下座成功で解放されない');

// 土下座(失敗 → バトル)
Math.random = () => 0.9;
yakuzaEvent(G); frames(1);
drainDialog();
key('ArrowDown'); key('z');
drainDialog();
assert.strictEqual(G.state, 'battle', '土下座失敗でバトルにならない');
assert.strictEqual(G.battle.e.name, 'やくざ', '敵がやくざではない');
G.battle = null; G.state = 'explore'; frames(1);

// 戦う
yakuzaEvent(G); frames(1);
drainDialog();
key('ArrowDown'); key('ArrowDown'); key('z'); // 戦う
drainDialog();
assert.strictEqual(G.state, 'battle', '「戦う」でバトルにならない');
assert.strictEqual(G.battle.e.name, 'やくざ');
G.battle = null; G.state = 'explore'; frames(1);

// 逃げる(成功)
Math.random = () => 0.1;
yakuzaEvent(G); frames(1);
drainDialog();
key('ArrowDown'); key('ArrowDown'); key('ArrowDown'); key('z'); // 逃げる
drainDialog();
assert.strictEqual(G.state, 'explore', '逃走成功で解放されない');

// 逃げる(失敗 → バトル)
Math.random = () => 0.99;
yakuzaEvent(G); frames(1);
drainDialog();
key('ArrowDown'); key('ArrowDown'); key('ArrowDown'); key('z');
drainDialog();
assert.strictEqual(G.state, 'battle', '逃走失敗でバトルにならない');
assert.strictEqual(G.battle.e.name, 'やくざ');
G.battle = null; G.state = 'explore'; frames(1);

Math.random = realRandom;
console.log('OK: やくざイベント(発生・公園除外・全4分岐)');

/* ---------- お好み村の注文(広島焼き禁句イベント) ---------- */

G.flags = {};
G.player = JSON.parse(savedPlayer);
const okonomimura = npcByName('machi', 'お好み村');

// 「お好み焼きください」→ ふつうに買える
G.player.gold = 200; G.inv.okonomi = 0;
talkTo('machi', okonomimura);
drainDialog();
assert.strictEqual(G.state, 'choice', '注文方法の選択肢が出ない');
assert.strictEqual(G.choiceBox.opts.length, 2, '注文の選択肢が2つではない');
key('z'); // お好み焼きください
drainDialog();
assert.strictEqual(G.state, 'choice', 'ショップが開かない');
key('z'); // お好み焼き購入
drainDialog();
assert.strictEqual(G.inv.okonomi, 1, 'お好み焼きが買えない');
assert.strictEqual(G.player.gold, 80, '代金が引かれていない');
key('Escape');
drainDialog();
assert.strictEqual(G.state, 'explore');

// 「広島焼きください」→ 袋叩きで HP 大幅減(ただし死なない)
G.player.hp = G.player.maxhp;
talkTo('machi', okonomimura);
drainDialog();
key('ArrowDown'); key('z'); // 広島焼きください
drainDialog();
const expectHp = Math.max(1, Math.floor(G.player.maxhp * 0.1));
assert.strictEqual(G.player.hp, expectHp, `袋叩き後のHPが ${expectHp} ではない (${G.player.hp})`);
assert(G.player.hp <= G.player.maxhp * 0.1, 'HPが大幅に減っていない');
assert.strictEqual(G.state, 'explore');

// 瀕死で広島焼きを頼んでも死なない
G.player.hp = 1;
talkTo('machi', okonomimura);
drainDialog();
key('ArrowDown'); key('z');
drainDialog();
assert.strictEqual(G.player.hp, 1, '瀕死時に袋叩きで死んでしまう');
assert.strictEqual(G.state, 'explore');
console.log('OK: お好み村の注文(お好み焼き/広島焼き袋叩き/瀕死保護)');

/* ---------- 弥山山頂の回復 ---------- */

G.player.hp = 1; G.player.mp = 0;
talkTo('miyajima', npcByName('miyajima', '弥山山頂'));
drainDialog();
assert.strictEqual(G.player.hp, G.player.maxhp, '山頂でHPが回復しない');
assert.strictEqual(G.player.mp, G.player.maxmp, '山頂でMPが回復しない');
console.log('OK: 弥山山頂の全回復');

/* ---------- サウンド ---------- */

// AudioContext がない環境(Node)でも全APIが安全に呼べる
assert.strictEqual(typeof Sound.startBattle, 'function');
Sound.unlock();
Sound.startBattle();
Sound.stopMusic();
assert.strictEqual(Sound.isMuted(), false);
key('m'); // ミュート切替
assert.strictEqual(Sound.isMuted(), true, 'Mキーでミュートにならない');
assert(G.banner && G.banner.text.includes('サウンドOFF'), 'ミュートのバナーが出ない');
key('M');
assert.strictEqual(Sound.isMuted(), false, 'Mキーでミュート解除されない');
assert.strictEqual(G.state, 'explore', 'Mキーがゲーム状態に影響している');
console.log('OK: サウンドAPI・Mキーのミュート切替');

/* ---------- フィールドメニュー ---------- */

G.player.hp = 5;
G.inv.onigiri = 1;
key('x');
assert.strictEqual(G.state, 'choice', 'メニューが開かない');
key('z'); // 先頭アイテム使用
drainDialog();
assert(G.player.hp > 5, 'メニューからの回復が効かない');
assert.strictEqual(G.inv.onigiri, 0);
console.log('OK: フィールドメニュー・アイテム使用');

console.log('\n✅ すべてのスモークテストに合格');
