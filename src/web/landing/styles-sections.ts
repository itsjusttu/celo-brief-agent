// Styles for everything below the hero (markup: sections.ts, motion: scroll.ts).
//
// The base rules show every section finished, in normal flow. Rules under `.motion` (set on <html>
// before first paint, unless the visitor prefers reduced motion) pin sections and hide what
// scroll.ts brings in. It drives them with custom properties, whose defaults are the finished state.
//   --p  how far a sentence has filled in     --i  how far a dark panel has opened (1 = full width)
// Nothing has a fixed text width or height: translations may be longer.

/** Recurra's panel shape: a rectangle with two opposite corners cut off, like a ticket. */
const ticket = (k: string) => `polygon(0 0,calc(100% - ${k}) 0,100% ${k},100% 100%,${k} 100%,0 calc(100% - ${k}))`;

export const SECTIONS_CSS = `
:root{--bar:calc(var(--hdh,var(--hd)) - 16px)} /* the compact header */
html{scroll-padding-top:var(--bar)}
html.motion{scroll-behavior:smooth}

/* header: stays at the top; once the page scrolls its bar gets 16px lower (by moving, not by
   resizing, so the page below never shifts), and it follows the colour of what is under it */
.hd{position:sticky;top:0;z-index:20;color:var(--ink);pointer-events:none;transition:color .4s}
.hd>*{pointer-events:auto;transition:transform .4s var(--out)}
.hd::before{content:"";position:absolute;z-index:-1;inset:0;border-bottom:1px solid var(--hair);background:var(--mint);opacity:0;transition:opacity .3s,transform .4s var(--out),background-color .4s,border-color .4s}
.hd.mini::before{opacity:1;transform:translateY(-16px)}
.hd.mini>*{transform:translateY(-8px)}
.hd .b{transition:background-color .4s,color .4s,border-color .4s}
.hd.dark{color:var(--mint)}
.hd.dark::before{background:var(--moss);border-color:rgba(241,246,236,.18)}
.hd.dark .solid,.end .solid{background:var(--yellow);border-color:var(--yellow);color:var(--moss)}
.hd.dark .line,.end .line{border-color:rgba(241,246,236,.5);color:var(--mint)}
.hd.dark .solid:hover,.end .solid:hover{background:#fff;border-color:#fff}
.hd.dark .line:hover,.end .line:hover{background:var(--mint);border-color:var(--mint);color:var(--moss)}
.hd.dark :focus-visible,.night :focus-visible,.end :focus-visible{outline-color:var(--yellow)}

/* shared */
.sec{--above:clamp(96px,12vw,176px);padding:var(--above) var(--gutter) 0;scroll-margin-top:calc(56px - var(--above))}
h2,h3{margin:0;font-weight:700;letter-spacing:-.035em;line-height:1;text-wrap:balance;overflow-wrap:break-word}
h2{font-size:clamp(40px,5.6vw,84px)}
h3{font-size:clamp(24px,2.1vw,32px);line-height:1.08;letter-spacing:-.025em}
.lead{max-width:34em;margin:clamp(18px,2vw,28px) 0 0;font-size:clamp(17px,1.45vw,21px);line-height:1.4;color:var(--soft);text-wrap:pretty}
.mono{font:500 14px/1.4 var(--mono);overflow-wrap:anywhere}
.say{margin:0;font-weight:700;font-size:clamp(36px,min(5.4vw,10svh),84px);line-height:1.03;letter-spacing:-.037em;text-wrap:balance;overflow-wrap:break-word}
.wire{display:block;width:100%;overflow:visible}
.wire path{stroke:var(--moss);stroke-width:1.1px;stroke-linejoin:round;vector-effect:non-scaling-stroke}
.wire .s{fill:var(--mint);fill-rule:evenodd}
.wire .m{fill:var(--yellow)}
.pin{position:relative}
.fit{position:relative;padding:calc(var(--hdh,var(--hd)) + 24px) var(--gutter) 32px}
.motion .pin{position:sticky;top:0;min-height:100vh;min-height:100lvh}
.motion .fit{min-height:100vh;min-height:100svh}
.motion .wipe{-webkit-mask:linear-gradient(90deg,#000 40%,transparent 60%) 100% 0/260% 100% no-repeat;mask:linear-gradient(90deg,#000 40%,transparent 60%) 100% 0/260% 100% no-repeat;padding-bottom:.12em;margin-bottom:-.12em}
.motion .wipe.in{-webkit-mask-position:0 0;mask-position:0 0;transition:-webkit-mask-position 1.3s ease-out,mask-position 1.3s ease-out}
.motion .wipe.done{-webkit-mask:none;mask:none}

/* 1. the problem. Each sentence is one inline run of text; its background is a gradient laid along
   all its lines in reading order, so moving the gradient fills the words in one after another. */
.ink{color:var(--c,var(--ink))}
.hot{--c:#0F7A41}
.motion .ink{background:linear-gradient(90deg,var(--c,var(--ink)) calc(var(--p,1)*112% - 12%),#C3CDBD calc(var(--p,1)*112%));-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;color:transparent}
.motion .why{min-height:250vh;min-height:250svh}
.why .fit{display:grid;grid-template:minmax(0,auto) auto/minmax(0,1fr) minmax(0,clamp(220px,min(34vw,62svh),560px));align-items:center;gap:24px clamp(16px,3vw,56px)}
.motion .why .fit{grid-template-rows:1fr auto}
.why .say{font-size:clamp(36px,min(6vw,11.5svh),96px)}
.says{display:grid;gap:.5em}
.why .edge i{position:absolute;top:50%;left:0;border:solid transparent;border-width:6px 0 6px 10px;border-left-color:var(--moss)}
.why .edge.r i{left:auto;right:0;border-width:6px 10px 6px 0;border-right-color:var(--moss)}
.motion .why .edge i{top:0}
.hand{grid-column:1/-1}
.hand>.lbl{margin:0 0 12px;color:var(--soft)}
.hand ol{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));margin:0;padding:0;border-top:1px solid var(--moss);list-style:none}
.hand li{position:relative;display:grid;align-content:start;gap:4px;padding:18px 8px 0 0;transition:opacity .5s}
.hand li::before{content:"";position:absolute;top:-6px;left:0;width:11px;height:11px;border:1px solid var(--moss);background:var(--moss)}
.hand .late::before{background:linear-gradient(90deg,var(--moss) 50%,var(--mint) 0)}
.hand .miss::before{border-color:#C4481B;background:var(--mint)}
.hand li .lbl{color:var(--soft)}
.hand b{font-weight:600;font-size:clamp(14px,1.3vw,19px);line-height:1.2;letter-spacing:-.01em;overflow-wrap:break-word}
.hand .miss b{color:#B03A10}
.motion .hand.wait li:not(.on){opacity:.12}

/* 2. the dark section */
.panel{position:absolute;inset:0;--m:calc((1 - var(--i,1))*5vw);--k:calc((1 - var(--i,1))*150px);background:var(--moss);clip-path:polygon(var(--m) 0,calc(100% - var(--m) - var(--k)) 0,calc(100% - var(--m)) var(--k),calc(100% - var(--m)) 100%,var(--m) 100%)}
.motion .night{min-height:380vh;min-height:380svh}
.motion .why+.night{margin-top:8vh}
.sky{display:grid;grid-template-rows:1fr auto 1fr auto;gap:72px 0;padding-bottom:56px;color:var(--mint);text-align:center}
.motion .sky{gap:clamp(20px,4svh,44px) 0;padding-bottom:32px}
.words{display:grid;justify-items:center}
.words .say{max-width:13em}
.words span{display:block}
.words .two{color:var(--yellow)}
.band{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:14px 24px}
.band>:nth-child(odd){margin-top:-28px}
.band>:nth-child(even){margin-bottom:-28px}
.night .chip{--mint:transparent;--moss:#9FB48F;--hair:rgba(241,246,236,.22);min-height:56px;color:#F1F6EC;text-align:left;animation:none}
.night .chip .lbl{color:#A9BA9C}
.pay{grid-area:auto;margin:0;min-height:56px;border:1px solid rgba(241,246,236,.26);background:#1E3316;text-align:left;animation:none}
.pay>span{display:grid;gap:2px}
.pay b,.pill.pay b{margin:0;color:#fff;font-weight:600;font-size:15px}
.pay small{font:500 11px/1.3 var(--mono);color:#B9C9AD}
.pay em{margin-left:14px;font-style:normal;color:var(--yellow);font-variant-numeric:tabular-nums;white-space:nowrap}
.pay.ok i{background:var(--green)}
.pay.no i{background:#FF8A4C}
.pay.no em{color:#FFB38A;text-decoration:line-through}
.tag{margin:0;color:#A9BA9C}
.answer{position:relative;padding:clamp(96px,12vw,160px) var(--gutter) 0;background:var(--mint);text-align:center}
.motion .answer{position:absolute;inset:0;height:100vh;height:100svh;display:grid;place-content:center;justify-items:center;padding:var(--hd) var(--gutter) 0;background:none;opacity:0}

/* 3. how it works: the padlock stays while the steps go by */
.duo{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:clamp(32px,6vw,112px);margin-top:clamp(40px,5vw,72px)}
.frame{position:relative;display:grid;place-items:center;min-height:min(640px,calc(100svh - 120px));padding:84px 24px 92px;background:linear-gradient(rgba(22,38,15,.07) 1px,transparent 1px) 0 0/100% 40px,linear-gradient(90deg,rgba(22,38,15,.07) 1px,transparent 1px) 0 0/40px 100%}
.frame::before{content:"";position:absolute;inset:0;pointer-events:none;background:
  linear-gradient(var(--moss) 0 0) 0 0/18px 2px,linear-gradient(var(--moss) 0 0) 0 0/2px 18px,
  linear-gradient(var(--moss) 0 0) 100% 0/18px 2px,linear-gradient(var(--moss) 0 0) 100% 0/2px 18px,
  linear-gradient(var(--moss) 0 0) 0 100%/18px 2px,linear-gradient(var(--moss) 0 0) 0 100%/2px 18px,
  linear-gradient(var(--moss) 0 0) 100% 100%/18px 2px,linear-gradient(var(--moss) 0 0) 100% 100%/2px 18px;background-repeat:no-repeat}
.frame .wire{width:auto;max-width:100%;height:min(440px,calc(100svh - 330px));min-height:200px}
.corner{position:absolute;display:grid;gap:4px;max-width:60%}
.corner .lbl{color:var(--soft)}
.corner b{font-weight:500;font-size:14px;line-height:1.35}
.tl{top:20px;left:22px}.bl{bottom:20px;left:22px}.br{bottom:24px;right:22px}
.states{display:grid}
.states b{grid-area:1/1;align-self:end;opacity:0;transition:opacity .35s}
[data-step="1"] .states b:nth-child(1),[data-step="2"] .states b:nth-child(2),[data-step="3"] .states b:nth-child(3){opacity:1}
.tl b{transition:opacity .4s}
[data-step="1"] .tl b{opacity:.2}
.wk{display:flex;gap:4px}
.wk i{width:12px;height:12px;border:1px solid var(--moss);transition:background-color .3s,opacity .3s}
[data-step="1"] .wk i{opacity:.25}
[data-step="3"] .wk i{background:var(--yellow)}
.motion [data-step="3"] .wk i:nth-child(n+2){transition-delay:.45s}.motion [data-step="3"] .wk i:nth-child(n+3){transition-delay:.9s}.motion [data-step="3"] .wk i:nth-child(n+4){transition-delay:1.35s}.motion [data-step="3"] .wk i:nth-child(n+5){transition-delay:1.8s}.motion [data-step="3"] .wk i:nth-child(n+6){transition-delay:2.25s}.motion [data-step="3"] .wk i:nth-child(n+7){transition-delay:2.7s}.motion [data-step="3"] .wk i:nth-child(n+8){transition-delay:3.15s}
.frame .m{transition:fill .4s}
[data-step="1"] .m{fill:var(--mint)}
.steps{display:grid;gap:56px;margin:0;padding:0;list-style:none}
.steps li{display:grid;align-content:center;justify-items:start;gap:16px;transition:opacity .4s}
.steps .n{display:grid;place-items:center;width:40px;height:40px;border:1px solid var(--moss);font:500 15px/1 var(--mono);transition:background-color .4s,color .4s}
.steps h3{font-size:clamp(28px,3vw,46px);line-height:1.02;letter-spacing:-.035em}
.steps p{max-width:30em;margin:0;font-size:clamp(17px,1.35vw,20px);line-height:1.42;color:var(--soft);text-wrap:pretty}
.ex{display:flex;flex-wrap:wrap;gap:12px;margin-top:8px}
.ex .chip,.ex .pill{animation:none}
.ex .pill{grid-area:auto;margin:0}
.pill i{color:var(--ink)}
.motion .hold{position:relative}
.motion .frame{position:sticky;top:calc(var(--bar) + 28px)}
.motion .steps{gap:0;padding-bottom:12svh}
.motion .steps li{min-height:min(760px,78svh)}
.motion .steps li:not(.on){opacity:.3}
.motion .steps li.on .n{background:var(--moss);color:var(--yellow)}
.motion .frame .s{opacity:0}
.motion .frame.in .s{opacity:1;transition:opacity .25s calc(var(--i)*16ms)}
.motion .frame .m{opacity:0}
.motion .frame.in .m{opacity:1;transition:opacity .4s 1s,fill .4s}
.motion .frame::before{transform:scale(.3);opacity:0}
.motion .frame.in::before{transform:none;opacity:1;transition:transform .9s var(--out),opacity .3s}

/* 4. cards */
.cards{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:clamp(12px,1.4vw,20px);margin-top:clamp(40px,5vw,72px)}
.card{--k:28px;display:grid;grid-template-rows:auto auto 1fr;gap:14px;padding:clamp(20px,1.9vw,28px);clip-path:${ticket("var(--k)")};transition:transform .45s var(--out)}
.card h3{margin-top:18px}
.card>p{margin:0;max-width:26em;font-size:17px;line-height:1.42;text-wrap:pretty}
.mintc{background:#BFEFD2}
.mossc{background:var(--moss);color:var(--mint)}
.mossc>p{color:#C4D3B8}
.orangec{background:#F79256}
.card>p,.card h3{align-self:start}
@media(hover:hover){.card:hover{transform:translateY(-8px)}}
.motion .card{opacity:0;transform:translateY(48px)}
.motion .card.in{opacity:1;transform:none;transition:opacity .7s,transform .8s var(--out)}
.motion .card:nth-child(2).in{transition-delay:.1s}.motion .card:nth-child(3).in{transition-delay:.2s}
@media(hover:hover){.motion .card.in.done{transition:transform .45s var(--out)}.motion .card.in.done:hover{transform:translateY(-8px)}}
.demo{display:grid;gap:12px;min-height:248px;align-content:center;margin:0;padding:18px;border:1px solid rgba(22,38,15,.35);font-size:15px;list-style:none}
.demo p,.demo li{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:4px 14px;margin:0}
.demo b{font:500 13px/1.4 var(--mono)}
.demo span svg{flex:none;width:16px;height:16px;margin-right:6px}
.demo p>span:first-child,.demo li span{display:inline-flex;align-items:center}
.meter .bar{position:relative;height:30px;border:1px solid var(--moss)}
.meter .bar i{position:absolute;inset:3px 25% 3px 3px;background:var(--moss);transform-origin:left}
.meter .bar s{position:absolute;top:-7px;bottom:-7px;left:75%;border-left:2px dashed #B03A10}
.meter .no{color:#8E2C08}
.meter .no b{text-decoration:line-through}
.motion .meter .bar i{transform:scaleX(0)}
.motion .in .meter .bar i{transform:none;transition:transform 1.4s .5s var(--out)}
.motion .meter .ok,.motion .meter .no{opacity:0}
.motion .in .meter .ok{opacity:1;transition:opacity .4s 1.5s}
.motion .in .meter .no{opacity:1;animation:bump .5s 2.1s backwards}
.mossc .demo{border-color:rgba(241,246,236,.3)}
.calls li{padding:9px 0;border-bottom:1px solid rgba(241,246,236,.2)}
.calls li:last-child{border:0}
.calls .ok{color:var(--yellow)}
.calls .no{color:#FFB38A}
.motion .calls li{opacity:0;transform:translateX(28px)}
.motion .in .calls li{opacity:1;transform:none;transition:opacity .5s .5s,transform .7s .5s var(--out)}
.motion .in .calls li:nth-child(2){transition-delay:.75s}.motion .in .calls li:nth-child(3){transition-delay:1s}
.revoke{gap:14px}
.switch{position:relative;flex:none;width:58px;height:30px;border:1px solid var(--ink);border-radius:15px}
.switch::after{content:"";position:absolute;top:4px;left:4px;width:20px;height:20px;border-radius:50%;background:var(--ink)}
.swap{display:grid}
span.swap{justify-items:end;margin-left:auto}
.swap b{grid-area:1/1;opacity:0}
.swap b:last-child{opacity:1}
div.swap b{font:700 clamp(26px,2.4vw,36px)/1.1 var(--sans);letter-spacing:-.03em}
.motion .switch{background:var(--green)}
.motion .switch::after{transform:translateX(28px)}
.motion .in .switch{background:none;transition:background-color .4s 1.6s}
.motion .in .switch::after{transform:none;transition:transform .5s 1.6s var(--out)}
.motion .swap b:first-child{opacity:1}
.motion .swap b:last-child{opacity:0}
.motion .in .swap b:first-child{opacity:0;transition:opacity .3s 1.7s}
.motion .in .swap b:last-child{opacity:1;transition:opacity .3s 1.9s}
@keyframes bump{0%{opacity:0}30%{opacity:1;transform:translateX(10px)}60%{transform:translateX(-6px)}100%{opacity:1}}

/* 5. the yellow card */
.yellow{--k:clamp(28px,4vw,56px);display:grid;gap:clamp(32px,min(6vw,7svh),88px);padding:clamp(24px,min(3.4vw,5svh),52px);background:var(--yellow);clip-path:${ticket("var(--k)")}}
.yellow .src,.yellow .failed{padding-left:calc(var(--k)*.4)}
.intro-row{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,26em);align-items:start;gap:20px 48px;padding-right:calc(var(--k)*.6)}
.intro-row p{margin:.3em 0 0;font-size:17px;text-wrap:pretty}
/* --n: characters in the longest number; the three shrink together so it always fits */
.yellow dl{container-type:inline-size;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));margin:0}
.yellow dl div{display:flex;flex-direction:column-reverse;justify-content:flex-end;gap:10px;padding:0 16px;border-left:1px solid var(--ink)}
.yellow dt{font-size:clamp(16px,1.4vw,20px);line-height:1.25;overflow-wrap:break-word}
.yellow dd{margin:0;font-weight:700;font-size:min(clamp(64px,min(11.5vw,23svh),176px),(100cqw/3 - 34px)/(var(--n,3)*.6));line-height:.82;letter-spacing:-.055em;font-variant-numeric:tabular-nums}
.src{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 24px;margin:0}
.src a,.links a,.more a{display:inline-flex;align-items:center;gap:6px;min-height:32px;text-underline-offset:4px}
.src svg,.links svg,.more svg{flex:none;width:12px;height:12px}
.failed{margin:0}
.motion .yellow{opacity:0;transform:translateY(72px) scale(.97)}
.motion .yellow.in{opacity:1;transform:none;transition:opacity .6s,transform 1s var(--out)}

/* 6. proof */
.ledger{margin:clamp(36px,4.4vw,64px) 0 0;border-top:1px solid var(--moss)}
.ledger>div{position:relative;display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.5fr) minmax(0,1.1fr);align-items:center;gap:6px 32px;min-height:76px;padding:14px 0;border-bottom:1px solid var(--hair)}
.ledger>div::before{content:"";position:absolute;z-index:-1;inset:0 -14px;background:var(--yellow);transform:scaleX(0);transform-origin:left;transition:transform .5s var(--out)}
@media(hover:hover){.ledger>div:hover::before{transform:none}}
.ledger{position:relative;z-index:0}
.ledger dt{font-weight:600;font-size:18px;line-height:1.25;letter-spacing:-.015em}
.ledger dd{margin:0}
.ledger .mono{font-size:min(14px,3.5vw)}
.links{display:flex;flex-wrap:wrap;gap:4px 22px}
.links a{font:500 13px/1.3 var(--mono)}
.motion .ledger>div{opacity:0}
.motion .ledger>div.in{opacity:1;transition:opacity .6s}

/* 7. questions */
.faq{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.5fr);align-items:start;gap:36px clamp(24px,5vw,96px);padding-bottom:clamp(96px,12vw,176px)}
.qa details{border-top:1px solid var(--moss)}
.qa details:last-of-type{border-bottom:1px solid var(--moss)}
.qa summary{display:flex;align-items:baseline;justify-content:space-between;gap:20px;padding:20px 0;font-weight:600;font-size:clamp(18px,1.6vw,22px);line-height:1.25;letter-spacing:-.018em;cursor:pointer;list-style:none}
.qa summary::-webkit-details-marker{display:none}
.qa summary::after{content:"";flex:none;width:13px;height:13px;margin-right:3px;background:linear-gradient(var(--moss) 0 0) center/100% 1.5px no-repeat,linear-gradient(var(--moss) 0 0) center/1.5px 100% no-repeat;transition:transform .35s var(--out)}
.qa [open] summary::after{transform:rotate(45deg)}
.qa details p{max-width:38em;margin:0;padding:0 40px 24px 0;font-size:17px;color:var(--soft);text-wrap:pretty}
.motion .qa [open] p{animation:lift .5s var(--out)}
.more{margin:18px 0 0;font:500 13px/1.3 var(--mono)}

/* 8. last call and footer */
.end{position:relative;display:flex;flex-direction:column;min-height:100vh;min-height:100lvh;color:var(--mint)}
.last{position:relative;flex:1;display:grid;grid-template-columns:minmax(0,1fr) minmax(0,clamp(240px,min(34vw,56svh),500px));align-items:center;gap:40px clamp(24px,5vw,96px);padding:clamp(88px,min(11vw,13svh),168px) var(--gutter) clamp(40px,min(7vw,6svh),96px)}
.end .lead{color:#C4D3B8}
.end .act{display:flex;flex-wrap:wrap;gap:10px;margin-top:36px}
.last .b{min-height:52px;padding:10px 22px;font-size:15px}
.end .wire path{stroke:var(--yellow)}
.end .wire .s{fill:var(--moss)}
.end footer{position:relative;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:16px 40px;margin:0 var(--gutter);padding:24px 0 max(28px,env(safe-area-inset-bottom));border-top:1px solid rgba(241,246,236,.25)}
.end footer nav{display:flex;flex-wrap:wrap;gap:4px 26px}
.end footer nav a{padding:12px 0;font:500 13px/1.3 var(--mono);text-underline-offset:4px}
.end footer p{margin:0;font-size:15px;color:#C4D3B8}

/* tablets */
@media(max-width:960px){
  .night .x{display:none}
  .band{justify-content:space-around}
  .cards{grid-template-columns:minmax(0,1fr)}
  .demo{min-height:0}
  .intro-row,.faq{grid-template-columns:minmax(0,1fr)}
  .ledger>div{grid-template-columns:minmax(0,1fr) minmax(0,1.3fr)}
  .links{grid-column:2}
}
/* phones */
@media(max-width:720px){
  :root{--bar:calc(var(--hdh,var(--hd)) - 12px)}
  .hd.mini::before{transform:translateY(-12px)}
  .hd.mini>*{transform:translateY(-6px)}
  .fit{padding:calc(var(--hdh,var(--hd)) + 16px) var(--gutter) 24px}
  .say{font-size:clamp(34px,min(10.2vw,6.2svh),56px)}
  .why .fit,.motion .why .fit{grid-template:auto 1fr auto/minmax(0,1fr);justify-items:center;gap:16px}
  .why .say{font-size:clamp(34px,min(10.2vw,6.2svh),56px)}
  .says,.hand{justify-self:stretch}
  .why .art{width:max(130px,min(72vw,34svh,100svh - 490px))}
  .hand li{padding:14px 6px 0 0}
  .hand li .lbl{font-size:9.5px;letter-spacing:.02em}
  .hand b{font-size:13px}
  .sky{gap:40px 0}
  .motion .sky{gap:16px 0;padding-bottom:24px}
  .band{flex-direction:column;flex-wrap:nowrap;justify-content:center;align-items:stretch}
  .band>:nth-child(n){margin:0}
  .band>.pay{align-self:flex-start;max-width:100%}
  .band>.pay~.pay{align-self:flex-end}
  .pay b,.pill.pay b{font-size:14px}
  .tag{font-size:9.5px}
  /* The padlock sits on top, small, and the steps pass below it. */
  .duo{grid-template-columns:minmax(0,1fr);gap:32px}
  .frame{min-height:0;padding:18px 18px 18px;grid-template-columns:auto minmax(0,1fr);grid-template-rows:auto 1fr auto;justify-items:start;gap:10px 20px;background-color:var(--mint)}
  .frame .wire{grid-area:1/1/4/2;width:auto;height:clamp(150px,25svh,220px);min-height:0}
  .corner{position:static;max-width:none}
  .corner.tl{grid-area:1/2}.corner.bl{grid-area:2/2;align-self:center}.corner.br{grid-area:3/2}
  .wk i{width:11px;height:11px}
  .motion .duo{display:block}
  .motion .hold{position:sticky;top:var(--bar);z-index:2;margin:0 calc(-1*var(--gutter));padding:12px var(--gutter);background:var(--mint)}
  .motion .frame{position:relative;top:auto}
  .motion .steps{padding-bottom:0}
  .motion .steps li{min-height:58svh;padding:24px 0}
  .card>p{font-size:16px}
  .yellow dl{grid-template-columns:minmax(0,1fr);gap:28px}
  .yellow dl div{flex-direction:row;align-items:flex-end;justify-content:space-between;gap:16px;padding:14px 0 0;border:0;border-top:1px solid var(--ink)}
  .yellow dd{order:-1;font-size:min(clamp(56px,19vw,96px),(100cqw - 118px)/(var(--n,3)*.6))}
  .yellow dt{order:1;text-align:right}
  .intro-row{padding-right:var(--k)}
  .ledger>div{grid-template-columns:minmax(0,1fr);padding:18px 0}
  .links{grid-column:1}
  .last{grid-template-columns:minmax(0,1fr)}
  .last .art{justify-self:center;width:min(62vw,300px)}
  .end footer{align-items:flex-start;flex-direction:column;gap:8px}
}
@media(forced-colors:active){.motion .ink{background:none;-webkit-text-fill-color:currentColor;color:CanvasText}}
`;
