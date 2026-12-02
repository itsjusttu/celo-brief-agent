// Styles of the app and checkout, built on the landing page's design system (base.ts). Nothing has
// a fixed text width or height: translated text may be longer (see text.ts).
import { BASE_CSS, CHIP_CSS, ticket } from "./base.js";

/** Square brackets at the four corners of a box (background layers). */
const brackets = (size: string, width: string) =>
  ["0 0", "100% 0", "0 100%", "100% 100%"]
    .flatMap((at) => [`${size} ${width}`, `${width} ${size}`].map((wh) => `linear-gradient(var(--moss) 0 0) ${at}/${wh} no-repeat`))
    .join(",");

export const CSS = `
${BASE_CSS}
:root{
  --hd:64px;
  --pad:max(clamp(20px,3.4vw,56px),env(safe-area-inset-left),env(safe-area-inset-right));
  --tabs:0px; /* height of the bottom tab bar on phones, measured by the app (tabBar in app.ts) */
  --leaf:#BFEFD2; --orange:#F79256; --rust:#8E2C08; --paper:#FAFCF6;
}
body{font-size:16px;line-height:1.45;overflow-wrap:break-word}
/* narrow boxes: a translated word may be longer than the box, so it may break */
.chip .lbl,.kv dt,.figures dt,.needs th,.keys li,.badge,.side a span,.b{overflow-wrap:anywhere}
h1,h2,h3{margin:0;font-weight:700;letter-spacing:-.03em;line-height:1.04;text-wrap:balance;overflow-wrap:break-word}
h1{font-size:clamp(38px,4.2vw,60px);letter-spacing:-.04em;font-variation-settings:"opsz" 96}
h2{font-size:clamp(26px,2.3vw,34px)}
h3{font-size:21px;line-height:1.12;letter-spacing:-.022em}
p{margin:0}
.soft{color:var(--soft);text-wrap:pretty}
.small{font-size:15px}
.mono{font:500 13px/1.45 var(--mono);overflow-wrap:anywhere}
.hidden,[hidden]{display:none!important}
.vh{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.ic{display:block;flex:none;width:20px;height:20px}
.ext{display:inline-flex;align-items:center;gap:4px;min-height:32px;font:500 13px/1.3 var(--mono);text-underline-offset:4px}
.ext .ic{width:15px;height:15px}
a.text{display:inline-flex;align-items:center;justify-self:start;min-height:40px;text-underline-offset:3px}
.adr{overflow-wrap:normal}

/* buttons */
.b{min-height:46px;gap:8px;cursor:pointer}
.b.sm{min-height:44px;padding:7px 13px}
.b.danger{background:transparent;border-color:var(--rust);color:var(--rust)}
.b.danger:hover{background:var(--rust);color:#fff}
.b.wide{width:100%;min-height:54px;font-size:15px}
.b .ic{width:16px;height:16px}
.b:disabled{opacity:.5;cursor:not-allowed}
.b[aria-busy="true"]{cursor:progress;animation:pulse 1.2s ease-in-out infinite}
.icb{display:grid;place-items:center;flex:none;width:44px;height:44px;padding:0;border:1px solid var(--hair);border-radius:7px;background:none;color:var(--moss);cursor:pointer;transition:background-color .2s,color .2s}
.icb:hover{background:var(--moss);color:var(--yellow)}
/* copy buttons hold every state, so a translator has already seen them all */
.copy>span{display:none}
.copy:not([data-state])>.s0,.copy[data-state="ok"]>.s1,.copy[data-state="no"]>.s2{display:inline-flex;align-items:center;gap:8px}
.row{display:flex;flex-wrap:wrap;align-items:center;gap:10px}
.between{justify-content:space-between}

/* header: brand, and the wallet with its balances */
.top{position:sticky;top:0;z-index:20;display:flex;align-items:center;justify-content:space-between;gap:16px;min-height:var(--hd);padding:8px var(--pad);border-bottom:1px solid var(--hair);background:var(--mint)}
.brand{display:flex;align-items:center;gap:10px;flex:none;font-weight:700;font-size:20px;letter-spacing:-.03em;text-decoration:none}
.brand img{display:block;width:32px;height:32px;border-radius:8px}
.me{display:flex;align-items:center;gap:14px;min-width:0}
.me .who{display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:2px 22px;min-width:0}
.me .who a{text-decoration:none;font-size:14px}
.me .who a:hover{text-decoration:underline;text-underline-offset:4px}
.me .bal{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:0 18px;color:var(--soft);font-size:13px;overflow-wrap:normal}
.me .bal b{color:var(--ink);font-weight:500}
.me>.lbl{color:var(--soft)}

/* shell: sidebar and page */
.shell{display:grid;grid-template-columns:248px minmax(0,1fr)}
.side{position:sticky;top:calc(var(--hd) + 1px);align-self:start;display:grid;grid-template-columns:minmax(0,1fr);align-content:start;gap:4px;height:calc(100vh - var(--hd) - 1px);height:calc(100svh - var(--hd) - 1px);padding:32px 20px 24px var(--pad);border-right:1px solid var(--hair);overflow-y:auto}
.side a{display:flex;align-items:center;gap:12px;min-height:46px;padding:8px 14px;border-radius:7px;font:500 13px/1.25 var(--mono);text-decoration:none;transition:background-color .2s}
.side a:hover{background:rgba(22,38,15,.07)}
.side a.on{background:var(--moss);color:var(--yellow)}
.side a span{min-width:0}
.page{display:grid;align-content:start;gap:clamp(28px,3vw,44px);max-width:1180px;min-height:calc(100svh - var(--hd));padding:clamp(28px,3.4vw,52px) var(--pad) 96px clamp(24px,3.4vw,56px)}
.page>*{min-width:0}
.stack{display:grid;gap:clamp(18px,1.8vw,26px)}
.stack>*,.two>*,.flow>*{min-width:0}
.two{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:clamp(18px,2.6vw,40px);align-items:start}
.sect{display:grid;gap:clamp(16px,1.6vw,24px)}

/* boxes and tickets */
.box{position:relative;display:grid;align-content:start;gap:16px;padding:clamp(18px,2vw,28px);background:${brackets("14px", "1.5px")};box-shadow:inset 0 0 0 1px var(--hair)}
.box>*{min-width:0}
.ticket{--k:28px;position:relative;display:grid;align-content:start;gap:16px;padding:clamp(22px,2.4vw,34px);clip-path:${ticket("var(--k)")}}
.ticket>*{min-width:0}
.ticket.gold{background:var(--yellow)}
.ticket.leafy{background:var(--leaf)}
.ticket.alert{background:var(--orange)}
.ticket.mossy{background:var(--moss);color:var(--mint)}
.mossy .soft,.mossy .lbl{color:#C4D3B8}
.mossy :focus-visible{outline-color:var(--yellow)}
.ticket.note{--k:16px;gap:8px;padding:16px 24px}

/* chips */
${CHIP_CSS}
.chip{animation:none;min-height:66px;align-content:start;padding:11px 13px}
.chip .lbl{font-size:10.5px;letter-spacing:.07em}
.chip>b{overflow-wrap:anywhere}
.chip .ext{min-height:24px;overflow-wrap:anywhere}
.chips{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,190px),1fr));gap:12px}
.chips.six{grid-template-columns:repeat(3,minmax(0,1fr))}
.mossy .chip{--mint:transparent;--moss:#9FB48F;--hair:rgba(241,246,236,.22);color:#F1F6EC}

/* status badge: a mark as well as a colour */
.badge{display:inline-flex;align-items:center;gap:7px;padding:5px 10px 5px 8px;border:1px solid var(--moss);font:500 11px/1.3 var(--mono);letter-spacing:.06em;text-transform:uppercase}
.badge .ic{width:13px;height:13px}
.badge i{flex:none;width:9px;height:9px;border:1px solid currentColor}
.badge.ok{background:var(--leaf)}.badge.ok i{background:currentColor}
.badge.warn{background:var(--orange)}.badge.warn i{background:linear-gradient(90deg,currentColor 50%,transparent 0)}
.badge.off{border-color:var(--rule);color:var(--soft)}
.badge.stop{background:var(--moss);border-color:var(--moss);color:var(--yellow)}

/* label and value rows */
.kv{display:grid;margin:0;border-top:1px solid var(--moss)}
.kv>div{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.25fr);gap:4px 18px;align-items:baseline;padding:11px 0;border-bottom:1px solid var(--hair)}
.kv dt{color:var(--soft)}
.kv dd{margin:0;font-weight:600;overflow-wrap:anywhere}
.mossy .kv{border-color:rgba(241,246,236,.5)}
.mossy .kv>div{border-color:rgba(241,246,236,.2)}
.mossy .kv dt{color:#C4D3B8}

/* payment lists */
.list{display:grid;margin:0;padding:0;border-top:1px solid var(--moss);list-style:none}
.list li{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:2px 18px;align-items:center;min-height:66px;padding:10px 0;border-bottom:1px solid var(--hair)}
.list li>*{min-width:0}
.list .l2{color:var(--soft);font-size:14px}
.list b{font-weight:600;overflow-wrap:break-word}
.list .amt{display:grid;justify-items:end;gap:0;text-align:right}
.list .amt b{font-variant-numeric:tabular-nums}
.list+details,.sect>details.more{margin-top:-4px}
.more>summary{display:inline-flex;align-items:center;min-height:44px;font:500 13px/1.3 var(--mono);text-decoration:underline;text-underline-offset:4px;cursor:pointer;list-style:none}
.more>summary::-webkit-details-marker{display:none}
.more .list{border-top:0}
.none{padding:18px 0;border-top:1px solid var(--moss);border-bottom:1px solid var(--hair);color:var(--soft)}

/* merchant totals and the payments chart */
.sales{display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,1fr);gap:clamp(16px,1.8vw,24px)}
.sales .ticket{align-content:stretch}
.figures{container-type:inline-size;display:grid;grid-template-columns:minmax(0,1.5fr) minmax(0,1fr);align-content:end;gap:18px;margin:0;height:100%}
.figures div{display:flex;flex-direction:column-reverse;justify-content:flex-end;align-self:end;gap:10px;padding-left:14px;border-left:1px solid var(--ink)}
.figures dd{margin:0;font-weight:700;font-size:min(88px,(56cqw - 34px)/(var(--n,4)*.6));line-height:.85;letter-spacing:-.05em;font-variant-numeric:tabular-nums}
.figures div{min-width:0}
.figures dt{line-height:1.25}
.chart{display:grid;gap:10px;margin:0}
.chart figcaption{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:4px 16px}
.plot{position:relative;display:flex;align-items:flex-end;height:132px;border-top:1px solid var(--hair);border-bottom:1px solid var(--rule)}
.plot a{position:relative;display:flex;flex:1 1 0;align-items:flex-end;justify-content:center;max-width:44px;height:100%;padding:0 1px;text-decoration:none}
.plot a>i{display:block;width:100%;max-width:24px;min-height:3px;border-radius:4px 4px 0 0;background:var(--moss);transition:background-color .2s}
.plot a:hover>i,.plot a:focus-visible>i{background:#4F7A38}
.tip{position:absolute;z-index:3;bottom:calc(100% - 26px);left:0;display:none;gap:2px;padding:9px 12px;border-radius:7px;background:var(--ink);color:#fff;white-space:nowrap;pointer-events:none}
.plot a:nth-child(n+6) .tip{left:auto;right:0}
.tip b{font-weight:600}
.tip small{font:500 11px/1.3 var(--mono);color:#C4D3B8}
.plot a:hover .tip,.plot a:focus-visible .tip{display:grid}
.axis{display:flex;justify-content:space-between;gap:16px;color:var(--soft)}

/* billing periods, like the calendar strip on the landing page */
.rail{display:grid;gap:10px}
.rail ol{display:grid;grid-template-columns:repeat(var(--n),minmax(0,1fr));margin:0;padding:0;border-top:1px solid var(--moss);list-style:none}
.rail ol li{display:grid;grid-template-columns:minmax(0,1fr);align-content:space-between;gap:8px;min-height:62px;padding:9px 4px 9px 9px;border-left:1px solid var(--moss);color:var(--soft);font:500 11px/1.25 var(--mono);letter-spacing:.03em;text-transform:uppercase}
.rail ol li:last-child{border-right:1px solid var(--moss)}
.rail ol .ic,.keys .ic{width:14px;height:14px}
.rail ol .paid{background:var(--moss);color:var(--mint)}
.rail ol .next{background:var(--yellow);color:var(--ink)}
.rail ol .missed{background:var(--orange);color:var(--ink)}
.keys{display:flex;flex-wrap:wrap;gap:6px 20px;margin:0;padding:0;color:var(--soft);font-size:14px;list-style:none}
.keys li{display:flex;align-items:center;gap:8px}
.keys i{display:grid;place-items:center;flex:none;width:18px;height:18px;border:1px solid var(--moss)}
.keys .paid{background:var(--moss);color:var(--mint)}.keys .next{background:var(--yellow)}.keys .missed{background:var(--orange);color:var(--ink)}

/* forms */
.field{display:grid;gap:7px}
.field>label:not(.choice),.field>.cap{font-weight:600;font-size:15px}
input,select,textarea{width:100%;min-height:50px;padding:11px 13px;border:1px solid var(--rule);border-radius:7px;background:var(--paper);color:var(--ink);font:inherit;font-size:16px}
input.mono{font:500 14px/1.4 var(--mono)}
textarea{min-height:92px;resize:vertical}
input:focus,select:focus,textarea:focus{outline:2px solid var(--moss);outline-offset:1px}
::placeholder{color:#6B7A62;opacity:1}
.duo{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:14px}
.grow{flex:1 1 220px;min-width:0}
.addr{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:12px;align-items:center}
.status{color:var(--soft);white-space:pre-line;overflow-wrap:anywhere;scroll-margin-block:96px calc(var(--tabs) + 24px)}
.status.ok{color:#0F5E33}.status.err{color:var(--rust);font-weight:600}
.status.ok,.status.err,.status.info{padding:2px 0 2px 12px;border-left:3px solid currentColor}
.fold{border-top:1px solid var(--moss)}
.fold>summary{display:flex;align-items:center;justify-content:space-between;gap:16px;min-height:52px;padding:10px 0;font-weight:600;cursor:pointer;list-style:none}
.fold>summary::-webkit-details-marker{display:none}
.fold>summary::after{content:"";flex:none;width:13px;height:13px;margin-right:3px;background:linear-gradient(currentColor 0 0) center/100% 1.5px no-repeat,linear-gradient(currentColor 0 0) center/1.5px 100% no-repeat;transition:transform .35s var(--out)}
.fold[open]>summary::after{transform:rotate(45deg)}
.fold>.in{display:grid;gap:16px;padding:6px 0 18px}
.fold:last-child:not([open]){margin-bottom:-12px}
.qa{display:grid}
.qa .fold>summary{min-height:66px;font-size:19px;line-height:1.25;letter-spacing:-.015em}
.qa .fold:last-of-type{margin:0;border-bottom:1px solid var(--moss)}
.qa .in{max-width:40em;padding-right:36px;color:var(--soft)}

/* plan and subscription cards */
.price{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 10px;font-weight:600}
.price>span:first-child{font-size:38px;line-height:1;letter-spacing:-.04em;font-weight:700}
.head{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:start;gap:10px 18px}
.head .badge{max-width:16em}
.head>div{display:grid;gap:6px;min-width:0}
.ask{display:grid;gap:14px}
.ask .b.danger{background:var(--ink);border-color:var(--ink);color:#fff}

/* no wallet yet, empty pages, errors */
.connect{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,300px);align-items:center;gap:clamp(24px,4vw,64px);padding:clamp(22px,3.4vw,48px);background:${brackets("18px", "2px")},linear-gradient(rgba(22,38,15,.07) 1px,transparent 1px) 0 0/100% 40px,linear-gradient(90deg,rgba(22,38,15,.07) 1px,transparent 1px) 0 0/40px 100%}
.connect .say{display:grid;justify-items:start;gap:16px}
.connect .soft{max-width:30em}
.wire{display:block;width:100%;max-height:320px;overflow:visible}
.wire path{stroke:var(--moss);stroke-width:1.1px;stroke-linejoin:round;vector-effect:non-scaling-stroke}
.wire .s{fill:var(--mint);fill-rule:evenodd}
.wire .m{fill:var(--yellow)}
.empty{display:grid;justify-items:start;gap:14px}
.bone{display:block;max-width:100%;border-radius:4px;background:rgba(22,38,15,.12);animation:pulse 1.4s ease-in-out infinite}
.mossy .bone{background:rgba(241,246,236,.2)}

/* checkout */
.co{max-width:1240px;margin:0 auto;padding:clamp(20px,3vw,48px) var(--pad) max(72px,env(safe-area-inset-bottom))}
.co-grid{display:grid;grid-template-columns:minmax(0,5fr) minmax(0,7fr);align-items:start;gap:clamp(18px,3vw,48px)}
@media(min-height:860px){.co-grid>.mossy{position:sticky;top:calc(var(--hd) + clamp(20px,3vw,48px))}} /* only when all of it fits */
.co-grid h1{font-size:clamp(34px,3.6vw,52px)}
.co .price>span:first-child{color:var(--yellow);font-size:clamp(56px,6vw,84px);line-height:.9}
.flow{display:grid;gap:clamp(18px,1.8vw,26px);margin:0;padding:0;list-style:none}
.step{display:grid;grid-template-columns:40px minmax(0,1fr);gap:0 18px}
.step>.n{display:grid;place-items:center;width:40px;height:40px;border:1px solid var(--moss);font:500 15px/1 var(--mono)}
.step.now>.n{background:var(--moss);color:var(--yellow)}
.step.done>.n{background:var(--green)}
.step>.n .ic{display:none}
.step.done>.n .ic{display:block}.step.done>.n span{display:none}
.step>.in{display:grid;gap:16px;min-width:0;padding-bottom:clamp(18px,1.8vw,26px);border-bottom:1px solid var(--hair)}
.step:last-child>.in{border:0;padding-bottom:0}
.step h2{display:flex;align-items:center;min-height:40px;font-size:25px}
.choice{display:flex;gap:13px;align-items:flex-start;padding:14px;border:1px solid var(--rule);border-radius:7px;cursor:pointer}
.choice input{flex:none;width:20px;height:20px;min-height:0;margin:1px 0 0;accent-color:var(--moss)}
/* blocks, so a translator doesn't run the title and its description together */
.choice b,.choice .soft{display:block}
.choice b{font-weight:600}
.choice:has(input:checked){border-color:var(--moss);background:var(--yellow);box-shadow:inset 0 0 0 1px var(--moss)}
.choice:has(input:checked) .soft{color:var(--ink)}
.choice:focus-within{outline:2px solid var(--moss);outline-offset:2px}
.choice input:focus{outline:0}
.needs{width:100%;border-collapse:collapse;border-top:1px solid var(--moss)}
.needs th,.needs td{padding:11px 10px 11px 0;border-bottom:1px solid var(--hair);text-align:left;vertical-align:top;font-weight:400;overflow-wrap:break-word}
.needs th:last-child,.needs td:last-child{padding-right:0}
.needs thead th{color:var(--soft)}
.needs td{font-weight:600;font-variant-numeric:tabular-nums}
.needs small{display:block;font-size:14px;font-weight:400;color:var(--soft)}

@keyframes pulse{50%{opacity:.45}}

@media(max-width:1180px){.sales{grid-template-columns:minmax(0,1fr)}}
@media(max-width:1000px){.two{grid-template-columns:minmax(0,1fr)}}
/* Phones and tablets: the sidebar becomes a tab bar at the bottom. It is opaque, and the page ends
   above it (--tabs is its measured height), so it never ends up over the last button. */
@media(max-width:860px){
  html{scroll-padding-bottom:calc(var(--tabs) + 16px)}
  .shell{grid-template-columns:minmax(0,1fr);padding-bottom:var(--tabs)}
  .side{position:fixed;z-index:30;inset:auto 0 0;top:auto;grid-template-columns:repeat(5,minmax(0,1fr));gap:2px;height:auto;padding:6px max(6px,env(safe-area-inset-right)) calc(6px + env(safe-area-inset-bottom)) max(6px,env(safe-area-inset-left));border:0;border-top:1px solid var(--moss);background:var(--mint);overflow:visible}
  .side a{flex-direction:column;justify-content:center;gap:4px;min-height:52px;padding:6px 1px;font:600 10.5px/1.15 var(--sans);text-align:center}
  .side a span{max-width:100%}
  .page{padding:26px var(--pad) 40px}
}
@media(max-width:820px){
  .co-grid{grid-template-columns:minmax(0,1fr)}
  .co-grid>.mossy{position:static}
  .connect{grid-template-columns:minmax(0,1fr)}
  .connect .art{order:-1;width:min(46vw,170px)}
}
@media(max-width:560px){
  :root{--hd:60px}
  .b{font-size:13px}
  .me{gap:10px}
  .me .who{flex-direction:column;align-items:flex-end;flex-wrap:nowrap;gap:0}
  .me .who a{font-size:13px;line-height:1.3}
  .me .bal{gap:0 10px;font-size:11px;line-height:1.35}
  .brand{font-size:17px;gap:8px}
  .rail ol li{min-height:58px;padding:7px 2px 7px 5px;font-size:10px;letter-spacing:0}
  .rail ol li>span:first-child{width:min-content;max-width:100%}
  .chips{grid-template-columns:repeat(auto-fit,minmax(min(100%,138px),1fr))}
  .chips.six{grid-template-columns:repeat(2,minmax(0,1fr))}
  .step{position:relative;display:block}
  .step>.n{position:absolute;top:0;left:0;width:36px;height:36px}
  .step h2{min-height:36px;padding-left:50px}
  .kv>div{gap:4px 12px}
  .ticket{--k:22px}
}
/* Checkout: the plan card's details fold on phones; the summary line is only needed there. */
.co-more>summary{display:flex;align-items:center;min-height:44px;padding:4px 0;border-bottom:1px solid rgba(241,246,236,.2);color:#C4D3B8;font:500 13px/1.3 var(--mono);cursor:pointer;list-style:none}
.co-more>summary::-webkit-details-marker{display:none}
.co-more>summary::after{content:"+";margin-left:auto;padding-left:12px;font-size:18px}
.co-more[open]>summary::after{content:"−"}
.co-more>.kv{border-top:0}
@media(min-width:821px){.co-more>summary{display:none}}
.adr.two .short{display:none}
.mossy .icb{color:#F1F6EC;border-color:rgba(241,246,236,.35)}
.mossy .icb:hover{background:rgba(241,246,236,.12)}
/* Touch screens: every link and control outside running text is at least 44px tall. */
@media(max-width:720px),(pointer:coarse){
  .ext,.chip .ext,a.text{min-height:44px}
  .addr>.adr{display:inline-flex;align-items:center;min-height:44px}
}
@media(max-width:560px){
  .adr.two .long{display:none}
  .adr.two .short{display:inline}
  .chips.trio{grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
  .chips.trio .chip{min-height:0;padding:8px 9px;gap:3px}
  .chips.trio .chip b{font-size:12px;line-height:1.3}
  .chips.trio .chip .lbl{font-size:9.5px}
}
@media(max-width:385px){.brand span{display:none}}
@media(prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}}
`;
