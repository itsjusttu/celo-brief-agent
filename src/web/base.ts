// The design system shared by the landing page (landing/) and the app and checkout (theme.ts):
// fonts, colours, labels, buttons, data chips and the two panel shapes. The Vietnamese font files
// serve pages translated by the browser.

const VIETNAMESE =
  "U+0102-0103,U+0110-0111,U+0128-0129,U+0168-0169,U+01A0-01A1,U+01AF-01B0,U+0300-0301,U+0303-0304,U+0308-0309,U+0323,U+0329,U+1EA0-1EF9,U+20AB";
const LATIN =
  "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD";
const face = (family: string, file: string, weight: string, range: string) =>
  `@font-face{font-family:"${family}";src:url("/fonts/${file}.woff2") format("woff2");font-weight:${weight};font-display:swap;unicode-range:${range}}`;

/** Fonts, colour tokens, small capital labels and buttons. */
export const BASE_CSS = `${face("Bricolage", "bricolage-vietnamese", "200 800", VIETNAMESE)}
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
.b.line:hover{background:var(--moss);color:var(--mint)}`;

/** Data chips. Their entrance ("slide") is defined by the page that wants one. */
export const CHIP_CSS = `/* data chips: hairline box with square brackets at the corners */
.chip{--k:9px;position:relative;z-index:1;display:grid;align-content:center;gap:5px;min-height:62px;padding:9px 12px;border:1px solid var(--hair);background:
  linear-gradient(var(--moss) 0 0) 0 0/var(--k) 1.5px,linear-gradient(var(--moss) 0 0) 0 0/1.5px var(--k),
  linear-gradient(var(--moss) 0 0) 100% 0/var(--k) 1.5px,linear-gradient(var(--moss) 0 0) 100% 0/1.5px var(--k),
  linear-gradient(var(--moss) 0 0) 0 100%/var(--k) 1.5px,linear-gradient(var(--moss) 0 0) 0 100%/1.5px var(--k),
  linear-gradient(var(--moss) 0 0) 100% 100%/var(--k) 1.5px,linear-gradient(var(--moss) 0 0) 100% 100%/1.5px var(--k) var(--mint);
  background-repeat:no-repeat;background-origin:border-box;animation:slide .8s 1.1s var(--out) both}
.chip .lbl{display:flex;align-items:baseline;gap:7px;color:var(--soft)}
.chip .lbl::before{content:"";flex:none;border:solid transparent;border-width:3.5px 0 3.5px 6px;border-left-color:var(--green)}
.chip b{font:500 13px/1.3 var(--mono)}`;

/** Recurra's panel shape: a rectangle with two opposite corners cut off, like a ticket. */
export const ticket = (k: string) => `polygon(0 0,calc(100% - ${k}) 0,100% ${k},100% 100%,${k} 100%,0 calc(100% - ${k}))`;
