'use strict';
/* ヒロシマクエスト — バトルロジック
 * 状態は G.battle に持つ。描画は game.js 側。
 * mode: 'msg'(メッセージ送り) / 'cmd'(コマンド選択) / 'item'(どうぐ選択)
 */

var Battle = (function () {

  const CMDS = ['たたかう', 'カープだましい (MP3)', 'どうぐ', 'にげる'];

  function dmg(atk, def) {
    return Math.max(1, Math.round(atk * (0.85 + Math.random() * 0.3) - def * 0.5));
  }

  /* 表示メッセージの内容に合わせて効果音を鳴らす(テキスト表示と同期) */
  function cue(m) {
    if (!m) return;
    if (m.indexOf('あらわれた') >= 0) return Sound.sfx('encounter');
    if (m.indexOf('うけた') >= 0) return Sound.sfx('hurt');        // 被弾
    if (m.indexOf('かいふく') >= 0) return Sound.sfx('heal');
    if (m.indexOf('たおした') >= 0) return Sound.sfx('win');
    if (m.indexOf('レベルアップ') >= 0) return Sound.sfx('levelup');
    if (m.indexOf('にげだした') >= 0) return Sound.sfx('flee');
    if (m.indexOf('まっくら') >= 0) return Sound.sfx('lose');
    if (m.indexOf('カープだましい') >= 0 || m.indexOf('こんしんの') >= 0) return Sound.sfx('skill');
    if (m.indexOf('ダメージ') >= 0) return Sound.sfx('hit');        // 与ダメージ
    if (m.indexOf('こうげき') >= 0) return Sound.sfx('attack');
  }

  function setMsgs(G, q, after) {
    const B = G.battle;
    B.queue = q;
    B.mode = 'msg';
    B.after = after;
    cue(q[0]); // 先頭メッセージは即表示されるのでここで鳴らす
  }

  function itemList(G) {
    return Object.keys(G.inv).filter(id => G.inv[id] > 0);
  }

  function endBattle(G) {
    const wasBoss = G.battle.boss;
    G.battle = null;
    G.state = 'explore';
    if (wasBoss) bossVictory(G);
  }

  function enemyTurn(G, q) {
    const B = G.battle, P = G.player;
    const d = dmg(B.e.atk, P.def);
    P.hp = Math.max(0, P.hp - d);
    q.push(`${B.e.name} の こうげき！ ${d} の ダメージを うけた！`);
    if (P.hp <= 0) {
      q.push('目のまえが まっくらに なった……');
      setMsgs(G, q, () => lose(G));
    } else {
      setMsgs(G, q, () => { B.mode = 'cmd'; });
    }
  }

  function win(G, q) {
    const B = G.battle, P = G.player;
    q.push(`${B.e.name} を たおした！`);
    P.gold += B.e.gold;
    P.exp += B.e.exp;
    q.push(`${B.e.exp} の けいけんち と ${B.e.gold}G を 手に入れた！`);
    while (P.exp >= P.lv * 12) {
      P.exp -= P.lv * 12;
      P.lv++;
      P.maxhp += 6; P.maxmp += 3; P.atk += 2; P.def += 1;
      P.hp = P.maxhp; P.mp = P.maxmp;
      q.push(`レベルアップ！ ${P.name} は レベル ${P.lv} に なった！`);
    }
    setMsgs(G, q, () => endBattle(G));
  }

  function lose(G) {
    const P = G.player;
    P.hp = P.maxhp;
    P.mp = P.maxmp;
    P.gold = Math.floor(P.gold / 2);
    G.battle = null;
    G.mapId = 'machi';
    G.px = 32; G.py = 6; // 広島駅前で目をさます
    G.state = 'explore';
    G.say(['気がつくと 広島駅前に もどっていた……', '（しょじ金が はんぶんに なってしまった）']);
  }

  function attack(G, q, mult, isSkill) {
    const B = G.battle, P = G.player;
    if (!isSkill) q.push(`${P.name} の こうげき！`);
    const d = dmg(P.atk * mult, B.e.def);
    B.hp -= d;
    q.push(`${B.e.name} に ${d} の ダメージ！`);
    if (B.hp <= 0) {
      B.hp = 0;
      win(G, q);
    } else {
      enemyTurn(G, q);
    }
  }

  function useItem(G, id) {
    const P = G.player;
    const it = ITEMS[id];
    G.inv[id]--;
    const h = Math.min(it.heal, P.maxhp - P.hp);
    P.hp += h;
    const q = [`${it.name} を たべた！ HPが ${h} かいふくした！`];
    enemyTurn(G, q);
  }

  function doCmd(G, i) {
    const B = G.battle, P = G.player;
    if (i === 0) {
      attack(G, [], 1, false);
    } else if (i === 1) {
      if (P.mp < 3) {
        setMsgs(G, ['MPが たりない！'], () => { B.mode = 'cmd'; });
        return;
      }
      P.mp -= 3;
      attack(G, [`${P.name} の カープだましい！ こんしんの 一撃！`], 1.9, true);
    } else if (i === 2) {
      if (!itemList(G).length) {
        setMsgs(G, ['どうぐを もっていない！'], () => { B.mode = 'cmd'; });
        return;
      }
      B.item = 0;
      B.mode = 'item';
    } else {
      if (B.boss) {
        enemyTurn(G, ['にげられない！']);
      } else if (Math.random() < 0.6) {
        setMsgs(G, ['うまく にげだした！'], () => { G.battle = null; G.state = 'explore'; });
      } else {
        enemyTurn(G, ['にげられなかった！']);
      }
    }
  }

  return {
    CMDS,
    itemList,

    start(G, id) {
      const e = ENEMIES[id];
      G.battle = {
        e, hp: e.hp,
        mode: 'msg',
        queue: [`${e.name} が あらわれた！`],
        after: () => { G.battle.mode = 'cmd'; },
        cmd: 0, item: 0,
        boss: !!e.boss,
      };
      G.state = 'battle';
      cue(G.battle.queue[0]); // 「あらわれた！」に同期して出現SE
      // 遭遇エフェクト(発光＋揺れ)。効果音は上の cue が鳴らす
      if (typeof shakeScreen === 'function') { shakeScreen(340, 7); flashScreen('#ffffff', 240); }
    },

    press(G, k) {
      const B = G.battle;
      if (!B) return;
      const ok = k === 'z' || k === 'Z' || k === 'Enter' || k === ' ';
      const cancel = k === 'x' || k === 'X' || k === 'Escape';
      const up = k === 'ArrowUp' || k === 'w' || k === 'W';
      const down = k === 'ArrowDown' || k === 's' || k === 'S';

      if (B.mode === 'msg') {
        if (ok) {
          B.queue.shift();
          if (B.queue.length) {
            cue(B.queue[0]); // 次の行が表示される瞬間に効果音
          } else {
            const f = B.after;
            B.after = null;
            if (f) f();
          }
        }
        return;
      }

      if (B.mode === 'cmd') {
        if (up) { B.cmd = (B.cmd + CMDS.length - 1) % CMDS.length; Sound.sfx('select'); }
        else if (down) { B.cmd = (B.cmd + 1) % CMDS.length; Sound.sfx('select'); }
        else if (ok) doCmd(G, B.cmd);
        return;
      }

      if (B.mode === 'item') {
        const n = itemList(G).length + 1; // +「もどる」
        if (up) { B.item = (B.item + n - 1) % n; Sound.sfx('select'); }
        else if (down) { B.item = (B.item + 1) % n; Sound.sfx('select'); }
        else if (cancel) B.mode = 'cmd';
        else if (ok) {
          if (B.item === n - 1) { B.mode = 'cmd'; return; }
          useItem(G, itemList(G)[B.item]);
        }
      }
    },
  };
})();
