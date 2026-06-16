'use strict';
/* ヒロシマクエスト — 主人公ドット絵スプライト
 * 16x16 の文字グリッドをオフスクリーンキャンバスに事前描画する。
 * 頭(8行) + 胴体(4行) + 脚(4行) を組み合わせて 4方向 × 4フレームを生成。
 */

var HERO_PAL = {
  k: '#1c1e2a', // 輪郭
  h: '#262a40', // 髪
  r: '#d8344a', // 鉢巻(カープレッド)
  s: '#f3c89b', // 肌
  e: '#1c1e2a', // 目
  j: '#2e62c9', // ジャケット
  J: '#23498f', // ジャケット陰
  p: '#3c4254', // ズボン
  b: '#5d4030', // ブーツ
};

/* 正面の頭 */
var HERO_HEAD_D = [
  '....kkkkkkkk....',
  '...khhhhhhhhk...',
  '..khhhhhhhhhhk..',
  '..khhhhhhhhhhk..',
  '..krrrrrrrrrrk..',
  '..kssssssssssk..',
  '..kssessssessk..',
  '..kssssssssssk..',
];

/* 後ろ姿の頭(鉢巻の結び目とリボン) */
var HERO_HEAD_U = [
  '....kkkkkkkk....',
  '...khhhhhhhhk...',
  '..khhhhhhhhhhk..',
  '..khhhhhhhhhhk..',
  '..krrrrrkkrrrk..',
  '..khhhhhrrhhhk..',
  '..khhhhhhrrhhk..',
  '..khhhhhhhhhhk..',
];

/* 横向き(左)の頭 */
var HERO_HEAD_S = [
  '....kkkkkkkk....',
  '...khhhhhhhhk...',
  '..khhhhhhhhhhk..',
  '..khhhhhhhhhhk..',
  '..krrrrrrrhhhk..',
  '..kssssssshhhk..',
  '..ksessssshhhk..',
  '..kssssssshhhk..',
];

/* 胴体(正面・背面共用) */
var HERO_BODY = [
  '.kjjjjjjjjjjjjk.',
  '.kjjJJJJJJJJjjk.',
  '.kjjJJJJJJJJjjk.',
  '.ksskppppppkssk.',
];

/* 胴体(横向き) */
var HERO_BODY_S = [
  '.kjjjjjjjjjjjjk.',
  '.kjjJJJJJJJJjjk.',
  '.kjjJJJJJJJJjjk.',
  '..kskppppppksk..',
];

/* 脚: 直立 / 左足前 / 右足前 */
var HERO_LEGS_0 = [
  '...kpppkkpppk...',
  '...kppk..kppk...',
  '...kbbk..kbbk...',
  '..kkkk....kkkk..',
];
var HERO_LEGS_1 = [
  '...kpppkkpppk...',
  '...kppk..kbbk...',
  '...kbbk..kkkk...',
  '..kkkk..........',
];
var HERO_LEGS_2 = [
  '...kpppkkpppk...',
  '...kbbk..kppk...',
  '...kkkk..kbbk...',
  '..........kkkk..',
];

/* 脚(横向き): 直立 / 大股 */
var HERO_LEGS_S0 = [
  '...kpppppppk....',
  '...kppk.kppk....',
  '...kbbk.kbbk....',
  '..kkkk..kkkk....',
];
var HERO_LEGS_S1 = [
  '...kpppppppk....',
  '..kppk...kppk...',
  '..kbbk...kbbk...',
  '.kkkk....kkkk...',
];

function makeSprite(grid, mirror, pal) {
  pal = pal || HERO_PAL;
  const w = grid[0].length, h = grid.length;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  grid.forEach((row, y) => {
    for (let x = 0; x < w; x++) {
      const ch = row[mirror ? w - 1 - x : x];
      if (ch === '.' || ch === ' ' || !pal[ch]) continue;
      g.fillStyle = pal[ch];
      g.fillRect(x, y, 1, 1);
    }
  });
  return c;
}

var HERO = (function () {
  const cat = (head, body, legs) => head.concat(body, legs);
  const down = [HERO_LEGS_0, HERO_LEGS_1, HERO_LEGS_0, HERO_LEGS_2]
    .map(legs => cat(HERO_HEAD_D, HERO_BODY, legs));
  const up = [HERO_LEGS_0, HERO_LEGS_1, HERO_LEGS_0, HERO_LEGS_2]
    .map(legs => cat(HERO_HEAD_U, HERO_BODY, legs));
  const side = [HERO_LEGS_S0, HERO_LEGS_S1, HERO_LEGS_S0, HERO_LEGS_S1]
    .map(legs => cat(HERO_HEAD_S, HERO_BODY_S, legs));
  return {
    down:  down.map(g => makeSprite(g, false)),
    up:    up.map(g => makeSprite(g, false)),
    left:  side.map(g => makeSprite(g, false)),
    right: side.map(g => makeSprite(g, true)),
  };
})();

/* (x, y) 左上基準で 16*scale 角に描画。cx は game.js のグローバル */
function drawHero(x, y, dir, frame, scale) {
  scale = scale || 2;
  const frames = HERO[dir] || HERO.down;
  cx.imageSmoothingEnabled = false;
  cx.drawImage(frames[frame % frames.length], x, y, 16 * scale, 16 * scale);
}

/* ---------- 敵スプライト: やくざ(24x24) ----------
 * パンチパーマ + サングラス + 頬の傷 + 黒スーツ + 金の鎖 + 胸元の刺青
 */

var YAKUZA_PAL = {
  k: '#100d14', // 輪郭
  p: '#1d1721', // パンチパーマ
  q: '#352b3a', // パーマのうねり
  s: '#d9a878', // 肌
  g: '#0c0c12', // サングラス
  W: '#8fb4cc', // レンズの反射
  c: '#a14d3e', // 頬の傷
  j: '#15151f', // 黒スーツ
  J: '#2c2c45', // ラペルの艶
  w: '#e9e5da', // 開襟シャツ
  y: '#e6c14e', // 金の鎖
  r: '#c22f3d', // 刺青
};

var YAKUZA_GRID = [
  '......kkkkkkkkkkkk......',
  '.....kppppppppppppk.....',
  '....kpqppqppqppqppqk....',
  '...kqppqppqppqppqppqk...',
  '...kppqppppqppppqpppk...',
  '...kpssssssssssssspk....',
  '...kpssssssssssssspk....',
  '...kgggggggggggggggk....',
  '...kgggWgggggggWgggk....',
  '...kscsssssssssssssk....',
  '...ksscssssssssssssk....',
  '...kssssskkkkksssssk....',
  '....ksssssssssssssk.....',
  '........ksssssk.........',
  '.kjjjjjjjssssssjjjjjjjk.',
  '.kjJjjjjjwyyyywjjjjjJjk.',
  '.kjJjjjjjwsrrswjjjjjJjk.',
  '.kjJjjjjjwsrsswjjjjjJjk.',
  '.kjjjjjjjwwwwwwjjjjjjjk.',
  '.kjjjjjjjjwwwwjjjjjjjjk.',
  '.kjjjjjjjjwwwwjjjjjjjjk.',
  '.kjjjjjjjjwwwwjjjjjjjjk.',
  '.kjjjjjjjjjwwjjjjjjjjjk.',
  '.kjjjjjjjjjjjjjjjjjjjjk.',
];

var ENEMY_SPRITES = {
  yakuza: makeSprite(YAKUZA_GRID, false, YAKUZA_PAL),
};

/* ---------- ランドマークのカスタム描画(1タイル=32px 基準) ---------- */

/* 原爆ドーム: れんが色の壁 + 緑青の鉄骨ドーム */
function drawDome(x, y) {
  // 壁
  cx.fillStyle = '#9b7e6a';
  cx.fillRect(x + 5, y + 12, 22, 18);
  cx.fillStyle = '#7e6453';
  cx.fillRect(x + 5, y + 12, 22, 3);
  // アーチ窓
  cx.fillStyle = '#564439';
  cx.fillRect(x + 8, y + 18, 4, 7);
  cx.fillRect(x + 14, y + 18, 4, 7);
  cx.fillRect(x + 20, y + 18, 4, 7);
  // 鉄骨ドーム
  cx.strokeStyle = '#4e8a68';
  cx.lineWidth = 2;
  cx.beginPath();
  cx.arc(x + 16, y + 12, 10, Math.PI, 0);
  cx.stroke();
  cx.lineWidth = 1;
  cx.beginPath();
  cx.moveTo(x + 16, y + 2); cx.lineTo(x + 16, y + 12);
  cx.moveTo(x + 9, y + 5);  cx.lineTo(x + 9, y + 12);
  cx.moveTo(x + 23, y + 5); cx.lineTo(x + 23, y + 12);
  cx.moveTo(x + 8, y + 8);  cx.lineTo(x + 24, y + 8);
  cx.stroke();
}

/* マツダスタジアム: 真っ赤な球場(スタンド=カープレッド・芝・照明塔) */
function drawStadium(x, y) {
  // 照明塔(4隅・先に描いて球場の後ろに)
  cx.fillStyle = '#9aa0a8';
  cx.fillRect(x + 1, y + 6, 2, 12);
  cx.fillRect(x + 29, y + 6, 2, 12);
  cx.fillStyle = '#ffe98a';
  cx.fillRect(x - 1, y + 3, 6, 4);
  cx.fillRect(x + 27, y + 3, 6, 4);
  // 観客スタンド(真っ赤な楕円ボウル)
  cx.fillStyle = '#9e0b1e';            // スタンド外周(濃いカープレッド)
  cx.beginPath(); cx.ellipse(x + 16, y + 20, 18, 12, 0, 0, Math.PI * 2); cx.fill();
  cx.fillStyle = '#e60026';            // スタンド(真っ赤)
  cx.beginPath(); cx.ellipse(x + 16, y + 19, 16, 10, 0, 0, Math.PI * 2); cx.fill();
  // フィールド(芝)
  cx.fillStyle = '#3fa84f';
  cx.beginPath(); cx.ellipse(x + 16, y + 19, 9, 6, 0, 0, Math.PI * 2); cx.fill();
  // 内野の土
  cx.fillStyle = '#c08b54';
  cx.beginPath(); cx.ellipse(x + 16, y + 21, 5, 3, 0, 0, Math.PI * 2); cx.fill();
  // スタンド上端のハイライト
  cx.strokeStyle = '#ff6a78'; cx.lineWidth = 2;
  cx.beginPath(); cx.ellipse(x + 16, y + 13, 16, 6, 0, Math.PI, 0); cx.stroke();
}

/* 路面電車(広電): 緑＋クリームの車体 */
function drawTram(x, y) {
  // 車体(広電グリーン)
  cx.fillStyle = '#1f7a3d';
  cx.fillRect(x + 1, y + 2, 26, 14);
  // クリームの窓帯
  cx.fillStyle = '#f0ead2';
  cx.fillRect(x + 2, y + 4, 24, 6);
  // 窓
  cx.fillStyle = '#9fc3d8';
  for (let i = 0; i < 4; i++) cx.fillRect(x + 4 + i * 6, y + 5, 4, 4);
  // 前面(濃緑)＋ヘッドライト
  cx.fillStyle = '#155a2c';
  cx.fillRect(x + 1, y + 2, 4, 14);
  cx.fillStyle = '#ffe98a';
  cx.fillRect(x + 1, y + 11, 3, 2);
  // 下部の金帯
  cx.fillStyle = '#e0b341';
  cx.fillRect(x + 2, y + 12, 24, 2);
  // 車輪
  cx.fillStyle = '#222';
  cx.fillRect(x + 6, y + 16, 4, 3);
  cx.fillRect(x + 18, y + 16, 4, 3);
  // パンタグラフ
  cx.strokeStyle = '#8a8f98'; cx.lineWidth = 1;
  cx.beginPath(); cx.moveTo(x + 12, y + 2); cx.lineTo(x + 16, y - 3); cx.stroke();
}

/* 広島駅(minamoa): モダンな駅ビル。2Fに路面電車が乗り入れている表現 */
function drawStation(x, y) {
  // 駅ビル本体(ガラス張り)
  cx.fillStyle = '#aeb6c0';
  cx.fillRect(x - 6, y - 16, 40, 28);
  cx.fillStyle = '#878f9b';
  cx.fillRect(x - 6, y - 16, 40, 6);
  // ガラス窓
  cx.fillStyle = '#cfe6f2';
  for (let r = 0; r < 2; r++)
    for (let c = 0; c < 5; c++) cx.fillRect(x - 2 + c * 7, y - 8 + r * 7, 5, 5);
  // 駅名サイン(minamoa)
  cx.fillStyle = '#11335f';
  cx.fillRect(x - 4, y - 15, 30, 5);
  cx.fillStyle = '#ffd76a';
  cx.fillRect(x - 2, y - 14, 4, 3);
  // 2Fへ乗り入れる高架の開口＋緑の路面電車
  cx.fillStyle = '#23303f';
  cx.fillRect(x - 4, y + 4, 22, 12);
  drawTram(x - 6, y + 3);
}

/* カープファン: 赤いキャップ(と赤いユニフォーム)の人 */
function drawFan(sx, sy) {
  const bob = Math.sin(G.t / 350 + sx * 0.1) * 1.5;
  const y = sy + bob;
  shadow(sx + 16, sy + 29, 9);
  // 体(赤いユニフォーム)
  cx.fillStyle = '#1c1e2a'; cx.fillRect(sx + 9, y + 15, 14, 12);   // 輪郭
  cx.fillStyle = '#e60026'; cx.fillRect(sx + 10, y + 16, 12, 10);  // 赤シャツ
  cx.fillStyle = '#fff';    cx.fillRect(sx + 15, y + 16, 2, 10);   // 前立て
  // 頭
  cx.fillStyle = '#1c1e2a'; cx.fillRect(sx + 10, y + 7, 12, 10);
  cx.fillStyle = '#f3c89b'; cx.fillRect(sx + 11, y + 9, 10, 7);
  // 目
  cx.fillStyle = '#1c1e2a'; cx.fillRect(sx + 13, y + 12, 2, 2); cx.fillRect(sx + 17, y + 12, 2, 2);
  // 赤いキャップ(クラウン+つば)
  cx.fillStyle = '#e60026'; cx.fillRect(sx + 10, y + 6, 12, 4);   // クラウン
  cx.fillStyle = '#b8001c'; cx.fillRect(sx + 7, y + 9, 5, 2);     // つば
  cx.fillStyle = '#fff';    cx.fillRect(sx + 14, y + 7, 3, 2);    // 白い『C』マーク
}

/* おりづるタワー: ガラス張りの高層ビル + 屋上の赤い折り鶴 */
function drawTower(x, y) {
  cx.fillStyle = '#c4d2da';
  cx.fillRect(x + 8, y - 8, 17, 38);
  cx.fillStyle = '#93aab8';
  cx.fillRect(x + 20, y - 8, 5, 38);
  // 窓のライン
  cx.strokeStyle = '#7e95a3';
  cx.lineWidth = 1;
  cx.beginPath();
  for (let i = 0; i < 6; i++) {
    cx.moveTo(x + 8, y - 4 + i * 6);
    cx.lineTo(x + 25, y - 4 + i * 6);
  }
  cx.stroke();
  // 屋上の折り鶴モニュメント
  cx.fillStyle = '#d8344a';
  cx.beginPath();
  cx.moveTo(x + 12, y - 8);
  cx.lineTo(x + 17, y - 14);
  cx.lineTo(x + 20, y - 8);
  cx.closePath();
  cx.fill();
}
