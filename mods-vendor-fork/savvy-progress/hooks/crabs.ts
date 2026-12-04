// Pixel Clawd from DockCrab (Clawdy): a 24×18 crab on a 30×28 grid.
// 本地改动（小枫叶 2026-12-03）：螃蟹绘制抽成不依赖 $ 的纯模块，可在引擎外预览；
// 每个子智能体有自己的造型：服装看“角色”，身体颜色看“条目”。
// 网格约定：帽子占 y 0–9；身体 x 7–22 / y 10–21，眼睛 (9,12) (19,12) 各 2×2；
// 左钳 (3,14) 4×4，右钳 (23,14+armFront)；腿 y 22–25；右侧道具 x 23–29，左侧 x 0–3。

export const CLAY = '#D97757'
export const INK = '#1F1E1D'

// `cls` puts a pixel in a named group: `bd` (the default) is the body and its
// costume, `la`/`lb` the leg pairs, anything else a prop with its own motion.
export type Fill = (x: number, y: number, w: number, h: number, c: string, cls?: string) => void
// `t` is the tier's accent color; costumes that are not tiers may ignore it.
export type Costume = (f: Fill, t: string) => void

export const stamp = (f: Fill, x: number, y: number, rows: string[], map: Record<string, string>, cls?: string): void =>
  rows.forEach((row, dy) => [...row].forEach((ch, dx) => map[ch] && f(x + dx, y + dy, 1, 1, map[ch] ?? '', cls)))

// `armCls` lets a raised claw travel with the prop it holds.
export const crabBody = (f: Fill, armFront = 0, armCls?: string): void => {
  f(7, 10, 16, 12, CLAY)
  f(3, 14, 4, 4, CLAY, 'clw')
  f(23, 14 + armFront, 4, 4, CLAY, armCls)
  f(9, 12, 2, 2, INK, 'eye')
  f(19, 12, 2, 2, INK, 'eye')
  f(7, 22, 2, 4, CLAY, 'la')
  f(17, 22, 2, 4, CLAY, 'la')
  f(11, 22, 2, 4, CLAY, 'lb')
  f(21, 22, 2, 4, CLAY, 'lb')
}

// The crab's drawing grid is 30 units wide, props included.
export const CRAB_BOX = 30
export const CRAB_SCALE = 1.1

// Pure CSS, run by the compositor: no redraws. Periods divide one second, so the
// once-a-second redraw of a running row restarts them in phase. Every crab walks;
// each costume adds its prop's own motion on top.
// 本地改动（2026-12-04）：原来一步只动 1 格，桌面版里几乎看不出来。跑动中改成横着小碎步
// “横行”（0→2→4→2 格）、腿抬 2 格、左钳一夹一夹；跑完的螃蟹每 4 秒眨眼、每 6 秒挥一下钳子。
const BASE_CSS = `.run{animation:scuttle 1s steps(1) infinite}
.run .la{animation:st .5s steps(1) infinite}.run .lb{animation:st .5s steps(1) infinite -.25s}
.run .bd{animation:bob .5s steps(1) infinite -.125s}
.run .clw{animation:snap .5s steps(1) infinite -.125s}
.run g,.idle g{transform-box:fill-box}
@keyframes scuttle{25%{transform:translateX(2px)}50%{transform:translateX(4px)}75%{transform:translateX(2px)}}
@keyframes st{50%{transform:translateY(-2px)}}@keyframes bob{50%{transform:translateY(1px)}}
@keyframes snap{50%{transform:translateY(-2px)}}
.idle .eye{transform-origin:50% 50%;animation:wink 4s steps(1) infinite}
.idle .clw{animation:claw-wave 6s steps(1) infinite -2s}
@keyframes wink{94%{transform:scaleY(.2)}97%{transform:none}}
@keyframes claw-wave{80%{transform:translateY(-2px)}84%{transform:translateY(-1px)}88%{transform:translateY(-2px)}92%{transform:none}}
@keyframes blink{50%{opacity:.15}}`

const TIER_CSS = `.c-fable.run{animation:float 1s ease-in-out infinite}
.c-fable.run .la,.c-fable.run .lb,.c-fable.run .bd{animation:none}
.c-fable.run .ant{animation:blink 1s steps(1) infinite}
.c-fable.run .star{animation:blink .5s steps(1) infinite -.25s}
@keyframes float{50%{transform:translateY(-2px)}}
.c-heavy.run .it{animation:scan 1s steps(1) infinite}
.c-heavy.run .gl{animation:blink 1s steps(1) infinite -.5s}
@keyframes scan{25%{transform:translate(-1px,1px)}50%{transform:translate(-2px,2px)}75%{transform:translate(-1px,1px)}}
.c-careful.run .it{transform-origin:100% 100%;animation:twist .5s ease-in-out infinite}
@keyframes twist{50%{transform:rotate(-35deg)}}
.c-medium.run .pan{transform-origin:0 50%;animation:tilt 1s ease-in-out infinite}
.c-medium.run .egg{animation:flip 1s ease-in-out infinite}
@keyframes tilt{20%,40%{transform:rotate(-12deg)}}@keyframes flip{30%{transform:translateY(-5px) scaleY(-1)}60%{transform:translateY(0)}}
.c-light.run .la{animation-duration:.25s}.c-light.run .lb{animation-duration:.25s;animation-delay:-.125s}
.c-light.run .flag{transform-origin:0 50%;animation:wave .25s steps(1) infinite}
@keyframes wave{50%{transform:skewY(-12deg) scaleX(.85)}}
.c-explore.run .it{transform-origin:50% 100%;animation:fence .5s ease-in-out infinite}
@keyframes fence{50%{transform:rotate(25deg)}}`

// 跑完的螃蟹：面板每秒重画时图片会重建，动画会从头开始。按“当前第几秒 mod 12”给相位类，
// 每次重建都从对的时间点接着播（12 = 眨眼 4 秒与挥钳 6 秒的最小公倍数）。
const PHASE_CSS = Array.from({ length: 12 }, (_, k) => `.idle.p${k} .eye{animation-delay:-${k}s}.idle.p${k} .clw{animation-delay:-${k + 2}s}`).join('')

const REDUCED_CSS = `@media (prefers-reduced-motion: reduce){.run,.run g,.idle g{animation:none!important}}`

// The savvy tiers and Explore, as the original plugin drew them.
const TIER_COSTUMES: Record<string, Costume> = {
  // Fable: astronaut in a glass dome; floats instead of walking, the antenna and the star blink.
  fable: (f, t) => {
    crabBody(f)
    f(6, 7, 18, 1, '#E6E8EE'); f(5, 8, 1, 14, '#E6E8EE'); f(24, 8, 1, 14, '#E6E8EE'); f(6, 22, 18, 1, '#C9CCD2')
    f(6, 8, 18, 14, 'rgba(169,214,245,.32)'); f(8, 9, 2, 1, '#fff'); f(8, 10, 1, 2, '#fff')
    f(14, 4, 2, 3, '#C9CCD2'); f(14, 2, 2, 2, t, 'ant'); f(13, 18, 4, 2, t)
    f(27, 3, 1, 3, '#F5C542', 'star'); f(26, 4, 3, 1, '#F5C542', 'star')
  },
  // Heavy: detective with a deerstalker; the magnifier sweeps and glints.
  heavy: (f, t) => {
    crabBody(f, -4, 'it')
    stamp(f, 6, 3, ['......bbbbbb......', '....bbcbbcbbbb....', '...bbbbbbbbbbbb...', '..bcbbcbbcbbcbbb..', '.bbbbbbbbbbbbbbbb.', 'dddddddddddddddddd'], { b: '#7A4A26', c: '#A0703F', d: '#5A3519' })
    f(6, 9, 18, 1, t)
    stamp(f, 23, 1, ['.kkk.', 'k...k', 'k...k', 'k...k', '.kkk.'], { k: '#3A3A3C' }, 'it')
    f(24, 2, 3, 3, 'rgba(169,214,245,.7)', 'it'); f(25, 6, 1, 4, '#7A4A26', 'it'); f(24, 2, 1, 1, '#fff', 'gl')
  },
  // Careful: engineer in a hard hat; the wrench turns a bolt.
  careful: (f, t) => {
    crabBody(f)
    stamp(f, 6, 4, ['.....yyyyyyyy.....', '...yyyyyhhyyyyy...', '..yyyyyyhhyyyyyy..', '..yyyyyyhhyyyyyy..', '.yyyyyyyhhyyyyyyy.', 'dddddddddddddddddd'], { y: '#F5C542', h: '#FBE08A', d: '#C99A1E' })
    f(13, 5, 4, 2, t)
    stamp(f, 0, 10, ['.s.s', 'sss.', '.s..', '.s..'], { s: '#8E929A' }, 'it')
  },
  // Medium: chef, the toque traced from DockCrab's Sprites.chefHat; tosses the omelette.
  medium: (f, t) => {
    crabBody(f, -4, 'pan')
    stamp(f, 6, 0, ['........lll.......', '.......lllll......', '.wwwwgwwwwwwgwwwww', 'wwwwwwwwwwwwwwwwww', 'wwwwwwwwwwwwwwwwww', 'wwwwwgwwwwwggwwwww', '.wwwwgwwwwwggwwwww', '.dddbbbbbbbbbbbbb.', '.dddbbbbbbbbbbbbb.', '.dddbbbbbbbbbbbbb.'], { w: '#F4F3EE', l: '#F7F6F2', g: '#D2D1C8', b: t, d: '#B45F43' })
    f(22, 8, 7, 2, '#4A4A48', 'pan'); f(26, 10, 1, 1, '#4A4A48', 'pan'); f(24, 7, 3, 1, '#F5B731', 'egg')
  },
  // Light: racer in a helmet; runs at double pace, the checkered flag flutters.
  light: (f, t) => {
    crabBody(f, -4)
    stamp(f, 6, 5, ['....rrrrrrrrrr....', '..rrrrrrwwrrrrrr..', '.rrrrrrrwwrrrrrrr.', '.rrrrrrrwwrrrrrrr.', '.rrrrrrrwwrrrrrrr.', '.kkkkkkkkkkkkkkkkr'], { r: t, w: '#F8F6F1', k: INK })
    f(25, 1, 1, 9, '#8E929A')
    stamp(f, 26, 1, ['wkwk', 'kwkw', 'wkwk'], { w: '#F8F6F1', k: INK }, 'flag')
  },
  // Explore: pirate scouting the code; the cutlass fences.
  explore: f => {
    crabBody(f)
    stamp(f, 5, 3, ['.kk..............kk.', '.kkk....kkkk....kkk.', '..kkkkkkkwwkkkkkkk..', '..kkkkkkkkkkkkkkkk..', '.gggggggggggggggggg.'], { k: '#55514C', w: '#F8F6F1', g: '#F5C542' })
    f(7, 11, 11, 1, INK); f(18, 11, 4, 3, INK)
    f(27, 6, 1, 9, '#C9CCD2', 'it'); f(26, 15, 3, 1, '#7A4A26', 'it')
  },
  other: f => crabBody(f),
}

// ---- 新服装（角色服装 + 通用池），由设计稿合并进来 ----
// A 组设计稿
const GROUP_A = ((): { COSTUMES: Record<string, Costume>; CSS: string } => {
  const COSTUMES: Record<string, Costume> = {
    // 读者：黑色圆框眼镜 + 右钳举着翻开的蓝皮书；跑动时右页一页页翻到左边。
    reader: f => {
      crabBody(f, -4)
      const ring = ['.kkkk.', 'kw...k', 'k....k', 'k....k', 'k....k', '.kkkk.']
      stamp(f, 7, 10, ring, { k: INK, w: '#FFFFFF' })
      stamp(f, 17, 10, ring, { k: INK, w: '#FFFFFF' })
      f(13, 12, 4, 1, INK)
      stamp(f, 21, 4, ['.qqq.qqq.', 'cpllgmmpc', 'cpppgpppc', 'cpllgmmpc', 'cpppgpppc', 'ccccccccc'], { p: '#F3E7C8', q: '#E3D3AA', l: '#7E7B74', m: '#CFC4A8', g: '#BFAE86', c: '#3563C9' })
      stamp(f, 26, 4, ['qqq', 'llp', 'ppp', 'llp', 'ppp'], { p: '#FBF6EA', q: '#E3D3AA', l: '#7E7B74' }, 'pg')
    },
    // 法官：黑色方顶法官帽（顶上金扣、金色帽箍）+ 右钳木槌；跑动时木槌一下下敲。
    judge: f => {
      crabBody(f, -4)
      stamp(f, 5, 3, ['...hhhhhhhhhhhhhh...', '.hkkkkkkkggkkkkkkkh.', 'hkkkkkkkkkkkkkkkkkkh', '.dddddddddddddddddd.'], { k: '#2F2D2A', h: '#8F897F', d: '#57524B', g: '#F5C542' })
      stamp(f, 8, 7, ['cccccccccccccc', 'cccccccccccccc', 'eeeeeeeeeeeeee'], { c: '#3D3A36', e: '#D9A932' })
      stamp(f, 23, 0, ['dhhhhhd', 'dybbbyd', 'dybbbyd', 'ddddddd'], { d: '#5A3519', h: '#C98E52', b: '#A86E38', y: '#F5C542' }, 'it')
      f(26, 4, 1, 6, '#8A5A2E', 'it')
    },
    // 作家：插金色长羽毛的紫色软帽 + 右钳白羽毛笔；跑动时笔尖沙沙写、帽羽摇摆。
    writer: f => {
      crabBody(f, -4)
      stamp(f, 5, 4, ['.......pppppp.......', '.....phhppppppp.....', '....pppppppppppp....', '...yyyyyyyyyyyyyy...', '.bbbbbbbbbbbbbbbbbb.', 'bb..................'], { p: '#6B4A9E', h: '#9174C6', y: '#F5C542', b: '#4E3478' })
      stamp(f, 0, 0, ['.vvv.....', 'vvsvvv...', '.vvsvvv..', '...vvsvv.', '.....vvss', '.......ss'], { v: '#F2A33A', s: '#B8661C' }, 'pl')
      stamp(f, 24, 0, ['...evv', '..evvv', '..evvs', '.evvs.', '.evs..', 'evs...', 'es....', 's.....', 's.....', 'n.....'], { v: '#F7F4EA', e: '#BDB6A2', s: '#8C8576', n: INK }, 'it')
    },
    // 科学家：推到额头上的青色护目镜 + 右钳冒泡的绿色烧瓶；跑动时气泡一串串往上冒。
    scientist: f => {
      crabBody(f, -4)
      f(6, 8, 18, 2, '#5C6B75'); f(6, 8, 18, 1, '#7E8C96')
      const lens = ['.ffff.', 'fwllff', 'fllllf', 'fllllf', '.ffff.']
      stamp(f, 7, 5, lens, { f: '#46525B', l: '#7FD8E8', w: '#FFFFFF' })
      stamp(f, 17, 5, lens, { f: '#46525B', l: '#7FD8E8', w: '#FFFFFF' })
      stamp(f, 23, 2, ['.ggggg.', '..gbg..', '..glg..', '.glllg.', '.gllhg.', 'glllllg', 'glhlllg', 'ggggggg'], { g: '#8DB4C6', l: '#4CD06A', h: '#B9F5B0', b: '#B9F5B0' })
      stamp(f, 24, 0, ['...b', '.b..'], { b: '#B9F5B0' }, 'bb')
    },
    // 国王：金色皇冠（红蓝宝石、白貂皮边）+ 右钳红宝石权杖；跑动时权杖挥动、宝石闪光。
    king: f => {
      crabBody(f, -4)
      stamp(f, 8, 2, [
        '......hh......',
        'h.....gg.....h',
        'g....gggg....g',
        'gg..gggggg..gg',
        'gggggggggggggg',
        'grggggrrggggbg',
        'dddddddddddddd',
        'wwkwwwkwwwkwww',
      ], { g: '#F5C542', h: '#FBE08A', d: '#C99A1E', r: '#D8343F', b: '#3B7DD8', w: '#F4F3EE', k: INK })
      stamp(f, 24, 0, ['.g.', 'rwr', 'rrr', 'ggg'], { g: '#F5C542', r: '#D8343F', w: '#FFFFFF' }, 'it')
      f(25, 4, 1, 6, '#C99A1E', 'it')
      stamp(f, 27, 2, ['.s.', 'sws', '.s.'], { s: '#FBE08A', w: '#FFFFFF' }, 'sp')
    },
  }

  const CSS = `
  .c-reader.run .pg{transform-origin:-.5px 50%;animation:reader-flip 1s linear infinite}
  @keyframes reader-flip{0%,35%{opacity:1;transform:scaleX(1)}65%{opacity:1;transform:scaleX(-1)}66%,100%{opacity:0;transform:scaleX(-1)}}
  .c-judge.run .it{transform-origin:50% 100%;animation:judge-bang .5s ease-in infinite}
  @keyframes judge-bang{0%,40%{transform:rotate(-30deg)}60%{transform:rotate(8deg)}75%,100%{transform:rotate(0)}}
  .c-writer.run .it{animation:writer-scrib .25s steps(1) infinite}
  .c-writer.run .pl{transform-origin:100% 100%;animation:writer-sway 1s ease-in-out infinite}
  @keyframes writer-scrib{50%{transform:translate(1px,-1px)}}
  @keyframes writer-sway{50%{transform:rotate(-8deg)}}
  .c-scientist.run .bb{animation:scientist-fizz .5s linear infinite}
  @keyframes scientist-fizz{0%{transform:translateY(2px);opacity:0}30%{opacity:1}100%{transform:translateY(-1px);opacity:0}}
  .c-king.run .it{transform-origin:50% 100%;animation:king-wave 1s ease-in-out infinite}
  .c-king.run .sp{animation:king-glint .5s steps(1) infinite}
  @keyframes king-wave{50%{transform:rotate(-18deg)}}
  @keyframes king-glint{50%{opacity:0}}
  `
  return { COSTUMES, CSS }
})()

// B 组设计稿
const GROUP_B = ((): { COSTUMES: Record<string, Costume>; CSS: string } => {
  const COSTUMES: Record<string, Costume> = {
    // 画家：往左歪戴、滑到一边的红色贝雷帽（顶上小揪）+ 右钳托着调色板，画笔斜搭在上面；跑动时画笔一下下蘸颜料。
    painter: f => {
      crabBody(f, -4)
      stamp(f, 3, 2, [
        '.......dd..........',
        '....rrrrrrrr.......',
        '..rrhhrrrrrrrrr....',
        '.rhhrrrrrrrrrrrrr..',
        'rrrrrrrrrrrrrrrrrrr',
        'rrrrrrrrrrrrrrrrrrd',
        'rrrrrrrrrrrrrrdddd.',
        'rrrrrrrrrdddd......',
        'rrrrrddd...........',
        '.ddd...............',
      ], { r: '#D02F45', h: '#F06A79', d: '#931C2E' })
      stamp(f, 23, 6, [
        '.ppppp.',
        'pbpypep',
        'ppppppo',
        '.oo.oo.',
      ], { p: '#F3E6C8', o: '#B98A4E', b: '#2E86DE', y: '#F5C542', e: '#D02F45' })
      stamp(f, 24, 0, [
        '....tt',
        '....tt',
        '...s..',
        '..w...',
        '.w....',
        'w.....',
      ], { t: '#2E86DE', s: '#C9CCD2', w: '#A86F3C' }, 'br')
    },
    // 探险家：卡其色遮阳盔（顶钮、深色帽带、下垂宽檐）+ 右钳举起双筒望远镜；跑动时钳子带着望远镜左右扫视。
    scout: f => {
      crabBody(f, -4, 'it')
      stamp(f, 6, 2, [
        '........hk........',
        '......hkkkkk......',
        '....hhkkkkkkkk....',
        '...hkkkkkkkkkkk...',
        '..hkkkkkkkkkkkkk..',
        '..bbbbbbbbbbbbbb..',
        'kkkkkkkkkkkkkkkkkk',
        'dddddddddddddddddd',
        'd................d',
      ], { k: '#CDB47E', h: '#EBDAAE', d: '#94783F', b: '#5E4024' })
      stamp(f, 23, 7, [
        '.kk.kk.',
        'kwlkwlk',
        'kllklLk',
        '.kk.kk.',
      ], { k: '#454B55', l: '#9FD3F2', L: '#6FB2DE', w: '#fff' }, 'it')
    },
    // 巫师：深蓝尖帽（帽尖往左折、宽帽檐、金星）+ 星星魔杖；跑动时魔杖挥动、星光闪烁。
    wizard: f => {
      crabBody(f, -4)
      stamp(f, 4, 0, [
        '.....hh...............',
        '......hhn.............',
        '........hnn...........',
        '.......hnnnnn.........',
        '.......hnnnsnn........',
        '......hnnnsssnn.......',
        '.....hnnnnnsnnnn......',
        '....hnnnnnnnnnnnnn....',
        '.hhhhhhhhhhhhhhhhhhhh.',
        '..dddddddddddddddddd..',
      ], { n: '#2C3A94', h: '#5468D8', d: '#1D2768', s: '#F5C542' })
      stamp(f, 24, 4, ['..w', '.w.', '.w.', 'w..', 'w..', 'w..'], { w: '#B07A45' }, 'wd')
      stamp(f, 25, 0, ['.y.', 'ywy', '.y.'], { y: '#F5C542', w: '#FFF6C8' }, 'wd')
      f(24, 0, 1, 1, '#FFF6C8', 'sp'); f(29, 3, 1, 1, '#FFF6C8', 'sp')
    },
    // 导演：反戴的紫色鸭舌帽（帽舌朝后左伸出、额前露出调节扣）+ 右钳举场记板；跑动时场记板“啪”地合上。
    director: f => {
      crabBody(f, -4)
      stamp(f, 1, 4, [
        '..........hhhhhh......',
        '........hhcccccccc....',
        '.......hcccccccccccc..',
        '......hccccccccccccccc',
        '......cccccccccccccccc',
        'hhhhhcccccwwwwwcccccc.',
        'ddddddcccw.....wccccc.',
      ], { c: '#6A45C2', h: '#9A7CF0', d: '#43287F', w: '#E2DAF7' })
      stamp(f, 23, 5, [
        'wwwwwww',
        'kkkkkkk',
        'kwwkwwk',
        'kkkkkkk',
        'kwwwwwk',
      ], { k: '#404047', w: '#F4F3EE' })
      stamp(f, 23, 3, ['wwkkwwk', 'wkkwwkk'], { w: '#F4F3EE', k: INK }, 'cl')
    },
    // DJ：深色头戴式耳机（霓虹粉耳罩）+ 两侧飘起的音符；跑动时音符一上一下往上飘。
    dj: f => {
      crabBody(f)
      stamp(f, 4, 3, [
        '......hhhhhhhhhh......',
        '....hhbbbbbbbbbbhh....',
        '...hbb..........bbh...',
        '..hb..............bh..',
        '..hb..............bh..',
        '.cccc............cccc.',
        'cacc..............ccac',
        'cacc..............ccac',
        'cacc..............ccac',
        'cacc..............ccac',
        '.cc................cc.',
      ], { b: '#545866', h: '#A3A9B7', c: '#3A3D48', a: '#FF4FA0' })
      stamp(f, 25, 2, ['.xxxx', '.x..x', '.x..x', 'xx.xx', 'xx.xx'], { x: '#3DD6E8' }, 'n1')
      stamp(f, 0, 4, ['..x.', '..xx', '..x.', 'xxx.', 'xx..'], { x: '#FFD23F' }, 'n2')
    },
  }

  const CSS = `
  .c-painter.run .br{animation:painter-dab .5s steps(1) infinite}
  @keyframes painter-dab{50%{transform:translate(-1px,1px)}}
  .c-scout.run .it{animation:scout-scan 1s steps(1) infinite}
  @keyframes scout-scan{25%{transform:translateX(-1px)}50%{transform:translateX(-2px)}75%{transform:translateX(-1px)}}
  .c-wizard.run .wd{transform-origin:0 100%;animation:wizard-wave .5s ease-in-out infinite}
  .c-wizard.run .sp{animation:blink .25s steps(1) infinite}
  @keyframes wizard-wave{50%{transform:rotate(-18deg)}}
  .c-director.run .cl{transform-origin:0 100%;animation:director-clap .5s cubic-bezier(.6,0,1,1) infinite}
  @keyframes director-clap{0%{transform:rotate(-28deg)}45%,100%{transform:rotate(0)}}
  .c-dj.run .n1{animation:dj-up 1s steps(4) infinite}
  .c-dj.run .n2{animation:dj-up 1s steps(4) infinite -.5s}
  @keyframes dj-up{0%{transform:translateY(1px);opacity:1}100%{transform:translateY(-3px);opacity:0}}
  `
  return { COSTUMES, CSS }
})()

// C 组设计稿
const GROUP_C = ((): { COSTUMES: Record<string, Costume>; CSS: string } => {
  const COSTUMES: Record<string, Costume> = {
    // 工匠：红底白点头巾裹到额头，脑后打结甩出两根结尾；右钳举一把铁锤。跑动时锤子蓄力后往前砸，结尾飘动。
    builder: f => {
      crabBody(f, -4)
      stamp(f, 7, 6, [
        '..rrwrrrrwrrrr..',
        '.rrrrrrwrrrrrwr.',
        'rrwrrrrrrrwrrrrr',
        'rrrrrwrrrrrrrrwr',
        'dddddddddddddddd',
      ], { r: '#D9372F', w: '#F8F6F1', d: '#9C211C' })
      f(5, 8, 2, 2, '#9C211C')
      stamp(f, 1, 6, ['rr..', '.rrr', '....', '....', '..rr', '.rr.', '.r..'], { r: '#D9372F' }, 'tl')
      stamp(f, 23, 2, ['hhhhhhh', 'mmmmmmm', 'ddd..dd'], { h: '#E6E9EE', m: '#A3A9B2', d: '#646B75' }, 'it')
      stamp(f, 25, 5, ['wb', 'wb', 'wb', 'wb', 'wb'], { w: '#C08A52', b: '#8A5A2E' }, 'it')
    },
    // 机器人：银色方盒头盔，额前深色面板上一排青色指示灯，顶上细天线挑一颗红灯。跑动时红灯闪，指示灯两两轮流亮。
    robot: f => {
      crabBody(f)
      stamp(f, 6, 5, [
        '.kkkkkkkkkkkkkkkk.',
        'khhhhhhhhhhhhhhhsk',
        'khvvvvvvvvvvvvvvsk',
        'khsrsssssssssrsssk',
        'kkkkkkkkkkkkkkkkkk',
      ], { k: '#6E7581', h: '#F1F3F6', s: '#C3C8D0', v: '#3A3F48', r: '#8A919C' })
      stamp(f, 10, 7, ['c.....c'], { c: '#5FE3F5' }, 'l1')
      stamp(f, 13, 7, ['c.....c'], { c: '#5FE3F5' }, 'l2')
      f(14, 3, 2, 2, '#6E7581')
      stamp(f, 13, 0, ['.rr.', 'rwrr', '.rr.'], { r: '#FF4F45', w: '#FFC9C4' }, 'ant')
    },
    // 牛仔：棕色牛仔帽，帽顶中间凹、宽帽檐两头上翘；右钳举着套索，扁圈在头顶右上方。跑动时套索圈忽宽忽窄地转。
    cowboy: f => {
      crabBody(f, -4)
      stamp(f, 4, 3, [
        '......bbbb..bbbb......',
        '.....hbbbbbbbbbbb.....',
        '.....hbbbbbbbbbbb.....',
        'b....hbbbbbbbbbbb....b',
        'bb...kkkkkkkkkkkk...bb',
        '.bhhbbbbbbbbbbbbbbbbb.',
        '...dddddddddddddddd...',
      ], { b: '#B5773D', h: '#DDA265', k: '#4A2C14', d: '#7A4C24' })
      stamp(f, 19, 0, ['..rrrrrrr..', 'rr.......rr', '..rrrrrrr..'], { r: '#CC9250' }, 'lp')
      stamp(f, 26, 2, ['..r', '..r', '..r', '.r.', '.r.', '.r.', 'r..', 'r..'], { r: '#CC9250' })
    },
    // 绅士：黑色高礼帽配红帽带，右眼金色单片眼镜挂细链，右钳边拄一根金头手杖。跑动时手杖前后摆，礼帽隔一会儿抬一下。
    tophat: f => {
      crabBody(f)
      stamp(f, 6, 0, [
        '...eeeeeeeeeeee...',
        '...khkkkkkkkkke...',
        '...khkkkkkkkkke...',
        '...khkkkkkkkkke...',
        '...khkkkkkkkkke...',
        '...rrrrrrrrrrrr...',
        '...khkkkkkkkkke...',
        '...khkkkkkkkkke...',
        'eeeeeeeeeeeeeeeeee',
        '.kkkkkkkkkkkkkkkk.',
      ], { k: '#3B3B45', h: '#9A9AA6', e: '#74747F', r: '#D0453E' }, 'hat')
      stamp(f, 18, 11, ['.oo.', 'o..o', 'o..o', '.oo.'], { o: '#F7DE8A' })
      f(21, 15, 1, 1, '#F7DE8A'); f(21, 17, 1, 1, '#F7DE8A')
      f(27, 11, 2, 2, '#F5C542', 'it'); f(27, 13, 1, 12, '#8E5A30', 'it'); f(27, 25, 1, 1, '#C9CCD2', 'it')
    },
    // 派对：粉黄斜条纹的细高尖帽顶着白绒球；右钳牵一青一黄两只气球，左边飘彩纸。跑动时气球左右晃，彩纸往下落。
    party: f => {
      crabBody(f, -4)
      const half = [1, 2, 2, 3, 3, 4, 4, 5]
      half.forEach((h, i) => {
        const y = 2 + i
        for (let x = 15 - h; x < 15 + h; x++) f(x, y, 1, 1, (x + y) % 4 < 2 ? '#F5C542' : '#E8457A')
      })
      stamp(f, 13, 0, ['.ww.', 'wwww'], { w: '#F8F6F1' })
      stamp(f, 26, 2, ['.yy.', 'yyyy', 'yyyy', '.yy.', '..y.'], { y: '#F5C542' }, 'bl')
      stamp(f, 23, 0, ['.cc.', 'cwcc', 'cccc', 'cccc', '.cc.', '.c..'], { c: '#3EC1D3', w: '#C9F3F8' }, 'bl')
      f(24, 6, 1, 4, '#B9BCC2', 'bl'); f(28, 7, 1, 2, '#B9BCC2', 'bl'); f(27, 9, 1, 1, '#B9BCC2', 'bl')
      f(1, 3, 1, 1, '#F5C542', 'cf'); f(3, 6, 1, 1, '#3EC1D3', 'cf'); f(0, 8, 1, 1, '#E8457A', 'cf'); f(2, 10, 1, 1, '#5FD068', 'cf')
    },
  }

  const CSS = `.c-builder.run .it{transform-origin:50% 100%;animation:builder-hit .5s ease-in infinite}
  @keyframes builder-hit{0%,50%,100%{transform:rotate(-30deg)}80%{transform:rotate(15deg)}}
  .c-builder.run .tl{transform-origin:100% 50%;animation:builder-flap .25s steps(1) infinite}
  @keyframes builder-flap{50%{transform:skewY(20deg) scaleX(.75)}}
  .c-robot.run .ant{animation:robot-blink .5s steps(1) infinite}
  @keyframes robot-blink{50%{opacity:.15}}
  .c-robot.run .l1{animation:robot-led .5s steps(1) infinite}
  .c-robot.run .l2{animation:robot-led .5s steps(1) infinite -.25s}
  @keyframes robot-led{50%{opacity:.25}}
  .c-cowboy.run .lp{transform-origin:85% 50%;animation:cowboy-spin .5s ease-in-out infinite}
  @keyframes cowboy-spin{50%{transform:scaleX(.45)}}
  .c-tophat.run .it{transform-origin:50% 0;animation:tophat-swing .5s ease-in-out infinite}
  @keyframes tophat-swing{0%,100%{transform:rotate(-10deg)}50%{transform:rotate(10deg)}}
  .c-tophat.run .hat{animation:tophat-tip 1s steps(1) infinite}
  @keyframes tophat-tip{75%{transform:translateY(-2px)}}
  .c-party.run .bl{transform-origin:30% 100%;animation:party-sway 1s ease-in-out infinite}
  @keyframes party-sway{0%,100%{transform:rotate(-8deg)}50%{transform:rotate(8deg)}}
  .c-party.run .cf{animation:party-fall .5s steps(1) infinite}
  @keyframes party-fall{50%{transform:translateY(2px);opacity:.4}}`
  return { COSTUMES, CSS }
})()

// D 组设计稿
const GROUP_D = ((): { COSTUMES: Record<string, Costume>; CSS: string } => {
  // 左右翻转一组像素行，用来画对称的另一侧
  const flip = (rows: string[]): string[] => rows.map(r => [...r].reverse().join(''))

  const HORN = ['.i.....', '.ii....', '.ii....', '.jii...', '..jiii.', '...jjii', '....jjj']
  const SHURIKEN = ['..s....', '..ss...', '...s.ss', '.ssoss.', 'ss.s...', '...ss..', '....s..']
  const RING = ['.pp.', 'pccp', 'pccp', '.pp.']
  const CREAM = { w: '#F6F2E8', s: '#CFC6B4' }
  const NAVY = { k: '#3D4470', h: '#7A84BC' }

  const COSTUMES: Record<string, Costume> = {
    // 毛线帽：莓红针织圆顶带竖罗纹，米白罗纹翻边，顶上圆绒球；跑动时绒球左右晃、往上蹦
    beanie: f => {
      crabBody(f)
      stamp(f, 6, 3, [
        '.....bbbbbbbb.....',
        '...hbbbbbbbbbbb...',
        '..hbbdbbbdbbbdbb..',
        '.hbbdbbbbdbbbbdbb.',
        '.bbbdbbbbdbbbbdbb.',
      ], { b: '#C23B6E', h: '#E2688F', d: '#9C2A57' })
      stamp(f, 6, 8, ['wswswswswswswswsws', 'wswswswswswswswsws'], CREAM)
      stamp(f, 13, 0, ['.ww.', 'wwww', 'wwws', '.ss.'], CREAM, 'pom')
    },
    // 维京：钢盔带中脊和护鼻，棕色皮箍钉金铆钉，两侧象牙弯角；跑动时整顶头盔松松地上下磕
    viking: f => {
      crabBody(f)
      const horn = { i: '#F1E4C3', j: '#B9A06C' }
      stamp(f, 1, 0, HORN, horn, 'hm')
      stamp(f, 22, 0, flip(HORN), horn, 'hm')
      stamp(f, 6, 3, [
        '.....gggddggg.....',
        '...ghhggddggggg...',
        '..ghggggddgggggg..',
        '.gggggggddggggggg.',
        '.gggggggddggggggg.',
        'bbbbbbbbbbbbbbbbbb',
        'bobbobbobbobbobbob',
      ], { g: '#A9B1BC', h: '#E6EAF0', d: '#6B7280', b: '#7A4A26', o: '#F5C542' }, 'hm')
      f(14, 10, 2, 2, '#6B7280', 'hm')
    },
    // 忍者：靛蓝头带勒在额头、正中钢护额，脑后打结拖两条飘带，右钳举着风车飞镖；跑动时飘带抖、飞镖转
    ninja: f => {
      crabBody(f, -4)
      f(6, 10, 18, 2, NAVY.k); f(6, 10, 18, 1, NAVY.h)
      stamp(f, 12, 9, ['ssssss', 'sqsqsq', 'ssssss'], { s: '#D5D8DE', q: '#8E929A' })
      f(4, 10, 2, 2, NAVY.k); f(4, 10, 2, 1, NAVY.h)
      stamp(f, 0, 8, ['.....', 'hhhh.', 'kkkkh', '...k.', '.hhk.', 'hkk..'], NAVY, 'tail')
      stamp(f, 23, 3, SHURIKEN, { s: '#C9CCD2', o: INK }, 'shu')
    },
    // 花环：一圈绿叶藤上开着粉花和浅蓝花（黄花心），中间最高；跑动时两组花轮流上下跳
    flower: f => {
      crabBody(f)
      stamp(f, 6, 9, ['.lgllgllgllgllgll.', 'gggggggggggggggggg'], { g: '#3E9B4F', l: '#6CC46F' })
      const pink = { p: '#F0528A', c: '#FFD84D' }
      const blue = { p: '#7EC8F2', c: '#FFD84D' }
      stamp(f, 4, 7, RING, pink, 'fa')
      stamp(f, 9, 6, RING, blue, 'fb')
      stamp(f, 13, 5, RING, pink, 'fa')
      stamp(f, 17, 6, RING, blue, 'fb')
      stamp(f, 22, 7, RING, pink, 'fa')
    },
    // 螺旋桨童帽：红黄蓝绿四瓣圆帽、底边一圈暗色收口，顶上黄钮插着红蓝双叶桨；跑动时桨叶呼呼转
    propeller: f => {
      crabBody(f)
      stamp(f, 6, 4, [
        '.....rryybbgg.....',
        '...rrryyybbbggg...',
        '..rrryyyybbbbggg..',
        '.rrrryyyybbbbgggg.',
        '.rrrryyyybbbbgggg.',
        'RRRRRYYYYBBBBGGGGG',
      ], { r: '#E5483F', y: '#F5C542', b: '#3A7BD5', g: '#4CAF50', R: '#B5302A', Y: '#C99A1E', B: '#2A5DA8', G: '#357A38' })
      f(14, 2, 2, 2, '#F5C542')
      stamp(f, 7, 1, ['.rrrrrryybbbbbb.', 'rrrrrr.yy.bbbbbb'], { r: '#E5483F', y: '#F5C542', b: '#3A7BD5' }, 'prop')
    },
  }

  const CSS = `.c-beanie.run .pom{animation:beanie-pom .5s steps(1) infinite}
  @keyframes beanie-pom{25%{transform:translateX(-1px)}50%{transform:translateY(-1px)}75%{transform:translateX(1px)}}
  .c-viking.run .hm{animation:viking-clank .5s steps(1) infinite}
  @keyframes viking-clank{50%{transform:translateY(-1px)}}
  .c-ninja.run .tail{transform-origin:100% 50%;animation:ninja-flap .25s steps(1) infinite}
  .c-ninja.run .shu{transform-origin:50% 50%;animation:ninja-spin .25s linear infinite}
  @keyframes ninja-flap{50%{transform:skewY(-14deg) scaleX(.9)}}@keyframes ninja-spin{to{transform:rotate(90deg)}}
  .c-flower.run .fa{animation:flower-bob .5s steps(1) infinite}
  .c-flower.run .fb{animation:flower-bob .5s steps(1) infinite -.25s}
  @keyframes flower-bob{50%{transform:translateY(-1px)}}
  .c-propeller.run .prop{transform-origin:50% 50%;animation:propeller-spin .25s steps(1) infinite}
  @keyframes propeller-spin{25%{transform:scaleX(.35)}50%{transform:scaleX(-1)}75%{transform:scaleX(-.35)}}`
  return { COSTUMES, CSS }
})()

const NEW_COSTUMES: Record<string, Costume> = { ...GROUP_A.COSTUMES, ...GROUP_B.COSTUMES, ...GROUP_C.COSTUMES, ...GROUP_D.COSTUMES }
const NEW_CSS = GROUP_A.CSS + GROUP_B.CSS + GROUP_C.CSS + GROUP_D.CSS

export const COSTUMES: Record<string, Costume> = { ...TIER_COSTUMES, ...NEW_COSTUMES }

export const CRAB_CSS = `<style>
${BASE_CSS}
${TIER_CSS}
${NEW_CSS}
${PHASE_CSS}
${REDUCED_CSS}
</style>`

const plain: Costume = f => crabBody(f)

// Draws any costume function: the preview tool hands in drafts that are not in COSTUMES yet.
// Body and props nest inside `bd` so a prop rides the bob and adds its own motion;
// legs stay outside it and step on their own. `mirror` flips the crab inside its
// own box (x .. x + CRAB_BOX * scale) so it faces left. Every CLAY pixel takes `body`.
export const drawCrab = (
  draw: Costume,
  name: string,
  accent: string,
  body: string,
  x: number,
  y: number,
  dim = false,
  isWalking = false,
  scale = CRAB_SCALE,
  mirror = false,
  isIdle = false,
  phase = 0,
): string => {
  const groups = new Map<string, string[]>([['bd', []]])
  const f: Fill = (cx, cy, w, h, c, cls = 'bd') => {
    if (!groups.has(cls)) groups.set(cls, [])
    groups.get(cls)?.push(`<rect x="${cx}" y="${cy}" width="${w}" height="${h}" fill="${c === CLAY ? body : c}"/>`)
  }
  draw(f, accent)
  const group = (cls: string) => `<g class="${cls}">${(groups.get(cls) ?? []).join('')}</g>`
  const props = [...groups.keys()].filter(k => k !== 'bd' && k !== 'la' && k !== 'lb')
  const inner = `<g class="bd">${(groups.get('bd') ?? []).join('')}${props.map(group).join('')}</g>`
  const place = mirror ? `translate(${x + CRAB_BOX * scale},${y}) scale(${-scale},${scale})` : `translate(${x},${y}) scale(${scale})`
  return `<g transform="${place}" opacity="${dim ? 0.45 : 1}" shape-rendering="crispEdges"><g class="c-${name}${isWalking ? ' run' : isIdle ? ` idle p${((Math.floor(phase) % 12) + 12) % 12}` : ''}">${inner}${group('la')}${group('lb')}</g></g>`
}

export const crab = (
  x: number,
  y: number,
  costume: string,
  accent: string,
  body = CLAY,
  dim = false,
  isWalking = false,
  scale = CRAB_SCALE,
  mirror = false,
  isIdle = false,
  phase = 0,
): string => {
  const draw = Object.hasOwn(COSTUMES, costume) ? (COSTUMES[costume] ?? plain) : plain
  return drawCrab(draw, Object.hasOwn(COSTUMES, costume) ? costume : 'other', accent, body, x, y, dim, isWalking, scale, mirror, isIdle, phase)
}

// ---------------------------------------------------------------------------
// 造型分配：服装看角色，身体颜色看条目。

// 条目颜色，按出现顺序取；第一个保持品牌陶土色。
export const BODY_COLORS = ['#D97757', '#2FA39A', '#4A8FE0', '#9B7FE6', '#E57AA8', '#D6A23A', '#5FAE4E', '#8E9AAF']

// 固定角色类型的服装（~/.claude/agents 里的角色与内置类型）。
const TYPE_COSTUME: Record<string, string> = {
  Explore: 'explore',
  scout: 'scout',
  'web-fetch': 'scout',
  'tool-runner': 'robot',
  builder: 'builder',
  'statusline-setup': 'builder',
  Plan: 'wizard',
  'claude-code-guide': 'reader',
}

// 角色关键词 → 服装；先中先得，所以更具体的放前面。
const ROLE_RULES: [RegExp, string][] = [
  [/读|阅|视角|review|read/i, 'reader'],
  [/规则|合规|审核|审查|风控|校验|核对|rule|complian|audit|policy|lint/i, 'judge'],
  [/出图|画|绘|插画|海报|封面|配图|视觉|图|image|draw|paint|illustr|art/i, 'painter'],
  [/起草|写|文案|稿|撰|改写|润色|draft|write|copy/i, 'writer'],
  [/检索|搜|找|查|调研|研究|收集|search|find|scout|research|gather|fetch|crawl/i, 'scout'],
  [/方案|设计|规划|计划|架构|策划|构思|plan|design|architect|brainstorm/i, 'wizard'],
  [/测试|实验|验证|评测|跑分|test|verify|qa|bench|eval/i, 'scientist'],
  [/配音|音频|音乐|音效|声音|tts|audio|music|sound|voice/i, 'dj'],
  [/视频|剪辑|渲染|镜头|拍摄|动效|video|render|film|clip|motion|anim/i, 'director'],
  [/汇总|综合|总结|合并|整合|定稿|归纳|synth|summar|merge|final|aggregat/i, 'king'],
  [/实现|开发|编码|代码|修复|修|搭建|重构|build|implement|code|fix|refactor/i, 'builder'],
  [/执行|运行|转码|批量|转换|run|exec|convert|batch/i, 'robot'],
]

// 关键词都不中的角色，按出现顺序从这里依次分配，互不重复。
export const GENERIC = ['cowboy', 'tophat', 'party', 'beanie', 'viking', 'ninja', 'flower', 'propeller']

// 造型分配可能用到的全部服装名，测试用它检查每套都画了、没越界。
export const LOOK_COSTUMES = [...new Set([...Object.values(TYPE_COSTUME), ...ROLE_RULES.map(r => r[1]), ...GENERIC])]

// “读者视角 2612-到店-了解-01” → 角色“读者视角”、条目“2612-到店-了解-01”；
// 没有分隔符时角色和条目都是整句。
export const splitLabel = (label: string): { role: string; item: string } => {
  const s = label.trim()
  const m = /^(.+?)[\s:：|｜·]+(.+)$/.exec(s)
  return m ? { role: m[1] ?? s, item: m[2] ?? s } : { role: s, item: s }
}

const bareType = (type: string): string => type.replace(/^[^:]*:/, '')

// savvy 档位保留原服装；然后看类型；再看角色关键词；都不中返回 undefined。
export const fixedCostume = (type: string, role: string, tier: string): string | undefined => {
  if (tier !== 'other') return tier
  const byType = TYPE_COSTUME[bareType(type)]
  if (byType) return byType
  return ROLE_RULES.find(([re]) => re.test(role))?.[1]
}

export type Look = { costume: string; body: string }
export type LookInput = { key: string; type: string; label: string; tier: string }

// 输入按出现顺序排列（列表只追加），所以已有的造型不会因新来的智能体而改变。
export const looksOf = (runs: LookInput[]): Map<string, Look> => {
  const out = new Map<string, Look>()
  const items = new Map<string, string>()
  const roles = new Map<string, string>()
  for (const r of runs) {
    const { role, item } = splitLabel(r.label || r.type)
    let costume = fixedCostume(r.type, role, r.tier)
    if (!costume) {
      costume = roles.get(role)
      if (!costume) {
        costume = GENERIC[roles.size % GENERIC.length] ?? 'other'
        roles.set(role, costume)
      }
    }
    if (!items.has(item)) items.set(item, BODY_COLORS[items.size % BODY_COLORS.length] ?? CLAY)
    out.set(r.key, { costume, body: items.get(item) ?? CLAY })
  }
  return out
}
