'use strict';
/* ヘッドレス・スモークテスト
 * Canvas / DOM をスタブ化してゲーム全編を自動プレイする。
 * 実行: node test/smoke.js
 */

const fs = require('fs');
const path = require('path');
const assert = require('assert');

/* ---------- DOM / Canvas スタブ ---------- */

// 現在のフォント指定から px を取り出す(未設定なら17px相当)
function fontPx(font) {
  const m = /(\d+(?:\.\d+)?)px/.exec(String(font == null ? '' : font));
  return m ? parseFloat(m[1]) : 17;
}
const ctxStub = new Proxy({}, {
  get(target, prop) {
    // measureText は現在のフォントサイズに比例(1文字 = px)。
    // これにより wrap() の計測が実描画フォントと食い違うバグを検出できる。
    if (prop === 'measureText') return s => ({ width: String(s).length * fontPx(target.font) });
    // __record 中は fillText を記録(描画文字と当時のフォントを保持)
    if (prop === 'fillText') return s => {
      if (target.__record) target.__draws.push({ text: String(s), font: target.font });
    };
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
  ' shakeScreen, flashScreen, encounterEffect, beatingEffect, updateEffects, hexToRgba, drawStadium, drawFan,' +
  ' SPRITE_PARTS: { HERO_HEAD_D, HERO_HEAD_U, HERO_HEAD_S, HERO_BODY, HERO_BODY_S, HERO_LEGS_0, HERO_LEGS_1, HERO_LEGS_2, HERO_LEGS_S0, HERO_LEGS_S1 } };');
const { G, MAPS, Battle, ITEMS, ENEMIES, TILES, TILE, TRAM_STOPS, camera, yakuzaEvent,
        objectiveShort, objective, YAKUZA_GRID, YAKUZA_PAL, ENEMY_SPRITES, Sound,
        shakeScreen, flashScreen, encounterEffect, beatingEffect, updateEffects, hexToRgba,
        drawStadium, drawFan, SPRITE_PARTS } =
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

/* ---------- ランドマーク配置検証(実地理に一致) ---------- */

(() => {
  const find = name => {
    const n = MAPS.machi.npcs.find(n => n.name === name);
    assert(n, `${name} が machi にいない`);
    return n;
  };
  const dome = find('原爆ドーム'), tower = find('おりづるタワー'), pier = find('元安桟橋');
  const guide = find('ガイドさん'), oba = find('おばあさん');
  const stadium = find('マツダスタジアム'), eki = find('広島駅(minamoa)');

  // 原爆ドームは元安川の東岸・元安桟橋のすぐ近く(川沿い・中央付近)
  assert(Math.abs(dome.x - pier.x) <= 2 && Math.abs(dome.y - pier.y) <= 3,
    `原爆ドーム(${dome.x},${dome.y}) が元安桟橋(${pier.x},${pier.y})の近くにない`);
  assert(dome.y > 7, '原爆ドームが北寄り(旧位置)のまま');
  // おりづるタワーは原爆ドームの隣
  assert(Math.abs(tower.x - dome.x) <= 2 && Math.abs(tower.y - dome.y) <= 1,
    'おりづるタワーが原爆ドームの隣にない');

  // 平和記念公園(ガイド・おばあさん)は中州(x8-11)で、原爆ドームより南
  for (const n of [guide, oba]) {
    assert(n.x >= 8 && n.x <= 11, `${n.name} が中州(x8-11)にない (x=${n.x})`);
    assert(n.y > dome.y, `${n.name} が原爆ドームより南にない (y=${n.y})`);
  }
  // 慰霊碑(M タイル)は中州の南側にあり、旧位置(x9,y7)には残っていない
  assert.notStrictEqual(MAPS.machi.grid[7][9], 'M', '慰霊碑が旧位置(x9,y7)に残っている');
  let mSouth = false;
  MAPS.machi.grid.forEach((row, y) => {
    for (let x = 8; x <= 11; x++) if (row[x] === 'M' && y >= 13) mSouth = true;
  });
  assert(mSouth, '慰霊碑(M)が中州の南側にない');

  // マツダスタジアムは広島駅の右(東)側
  assert(stadium.x > eki.x, `マツダスタジアム(x=${stadium.x})が広島駅(x=${eki.x})の右側にない`);
})();
console.log('OK: ランドマーク配置検証(原爆ドーム・平和公園・マツダスタジアム)');

/* ---------- マップ修正検証(電停=線路上 / 駅の下に川・島なし / カスタム描画) ---------- */

(() => {
  // 電停はすべて線路(rail)タイルの上にある
  for (const n of MAPS.machi.npcs) {
    if (n.name && n.name.indexOf('電停(') === 0) {
      const t = TILES[MAPS.machi.grid[n.y][n.x]];
      assert(t && t.rail, `${n.name} (${n.x},${n.y}) が線路の上にない`);
    }
  }
  // 広島駅の下側(東側 x26-39, y6-20)に水(川・入江)がない＝島もできない
  for (let y = 6; y <= 20; y++) {
    for (let x = 26; x <= 39; x++) {
      assert(MAPS.machi.grid[y][x] !== '~', `広島駅の下(x${x},y${y})に川が残っている`);
    }
  }
  // マツダスタジアム(真っ赤な球場)とカープファン(赤帽子)はカスタム描画
  const stadium = MAPS.machi.npcs.find(n => n.name === 'マツダスタジアム');
  const fan = MAPS.machi.npcs.find(n => n.name === 'カープファン');
  assert(stadium && typeof stadium.draw === 'function', 'マツダスタジアムがカスタム描画でない');
  assert(fan && typeof fan.draw === 'function', 'カープファンがカスタム描画でない');
  assert.strictEqual(typeof drawStadium, 'function', 'drawStadium が未定義');
  assert.strictEqual(typeof drawFan, 'function', 'drawFan が未定義');

  // 路面電車の線路は左端(x0)まで延びている
  const railRow = MAPS.machi.grid[8];
  assert(TILES[railRow[0]] && TILES[railRow[0]].rail, '線路が左端(x0)まで延びていない');
  for (let x = 0; x <= 33; x++) {
    assert(TILES[railRow[x]] && TILES[railRow[x]].rail, `線路が y8 x${x} で途切れている`);
  }
  // 線路は広島駅構内(駅の真下 y6-7 x31-32)へ引き込まれている
  assert(TILES[MAPS.machi.grid[7][32]].rail && TILES[MAPS.machi.grid[6][32]].rail,
    '線路が広島駅構内につながっていない');
  // 西端の終点・電停(西広島)があり、メニュー(TRAM_STOPS)にも登録されている
  const koiNpc = MAPS.machi.npcs.find(n => n.name === '電停(西広島)');
  assert(koiNpc && koiNpc.x <= 2, '電停(西広島)が西端にない');
  assert(TRAM_STOPS.some(s => s.key === 'koi'), '西広島が路面電車の行き先にない');

  // 広島駅の南側(東側 x26-39 の下半分 y10-20)は緑の芝(grass)が主体
  let grass = 0, cells = 0;
  for (let y = 10; y <= 20; y++) for (let x = 26; x <= 39; x++) {
    cells++; if (MAPS.machi.grid[y][x] === '.') grass++;
  }
  assert(grass / cells > 0.6, `駅の南側が芝になっていない(grass=${grass}/${cells})`);

  // 外国人観光客が 広島(平和公園・原爆ドーム周辺)と宮島に配置されている
  const machiTourists = MAPS.machi.npcs.filter(n => n.name === '外国人観光客');
  const miyaTourists = MAPS.miyajima.npcs.filter(n => n.name === '外国人観光客');
  assert(machiTourists.length >= 2, '広島に外国人観光客が足りない');
  assert(miyaTourists.length >= 1, '宮島に外国人観光客がいない');
})();
console.log('OK: マップ修正検証(電停=線路上 / 駅の下に川なし / 球場・帽子の描画)');
console.log('OK: 線路延伸(左端〜駅構内)・西広島の電停・駅南の芝・外国人観光客');

/* ---------- 画面エフェクト(遭遇・袋叩き)が安全に呼べる ---------- */

(() => {
  for (const fn of ['shakeScreen', 'flashScreen', 'encounterEffect', 'beatingEffect', 'updateEffects', 'hexToRgba']) {
    assert.strictEqual(typeof eval(fn), 'function', `${fn} が未定義`);
  }
  // 袋叩き演出: シェイク/フラッシュ/衝撃マークがセットされ、時間経過で消える
  beatingEffect();
  assert(G.shakeT > 0 && G.flashFx && G.impactT > 0, '袋叩きエフェクトが発動していない');
  updateEffects(99999);
  assert(G.shakeT <= 0 && !G.flashFx && G.impactT <= 0, 'エフェクトが時間経過で消えない');
  encounterEffect('#ff4040'); // 例外が出ないこと
  updateEffects(99999);
  Sound.sfx('beating'); // 効果音も安全に呼べる
})();
console.log('OK: 画面エフェクト(遭遇・袋叩き)');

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

// 土下座(成功 → みのがし)
Math.random = () => 0.3;
G.player.gold = 100; G.player.hp = G.player.maxhp;
yakuzaEvent(G); frames(1);
drainDialog();
key('ArrowDown'); key('z'); // 土下座する
drainDialog();
assert.strictEqual(G.state, 'explore', '土下座成功で解放されない');
assert.strictEqual(G.player.gold, 100, '土下座成功なのにお金が減っている');

// 土下座(失敗 → ぼこぼこ＆お金を巻き上げられる。毎回は逃げられない)
Math.random = () => 0.8;
G.player.gold = 100; G.player.hp = G.player.maxhp;
yakuzaEvent(G); frames(1);
drainDialog();
key('ArrowDown'); key('z');
drainDialog();
assert.strictEqual(G.state, 'explore', '土下座失敗の処理後に explore に戻らない');
assert(G.player.hp < G.player.maxhp, '土下座失敗でHPが減っていない(ぼこぼこ)');
assert(G.player.gold < 100, '土下座失敗でお金を巻き上げられていない');
assert(G.player.hp >= 1, '土下座失敗で死んでしまった');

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
for (const fn of ['unlock', 'playField', 'startBattle', 'stopMusic', 'sfx', 'toggleMute', 'isMuted']) {
  assert.strictEqual(typeof Sound[fn], 'function', `Sound.${fn} が関数でない`);
}
Sound.unlock();
Sound.playField();   // フィールドBGM
Sound.startBattle(); // 戦闘BGMへ切替
Sound.playField();   // 戦闘後にフィールドBGMへ戻る
Sound.stopMusic();
// 効果音は未知名・全種とも例外なく呼べる
for (const n of ['encounter', 'attack', 'hit', 'hurt', 'heal', 'skill', 'win', 'levelup', 'flee', 'lose', 'select', 'unknown']) {
  Sound.sfx(n);
}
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

/* ---------- ダイアログのワードラップ(枠からはみ出さない) ---------- */

// renderDialog の直前に HUD が別サイズのフォントを残すため、
// wrap() が実描画(17px)と同じフォントで計測しないと行が枠をはみ出す。
G.flags = {}; G.player = JSON.parse(savedPlayer);
teleport('machi', 32, 6);
const longLines = [
  '【お知らせ】 宮島の海が あれており、 厳島神社の まつりは 中止の おそれが あります。 神社は たいへん こまっています。',
  'これは とても ながい いちぎょうの メッセージで、 ダイアログの 枠の よこはばを かるく こえる ながさが あります。',
];
G.banner = null; // バナーが残っていると直前フォントが大きくなり実バグを隠すため消す
for (const msg of longLines) {
  G.dialog = { lines: [msg], cb: null };
  G.state = 'dialog';
  ctxStub.__draws = [];
  ctxStub.__record = true;
  frames(1); // render() → renderDialog() が走る
  ctxStub.__record = false;
  // 17px で実描画されたダイアログ各行(▼を除く)が幅560以内に収まること
  const drawn = ctxStub.__draws.filter(d => d.font === '17px Meiryo, sans-serif' && d.text !== '▼');
  assert(drawn.length > 0, 'ダイアログ行が描画されていない');
  for (const d of drawn) {
    const w = d.text.length * 17; // 17px での measureText 相当
    assert(w <= 560, `ダイアログ行が枠からはみ出している: "${d.text}" (幅${w}>560)`);
  }
}
G.dialog = null; G.state = 'explore'; frames(1);
console.log('OK: ダイアログのワードラップ(枠内に収まる)');

/* ---------- 入力: キー取りこぼしで暴走しない ---------- */

// (1) フォーカス喪失(別タブ等)で keyup を取りこぼしても、held を消して止まる
G.flags = {}; G.player = JSON.parse(savedPlayer);
teleport('machi', 32, 6);
const px1 = G.px;
for (const fn of listeners.keydown) fn({ key: 'ArrowRight', preventDefault() {} }); // 右を押しっぱなし
frames(2); // 動き出す
assert(G.px > px1 || G.moving, '右キーで動き出していない(前提崩れ)');
documentStub.hidden = true;
for (const fn of (listeners.visibilitychange || [])) fn(); // タブが隠れた
documentStub.hidden = false;
// keyup は来ない。それでも held がクリアされ、到着後は止まること
for (let i = 0; i < 40 && G.moving; i++) frames(1); // 移動中の1歩を終える
const pxStop = G.px;
frames(15);
assert.strictEqual(G.px, pxStop, 'フォーカス喪失後もキーが残って勝手に動く');
assert(!G.held['ArrowRight'], 'フォーカス喪失で held がクリアされていない');

// (2) Shift/CapsLock 由来の keydown='D' / keyup='d' のズレでキーが残らない
teleport('machi', 32, 6);
const px2 = G.px;
for (const fn of listeners.keydown) fn({ key: 'D', preventDefault() {} }); // 大文字で押下
for (const fn of listeners.keyup) fn({ key: 'd' });                         // 小文字で解放
for (let i = 0; i < 40 && G.moving; i++) frames(1);
const px3 = G.px;
frames(15);
assert.strictEqual(G.px, px3, '大文字小文字のズレでキーが残り勝手に動く');
assert(!G.held['d'] && !G.held['D'], 'D/d のズレで held が残っている');
console.log('OK: 入力の暴走防止(フォーカス喪失・大文字小文字ズレ)');

console.log('\n✅ すべてのスモークテストに合格');
