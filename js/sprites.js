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
