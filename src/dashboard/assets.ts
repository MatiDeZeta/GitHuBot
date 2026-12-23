import { createHash } from "node:crypto";

/**
 * The dashboard's stylesheet, script and icon, kept as strings so the compiled
 * output needs no asset pipeline — `tsc` emits nothing but JavaScript, and a
 * self-hoster runs the same single process either way.
 *
 * All are served from the bot itself, which is what lets the Content-Security-
 * Policy forbid every inline style and script: markup carries classes and SVG
 * presentation attributes only, never a `style=""` or an `onclick=""`.
 */

const SANS =
	"-apple-system, BlinkMacSystemFont, 'Segoe UI', 'Noto Sans', Helvetica, Arial, sans-serif";
const MONO = "ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, monospace";

export const STYLESHEET = `
/* Every colour is light-dark(light, dark): color-scheme picks the side, from the
   browser unless the reader chose one. */
:root {
	color-scheme: light dark;
	--bg: light-dark(#f6f6fa, #111219);
	--raised: light-dark(#ffffff, #181a23);
	--sunken: light-dark(#ecedf3, #0c0d13);
	--hover: light-dark(#f0f1f6, #21242f);
	--line: light-dark(#d5d7e1, #2f3341);
	--line-soft: light-dark(#e6e7ee, #242733);
	--text: light-dark(#1d1f2b, #e9eaf1);
	--text-2: light-dark(#555a6e, #a9adbd);
	--text-3: light-dark(#666b80, #8a8fa3);
	--accent: light-dark(#4752c4, #5865f2);
	--accent-hover: light-dark(#3a44a8, #4a56dc);
	--accent-soft: light-dark(#e6e8fb, #262b52);
	--link: light-dark(#3d48b8, #93a0ff);
	--ok: light-dark(#17743a, #46c274); --ok-soft: light-dark(#e3f3e8, #16301f);
	--bad: light-dark(#c02128, #ff7b78); --bad-soft: light-dark(#fce9e9, #3a1c20);
	--warn: light-dark(#825700, #e0ab45); --warn-soft: light-dark(#fbf0d9, #33280f);
	--posted: light-dark(#4752c4, #6f7bf7);
	--skipped: light-dark(#8f94a8, #6e7389);
	--failed: light-dark(#d3343b, #e5484d);
	--shadow: 0 10px 30px light-dark(rgba(40,44,70,.16), rgba(0,0,0,.5));
	--radius: 10px;
	--bar: 0px;
}
:root[data-theme=light] { color-scheme: light; }
:root[data-theme=dark] { color-scheme: dark; }

* { box-sizing: border-box; }
html { -webkit-text-size-adjust: 100%; scrollbar-color: var(--line) transparent; }
body { margin: 0; background: var(--bg); color: var(--text); font: 14px/1.5 ${SANS}; -webkit-font-smoothing: antialiased; }
a { color: inherit; text-decoration: none; }
a.link { color: var(--link); }
a.link:hover { text-decoration: underline; }
h1, h2, h3, p, dl, dd, ul { margin: 0; }
h1 { text-wrap: balance; }
code, .mono { font-family: ${MONO}; font-size: .92em; }
code { padding: 1px 5px; background: var(--sunken); border: 1px solid var(--line-soft); border-radius: 5px; overflow-wrap: anywhere; }
svg { flex-shrink: 0; }
[hidden] { display: none !important; }
:focus-visible { outline: 2px solid var(--link); outline-offset: 2px; border-radius: 4px; }
main:focus { outline: none; }
.muted { color: var(--text-2); }
.faint { color: var(--text-3); }
.ok { color: var(--ok); } .bad { color: var(--bad); } .warn { color: var(--warn); }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.skip { position: fixed; z-index: 60; top: 8px; left: 8px; padding: 8px 14px; background: var(--accent); color: #fff; border-radius: 7px; font-weight: 600; transform: translateY(-60px); }
.skip:focus { transform: none; }
.truncate { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.grow { flex: 1 1 auto; min-width: 0; }
.row { display: flex; align-items: center; gap: 10px; }
.row.wrap { flex-wrap: wrap; }
.row.between { justify-content: space-between; }
.row.end { justify-content: flex-end; }
.stack { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.stack.tight { gap: 6px; }
.stack.none { gap: 0; }
.hidden { display: none !important; }
/* A live region can be empty; it then takes no room, not even the gap around it. */
.live-region { display: flex; flex-direction: column; gap: 16px; }
.live-region:empty { display: none; }

/* ------------------------------------------------------------------ shell */
.app { display: grid; grid-template-columns: 244px minmax(0, 1fr); min-height: 100vh; }
.side { position: sticky; z-index: 30; top: 0; height: 100vh; height: 100dvh; display: flex; flex-direction: column; gap: 4px; padding: 16px 12px; background: var(--sunken); border-right: 1px solid var(--line-soft); }
.brand { display: flex; align-items: center; gap: 10px; padding: 6px 8px 14px; font-weight: 700; font-size: 15px; letter-spacing: -.01em; }
.brand svg { color: var(--link); }
.brand .ver { margin-left: auto; font-weight: 500; font-size: 11.5px; letter-spacing: 0; color: var(--text-3); }

.pop { position: relative; }
.pop > summary { list-style: none; display: flex; align-items: center; gap: 10px; padding: 8px 10px; border: 1px solid var(--line); border-radius: 8px; background: var(--raised); cursor: pointer; font-weight: 600; }
.pop > summary::-webkit-details-marker { display: none; }
.pop > summary:hover { background: var(--hover); }
.pop[open] > summary { border-color: var(--link); }
.menu { position: absolute; z-index: 40; left: 0; right: 0; top: calc(100% + 6px); max-height: 60vh; overflow-y: auto; padding: 6px; background: var(--raised); border: 1px solid var(--line); border-radius: 10px; box-shadow: var(--shadow); }
.menu a, .menu .item { display: flex; align-items: center; gap: 10px; width: 100%; padding: 8px; border: 0; border-radius: 6px; background: none; color: var(--text); font: 500 14px ${SANS}; text-align: left; cursor: pointer; }
.menu a:hover, .menu .item:hover { background: var(--hover); }
.menu a[aria-current] { background: var(--accent-soft); }
.switch { margin-bottom: 10px; }
.account { margin-top: auto; }
.account > summary { background: transparent; border-color: transparent; }
.account .menu { top: auto; bottom: calc(100% + 6px); }
.menulabel { padding: 6px 8px; font-size: 12.5px; font-weight: 600; color: var(--text-2); }
.seg { display: grid; grid-template-columns: repeat(3, 1fr); gap: 2px; margin: 0 6px 8px; padding: 2px; background: var(--sunken); border-radius: 8px; }
.seg button { height: 28px; padding: 0 4px; border: 0; border-radius: 6px; background: none; color: var(--text-2); font: 600 12.5px ${SANS}; cursor: pointer; }
.seg button:hover { color: var(--text); }
.seg button[aria-pressed=true] { background: var(--raised); color: var(--text); box-shadow: 0 0 0 1px var(--line); }

.nav { display: flex; flex-direction: column; gap: 2px; }
.nav a { display: flex; align-items: center; gap: 10px; padding: 8px 10px; border-radius: 7px; color: var(--text-2); font-weight: 500; }
.nav a:hover { background: var(--hover); color: var(--text); }
.nav a[aria-current] { background: var(--accent-soft); color: var(--text); font-weight: 600; }
.nav a[aria-current] svg { color: var(--link); }
.nav .n { margin-left: auto; min-width: 22px; padding: 0 7px; border-radius: 20px; background: var(--hover); font-size: 12px; font-weight: 600; text-align: center; color: var(--text-2); }
.nav .n.bad { background: var(--bad-soft); color: var(--bad); }

.avatar { width: 28px; height: 28px; border-radius: 50%; background: var(--hover); object-fit: cover; }
.tile { width: 26px; height: 26px; border-radius: 7px; display: inline-flex; align-items: center; justify-content: center; font-size: 10.5px; font-weight: 700; color: #fff; flex-shrink: 0; }
.tile.lg { width: 44px; height: 44px; border-radius: 11px; font-size: 16px; }
.tile.t0 { background: #4f5bd5; } .tile.t1 { background: #7c4fc4; } .tile.t2 { background: #0b7a75; } .tile.t3 { background: #a83a80; }
.tile.t4 { background: #2a6fae; } .tile.t5 { background: #8d5a18; } .tile.t6 { background: #5d6580; } .tile.t7 { background: #6a5aa8; }
.tile.off { background: var(--hover); color: var(--text-3); }

.main { min-width: 0; padding: 28px 36px 64px; }
.page { max-width: 1080px; margin: 0 auto; }
.crumbs { display: flex; gap: 8px; margin-bottom: 10px; font-size: 13px; color: var(--text-2); }
.crumbs a:hover { color: var(--text); text-decoration: underline; }
.head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px 24px; flex-wrap: wrap; margin-bottom: 22px; }
.head > :first-child { flex: 1 1 340px; min-width: 0; }
.head h1 { font-size: 25px; font-weight: 700; letter-spacing: -.022em; line-height: 1.2; overflow-wrap: anywhere; }
.head h1.mono { font-size: 21px; letter-spacing: -.03em; }
.head .sub { margin-top: 6px; color: var(--text-2); }
.head .sub b { color: var(--text); } .head .sub b.bad { color: var(--bad); }
.head .title { min-width: 0; }
.live { display: inline-flex; align-items: center; gap: 7px; font-size: 13px; color: var(--text-2); }
.live i { width: 7px; height: 7px; border-radius: 50%; background: var(--text-3); }
.live.on i { background: var(--ok); }

/* ------------------------------------------------------------- components */
.card { min-width: 0; background: var(--raised); border: 1px solid var(--line-soft); border-radius: var(--radius); }
.card > .hd { display: flex; align-items: center; justify-content: space-between; gap: 6px 16px; flex-wrap: wrap; min-height: 46px; padding: 10px 16px; border-bottom: 1px solid var(--line-soft); }
.hd h2 { font-size: 14.5px; font-weight: 600; }
.hd h2 .muted { font-weight: 400; }
.bd { padding: 16px; }
.card > .ft { padding: 12px 16px; border-top: 1px solid var(--line-soft); display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.ft > .hint { flex: 1 1 260px; }
.grid { display: grid; gap: 16px; }
.grid.c2 { grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr); align-items: start; }
.grid.even { grid-template-columns: repeat(2, minmax(0, 1fr)); align-items: start; }

.badge { display: inline-flex; align-items: center; gap: 6px; padding: 0 9px; border-radius: 20px; font-size: 12.5px; font-weight: 600; line-height: 22px; white-space: nowrap; }
.badge i { width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
.badge.ok { background: var(--ok-soft); color: var(--ok); }
.badge.bad { background: var(--bad-soft); color: var(--bad); }
.badge.warn { background: var(--warn-soft); color: var(--warn); }
.badge.info { background: var(--accent-soft); color: var(--link); }
.badge.dim { background: var(--hover); color: var(--text-2); }

.btn { display: inline-flex; align-items: center; justify-content: center; gap: 7px; height: 34px; padding: 0 13px; background: var(--raised); border: 1px solid var(--line); border-radius: 7px; color: var(--text); font: 600 13.5px ${SANS}; cursor: pointer; white-space: nowrap; }
.btn:hover { background: var(--hover); }
.btn.primary { background: var(--accent); border-color: var(--accent); color: #fff; }
.btn.primary:hover { background: var(--accent-hover); border-color: var(--accent-hover); }
.btn.danger { color: var(--bad); }
.btn.danger:hover { background: var(--bad-soft); border-color: var(--bad); }
.btn.sm { height: 28px; padding: 0 10px; font-size: 13px; }
.btn.big { height: 44px; padding: 0 20px; font-size: 15px; }
.btn.ghost { background: transparent; border-color: transparent; color: var(--text-2); }
.btn.ghost:hover { background: var(--hover); color: var(--text); }
form.inline { display: inline; margin: 0; }

.tabs { display: flex; gap: 2px; margin-bottom: 20px; border-bottom: 1px solid var(--line); overflow-x: auto; overflow-y: hidden; scrollbar-width: none; }
.tabs a { padding: 9px 12px; margin-bottom: -1px; border-bottom: 2px solid transparent; color: var(--text-2); font-weight: 500; white-space: nowrap; }
.tabs a:hover { color: var(--text); }
.tabs a:focus-visible { outline-offset: -3px; }
.tabs a[aria-current] { border-bottom-color: var(--link); color: var(--text); font-weight: 600; }

.table { width: 100%; border-collapse: collapse; }
.table th { padding: 9px 16px; text-align: left; font-size: 12.5px; font-weight: 600; color: var(--text-2); white-space: nowrap; }
.table thead th { border-bottom: 1px solid var(--line-soft); }
.table td, .table tbody th { padding: 10px 16px; border-bottom: 1px solid var(--line-soft); vertical-align: middle; }
.table tbody tr:last-child > * { border-bottom: 0; }
.table tbody tr:hover { background: var(--hover); }
.table th.num, .table .num { text-align: right; font-variant-numeric: tabular-nums; }
.table .tight { width: 1%; white-space: nowrap; }
.table a.cell { display: flex; align-items: center; gap: 11px; min-width: 0; }
.table a.cell:hover .name { color: var(--link); }
.name { font-weight: 600; }
.scroll { overflow-x: auto; overflow-y: hidden; scrollbar-width: thin; }
.log .ev { overflow-wrap: anywhere; }
.log small { display: block; color: var(--text-2); font-size: 12.5px; }
.routes th[scope=row] { font-size: 14px; color: var(--text); }
.routes .dotc { display: inline-block; margin-right: 10px; }

.todo { padding: 0; list-style: none; }
.todo li { display: flex; align-items: center; gap: 16px; padding: 12px 16px; border-bottom: 1px solid var(--line-soft); }
.todo li:last-child { border-bottom: 0; }
.todo .what { flex: 1 1 auto; min-width: 0; display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; }
.todo .what p { flex-basis: 100%; color: var(--text-2); }
.todo .name { overflow-wrap: anywhere; } .todo .name:hover { color: var(--link); }

.facts div { display: flex; justify-content: space-between; gap: 16px; padding: 4px 0; }
.facts dt { color: var(--text-2); }
.facts dd { text-align: right; }

.banner { display: flex; gap: 12px; padding: 12px 14px; border-radius: var(--radius); background: var(--raised); }
.banner > div { min-width: 0; }
.banner > svg { margin-top: 2px; }
.banner .t { font-weight: 600; }
.banner.ok { background: var(--ok-soft); color: var(--text); } .banner.ok > svg { color: var(--ok); }
.banner.bad { background: var(--bad-soft); color: var(--text); } .banner.bad > svg { color: var(--bad); }
.banner.warn { background: var(--warn-soft); color: var(--text); } .banner.warn > svg { color: var(--warn); }
.banner.info { background: var(--accent-soft); color: var(--text); } .banner.info > svg { color: var(--link); }

.empty { padding: 44px 24px; text-align: center; }
.empty h2 { font-size: 17px; }
.empty p { max-width: 460px; margin: 6px auto; color: var(--text-2); }
.empty .btn { margin-top: 12px; }
.hint { font-size: 13px; color: var(--text-2); }
.hint.foot { padding: 0 4px; }

.dialog { width: min(440px, calc(100vw - 32px)); padding: 20px; background: var(--raised); color: var(--text); border: 1px solid var(--line); border-radius: 12px; box-shadow: var(--shadow); }
.dialog::backdrop { background: rgba(8,9,14,.55); }
.dialog p { margin-bottom: 20px; font-size: 15px; }

/* ---------------------------------------------------------- delivery line */
.line { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); padding: 18px 20px 16px; }
.stop { position: relative; display: flex; flex-direction: column; min-width: 0; padding-right: 20px; }
.stop:last-child { padding-right: 0; }
.stop b { font-size: 15px; overflow-wrap: anywhere; }
.stop:hover b { color: var(--link); }
.stop small { font-size: 13px; color: var(--text-2); }
.stop .who { margin-top: 10px; font-size: 13px; color: var(--text-2); }
.track { display: flex; align-items: center; height: 14px; margin-right: -20px; }
.node { width: 14px; height: 14px; border: 3px solid var(--posted); border-radius: 50%; background: var(--raised); flex-shrink: 0; }
.node.idle { border-color: var(--skipped); border-style: dotted; }
.node.held { border-color: var(--warn); background: var(--warn); }
.node.cut { border-color: var(--failed); background: var(--failed); }
.rail { flex: 1; height: 0; border-top: 3px solid var(--posted); }
.rail.idle { border-top: 3px dotted var(--skipped); }
.rail.cut { border-top: 3px dashed var(--failed); }

.setup ol { margin: 0; padding: 0; list-style: none; counter-reset: step; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); }
.setup li { counter-increment: step; position: relative; display: flex; flex-direction: column; align-items: flex-start; gap: 4px; padding: 16px 20px 18px 54px; color: var(--text-2); }
.setup li b { color: var(--text); }
.setup li .btn { margin-top: 8px; }
.setup li::before { content: counter(step); position: absolute; left: 18px; top: 15px; width: 24px; height: 24px; border-radius: 50%; background: var(--hover); color: var(--text-2); font-size: 13px; font-weight: 700; line-height: 24px; text-align: center; }
.setup li.now::before { background: var(--accent); color: #fff; }
.setup li.done::before { content: "\\2713"; background: var(--ok-soft); color: var(--ok); }

/* ------------------------------------------------------------------ forms */
.f { display: flex; flex-direction: column; gap: 6px; }
.f > span:not(.copy):not(.sr) { font-weight: 600; font-size: 13.5px; }
.f small { font-size: 13px; color: var(--text-2); }
input[type=text], input[type=search], input[type=password], select {
	width: 100%; height: 36px; padding: 0 10px; background: var(--bg); border: 1px solid var(--line); border-radius: 7px; color: var(--text); font: 14px ${SANS};
}
input::placeholder { color: var(--text-3); opacity: 1; }
input.mono { font-family: ${MONO}; font-size: 13px; }
input:focus-visible, select:focus-visible { outline: 2px solid var(--link); outline-offset: -1px; border-radius: 7px; }
input[readonly] { background: var(--sunken); color: var(--text-2); }
select { appearance: none; padding-right: 28px; text-overflow: ellipsis; background-image: linear-gradient(45deg, transparent 50%, var(--text-2) 50%), linear-gradient(135deg, var(--text-2) 50%, transparent 50%); background-position: calc(100% - 15px) 15px, calc(100% - 10px) 15px; background-size: 5px 5px; background-repeat: no-repeat; }
.fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
.copy { display: flex; gap: 8px; }
.copy input { flex: 1 1 auto; min-width: 0; }
.toolbar { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.toolbar input[type=search] { flex: 1 1 220px; width: auto; }
.toolbar select { flex: 0 1 auto; width: auto; min-width: 150px; max-width: 100%; }

.checks { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 2px 12px; }
.card > .checks { padding: 8px; }
.check { display: flex; align-items: flex-start; gap: 10px; padding: 7px 8px; border-radius: 7px; cursor: pointer; }
.check:hover { background: var(--hover); }
.check input { width: 17px; height: 17px; margin: 2px 0 0; accent-color: var(--accent); flex-shrink: 0; }
.check b { display: block; font-weight: 600; }
.check small { display: block; color: var(--text-2); font-size: 13px; }
.dotc { display: inline-block; width: 9px; height: 9px; margin-right: 8px; border-radius: 3px; }
.dotc.code { background: #8b949e; } .dotc.pulls { background: #a371f7; } .dotc.issues { background: #d29922; }
.dotc.cicd { background: #3fb950; } .dotc.releases { background: #c061cb; } .dotc.discussions { background: #6e7bf2; }
.dotc.security { background: #f0883e; } .dotc.community { background: #e3b341; } .dotc.meta { background: #768390; }

.savebar { position: sticky; z-index: 10; bottom: calc(var(--bar) + 12px); display: flex; align-items: center; gap: 14px; padding: 10px 12px 10px 16px; background: var(--raised); border: 1px solid var(--line); border-radius: var(--radius); box-shadow: var(--shadow); }
.unsaved { font-size: 13px; font-weight: 600; color: var(--warn); }
.unsaved > span { display: none; }
form.dirty .unsaved > span { display: inline; }

/* ----------------------------------------------------------------- charts */
.legend { display: flex; flex-wrap: wrap; gap: 4px 16px; padding: 0; list-style: none; font-size: 13px; color: var(--text-2); }
.legend li { display: flex; align-items: center; gap: 7px; }
.legend i { width: 10px; height: 10px; border-radius: 3px; }
.legend i.posted { background: var(--posted); } .legend i.skipped { background: var(--skipped); } .legend i.failed { background: var(--failed); }
.legend b { color: var(--text); font-variant-numeric: tabular-nums; }
.plot { position: relative; display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 10px; border-radius: 6px; }
.ylab { display: flex; flex-direction: column; justify-content: space-between; height: 144px; padding-top: 0; font-size: 12px; line-height: 12px; text-align: right; color: var(--text-3); font-variant-numeric: tabular-nums; }
.bars { display: block; overflow: visible; }
rect.posted { fill: var(--posted); } rect.skipped { fill: var(--skipped); } rect.failed { fill: var(--failed); }
.gridline { stroke: var(--line-soft); stroke-width: 1; }
.hit { fill: transparent; }
.day:hover .hit, .day.at .hit { fill: var(--hover); }
.axis { display: flex; justify-content: space-between; margin: 8px 0 0 32px; font-size: 12px; color: var(--text-3); }
.tip { position: absolute; z-index: 5; top: -8px; left: 0; padding: 8px 11px; background: var(--raised); border: 1px solid var(--line); border-radius: 8px; box-shadow: var(--shadow); font-size: 13px; line-height: 1.45; white-space: nowrap; pointer-events: none; }
.tip b { display: block; }
.astable { margin-top: 10px; font-size: 13px; }
.astable summary { width: max-content; color: var(--text-2); cursor: pointer; }
.astable summary:hover { color: var(--text); }
.astable .scroll { max-height: 280px; margin-top: 8px; overflow-y: auto; border: 1px solid var(--line-soft); border-radius: 8px; }
.astable .table td, .astable .table th { padding: 5px 14px; }
.spark { display: block; }

/* ---------------------------------------------------------------- preview */
.msgs { display: flex; flex-direction: column; gap: 10px; padding: 14px; background: #313338; border-radius: var(--radius); color: #dbdee1; }
.msg { display: flex; background: #2b2d31; border: 1px solid #1e1f22; border-radius: 8px; overflow: hidden; }
.msg .bar { width: 4px; height: auto; align-self: stretch; }
.msg .in { padding: 11px 14px; display: flex; flex-direction: column; gap: 6px; min-width: 0; font-size: 13.5px; line-height: 1.45; overflow-wrap: anywhere; }
.msg .ti { font-weight: 700; color: #f2f3f5; font-size: 15px; }
.msg .mt { color: #b5bac1; font-size: 12.5px; }
.msg code { background: #1e1f22; border: 0; color: #dbdee1; }
.msg .fl { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px 16px; font-size: 12.5px; }
.msg .fl b { display: block; color: #b5bac1; font-weight: 600; font-size: 12px; }
.msg .fold { border: 1px solid #3f4147; border-radius: 6px; }
.msg .fold summary { padding: 6px 10px; font-weight: 600; cursor: pointer; }
.msg .fold div { padding: 0 10px 8px; }
.msg .bt { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 2px; }
.msg .bt span { padding: 3px 10px; background: #4e5058; border-radius: 4px; font-size: 12.5px; font-weight: 600; color: #fff; }

/* ------------------------------------------------------ standalone pages */
.center { min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 32px 16px; }
.center .card { width: 100%; max-width: 420px; padding: 36px 32px; text-align: center; }
.center h1 { margin-top: 16px; font-size: 21px; letter-spacing: -.02em; }
.center p { margin-top: 8px; color: var(--text-2); }
.center .btn { margin-top: 24px; height: 40px; width: 100%; font-size: 14px; }
.center pre { margin: 20px 0 0; padding: 12px; background: var(--sunken); border: 1px solid var(--line); border-radius: 8px; font: 12.5px/1.8 ${MONO}; text-align: left; overflow-x: auto; }
.steps { margin: 0; padding-left: 20px; display: flex; flex-direction: column; gap: 8px; }

.door { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); align-items: center; gap: 64px; max-width: 1080px; min-height: 100vh; margin: 0 auto; padding: 40px 32px; }
.pitch { display: flex; flex-direction: column; align-items: flex-start; gap: 18px; }
.pitch .brand { padding: 0; font-size: 17px; }
.pitch h1 { font-size: clamp(28px, 4vw, 40px); line-height: 1.12; letter-spacing: -.03em; }
.pitch > p { max-width: 44ch; font-size: 16px; color: var(--text-2); }
.pitch > p.hint { font-size: 13px; }

@media (max-width: 980px) {
	.app { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto 1fr; }
	.main { padding: 20px 16px calc(var(--bar) + 40px); }
	:root { --bar: calc(58px + env(safe-area-inset-bottom)); }
	.side { height: auto; flex-direction: row; align-items: center; gap: 8px; padding: 8px 12px; border-right: 0; border-bottom: 1px solid var(--line-soft); }
	.side .brand { padding: 0 4px; } .side .word, .side .ver { display: none; }
	.side .pop > summary { padding: 6px 10px; }
	.switch { flex: 1 1 auto; min-width: 0; margin: 0; }
	.account { margin: 0; }
	.account > summary .truncate, .account > summary svg { display: none; }
	.account .menu { top: calc(100% + 6px); bottom: auto; left: auto; width: 240px; }
	.nav { position: fixed; z-index: 30; left: 0; right: 0; bottom: 0; flex-direction: row; gap: 0; padding: 4px 6px calc(4px + env(safe-area-inset-bottom)); background: var(--sunken); border-top: 1px solid var(--line); }
	.nav a { position: relative; flex: 1 1 0; flex-direction: column; gap: 3px; padding: 7px 2px; font-size: 11.5px; }
	.nav .n { display: none; }
	.nav .n.bad { display: block; position: absolute; top: 2px; left: calc(50% + 4px); margin: 0; min-width: 18px; padding: 0 5px; font-size: 11px; background: var(--bad-soft); }
	.grid.c2, .grid.even { grid-template-columns: minmax(0, 1fr); }
	.door { grid-template-columns: minmax(0, 1fr); gap: 36px; padding: 32px 20px; min-height: 0; }
}
@media (max-width: 640px) {
	.fields, .checks { grid-template-columns: minmax(0, 1fr); }
	.wide { display: none; }
	.head h1 { font-size: 22px; } .head h1.mono { font-size: 18px; }
	input[type=text], input[type=search], input[type=password], select { font-size: 16px; }
	.toolbar select { flex: 1 1 140px; min-width: 0; }
	.todo li { flex-direction: column; align-items: stretch; gap: 10px; }
	.todo li .btn { width: 100%; height: 36px; }
	/* The line runs downwards instead. */
	.line { grid-template-columns: minmax(0, 1fr); padding: 16px; }
	.stop { padding: 0 0 18px 28px; } .stop:last-child { padding-bottom: 0; }
	.stop .who { margin-top: -3px; }
	.track { position: absolute; left: 0; top: 0; bottom: 0; width: 14px; height: auto; margin: 0; flex-direction: column; }
	.rail, .rail.idle, .rail.cut { width: 0; height: auto; border-top: 0; }
	.rail { border-left: 3px solid var(--posted); } .rail.idle { border-left: 3px dotted var(--skipped); } .rail.cut { border-left: 3px dashed var(--failed); }
	.setup ol { grid-template-columns: minmax(0, 1fr); }
	.setup li { padding-bottom: 10px; } .setup li:last-child { padding-bottom: 18px; }
	/* A log entry becomes two lines: what happened, then where and when. */
	.log thead { display: none; }
	.log, .log tbody { display: block; }
	.log tr { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 2px 12px; padding: 10px 16px; border-bottom: 1px solid var(--line-soft); }
	.log tr:last-child { border-bottom: 0; }
	.log td, .log td.tight { width: auto; padding: 0; border: 0; }
	.log .oc { grid-column: 2; grid-row: 1; text-align: right; }
	.log .ev { grid-column: 1; grid-row: 1 / span 2; }
	.log .wh { grid-column: 2; grid-row: 2; font-size: 13px; text-align: right; }
	.log.multi .ev { grid-row: 1; } .log .rp { grid-column: 1; grid-row: 2; font-size: 13px; overflow-wrap: anywhere; }
	.routes thead { display: none; }
	.routes, .routes tbody, .routes tr, .routes td, .routes th { display: block; width: 100%; }
	.routes tr { padding: 12px 16px; border-bottom: 1px solid var(--line-soft); }
	.routes tr:last-child { border-bottom: 0; }
	.table.routes td, .table.routes tbody th { padding: 0 0 8px; border: 0; }
}
@media (prefers-reduced-motion: no-preference) {
	@view-transition { navigation: auto; }
	::view-transition-group(root) { animation-duration: .12s; }
	.skip { transition: transform .12s; }
}
@media (forced-colors: active) {
	.badge, .btn, .seg button[aria-pressed=true] { border: 1px solid; }
	rect.posted { fill: Highlight; } rect.skipped { fill: GrayText; } rect.failed { fill: CanvasText; }
	.legend i { forced-color-adjust: none; }
}
@media print {
	.side, .live, .toolbar, .btn { display: none !important; }
	.app { display: block; }
}
`;

/**
 * Progressive enhancement only: every control it touches is a real link or form that
 * works with scripting off, and what only works with it stays hidden until it runs.
 *
 * It never turns a string into markup. The Content-Security-Policy requires Trusted
 * Types and allows no policy, so `innerHTML` and `DOMParser` would throw; pages are
 * fetched as documents and their nodes moved over instead.
 */
export const SCRIPT = `(function () {
	"use strict";
	var doc = document;
	function all(sel, root) { return Array.prototype.slice.call((root || doc).querySelectorAll(sel)); }
	function on(type, sel, handle) {
		doc.addEventListener(type, function (event) {
			var hit = event.target.closest && event.target.closest(sel);
			if (hit) handle(hit, event);
		});
	}
	function load(url, done, failed) {
		var request = new XMLHttpRequest();
		request.open("GET", url);
		request.responseType = "document";
		request.timeout = 15000;
		request.onload = function () {
			if (request.status === 200 && request.response) done(request.response, request.responseURL);
			else failed(request.status);
		};
		request.onerror = request.ontimeout = function () { failed(0); };
		request.send();
	}

	all(".script[hidden], [data-find][hidden]").forEach(function (element) { element.hidden = false; });

	// Copy buttons: data-copy names the id of an input to copy.
	on("click", "[data-copy]", function (button) {
		var source = doc.getElementById(button.getAttribute("data-copy"));
		if (!source) return;
		if (!navigator.clipboard) { source.type = "text"; source.select(); return; }
		navigator.clipboard.writeText(source.value).then(function () {
			var label = button.textContent;
			button.textContent = "Copied";
			setTimeout(function () { button.textContent = label; }, 1400);
		});
	});

	// Show / hide a secret held in a password field.
	on("click", "[data-reveal]", function (button) {
		var field = doc.getElementById(button.getAttribute("data-reveal"));
		if (!field) return;
		var hidden = field.type === "password";
		field.type = hidden ? "text" : "password";
		button.textContent = hidden ? "Hide" : "Show";
	});

	// Forms that ask first.
	var dialog = doc.getElementById("confirm");
	var asked = null;
	doc.addEventListener("submit", function (event) {
		var form = event.target;
		var message = form.getAttribute("data-confirm");
		if (!message || asked === form) { asked = null; return; }
		event.preventDefault();
		var button = event.submitter;
		function go() { asked = form; form.requestSubmit(button || undefined); }
		if (!dialog || !dialog.showModal) { if (window.confirm(message)) go(); return; }
		doc.getElementById("confirm-text").textContent = message;
		doc.getElementById("confirm-ok").textContent = button ? button.textContent : "Continue";
		dialog.returnValue = "";
		dialog.onclose = function () { if (dialog.returnValue === "ok") go(); };
		dialog.showModal();
	});

	// Say when a form differs from what is saved, and do not lose it silently.
	var leaving = false;
	function values(form) { return new URLSearchParams(new FormData(form)).toString(); }
	var guarded = all("form[data-guard]").map(function (form) { return { form: form, saved: values(form) }; });
	function mark() {
		guarded.forEach(function (entry) {
			entry.form.classList.toggle("dirty", values(entry.form) !== entry.saved);
		});
	}
	doc.addEventListener("input", mark);
	doc.addEventListener("change", mark);
	doc.addEventListener("submit", function (event) { if (!event.defaultPrevented && event.target.method !== "dialog") leaving = true; });
	window.addEventListener("beforeunload", function (event) {
		if (!leaving && doc.querySelector("form.dirty")) event.preventDefault();
	});
	window.addEventListener("pageshow", function () { leaving = false; mark(); });

	// Live filtering of the repository table. Rows are looked up each time, because a
	// live update replaces them.
	var filter = doc.querySelector("[data-filter]");
	function applyFilter() {
		if (!filter) return;
		var needle = filter.querySelector("input[type=search]").value.trim().toLowerCase();
		var wanted = filter.querySelector("select").value;
		var shown = 0;
		all("[data-row]").forEach(function (row) {
			var match = (!needle || row.getAttribute("data-search").indexOf(needle) !== -1) &&
				(!wanted || row.getAttribute("data-status") === wanted);
			row.classList.toggle("hidden", !match);
			if (match) shown += 1;
		});
		doc.querySelector("[data-count]").textContent = String(shown);
		doc.querySelector("[data-none]").classList.toggle("hidden", shown !== 0);
	}
	if (filter) {
		filter.addEventListener("input", applyFilter);
		filter.addEventListener("submit", function (event) { event.preventDefault(); applyFilter(); });
	}

	// Event checklists: presets, all / none per group, search, running totals.
	function countChecks() {
		all("[data-total]").forEach(function (out) {
			out.textContent = String(all("input[name=events]:checked").length);
		});
		all("[data-group]").forEach(function (group) {
			group.querySelector("[data-group-count]").textContent = String(all("input[name=events]:checked", group).length);
		});
	}
	function check(boxes, wanted) {
		boxes.forEach(function (box) { box.checked = wanted(box); });
		countChecks();
		mark();
	}
	on("click", "[data-set]", function (button) {
		var every = button.getAttribute("data-set") === "all";
		check(all("input[name=events]", button.closest("[data-group]")), function () { return every; });
	});
	on("click", "[data-events]", function (button, event) {
		event.preventDefault();
		var names = button.getAttribute("data-events").split(",");
		check(all("input[name=events]"), function (box) { return names.indexOf(box.value) !== -1; });
	});
	doc.addEventListener("change", function (event) { if (event.target.name === "events") countChecks(); });
	all("[data-find]").forEach(function (field) {
		field.addEventListener("input", function () {
			var needle = field.value.trim().toLowerCase();
			var found = 0;
			all("[data-group]").forEach(function (group) {
				var here = 0;
				all(".check", group).forEach(function (item) {
					var match = (item.textContent + " " + item.querySelector("input").value).toLowerCase().indexOf(needle) !== -1;
					item.classList.toggle("hidden", !match);
					if (match) here += 1;
				});
				group.classList.toggle("hidden", here === 0);
				found += here;
			});
			doc.querySelector("[data-find-none]").classList.toggle("hidden", found !== 0);
		});
		// Enter would save the whole form.
		field.addEventListener("keydown", function (event) { if (event.key === "Enter") event.preventDefault(); });
	});

	// Appearance forms redraw their sample messages as the selects change.
	all("[data-preview]").forEach(function (form) {
		var latest = 0;
		form.addEventListener("change", function () {
			var params = new URLSearchParams(new FormData(form));
			params.delete("csrf");
			var turn = ++latest;
			load(form.getAttribute("data-preview") + "?" + params.toString(), function (next) {
				var target = doc.getElementById("preview");
				if (turn === latest && target) target.replaceChildren.apply(target, all(".msgs", next));
			}, function () {});
		});
	});

	// Theme: applied at once, and remembered by the server.
	on("submit", "form[data-theme-form]", function (form, event) {
		var button = event.submitter;
		if (!button) return;
		event.preventDefault();
		leaving = false;
		var body = new URLSearchParams(new FormData(form));
		body.set("theme", button.value);
		fetch(form.action, { method: "POST", body: body, credentials: "same-origin", redirect: "manual" })
			.then(function (response) {
				if (response.type !== "opaqueredirect") { location.reload(); return; }
				if (button.value === "system") doc.documentElement.removeAttribute("data-theme");
				else doc.documentElement.setAttribute("data-theme", button.value);
				all("button", form).forEach(function (other) {
					other.setAttribute("aria-pressed", String(other === button));
				});
			})
			.catch(function () {});
	});

	// Charts: point at a day, or step through them with the arrow keys.
	function showDay(plot, day) {
		var tip = plot.querySelector(".tip");
		all(".day.at", plot).forEach(function (other) { other.classList.remove("at"); });
		tip.hidden = !day;
		if (!day) return;
		var native = day.querySelector("title");
		if (native) native.remove();
		day.classList.add("at");
		var name = doc.createElement("b");
		name.textContent = day.getAttribute("data-label");
		tip.replaceChildren(name);
		day.getAttribute("data-values").split("|").forEach(function (value) {
			var line = doc.createElement("div");
			line.textContent = value;
			tip.appendChild(line);
		});
		var box = plot.getBoundingClientRect();
		var bar = day.querySelector(".hit").getBoundingClientRect();
		var left = bar.right - box.left + 6;
		if (left + tip.offsetWidth > box.width) left = bar.left - box.left - tip.offsetWidth - 6;
		tip.style.left = Math.max(0, left) + "px";
	}
	function prepareCharts() {
		all("[data-chart]").forEach(function (plot) {
			plot.tabIndex = 0;
			plot.setAttribute("role", "group");
			plot.setAttribute("aria-label", "Deliveries per day. Use the left and right arrow keys to read each day.");
		});
	}
	prepareCharts();
	on("pointerover", "[data-chart]", function (plot, event) { showDay(plot, event.target.closest(".day")); });
	doc.addEventListener("pointerout", function (event) {
		var plot = event.target.closest && event.target.closest("[data-chart]");
		if (plot && !plot.contains(event.relatedTarget)) showDay(plot, null);
	});
	on("focusout", "[data-chart]", function (plot) { showDay(plot, null); });
	on("keydown", "[data-chart]", function (plot, event) {
		var days = all(".day", plot);
		var at = days.indexOf(plot.querySelector(".day.at"));
		var next = { ArrowLeft: at === -1 ? days.length - 1 : at - 1, ArrowRight: at + 1, Home: 0, End: days.length - 1 }[event.key];
		if (event.key === "Escape") { showDay(plot, null); return; }
		if (next === undefined) return;
		event.preventDefault();
		if (days[next]) showDay(plot, days[next]);
	});

	// Times are UTC in the markup; the tooltip shows the reader's own.
	on("pointerover", "time[datetime]", function (time) {
		time.title = new Date(time.dateTime).toLocaleString();
	});

	// Live updates: fetch this page again and move over the regions marked data-live.
	var regions = all("[data-live]");
	var pill = doc.querySelector(".live");
	var source = doc.body.getAttribute("data-refresh");
	function say(text, good) {
		if (!pill) return;
		pill.hidden = false;
		pill.classList.toggle("on", good);
		pill.lastElementChild.textContent = text;
	}
	function busy(region) {
		return region.contains(doc.activeElement) || region.querySelector(".tip:not([hidden])");
	}
	function refresh() {
		if (doc.hidden) return;
		load(source, function (next, url) {
			if (new URL(url).pathname !== new URL(source, location.href).pathname) {
				clearInterval(timer);
				say("Signed out", false);
				return;
			}
			regions.forEach(function (region) {
				var fresh = next.getElementById(region.id);
				if (!fresh || busy(region)) return;
				var open = all("details[id][open]", region).map(function (details) { return details.id; });
				region.replaceChildren.apply(region, Array.prototype.slice.call(fresh.childNodes));
				open.forEach(function (id) { doc.getElementById(id).open = true; });
			});
			prepareCharts();
			applyFilter();
			say("Live", true);
		}, function (status) { say(status === 0 ? "Offline" : "Not updating", false); });
	}
	var timer = 0;
	if (regions.length > 0 && source) {
		say("Live", true);
		timer = setInterval(refresh, Number(doc.body.getAttribute("data-every")) * 1000);
		doc.addEventListener("visibilitychange", refresh);
	}

	// Menus close on a click elsewhere or on Escape, which also returns the focus.
	doc.addEventListener("click", function (event) {
		all("details.pop[open]").forEach(function (menu) { if (!menu.contains(event.target)) menu.open = false; });
	});
	doc.addEventListener("keydown", function (event) {
		if (event.key !== "Escape") return;
		all("details.pop[open]").forEach(function (menu) { menu.open = false; menu.querySelector("summary").focus(); });
	});

	// On a narrow screen the open tab may be scrolled out of view.
	var tab = doc.querySelector(".tabs a[aria-current]");
	if (tab) tab.parentElement.scrollLeft = tab.offsetLeft - 16;
})();
`;

/** The mark from the sidebar on the accent colour, so the tab is easy to find. */
const ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#5865f2"/><g transform="translate(5 3.5) scale(.92)" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5.5h9a4 4 0 0 1 0 8H9"/><path d="M11.5 11 9 13.5 11.5 16"/><rect x="2.5" y="17" width="19" height="5" rx="1.5"/></g></svg>`;

function fingerprint(content: string): string {
	return createHash("sha256").update(content).digest("hex").slice(0, 12);
}

/** Content-addressed, so a new release can never be served a stale cached asset. */
export const ASSETS = {
	css: {
		path: `/dashboard/assets/app.${fingerprint(STYLESHEET)}.css`,
		type: "text/css; charset=utf-8",
		body: STYLESHEET,
	},
	js: {
		path: `/dashboard/assets/app.${fingerprint(SCRIPT)}.js`,
		type: "text/javascript; charset=utf-8",
		body: SCRIPT,
	},
	icon: {
		path: `/dashboard/assets/icon.${fingerprint(ICON)}.svg`,
		type: "image/svg+xml",
		body: ICON,
	},
} as const;
