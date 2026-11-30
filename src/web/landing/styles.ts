// Landing page styles: header and hero (recurra.pro only; the app and checkout keep ../theme.ts).
// The other sections are in styles-sections.ts.
// Hero: the words on the left, centred on the coin; beside the coin its two limits (cap, allowlist),
// below it the charge. A calendar strip closes the screen: one turn of the coin moves the highlight
// one week, one charge. The Vietnamese font files serve pages translated by the browser.

const VIETNAMESE =
  "U+0102-0103,U+0110-0111,U+0128-0129,U+0168-0169,U+01A0-01A1,U+01AF-01B0,U+0300-0301,U+0303-0304,U+0308-0309,U+0323,U+0329,U+1EA0-1EF9,U+20AB";
const LATIN =
  "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD";
const face = (family: string, file: string, weight: string, range: string) =>
  `@font-face{font-family:"${family}";src:url("/fonts/${file}.woff2") format("woff2");font-weight:${weight};font-display:swap;unicode-range:${range}}`;

export const LANDING_CSS = `
${face("Bricolage", "bricolage-vietnamese", "200 800", VIETNAMESE)}
${face("Bricolage", "bricolage-latin", "200 800", LATIN)}
${face("JB Mono", "jetbrains-mono-vietnamese", "500", VIETNAMESE)}
${face("JB Mono", "jetbrains-mono-latin", "500", LATIN)}
/* System fonts scaled to Bricolage's width, so lines break the same before it has loaded. */
@font-face{font-family:"Bricolage Fallback";src:local("Arial"),local("ArialMT"),local("Roboto");font-weight:400;size-adjust:93%}
@font-face{font-family:"Bricolage Fallback";src:local("Arial Bold"),local("Arial-BoldMT"),local("Roboto Bold"),local("Roboto-Bold");font-weight:700;size-adjust:91%}

:root{
  --mint:#F1F6EC; --moss:#16260F; --ink:#0B0B0B; --yellow:#FCFF52; --green:#35D07F;
  --soft:#4A5A42; --hair:rgba(22,38,15,.2); --rule:rgba(22,38,15,.5);
  --sans:"Bricolage","Bricolage Fallback",system-ui,-apple-system,"Segoe UI",sans-serif;
  --mono:"JB Mono",ui-monospace,SFMono-Regular,Menlo,monospace;
  --gutter:max(clamp(20px,3.35vw,64px),calc(50vw - 720px));
  --out:cubic-bezier(.2,.8,.2,1);
  --hd:72px;
  color-scheme:light;
}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--mint);color:var(--ink);font:400 17px/1.45 var(--sans);-webkit-font-smoothing:antialiased}
a{color:inherit}
:focus-visible{outline:2px solid var(--moss);outline-offset:3px}
.lbl{font:500 11px/1.3 var(--mono);letter-spacing:.09em;text-transform:uppercase}

/* buttons: they grow, and wrap onto two lines, with the text they hold */
.b{display:inline-flex;align-items:center;justify-content:center;min-height:42px;padding:8px 16px;border-radius:7px;border:1px solid var(--moss);font:500 13px/1.25 var(--mono);text-align:center;text-decoration:none;text-wrap:balance;transition:background-color .2s,color .2s}
.b.solid{background:var(--moss);color:var(--yellow)}
.b.solid:hover{background:var(--ink)}
.b.line{background:transparent;color:var(--moss)}
.b.line:hover{background:var(--moss);color:var(--mint)}

/* header: brand left, menu in the middle of the page, buttons right */
.hd{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:20px;min-height:var(--hd);padding:10px var(--gutter)}
.brand{justify-self:start;display:flex;align-items:center;gap:10px;font-weight:700;font-size:20px;letter-spacing:-.03em;text-decoration:none}
.brand img{display:block;width:32px;height:32px;border-radius:8px}
.hd nav{display:flex;flex-wrap:wrap;justify-content:center;column-gap:28px}
.hd nav a{font:500 13px/1.2 var(--mono);text-decoration:none;padding:13px 0}
.hd nav a:hover{text-decoration:underline;text-underline-offset:5px}
.hd .act{justify-self:end;display:flex;gap:8px}

/* page-edge rulers */
.edge{position:absolute;top:0;bottom:0;width:10px;background:repeating-linear-gradient(to bottom,var(--hair) 0 1px,transparent 1px 14px);pointer-events:none}
.edge.l{left:0}.edge.r{right:0}
.hero .edge{top:calc(-1*var(--hd))}

/* hero */
.hero{position:relative;container-type:inline-size;min-height:calc(min(100svh,980px) - var(--hd));display:flex;flex-direction:column}
/* Two columns: the words, and the rig (limits, coin, charge). The words are centred on the coin,
   not on the whole rig. No text has a fixed width: translations may be longer, and wrap inside
   their own column. */
.split{
  --h1:min(96px,8cqw - 27px);
  --arm:16px; /* how far the connector rises above the coin */
  --drop:28px; /* from the coin down to the charge */
  --near:6px; /* from the limits to the coin's box; the round coin leaves more than this */
  /* The coin takes the height the rest of the first screen leaves, or the width beside the
     headline's second line (8.7em) and the limits: whichever is less. Its box is 204 x 202. */
  --coin:clamp(240px,min((100svh - 328px)*1.01,100cqw - 2*var(--gutter) - 8.7*var(--h1) - 194px),420px);
  flex:1;display:grid;grid-template-columns:minmax(0,1fr) auto;align-content:center;align-items:center;padding:40px var(--gutter)
}
.copy{display:grid;gap:clamp(18px,3.2svh,28px);padding-bottom:calc(var(--drop) + 50px)} /* the charge's share of the rig */
h1{margin:0;max-width:9.2em;font-weight:700;font-size:var(--h1);line-height:1;letter-spacing:-.04em;text-wrap:balance;overflow-wrap:break-word;font-variation-settings:"opsz" 96;animation:rise .9s var(--out) backwards}
.copy p{margin:0;max-width:20em;font-size:clamp(17px,1.5cqw,22px);line-height:1.35;letter-spacing:-.01em;color:var(--soft);animation:fade .6s .35s backwards}

/* the rig: limits beside the coin, the charge below it */
.rig{display:grid;grid-template-columns:min-content auto}
.limits{position:relative;display:flex;flex-direction:column;justify-content:space-between;gap:14px;margin-right:var(--near);padding:calc(var(--coin)*.19) 0}
.stage{position:relative;width:var(--coin)}
.coin{position:relative;z-index:1;display:block;width:100%;aspect-ratio:204/202;overflow:visible}
/* One pen for everything: the sheets, the marks, and the lines across the marks. */
.coin path,.coin circle{stroke:var(--moss);stroke-width:1.1px;stroke-linejoin:round;vector-effect:non-scaling-stroke}
.coin .s{fill:var(--mint)}
.coin .m{fill:var(--yellow)}
.coin .fold{fill:#D3D62B}
.coin .h,.coin .rim{fill:none}
.coin .h{stroke-opacity:.6}
/* Only while .intro is set: later the faces swap places in the SVG, which would replay this. */
.intro .s{animation:fade .3s linear both;animation-delay:calc(.15s + var(--i)*17ms)}
.intro .face{animation:fade .45s 1.05s both}

/* Connectors only ever touch the coin's poles. The poles lie on the axis it turns about, so they
   stay put; each line runs in behind the coin, so no gap can open as it turns. From the top pole
   one line goes over to the limits and down through both, behind their boxes. */
.stage::before,.stage::after,.limits::before,.limits::after{content:"";position:absolute;animation:fade .5s 1.3s both}
.stage::before{left:calc(50% - 2px);top:calc(0px - var(--arm) - 2px);width:5px;height:calc(var(--arm) + 30px);background:linear-gradient(var(--moss) 0 0) top/5px 5px no-repeat,linear-gradient(var(--rule) 0 0) center/1px 100% no-repeat}
.stage::after{left:50%;bottom:calc(0px - var(--drop));width:1px;height:calc(var(--drop) + 28px);background:var(--rule)}
.limits::before{left:50%;right:calc(0px - var(--near) - var(--coin)/2);top:calc(0px - var(--arm));height:1px;background:var(--rule)}
.limits::after{left:50%;top:calc(0px - var(--arm));bottom:25%;width:1px;background:var(--rule)}

/* data chips: hairline box with square brackets at the corners */
.chip{--k:9px;position:relative;z-index:1;display:grid;align-content:center;gap:5px;min-height:62px;padding:9px 12px;border:1px solid var(--hair);background:
  linear-gradient(var(--moss) 0 0) 0 0/var(--k) 1.5px,linear-gradient(var(--moss) 0 0) 0 0/1.5px var(--k),
  linear-gradient(var(--moss) 0 0) 100% 0/var(--k) 1.5px,linear-gradient(var(--moss) 0 0) 100% 0/1.5px var(--k),
  linear-gradient(var(--moss) 0 0) 0 100%/var(--k) 1.5px,linear-gradient(var(--moss) 0 0) 0 100%/1.5px var(--k),
  linear-gradient(var(--moss) 0 0) 100% 100%/var(--k) 1.5px,linear-gradient(var(--moss) 0 0) 100% 100%/1.5px var(--k) var(--mint);
  background-repeat:no-repeat;background-origin:border-box;animation:slide .8s 1.1s var(--out) both}
.chip .lbl{display:flex;align-items:baseline;gap:7px;color:var(--soft)}
.chip .lbl::before{content:"";flex:none;border:solid transparent;border-width:3.5px 0 3.5px 6px;border-left-color:var(--green)}
.chip b{font:500 13px/1.3 var(--mono)}
.pill{grid-area:2/2;justify-self:center;display:flex;align-items:center;gap:12px;min-height:50px;margin:var(--drop) -40px 0;padding:9px 16px 9px 9px;border-radius:9px;background:var(--moss);color:#fff;font-size:15px;font-weight:600;line-height:1.2;letter-spacing:-.01em;animation:lift .8s 1.35s var(--out) both}
.pill i{display:grid;place-items:center;flex:none;width:32px;height:32px;border-radius:6px;background:var(--yellow)}
.pill svg{display:block;width:18px;height:18px}
.pill b{margin-left:18px;color:var(--yellow);font-variant-numeric:tabular-nums}
.pill.hit{animation:hit .7s var(--out)}

/* calendar strip: eight weeks, one charge each; short ticks are days */
.rail{position:relative;margin:0 var(--gutter);border-top:1px solid var(--moss)}
.now{position:absolute;top:0;left:0;width:12.5%;height:100%;background:var(--yellow);transform:translateX(calc(var(--at,0)*100%));transition:transform .9s var(--out)}
.ticks{position:absolute;top:0;left:0;width:100%;height:7px;overflow:visible}
.ticks path{stroke:var(--rule);stroke-width:1;vector-effect:non-scaling-stroke;shape-rendering:crispEdges}
.weeks{position:relative;display:grid;grid-template-columns:repeat(8,minmax(0,1fr));margin:0;padding:0;list-style:none}
.weeks li{min-height:46px;padding:19px 2px 8px 10px;border-left:1px solid var(--moss);color:var(--soft);overflow-wrap:break-word}
.weeks li:last-child{border-right:1px solid var(--moss)}
.weeks li.on{color:var(--ink)}
.foot{display:flex;flex-wrap:wrap;align-items:center;column-gap:14px;min-height:52px;padding:0 var(--gutter);color:var(--soft)}
.foot .count{margin-left:auto;color:var(--ink)}
.foot button{min-height:44px;padding:0;border:0;background:none;color:inherit;cursor:pointer}
.foot button:hover{color:var(--ink)}
.foot button[hidden]{display:none}

@keyframes rise{from{opacity:0;transform:translateY(.35em)}}
@keyframes fade{from{opacity:0}}
@keyframes slide{from{opacity:0;transform:translateX(-16px)}}
@keyframes lift{from{opacity:0;transform:translateY(20px)}}
@keyframes hit{40%{transform:translateY(6px)}}

/* Tablets: the rig moves under the words, with the coin in the middle of the page. */
@media(max-width:960px){
  .split{
    --h1:min(10cqw,72px);
    --coin:clamp(160px,min((100svh - 566px)*1.01,100cqw - 2*var(--gutter) - 356px),400px);
    grid-template-columns:minmax(0,1fr);align-content:space-evenly;row-gap:24px;padding-top:16px
  }
  .copy{gap:16px;padding:0}
  .rig{grid-template-columns:1fr auto 1fr;padding-top:var(--arm)}
  .limits{justify-self:end;width:min-content}
}
@media(max-width:820px){
  .hd{grid-template-columns:auto 1fr;gap:12px}
  .hd nav{display:none}
  .edge{width:6px}
}
/* Phones: no room beside the coin, so the limits sit above it. */
@media(max-width:720px){
  :root{--hd:60px}
  .hd .act{gap:6px}
  .b{min-height:40px;padding:7px 10px;font-size:11px}
  .brand{gap:8px;font-size:17px}
  .split{--drop:24px;--coin:clamp(160px,min((100svh - 496px)*1.01,74cqw),400px);padding-bottom:26px}
  .copy{gap:14px}
  .rig{grid-template-columns:minmax(0,1fr);justify-items:center;padding:0}
  .limits{justify-self:stretch;width:auto;flex-direction:row;gap:24px;margin:0 0 10px;padding:0}
  .pill{grid-area:auto}
  .stage::before{display:none}
  .limits::before{left:20%;right:20%;top:50%}
  .limits::after{left:calc(50% - 2px);top:calc(50% - 2px);bottom:-38px;width:5px;background:linear-gradient(var(--moss) 0 0) top/5px 5px no-repeat,linear-gradient(var(--rule) 0 0) center/1px 100% no-repeat}
  .chip{--k:7px;min-height:50px;padding:7px 11px;gap:2px}
  .chip b{font-size:12px}
  .chip .lbl{font-size:10px}
  .pill{min-height:42px;margin-inline:0;padding:7px 13px 7px 7px;gap:9px;font-size:14px}
  .pill i{width:28px;height:28px}.pill svg{width:16px;height:16px}
  .pill b{margin-left:8px}
  /* day over month: the label wraps at its space */
  .weeks li{min-height:50px;padding:13px 0 8px 5px;font-size:10px;letter-spacing:.02em}
  .weeks li span{display:block;width:min-content;max-width:100%}
  .foot{min-height:46px;column-gap:10px}
  .foot,.foot button{font-size:10px;letter-spacing:.05em}
}
@media(max-width:385px){.brand span{display:none}}
@media(prefers-reduced-motion:reduce){
  *,*::before,*::after{animation:none!important;transition:none!important}
}
`;
