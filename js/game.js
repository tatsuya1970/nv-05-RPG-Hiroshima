'use strict';
/* ヒロシマクエスト — メインエンジン
 * state: 'title' / 'explore' / 'dialog' / 'choice' / 'battle' / 'ending'
 */

var cv = document.getElementById('game');
var cx = cv.getContext('2d');

var G = {
  state: 'title',
  mapId: 'machi',
  px: 32, py: 6, // 広島駅(minamoa)前からスタート
  wx: 32 * TILE, wy: 6 * TILE, // 描画用ピクセル座標(タイル間を補間)
  moving: false,
  walkT: 0,
  fx: 0, fy: 1,
  player: { name: 'ユウ', lv: 1, hp: 30, maxhp: 30, mp: 10, maxmp: 10, atk: 7, def: 2, exp: 0, gold: 200 },
  inv: { onigiri: 2, okonomi: 0 },
  flags: {},
  dialog: null,
  choiceBox: null,
  battle: null,
  menuOpen: false,
  banner: null,
  held: {},
  t: 0,
};
window.G = G;

/* ---------- 会話・選択肢 API ---------- */

G.say = function (lines, cb) {
  G.dialog = { lines: lines.slice(), cb: cb || null };
  G.state = 'dialog';
};

G.choice = function (opts, cb) {
  G.choiceBox = { opts, i: 0, cb };
  G.state = 'choice';
};

G.shop = function (greeting, stockFn) {
  G.say([greeting], () => shopRound(stockFn));
};

/* 場所間移動(路面電車・船・ポータル共用) */
G.warp = function (map, x, y) {
  G.mapId = map;
  G.px = x; G.py = y;
  G.wx = x * TILE; G.wy = y * TILE;
  G.moving = false;
  G.banner = { text: MAPS[map].name, until: G.t + 1800 };
};

function shopRound(stockFn) {
  const stock = stockFn().filter(s => !s.soldout);
  const opts = stock.map(s => `${s.label}（${s.price}G）`).concat(['やめる']);
  G.choice(opts, i => {
    if (i < 0 || i >= stock.length) {
      G.say(['「まいどあり！ また おいでね」']);
      return;
    }
    const s = stock[i];
    if (G.player.gold < s.price) {
      G.say(['「お金が たりんよ」'], () => shopRound(stockFn));
      return;
    }
    G.player.gold -= s.price;
    s.onBuy(G);
    G.say([`${s.got} を 手に入れた！`], () => shopRound(stockFn));
  });
}

/* ---------- 進行状況 ---------- */

function objective() {
  if (G.flags.boss) return 'クリア！ まつりを たのしもう。（レベルあげも 自由）';
  return '宮島・大鳥居の うみぼうずを たおせ！';
}

/* 画面下に常時出す短い目標 */
function objectiveShort() {
  return objective();
}

function keyItems() {
  const f = G.flags, a = [];
  if (f.oriduru) a.push('おりづる');
  if (f.kaki && !f.shamoji) a.push('牡蠣');
  if (f.manju && !f.shamoji) a.push('贈答用もみじ饅頭');
  if (f.shamoji) a.push('御神剣しゃもじ');
  return a;
}

/* ---------- フィールド ---------- */

function npcAt(x, y) {
  return MAPS[G.mapId].npcs.find(n => !(n.hidden && n.hidden(G)) && n.x === x && n.y === y);
}

function heldAny() {
  for (let i = 0; i < arguments.length; i++) if (G.held[arguments[i]]) return true;
  return false;
}

var WALK_SPEED = 0.23; // px/ms ≒ 1タイル 140ms

function heroDir() {
  if (G.fy < 0) return 'up';
  if (G.fy > 0) return 'down';
  if (G.fx < 0) return 'left';
  return 'right';
}

/* タイルに到着した瞬間の判定(ポータル・エンカウント) */
function arrived() {
  const m = MAPS[G.mapId];
  const p = m.portals.find(p => p.x === G.px && p.y === G.py);
  if (p) {
    G.warp(p.map, p.tx, p.ty);
    return;
  }
  const t = TILES[m.grid[G.py][G.px]];
  if (m.encounters && t.enc && Math.random() < 0.13) {
    Battle.start(G, m.encounters[Math.floor(Math.random() * m.encounters.length)]);
  }
  if (G.state === 'explore' && m.event && m.event.allow(G.px, G.py) && Math.random() < m.event.chance) {
    m.event.run(G);
  }
}

function update(dt) {
  if (G.state !== 'explore') return;

  if (G.moving) {
    G.walkT += dt;
    const tx = G.px * TILE, ty = G.py * TILE;
    const step = WALK_SPEED * dt;
    if (G.wx !== tx) G.wx += Math.sign(tx - G.wx) * Math.min(step, Math.abs(tx - G.wx));
    if (G.wy !== ty) G.wy += Math.sign(ty - G.wy) * Math.min(step, Math.abs(ty - G.wy));
    if (G.wx !== tx || G.wy !== ty) return;
    G.moving = false;
    arrived();
    if (G.state !== 'explore') return;
    // 到着フレームでキーが押されたままなら、止まらず次の一歩へ
  } else {
    G.wx = G.px * TILE; // 外部からの座標変更(敗北リスポーン等)に追従
    G.wy = G.py * TILE;
  }

  let dx = 0, dy = 0;
  if (heldAny('ArrowUp', 'w')) dy = -1;
  else if (heldAny('ArrowDown', 's')) dy = 1;
  else if (heldAny('ArrowLeft', 'a')) dx = -1;
  else if (heldAny('ArrowRight', 'd')) dx = 1;
  if (!dx && !dy) { G.walkT = 0; return; }

  G.fx = dx; G.fy = dy;
  const nx = G.px + dx, ny = G.py + dy;
  const m = MAPS[G.mapId];
  if (nx < 0 || ny < 0 || nx >= m.grid[0].length || ny >= m.grid.length) { G.walkT = 0; return; }
  if (!TILES[m.grid[ny][nx]].walk || npcAt(nx, ny)) { G.walkT = 0; return; }

  G.px = nx; G.py = ny;
  G.moving = true;
}

function interact() {
  if (G.moving) return;
  const n = npcAt(G.px + G.fx, G.py + G.fy);
  if (n) n.talk(G);
}

/* ---------- メニュー ---------- */

function openMenu() {
  const opts = [];
  const ids = [];
  for (const id in G.inv) {
    if (G.inv[id] > 0) {
      opts.push(`${ITEMS[id].name} ×${G.inv[id]}`);
      ids.push(id);
    }
  }
  opts.push('とじる');
  G.menuOpen = true;
  G.choice(opts, i => {
    G.menuOpen = false;
    if (i < 0 || i >= ids.length) return;
    const P = G.player;
    if (P.hp >= P.maxhp) {
      G.say(['HPは まんたんだ。']);
      return;
    }
    const it = ITEMS[ids[i]];
    G.inv[ids[i]]--;
    const h = Math.min(it.heal, P.maxhp - P.hp);
    P.hp += h;
    Sound.sfx('heal');
    G.say([`${it.name} を たべた！ HPが ${h} かいふくした！`]);
  });
}

/* ---------- 入力 ---------- */

// 押下キーの正規化: 1文字キー(英字)は小文字に統一する。
// こうしないと Shift/CapsLock で keydown='D'・keyup='d' のようにズレ、
// held['D'] が押しっぱなし扱いで残って「勝手に右へ動く」原因になる。
function heldKey(k) { return k.length === 1 ? k.toLowerCase() : k; }

document.addEventListener('keydown', e => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
  Sound.unlock(); // ブラウザの自動再生制限はユーザー操作で解除される
  G.held[heldKey(e.key)] = true;
  press(e.key);
});
document.addEventListener('keyup', e => { G.held[heldKey(e.key)] = false; });

// フォーカスを失うと keyup を取りこぼし、キーが押しっぱなし扱いで残る。
// 画面外/別タブ/別ウィンドウへ移ったら全キーをクリアして暴走を防ぐ。
function clearHeld() { G.held = {}; }
if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('blur', clearHeld);
document.addEventListener('visibilitychange', () => { if (document.hidden) clearHeld(); });

function press(k) {
  if (k === 'm' || k === 'M') {
    const m = Sound.toggleMute();
    G.banner = { text: m ? '🔇 サウンドOFF' : '🔊 サウンドON', until: G.t + 1200 };
    return;
  }
  const ok = k === 'z' || k === 'Z' || k === 'Enter' || k === ' ';
  const cancel = k === 'x' || k === 'X' || k === 'Escape';
  const up = k === 'ArrowUp' || k === 'w' || k === 'W';
  const down = k === 'ArrowDown' || k === 's' || k === 'S';

  if (G.state === 'title') {
    if (ok) {
      G.state = 'explore';
      G.say([
        '（広島駅の あたらしい えきビル minamoa に とうちゃくした）',
        '駅の かべに はり紙が ある——',
        '【お知らせ】 宮島の海が あれており、 厳島神社の まつりは 中止の おそれが あります。 神社は たいへん こまっています。',
        '（…宮島の 神主さんに 会いに いってみよう。 船は 元安桟橋から、 電車なら 駅前の電停から 宮島口ゆきだ）',
        '（がめんの下に もくひょうが 出ている。 Xキーで メニューも ひらける）',
      ]);
    }
    return;
  }

  if (G.state === 'ending') {
    if (ok) G.state = 'explore';
    return;
  }

  if (G.state === 'battle') {
    Battle.press(G, k);
    return;
  }

  if (G.state === 'dialog') {
    if (ok) {
      G.dialog.lines.shift();
      if (!G.dialog.lines.length) {
        const cb = G.dialog.cb;
        G.dialog = null;
        G.state = 'explore';
        if (cb) cb();
      }
    }
    return;
  }

  if (G.state === 'choice') {
    const c = G.choiceBox;
    if (up) c.i = (c.i + c.opts.length - 1) % c.opts.length;
    else if (down) c.i = (c.i + 1) % c.opts.length;
    else if (ok) {
      G.choiceBox = null;
      G.state = 'explore';
      c.cb(c.i);
    } else if (cancel) {
      G.choiceBox = null;
      G.state = 'explore';
      c.cb(-1);
    }
    return;
  }

  if (G.state === 'explore') {
    if (ok) interact();
    else if (cancel) openMenu();
  }
}

/* ---------- 描画ヘルパー ---------- */

function panel(x, y, w, h) {
  cx.fillStyle = 'rgba(8, 12, 40, 0.9)';
  cx.fillRect(x, y, w, h);
  cx.strokeStyle = '#fff';
  cx.lineWidth = 2;
  cx.strokeRect(x + 3, y + 3, w - 6, h - 6);
}

function wrap(text, maxw) {
  const out = [];
  let line = '';
  for (const ch of text) {
    if (ch === '\n') { out.push(line); line = ''; continue; }
    if (cx.measureText(line + ch).width > maxw && line) {
      out.push(line);
      line = ch;
    } else {
      line += ch;
    }
  }
  out.push(line);
  return out;
}

function text(s, x, y, size, color, align) {
  cx.font = `${size}px Meiryo, sans-serif`;
  cx.fillStyle = color || '#fff';
  cx.textAlign = align || 'left';
  cx.textBaseline = 'alphabetic';
  cx.fillText(s, x, y);
}

function emoji(s, x, y, size) {
  cx.font = `${size}px serif`;
  cx.textAlign = 'center';
  cx.textBaseline = 'middle';
  cx.fillStyle = '#000';
  cx.fillText(s, x, y);
}

function shadow(x, y, r) {
  cx.fillStyle = 'rgba(0,0,0,0.25)';
  cx.beginPath();
  cx.ellipse(x, y, r, 4, 0, 0, Math.PI * 2);
  cx.fill();
}

/* ---------- 画面エフェクト(シェイク・フラッシュ・袋叩き) ---------- */

G.shakeT = 0; G.shakeDur = 1; G.shakeMag = 0;
G.flashFx = null;   // { color, t, dur }
G.impactT = 0;      // 袋叩きの衝撃マーク表示時間

function shakeScreen(ms, mag) {
  if (ms > G.shakeT) { G.shakeT = ms; G.shakeDur = ms; }
  G.shakeMag = Math.max(G.shakeMag, mag || 6);
}
function flashScreen(color, ms) { G.flashFx = { color: color || '#fff', t: ms, dur: ms }; }

/* 遭遇演出(モンスター・やくざ): 一瞬の発光＋揺れ＋効果音 */
function encounterEffect(color) {
  shakeScreen(320, 7);
  flashScreen(color || '#ffffff', 240);
  Sound.sfx('encounter');
}
/* 袋叩き・ぼこぼこ演出: 激しい揺れ＋赤フラッシュ＋連打音＋衝撃マーク */
function beatingEffect() {
  shakeScreen(700, 11);
  flashScreen('#ff2436', 420);
  G.impactT = 700;
  Sound.sfx('beating');
}

function updateEffects(dt) {
  if (G.shakeT > 0) { G.shakeT -= dt; if (G.shakeT <= 0) { G.shakeT = 0; G.shakeMag = 0; } }
  if (G.flashFx) { G.flashFx.t -= dt; if (G.flashFx.t <= 0) G.flashFx = null; }
  if (G.impactT > 0) G.impactT -= dt;
}

function hexToRgba(hex, a) {
  let h = String(hex).replace('#', '');
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${a})`;
}

/* ---------- 描画 ---------- */

/* 主人公中心のカメラ(マップ端でクランプ) */
function camera() {
  const m = MAPS[G.mapId];
  const mw = m.grid[0].length * TILE, mh = m.grid.length * TILE;
  let camx = Math.round(G.wx) + TILE / 2 - 320;
  let camy = Math.round(G.wy) + TILE / 2 - 240;
  camx = mw <= 640 ? (mw - 640) / 2 : Math.max(0, Math.min(mw - 640, camx));
  camy = mh <= 480 ? (mh - 480) / 2 : Math.max(0, Math.min(mh - 480, camy));
  return { x: camx, y: camy };
}

/* 1タイルのドット絵の木(影＋幹＋重ねた葉) */
function drawTreeTile(sx, sy) {
  cx.fillStyle = 'rgba(0,0,0,0.18)';
  cx.beginPath(); cx.ellipse(sx + 16, sy + 27, 9, 3, 0, 0, Math.PI * 2); cx.fill();
  cx.fillStyle = '#6e4b2c';
  cx.fillRect(sx + 14, sy + 17, 4, 9);
  cx.fillStyle = '#256b34';
  cx.beginPath(); cx.arc(sx + 16, sy + 12, 9, 0, Math.PI * 2); cx.fill();
  cx.fillStyle = '#34924a';
  cx.beginPath(); cx.arc(sx + 12, sy + 11, 6, 0, Math.PI * 2); cx.fill();
  cx.beginPath(); cx.arc(sx + 20, sy + 13, 6, 0, Math.PI * 2); cx.fill();
  cx.fillStyle = '#49ad5e';
  cx.beginPath(); cx.arc(sx + 14, sy + 9, 4, 0, Math.PI * 2); cx.fill();
}

function renderMap() {
  const m = MAPS[G.mapId];
  const cam = camera();
  const grid = m.grid;
  const GW = grid[0].length, GH = grid.length;
  const isWater = (x, y) => {
    if (x < 0 || y < 0 || x >= GW || y >= GH) return true; // 画面外は水(海の縁)
    const tt = TILES[grid[y][x]];
    return !!(tt && tt.water);
  };
  const x0 = Math.max(0, Math.floor(cam.x / TILE));
  const y0 = Math.max(0, Math.floor(cam.y / TILE));
  const x1 = Math.min(GW - 1, Math.ceil((cam.x + 640) / TILE));
  const y1 = Math.min(GH - 1, Math.ceil((cam.y + 480) / TILE));

  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const ch = grid[y][x];
      const t = TILES[ch];
      const sx = x * TILE - cam.x, sy = y * TILE - cam.y;
      const hsh = (x * 73856 + y * 19349) >>> 0; // タイル固定の擬似乱数

      // 川・海: 2トーンの水面＋動く波＋岸の浅瀬で自然な水際に
      if (t.water) {
        cx.fillStyle = '#2f6fc0';
        cx.fillRect(sx, sy, TILE, TILE);
        cx.fillStyle = 'rgba(120,180,225,0.28)';
        cx.fillRect(sx, sy + 5, TILE, 7);
        if ((x + y + Math.floor(G.t / 600)) % 3 === 0) {
          cx.fillStyle = 'rgba(255,255,255,0.28)';
          cx.fillRect(sx + 6, sy + 14, 14, 2);
          cx.fillRect(sx + 15, sy + 23, 9, 2);
        }
        cx.fillStyle = 'rgba(196,226,238,0.55)'; // 岸辺の浅瀬
        if (!isWater(x, y - 1)) cx.fillRect(sx, sy, TILE, 5);
        if (!isWater(x, y + 1)) cx.fillRect(sx, sy + TILE - 5, TILE, 5);
        if (!isWater(x - 1, y)) cx.fillRect(sx, sy, 5, TILE);
        if (!isWater(x + 1, y)) cx.fillRect(sx + TILE - 5, sy, 5, TILE);
        continue;
      }

      // 陸のベース
      cx.fillStyle = t.color;
      cx.fillRect(sx, sy, TILE, TILE);

      // 草むら: 色ムラ＋草の房＋ときどき花
      if (ch === '.') {
        cx.fillStyle = (hsh % 3 === 0) ? 'rgba(255,255,255,0.06)'
                     : (hsh % 3 === 1) ? 'rgba(0,0,0,0.05)' : 'rgba(150,210,150,0.07)';
        cx.fillRect(sx, sy, TILE, TILE);
        cx.fillStyle = 'rgba(30,86,38,0.5)';
        cx.fillRect(sx + 5 + (hsh % 5), sy + 20, 2, 5);
        cx.fillRect(sx + 17 + (hsh % 4), sy + 12, 2, 5);
        cx.fillRect(sx + 24 + (hsh % 3), sy + 24, 2, 4);
        if (hsh % 9 === 0) { // 花
          cx.fillStyle = ['#f6d34a', '#ef7da0', '#ffffff', '#c79bf0'][hsh % 4];
          cx.fillRect(sx + 11 + (hsh % 6), sy + 8 + (hsh % 5), 3, 3);
        }
        if (hsh % 29 === 0) { // まばらな茂み(装飾・通行は可)
          const bx = sx + 8 + (hsh % 12), by = sy + 18;
          cx.fillStyle = '#2c7a3c';
          cx.beginPath(); cx.arc(bx + 4, by, 6, 0, Math.PI * 2); cx.fill();
          cx.fillStyle = '#3a9a4e';
          cx.beginPath(); cx.arc(bx, by - 2, 4, 0, Math.PI * 2); cx.fill();
          cx.beginPath(); cx.arc(bx + 8, by - 1, 4, 0, Math.PI * 2); cx.fill();
        }
      }

      // 砂浜: 細かな粒
      if (ch === 's') {
        cx.fillStyle = 'rgba(0,0,0,0.06)';
        cx.fillRect(sx + 6 + (hsh % 7), sy + 10, 2, 2);
        cx.fillRect(sx + 19 + (hsh % 5), sy + 22, 2, 2);
      }

      // 道: 縁取りと小石でアスファルト感
      if (ch === '=') {
        cx.fillStyle = 'rgba(110,90,62,0.20)';
        cx.fillRect(sx, sy, TILE, 2);
        cx.fillRect(sx, sy + TILE - 2, TILE, 2);
        cx.fillStyle = 'rgba(255,255,255,0.10)';
        cx.fillRect(sx + 7 + (hsh % 10), sy + 13, 3, 2);
        cx.fillRect(sx + 2 + (hsh % 12), sy + 24, 2, 2);
      }

      if (t.bridge) {
        cx.fillStyle = '#8a6a45';
        cx.fillRect(sx, sy + 3, TILE, 26);
        cx.fillStyle = '#6e5436';
        cx.fillRect(sx, sy + 3, TILE, 2);
        cx.fillRect(sx, sy + 27, TILE, 2);
        cx.fillRect(sx, sy + 14, TILE, 2);
      }

      // 線路: 枕木＋金属レール2本
      if (t.rail) {
        cx.fillStyle = '#6b5a45';
        for (let i = 2; i < TILE; i += 8) cx.fillRect(sx + i, sy + 9, 3, 14);
        cx.fillStyle = '#9296a0';
        cx.fillRect(sx, sy + 10, TILE, 3);
        cx.fillRect(sx, sy + 19, TILE, 3);
      }

      // 建物: 屋根＋窓＋ドア
      if (t.roof) {
        cx.fillStyle = t.roof;
        cx.fillRect(sx, sy, TILE, 12);
        cx.fillStyle = 'rgba(0,0,0,0.15)';
        cx.fillRect(sx, sy + 10, TILE, 2);
        cx.fillStyle = t.win || '#e8ddc0';
        cx.fillRect(sx + 5, sy + 16, 5, 5);
        cx.fillRect(sx + 22, sy + 16, 5, 5);
        cx.fillRect(sx + 5, sy + 24, 5, 4);
        cx.fillRect(sx + 22, sy + 24, 5, 4);
        cx.fillStyle = 'rgba(40,28,18,0.45)';
        cx.fillRect(sx + 13, sy + 22, 6, 10);
      }

      if (t.rock) {
        cx.fillStyle = '#6f6557';
        cx.fillRect(sx + 4, sy + 6, 10, 8);
        cx.fillRect(sx + 18, sy + 18, 9, 7);
        cx.fillStyle = '#a59a88';
        cx.fillRect(sx + 18, sy + 4, 8, 5);
      }

      // 木はドット絵、その他の deco は絵文字
      if (ch === 'T') drawTreeTile(sx, sy);
      else if (t.deco) emoji(t.deco, sx + 16, sy + 17, 26);
    }
  }

  for (const n of m.npcs) {
    if (n.hidden && n.hidden(G)) continue;
    const sx = n.x * TILE - cam.x, sy = n.y * TILE - cam.y;
    if (sx < -64 || sx > 704 || sy < -64 || sy > 544) continue;
    if (n.draw) { n.draw(sx, sy); continue; }
    if (n.still) {
      emoji(n.emoji, sx + 16, sy + 14, n.size || 24);
    } else {
      const bob = Math.sin(G.t / 350 + n.x * 1.7) * (n.bigBob ? 3 : 1.5);
      shadow(sx + 16, sy + 29, n.bigBob ? 12 : 9);
      emoji(n.emoji, sx + 16, sy + 15 + bob, n.size || 24);
    }
  }

  // 主人公
  const hx = G.wx - cam.x, hy = G.wy - cam.y;
  shadow(hx + 16, hy + 29, 9);
  const frame = G.moving ? Math.floor(G.walkT / 110) % 4 : 0;
  drawHero(hx, hy - 6, heroDir(), frame, 2);
}

function renderHUD() {
  const P = G.player;
  panel(8, 8, 286, 32);
  text(`Lv${P.lv}  HP ${P.hp}/${P.maxhp}  MP ${P.mp}/${P.maxmp}  ${P.gold}G`, 20, 29, 14);
  const name = MAPS[G.mapId].name;
  cx.font = '14px Meiryo, sans-serif';
  const w = cx.measureText(name).width + 28;
  panel(632 - w, 8, w, 32);
  text(name, 632 - w + 14, 29, 14, '#ffd76a');

  // 常時表示の目標バー(探索中のみ)
  if (G.state === 'explore') {
    const obj = '🎯 ' + objectiveShort();
    cx.font = '13px Meiryo, sans-serif';
    const ow = Math.min(616, cx.measureText(obj).width + 28);
    panel(8, 446, ow, 26);
    text(obj, 22, 464, 13, '#ffe9a0');
  }

  if (G.banner && G.t < G.banner.until) {
    cx.font = '26px Meiryo, sans-serif';
    const bw = cx.measureText(G.banner.text).width + 60;
    panel(320 - bw / 2, 200, bw, 56);
    text(G.banner.text, 320, 238, 26, '#ffd76a', 'center');
  }
}

function renderDialog() {
  panel(16, 354, 608, 110);
  cx.font = '17px Meiryo, sans-serif'; // wrapの計測を実描画(17px)と一致させる
  const lines = wrap(G.dialog.lines[0], 560);
  for (let i = 0; i < Math.min(lines.length, 4); i++) {
    text(lines[i], 36, 384 + i * 24, 17);
  }
  if (Math.floor(G.t / 400) % 2 === 0) text('▼', 596, 450, 14, '#ffd76a');
}

function renderChoice() {
  const c = G.choiceBox;
  cx.font = '17px Meiryo, sans-serif';
  let w = 120;
  for (const o of c.opts) w = Math.max(w, cx.measureText(o).width);
  w += 64;
  const h = c.opts.length * 28 + 28;
  const x = 624 - w, y = 346 - h;
  panel(x, y, w, h);
  for (let i = 0; i < c.opts.length; i++) {
    if (i === c.i) text('▶', x + 16, y + 32 + i * 28, 17, '#ffd76a');
    text(c.opts[i], x + 40, y + 32 + i * 28, 17, i === c.i ? '#ffd76a' : '#fff');
  }
}

function renderStatus() {
  const P = G.player;
  const rows = [
    [`${P.name}  Lv ${P.lv}`, '#ffd76a'],
    [`HP ${P.hp}/${P.maxhp}   MP ${P.mp}/${P.maxmp}`],
    [`こうげき ${P.atk}   まもり ${P.def}`],
    [`つぎのレベルまで あと ${Math.max(0, P.lv * 12 - P.exp)}`],
    [`しょじ金 ${P.gold}G`],
  ];
  const keys = keyItems();
  if (keys.length) {
    rows.push(['― だいじなもの ―', '#9ecbff']);
    for (const k of keys) rows.push([`・${k}`]);
  }
  rows.push(['― もくひょう ―', '#9ecbff']);
  cx.font = '15px Meiryo, sans-serif';
  const objLines = wrap(objective(), 250);
  const h = (rows.length + objLines.length) * 22 + 26;
  panel(16, 50, 300, h);
  let yy = 78;
  for (const r of rows) {
    text(r[0], 34, yy, 15, r[1] || '#fff');
    yy += 22;
  }
  for (const l of objLines) {
    text(l, 34, yy, 15);
    yy += 22;
  }
}

function renderBattle() {
  const B = G.battle, P = G.player;
  const g = cx.createLinearGradient(0, 0, 0, 480);
  g.addColorStop(0, '#101a3a');
  g.addColorStop(1, '#23335e');
  cx.fillStyle = g;
  cx.fillRect(0, 0, 640, 480);

  // 敵(ゆらゆら浮遊 / スプライト持ちはドット絵で)
  text(B.e.name, 320, 96, 20, '#fff', 'center');
  shadow(320, 232, 28);
  if (B.e.sprite && ENEMY_SPRITES[B.e.sprite]) {
    cx.imageSmoothingEnabled = false;
    cx.drawImage(ENEMY_SPRITES[B.e.sprite], 320 - 60, 116 + Math.sin(G.t / 500) * 3, 120, 120);
  } else {
    emoji(B.e.emoji, 320, 180 + Math.sin(G.t / 400) * 4, 80);
  }
  const ratio = Math.max(0, B.hp / B.e.hp);
  cx.fillStyle = '#333';
  cx.fillRect(220, 240, 200, 14);
  cx.fillStyle = ratio > 0.5 ? '#5fd068' : ratio > 0.25 ? '#ffd76a' : '#ff6a6a';
  cx.fillRect(220, 240, 200 * ratio, 14);
  cx.strokeStyle = '#fff';
  cx.lineWidth = 1;
  cx.strokeRect(220, 240, 200, 14);
  if (B.boss) text(`${B.hp} / ${B.e.hp}`, 320, 274, 14, '#fff', 'center');

  // 主人公(後ろ姿で対峙)
  shadow(140, 330, 14);
  drawHero(116, 276 + Math.sin(G.t / 450) * 2, 'up', 0, 3);

  // プレイヤーパネル
  panel(16, 352, 190, 112);
  text(`${P.name}  Lv ${P.lv}`, 34, 382, 16, '#ffd76a');
  text(`HP ${P.hp}/${P.maxhp}`, 34, 410, 16);
  text(`MP ${P.mp}/${P.maxmp}`, 34, 438, 16);

  // メッセージ / コマンド
  panel(214, 352, 410, 112);
  if (B.mode === 'msg') {
    const lines = wrap(B.queue[0] || '', 360);
    for (let i = 0; i < Math.min(lines.length, 3); i++) {
      text(lines[i], 234, 386 + i * 26, 16);
    }
    if (Math.floor(G.t / 400) % 2 === 0) text('▼', 596, 450, 14, '#ffd76a');
  } else if (B.mode === 'cmd') {
    for (let i = 0; i < Battle.CMDS.length; i++) {
      if (i === B.cmd) text('▶', 240, 382 + i * 24, 16, '#ffd76a');
      text(Battle.CMDS[i], 264, 382 + i * 24, 16, i === B.cmd ? '#ffd76a' : '#fff');
    }
  } else if (B.mode === 'item') {
    const list = Battle.itemList(G).map(id => `${ITEMS[id].name} ×${G.inv[id]}`).concat(['もどる']);
    for (let i = 0; i < list.length; i++) {
      if (i === B.item) text('▶', 240, 382 + i * 24, 16, '#ffd76a');
      text(list[i], 264, 382 + i * 24, 16, i === B.item ? '#ffd76a' : '#fff');
    }
  }
}

function renderTitle() {
  const g = cx.createLinearGradient(0, 0, 0, 480);
  g.addColorStop(0, '#1a1030');
  g.addColorStop(1, '#5e2335');
  cx.fillStyle = g;
  cx.fillRect(0, 0, 640, 480);
  emoji('⛩️', 320, 130, 84);
  drawHero(180, 88 + Math.sin(G.t / 500) * 3, 'right', 0, 5);
  text('ヒロシマクエスト', 320, 230, 42, '#ffd76a', 'center');
  text('〜 厳島の うみぼうず 〜', 320, 268, 20, '#fff', 'center');
  text('あれた海を しずめて、 宮島の まつりを すくえ！', 320, 298, 16, '#ffe9a0', 'center');
  emoji('🦌 🍁 🐟 🚃 🥞', 320, 334, 24);
  text('移動: 矢印キー / WASD   決定: Z・Enter   メニュー: X   サウンド: M', 320, 380, 14, '#cfd3e0', 'center');
  if (Math.floor(G.t / 500) % 2 === 0) {
    text('─ Enterキーで はじめる ─', 320, 430, 18, '#fff', 'center');
  }
}

function renderEnding() {
  const P = G.player;
  const g = cx.createLinearGradient(0, 0, 0, 480);
  g.addColorStop(0, '#0a0a2a');
  g.addColorStop(1, '#33205e');
  cx.fillStyle = g;
  cx.fillRect(0, 0, 640, 480);
  emoji('🎆', 160, 100, 56);
  emoji('🎆', 480, 80, 44);
  emoji('⛩️', 320, 170, 72);
  text('大鳥居に へいわが もどった！', 320, 260, 26, '#ffd76a', 'center');
  text('まつりの よるは ふけていく ──', 320, 300, 18, '#fff', 'center');
  text(`とうたつレベル ${P.lv} ／ しょじ金 ${P.gold}G`, 320, 350, 16, '#cfd3e0', 'center');
  text('ヒロシマクエスト 〜 完 〜', 320, 400, 20, '#fff', 'center');
  if (Math.floor(G.t / 500) % 2 === 0) {
    text('Enterで まちへ もどる（クリア後も あそべます）', 320, 445, 14, '#9ecbff', 'center');
  }
}

function drawScene() {
  if (G.state === 'title') { renderTitle(); return; }
  if (G.state === 'ending') { renderEnding(); return; }
  if (G.state === 'battle') { renderBattle(); return; }
  renderMap();
  renderHUD();
  if (G.state === 'dialog') renderDialog();
  if (G.state === 'choice') {
    if (G.menuOpen) renderStatus();
    renderChoice();
  }
}

function render() {
  cx.fillStyle = '#000';
  cx.fillRect(0, 0, 640, 480);

  // 画面シェイク(エフェクト中だけキャンバスをずらす)
  let ox = 0, oy = 0;
  if (G.shakeT > 0) {
    const k = G.shakeMag * (G.shakeT / G.shakeDur);
    ox = (Math.random() * 2 - 1) * k;
    oy = (Math.random() * 2 - 1) * k;
  }
  cx.save();
  cx.translate(Math.round(ox), Math.round(oy));
  drawScene();
  cx.restore();

  // 袋叩きの衝撃マーク(点滅)
  if (G.impactT > 0 && Math.floor(G.t / 90) % 2 === 0) {
    emoji('💥', 170, 150, 60);
    emoji('💢', 480, 130, 48);
    emoji('💥', 360, 320, 52);
  }

  // フラッシュ(発光オーバーレイ)
  if (G.flashFx) {
    const a = Math.max(0, Math.min(0.7, 0.7 * (G.flashFx.t / G.flashFx.dur)));
    cx.fillStyle = hexToRgba(G.flashFx.color, a);
    cx.fillRect(0, 0, 640, 480);
  }
}

/* ---------- メインループ ---------- */

var last = 0;
function loop(ts) {
  const dt = Math.min(50, ts - last);
  last = ts;
  G.t += dt;
  // BGMは常時ループ。戦闘中は戦闘曲、それ以外はフィールド曲へ自動で切替。
  // (各関数は同じ曲が流れていれば何もしないので毎フレーム呼んで良い)
  if (G.state === 'battle') Sound.startBattle(); else Sound.playField();
  updateEffects(dt);
  update(dt);
  render();
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
