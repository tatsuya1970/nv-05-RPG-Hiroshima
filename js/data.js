'use strict';
/* ヒロシマクエスト — ゲームデータ定義
 * タイル / マップ / NPC / 敵 / アイテム / 路面電車
 *
 * 広島のまち(40x26)は実際の地理に対応:
 *   西側に本川(x6-7) / 元安川(x12-13) の三角州(中州=平和公園)。駅の東〜南は陸続き(川・島なし)。
 *   元安川東岸・元安橋のたもと(元安桟橋のすぐ上)に原爆ドーム・おりづるタワー、
 *   その南の中州(中島町)に平和記念公園(慰霊碑・ガイド・折り鶴のおばあさん)、
 *   北に広島城・県庁、中心部にお好み村、東に広島駅(minamoa)、その右(東)にマツダスタジアム。
 * 宮島(30x20)は北が海(本土側)、桟橋は北東、厳島神社・大鳥居は北西、南に弥山。
 */

var TILE = 32;

var TILES = {
  '.': { color: '#4e9e5f', walk: true,  enc: true },                  // 草むら
  '=': { color: '#cfb98e', walk: true },                              // 道
  'R': { color: '#9b8f7a', walk: true,  rail: true },                 // 路面電車の軌道
  '+': { color: '#3f7fd1', walk: true,  bridge: true },               // 橋
  's': { color: '#e9dcab', walk: true },                              // 砂浜
  '~': { color: '#3f7fd1', walk: false, water: true },                // 海・川
  'T': { color: '#4e9e5f', walk: false, deco: '🌳' },                 // 木
  'B': { color: '#9aa3ae', walk: false, roof: '#6f7886', win: '#cfe3ee' }, // ビル
  'b': { color: '#b9c0c9', walk: false, roof: '#8a92a0' },            // 大型施設
  'h': { color: '#a8835a', walk: false, roof: '#7c5c3c' },            // 木造の家・町家
  'v': { color: '#c65a3e', walk: false, roof: '#a23f28' },            // 神社(朱塗り)
  'S': { color: '#b5552e', walk: false, deco: '🏮' },                 // 灯籠
  '^': { color: '#8d8273', walk: false, rock: true },                 // 岩山
  'M': { color: '#d8dce2', walk: false, deco: '🕊️' },                 // 慰霊碑
  'G': { color: '#3f7fd1', walk: false, deco: '⛩️' },                 // 大鳥居
};

var ITEMS = {
  onigiri: { name: 'むさしのおにぎり', heal: 30,  price: 50 },
  okonomi: { name: 'お好み焼き',       heal: 999, price: 120 },
};

var ENEMIES = {
  inoshishi: { name: 'あばれイノシシ', emoji: '🐗', hp: 18, atk: 6,  def: 2, exp: 10, gold: 28 },
  kamome:    { name: 'カモメかいぞく', emoji: '🐦', hp: 14, atk: 5,  def: 1, exp: 7,  gold: 22 },
  koi:       { name: 'ぬしゴイ',       emoji: '🐟', hp: 30, atk: 7,  def: 3, exp: 16, gold: 40 },
  yakuza:    { name: 'やくざ',         emoji: '🕴️', sprite: 'yakuza', hp: 22, atk: 7,  def: 3, exp: 13, gold: 60 },
  umibozu:   { name: 'うみぼうず',     emoji: '👹', hp: 110, atk: 11, def: 4, exp: 100, gold: 500, boss: true },
};

/* ---------- まちのランダムイベント: やくざ ---------- */

function yakuzaEvent(G) {
  if (typeof encounterEffect === 'function') encounterEffect('#ff4040'); // 遭遇エフェクト＋効果音
  G.say([
    'やくざ「おう、 にいちゃん。 ええカッコして どこ いくんじゃ?」',
    'やくざに からまれた！',
  ], () => {
    G.choice(['お金をあげる', '土下座する', '戦う', '逃げる'], i => {
      if (i === 0) {
        if (G.player.gold >= 50) {
          G.player.gold -= 50;
          G.say([
            '50G を そっと わたした……',
            'やくざ「ま、 ええじゃろ。 きいつけて かえりんさいよ」',
          ]);
        } else {
          G.say([
            'ポケットには ' + G.player.gold + 'G しか ない……',
            'やくざ「しけとるのう！ いんでまえ！」',
            '（みのがして もらえた）',
          ]);
        }
      } else if (i === 1) {
        if (Math.random() < 0.5) {
          G.say([
            'いきおいよく 土下座した！',
            'やくざ「…………」',
            'やくざ「ええ土下座じゃ。 にいちゃん、 みどころが あるのう」',
            '（みのがして もらえた）',
          ]);
        } else {
          // 土下座が通じず、ぼこぼこにされて お金を巻き上げられる
          G.say([
            'いきおいよく 土下座した！',
            'やくざ「土下座で すむと おもうとるんか！ なめとんのか！」',
            'ボコッ！ ボカッ！ ドカッ！！　ぼこぼこに された！！',
          ], () => {
            if (typeof beatingEffect === 'function') beatingEffect();
            const P = G.player;
            const dmg = Math.max(1, Math.floor(P.maxhp * 0.3));
            P.hp = Math.max(1, P.hp - dmg);
            const robbed = Math.min(P.gold, Math.floor(P.gold * 0.5) + 30);
            P.gold -= robbed;
            G.say([
              dmg + ' の ダメージ！ さらに さいふから ' + robbed + 'G を まきあげられた……',
              'やくざ「ええ かもじゃ。 また こいや」',
            ]);
          });
        }
      } else if (i === 2) {
        G.say(['やくざ「ほう…… ええ度胸じゃ！」'], () => Battle.start(G, 'yakuza'));
      } else {
        if (Math.random() < 0.6) {
          G.say(['ぜんりょくで にげだした！ なんとか まいたようだ……']);
        } else {
          G.say([
            'にげだしたが まわりこまれて しまった！',
            'やくざ「にがさんけぇ！」',
          ], () => Battle.start(G, 'yakuza'));
        }
      }
    });
  });
}

/* ---------- 路面電車(広島電鉄) ---------- */

var TRAM_STOPS = [
  { key: 'eki',    label: '広島駅',           go(G) { G.warp('machi', 31, 7); } },
  { key: 'hatcho', label: '八丁堀',           go(G) { G.warp('machi', 24, 9); } },
  { key: 'kamiya', label: '紙屋町',           go(G) { G.warp('machi', 18, 9); } },
  { key: 'dome',   label: '原爆ドーム前',     go(G) { G.warp('machi', 16, 9); } },
  { key: 'guchi',  label: '宮島口(宮島ゆき)', go(G) {
      G.warp('miyajima', 22, 4);
      G.say(['宮島口から フェリーに のりかえて、 宮島に わたった！']);
    } },
  { key: 'koi',    label: '西広島(己斐)',     go(G) { G.warp('machi', 2, 9); } },
];

function rideTram(G, fromKey) {
  const dest = TRAM_STOPS.filter(s => s.key !== fromKey);
  G.choice(dest.map(s => s.label).concat(['やめる']), i => {
    if (i < 0 || i >= dest.length) return;
    G.say(['チンチン♪ 「つぎは〜 ' + dest[i].label + ' 〜」', 'ガタン ゴトン…… ガタン ゴトン……'], () => dest[i].go(G));
  });
}

function tramStop(x, y, key, label) {
  return {
    x, y, emoji: '🚏', size: 22, name: '電停(' + label + ')', still: true,
    talk(G) {
      G.say(['電停「' + label + '」。 ちょうど 電車が すべりこんできた！'], () => rideTram(G, key));
    },
  };
}

function landmark(x, y, emoji, size, name, lines) {
  return { x, y, emoji, size, name, still: true, talk(G) { G.say(typeof lines === 'function' ? lines(G) : lines); } };
}

/* 外国人観光客(平和公園・原爆ドーム・宮島などに配置) */
function tourist(x, y, lines) {
  return { x, y, emoji: '👱', name: '外国人観光客', talk(G) { G.say(lines); } };
}

var MAPS = {

  /* ========== 広島のまち(40 x 26) ========== */
  machi: {
    name: '広島のまち',
    grid: [
      'TTTTTT~~TTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTT',
      'TTTTT.~~.........bbb............TTTT....',
      'TTTTT.~~.........bbb....................',
      '......~~================================',
      '......~~~++~~~..bbb...........bbbbbb....',
      '......~~....~~................bbbbbb....',
      '......~~....~~............=====RR=======',
      '......~~....~~=================RR=======',
      'RRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRR======',
      '======++====++==========================',
      '......~~....~~=.....BbbbB...............',
      '......~~....~~============..............',
      '......~~....~~=.........................',
      '......~~....~~..........................',
      '......~~....~~..................bbbbb...',
      '......~~.M..~~..........................',
      'TTT...~~....~~................hh..hh....',
      'TTT...~~....~~..hh..hh..................',
      'TTTT..~~....~~......................TTTT',
      'TTT...~~....~~..hh....hh............TT..',
      'TT....~~....~~........................TT',
      'ssssss~~ssss~~ssssssssssssssssssssssssss',
      '~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~',
      '~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~',
      '~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~',
      '~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~',
    ],
    portals: [],
    encounters: null,
    /* 歩いているとたまにやくざに絡まれる(平和記念公園の中州 x8-11 は除外) */
    event: {
      chance: 0.04,
      allow(x, y) { return !(x >= 8 && x <= 11); },
      run(G) { yakuzaEvent(G); },
    },
    npcs: [
      /* --- ランドマーク --- */
      {
        x: 14, y: 10, name: '原爆ドーム', still: true,
        draw(sx, sy) { drawDome(sx, sy); },
        talk(G) {
          G.say([
            '【原爆ドーム】 世界遺産。',
            '1945年8月6日…… げんばくの ひがいを いまに つたえる たてものだ。',
            '（しずかに 手を あわせた）',
          ]);
        },
      },
      {
        x: 16, y: 10, name: 'おりづるタワー', still: true,
        draw(sx, sy) { drawTower(sx, sy); },
        talk(G) {
          const lines = [
            '【おりづるタワー】 てんぼうだいに のぼってみた！',
            'となりの 原爆ドームと 広島のまちが 一望できる！',
          ];
          if (G.flags.oriduru) lines.push('（おばあさんに もらった おりづるが かぜに ゆれた）');
          G.say(lines);
        },
      },
      landmark(18, 2, '🏯', 30, '広島城', [
        '【広島城】 べつめい「鯉城(りじょう)」。',
        'カープの なまえの ゆらいに なった という せつも あるんよ。',
      ]),
      landmark(17, 4, '🏛️', 26, '広島県庁', [
        '【広島県庁】 きょうも 広島県のために はたらいとります。',
        '「まちあるきには 路面電車が べんりですよ。 電停で どうぞ」',
      ]),
      {
        x: 32, y: 5, name: '広島駅(minamoa)', still: true,
        draw(sx, sy) { drawStation(sx, sy); },
        talk(G) {
          G.say([
            '【広島駅 minamoa】 あたらしい えきビル！',
            '路面電車(広電)が 駅ビルの 2かいに そのまま 乗り入れて くるんよ。',
            'おみやげなら となりの みやげ物屋へ どうぞ！',
          ]);
        },
      },
      {
        x: 38, y: 5, name: 'マツダスタジアム', still: true,
        draw(sx, sy) { drawStadium(sx, sy); },
        talk(G) {
          G.say([
            '【マツダ スタジアム】 まっかに もえる カープの ほんきょち！',
            'かんせいが きこえてくる…… 「かっとばせー！」',
          ]);
        },
      },

      /* --- 店 --- */
      {
        x: 34, y: 5, emoji: '🏪', size: 24, name: 'みやげ物屋', still: true,
        talk(G) {
          G.shop('「minamoaの みやげ物屋へ ようこそ！ 広島みやげなら うちじゃけぇ」', () => [
            { label: '贈答用もみじ饅頭', price: 300, got: '贈答用もみじ饅頭',
              soldout: G.flags.manju, onBuy: g => { g.flags.manju = true; } },
            { label: 'むさしのおにぎり', price: 50, got: 'むさしのおにぎり',
              onBuy: g => { g.inv.onigiri++; } },
          ]);
        },
      },
      {
        x: 22, y: 10, emoji: '🥞', size: 24, name: 'お好み村', still: true,
        talk(G) {
          G.say(['お好み村の おばちゃん「いらっしゃい！ なんに しましょ？」'], () => {
            G.choice(['お好み焼きください', '広島焼きください'], i => {
              if (i === 0) {
                G.shop('おばちゃん「はいよ！ 2かいも 3がいも ぜーんぶ お好み焼き屋 じゃけぇ、 すきなん 持っていきんさい！（たべると HPぜんかいふく）」', () => [
                  { label: 'お好み焼き', price: 120, got: 'お好み焼き',
                    onBuy: g => { g.inv.okonomi++; } },
                  { label: 'むさしのおにぎり', price: 50, got: 'むさしのおにぎり',
                    onBuy: g => { g.inv.onigiri++; } },
                ]);
              } else if (i === 1) {
                G.say([
                  '「……広島焼き、 いうたか？」',
                  'お好み村が シーン…… と しずまりかえった。',
                  'まわりの 客たちが いっせいに 立ちあがる——',
                  '「よそもんが のう」「ここらで それは 禁句じゃけぇ」',
                  'ボカッ！ ドカッ！ バキッ！！　ふくろだたきに あった！！',
                ], () => {
                  if (typeof beatingEffect === 'function') beatingEffect();
                  const P = G.player;
                  const before = P.hp;
                  P.hp = Math.max(1, Math.min(P.hp, Math.floor(P.maxhp * 0.1)));
                  const dmg = before - P.hp;
                  G.say([
                    dmg + ' の ダメージ！ HPが おおはばに へった……',
                    'おばちゃん「やれやれ…… ここらじゃ あれは ただの "お好み焼き" よ。 つぎから 気をつけんさいね」',
                  ]);
                });
              }
            });
          });
        },
      },

      /* --- 路面電車 --- */
      tramStop(32, 7, 'eki',    '広島駅'),     // 広島駅に乗り入れる引き込み線(spur)上の電停
      tramStop(23, 8, 'hatcho', '八丁堀'),
      tramStop(17, 8, 'kamiya', '紙屋町'),
      tramStop(15, 8, 'dome',   '原爆ドーム前'),
      tramStop(1,  8, 'koi',    '西広島'),     // 西の終点(線路は左端まで延伸)
      {
        x: 28, y: 8, emoji: '🚃', size: 26, name: 'ろめんでんしゃ', still: true,
        draw(sx, sy) { drawTram(sx + 3, sy + 8); },
        talk(G) {
          G.say(['運転士「ようこそ 広島へ！ 広電は まちの あし じゃけぇ、 どこへでも つれてっちゃるよ」'], () => rideTram(G, 'eki'));
        },
      },

      /* --- 元安桟橋(世界遺産航路) --- */
      {
        x: 14, y: 12, emoji: '⛵', size: 24, name: '元安桟橋', still: true,
        talk(G) {
          G.say(['【元安桟橋】 世界遺産航路の 船が とまっている。'], () => {
            G.choice(['宮島へ わたる', 'やめる'], i => {
              if (i !== 0) return;
              G.say(['船は 太田川を くだり、 瀬戸内の 海へ……'], () => {
                G.warp('miyajima', 22, 4);
                G.say(['宮島に とうちゃくした！']);
              });
            });
          });
        },
      },
      {
        x: 15, y: 11, emoji: '⚓', name: '船乗り',
        talk(G) {
          G.say([
            '「ここは 元安桟橋。 世界遺産航路の 船で 宮島まで ひとっとび じゃ」',
            '「じゃが さいきん 海が あれとってのう…… うみぼうずの しわざ いう うわさじゃ」',
          ]);
        },
      },

      /* --- 平和記念公園(川の中州) --- */
      {
        x: 10, y: 14, emoji: '🧑‍🏫', name: 'ガイドさん',
        talk(G) {
          G.say([
            '「ここは 平和記念公園。 世界の平和を いのる たいせつな 場所です」',
            '「川むこうに 見えるのが 原爆ドーム。 ここでは ゆっくり あるいて いってくださいね」',
          ]);
        },
      },
      {
        x: 9, y: 17, emoji: '👵', name: 'おばあさん',
        talk(G) {
          if (!G.flags.oriduru) {
            G.say([
              '「ようきたね。 これは わたしが おった 折り鶴。 へいわへの いのりが こもっとるんよ」',
              'おりづる を もらった！（まもりが 2 あがった）',
            ], () => { G.flags.oriduru = true; G.player.def += 2; });
          } else {
            G.say(['「げんきで いきんさいね」']);
          }
        },
      },
      {
        x: 10, y: 18, emoji: '🧒', name: 'こども',
        talk(G) {
          G.say(['「ハトに おにぎり とられたー！」']);
        },
      },

      /* --- 外国人観光客 --- */
      tourist(17, 12, [
        'Oh...! This is the 「ゲンバク・ドーム」.',
        '"No more war." とても たいせつな ばしょ ですね。',
        '（しずかに カメラを おろして、 手を あわせた）',
      ]),
      tourist(10, 16, [
        'Excuse me. Is this the Peace Park? 「ヘイワ・パーク」?',
        'The orizuru… おりづる are so beautiful. ビューティフル！',
        'I will tell my country about ヒロシマ. ありがとう。',
      ]),

      /* --- まちの人 --- */
      {
        x: 37, y: 6, emoji: '🧢', name: 'カープファン',
        draw(sx, sy) { drawFan(sx, sy); }, // 赤いキャップの人
        talk(G) {
          G.say([
            '「ここが マツダスタジアム！ カープが かった日の お好み焼きは 世界一 うまいんよ！」',
            '「戦いのコツを おしえちゃろう。 MPを つかう カープだましい は 一撃が でかいけぇ、 ここぞの ばめんで つかいんさい」',
          ]);
        },
      },
    ],
  },

  /* ========== 宮島(30 x 20) ========== */
  miyajima: {
    name: '宮島',
    grid: [
      '~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~',
      '~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~',
      '~~~~~~~~~~~G~~~~~~~~~~~~~~~~~~',
      '~~~~~~~~~~~~~~~~~~~~~~=~~~~~~~',
      '~~~~vvvvvvssssssssssss=sss~~~~',
      '~~~~SvvvvSssssssssssss=ssss~~~',
      '~~~sssssss=============sssss~~',
      '~~~ssssssshh=hh=hh=hh==sssss~~',
      '~~~ssssssssssssssssssssssss~~~',
      '~~~s........=..............~~~',
      '~~~sTT......=..........ssss~~~',
      '~~~sT.TT....=.....TT...ssss~~~',
      '~~~~T^^T....=...^^.....sss~~~~',
      '~~~~T^^^T...=..^^^^...ss~~~~~~',
      '~~~~~^^^^T..=..^^^^^..s~~~~~~~',
      '~~~~~^^^..==...^^^^...~~~~~~~~',
      '~~~~~~^^......^^^^....~~~~~~~~',
      '~~~~~~~............~~~~~~~~~~~',
      '~~~~~~~~~..........~~~~~~~~~~~',
      '~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~',
    ],
    portals: [],
    encounters: ['inoshishi', 'kamome', 'koi'],
    npcs: [
      /* --- 外国人観光客 --- */
      tourist(17, 6, [
        'Wow!! 「フローティング・トリイ」！！ アメージング！！',
        'I take so many photo! ミヤジマ is wonderful！',
        'Where are the シカ (deer)? I want to see them！',
      ]),
      tourist(8, 8, [
        'The 「イツクシマ・シュライン」 on the sea… Oh my god, so beautiful！',
        'すみません、 弥山(Mt. Misen)へは どう いきますか？',
        'Have a nice day！ よい いちにちを！',
      ]),
      {
        x: 22, y: 3, emoji: '⛵', size: 24, name: '連絡船', still: true,
        talk(G) {
          G.say(['【宮島桟橋】 広島ゆきの 船が とまっている。'], () => {
            G.choice(['広島(元安桟橋)へ もどる', 'やめる'], i => {
              if (i !== 0) return;
              G.say(['船は 瀬戸内の 海を わたっていく……'], () => {
                G.warp('machi', 14, 11);
                G.say(['元安桟橋に とうちゃくした！']);
              });
            });
          });
        },
      },
      {
        x: 6, y: 6, emoji: '🧓', name: '神主',
        talk(G) {
          const f = G.flags;
          if (!f.quest) {
            G.say([
              '神主「おお、旅のおかた…… ちょうど よいところに！」',
              '「沖の 大鳥居に うみぼうずが すみついて、 まつりの じゅんびが できんのです」',
              '「おはらいには おそなえが いる。 『牡蠣』と 『もみじ饅頭』を あつめて もらえんじゃろうか」',
              '「牡蠣は この島の ひがしの浜で ひろえる。 もみじ饅頭は 広島駅 minamoa の みやげ物屋に あるはずじゃ」',
            ], () => { f.quest = true; });
          } else if (f.boss) {
            G.say(['神主「ありがとう、 ありがとう……！ こんやは まつりじゃあ！」']);
          } else if (f.shamoji) {
            G.say(['神主「うみぼうずは 沖の 大鳥居の ところじゃ！ 浜から よく見える。 きをつけてな！」']);
          } else if (f.kaki && f.manju) {
            G.say([
              '神主「おお、 りっぱな おそなえじゃ！ ありがたい……」',
              '「おれいに これを さずけよう。 『御神剣しゃもじ』…… 必勝の ねがいが こもった たからじゃ！」',
              '御神剣しゃもじ を さずかった！（こうげきが 10 あがった）',
              '神主「さあ、 大鳥居の うみぼうずを うちはらって くだされ！」',
            ], () => { f.shamoji = true; G.player.atk += 10; });
          } else {
            G.say(['神主「『牡蠣』は ひがしの浜、 『もみじ饅頭』は 広島駅の みやげ物屋じゃ。 たのんだぞ」']);
          }
        },
      },
      {
        x: 14, y: 6, emoji: '🦌', name: 'しか',
        talk(G) {
          if (G.flags.manju && !G.flags.shamoji) {
            G.say(['🦌「…！ …！」', '（リュックの もみじ饅頭を ねらっている。 はやく 神主に とどけよう）']);
          } else {
            G.say(['🦌「………………」', '（表参道の まんなかで じっと こちらを 見ている）']);
          }
        },
      },
      {
        x: 18, y: 8, emoji: '🦌', name: 'しか(もぐもぐ)',
        talk(G) {
          G.say(['🦌「もしゃ もしゃ……」', '（かんばんを たべている。 めが あったが きにしていない）']);
        },
      },
      {
        x: 25, y: 11, emoji: '✨', name: 'なにかが光っている',
        hidden(G) { return G.flags.kaki; },
        talk(G) {
          G.say(['ひがしの浜で ぷりぷりの 牡蠣を ひろった！'], () => { G.flags.kaki = true; });
        },
      },
      {
        x: 10, y: 15, emoji: '🪨', size: 24, name: '弥山山頂', still: true,
        talk(G) {
          const P = G.player;
          P.hp = P.maxhp; P.mp = P.maxmp;
          G.say([
            '弥山(みせん)の 山頂に ついた！',
            '瀬戸内の 島々と 大鳥居が 一望できる…… ぜっけいじゃ！',
            '（つかれが いやされた。 HPとMPが ぜんかいふく！）',
          ]);
        },
      },
      {
        x: 11, y: 3, emoji: '👹', size: 30, bigBob: true, name: 'うみぼうず',
        hidden(G) { return G.flags.boss; },
        talk(G) {
          if (!G.flags.shamoji) {
            G.say([
              'ゴゴゴ…… 大鳥居の そばで うみぼうずが 海から にらんでいる！',
              '（とても 手が だせそうにない。 神社の 神主に そうだんしよう）',
            ]);
          } else {
            G.say(['うみぼうず「コノ ウミハ ワタサヌ……！」'], () => {
              G.choice(['たたかう', 'にげる'], i => {
                if (i === 0) Battle.start(G, 'umibozu');
              });
            });
          }
        },
      },
    ],
  },
};

/* ボス撃破後の演出 */
function bossVictory(G) {
  G.flags.boss = true;
  G.say([
    'うみぼうずは うずをまいて 海へ きえていった……',
    '大鳥居に しずかな なみが もどった！',
    'どこからか まつりばやしが きこえてくる──',
  ], () => { G.state = 'ending'; });
}
