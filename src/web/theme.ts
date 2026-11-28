// Recurra visual theme: Celo palette, mobile-first. Inlined into every page.
export const CSS = `
:root{
  --bg:#0F1A14; --bg2:#13211A; --card:#16261D; --line:#25392D; --fg:#EAF2EC; --muted:#9DB3A5;
  --yellow:#FCFF52; --green:#35D07F; --red:#FF7A70; --radius:14px;
  color-scheme: dark;
}
*{box-sizing:border-box}
html,body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;-webkit-text-size-adjust:100%}
a{color:var(--green)}
img{max-width:100%}
code,.mono{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:.86em;word-break:break-all}
.wrap{max-width:1040px;margin:0 auto;padding:0 18px}
.hidden{display:none!important}
.muted{color:var(--muted)}
.small{font-size:.88rem}

/* top bar */
.top{position:sticky;top:0;z-index:20;background:rgba(15,26,20,.92);backdrop-filter:blur(8px);border-bottom:1px solid var(--line)}
.top .wrap{display:flex;align-items:center;gap:12px;height:60px}
.brand{display:flex;align-items:center;gap:10px;color:var(--fg);text-decoration:none;font-weight:700;font-size:1.1rem;letter-spacing:.2px}
.brand img{width:32px;height:32px;border-radius:8px}
.top .sp{flex:1}
.lang{background:transparent;border:1px solid var(--line);color:var(--fg);border-radius:999px;padding:6px 12px;font:inherit;font-size:.85rem;cursor:pointer;min-height:36px}

/* buttons */
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:46px;padding:11px 18px;border-radius:12px;border:1px solid var(--yellow);background:var(--yellow);color:#0F1A14;font:inherit;font-weight:650;text-decoration:none;cursor:pointer}
.btn.ghost{background:transparent;color:var(--fg);border-color:var(--line)}
.btn.green{background:var(--green);border-color:var(--green)}
.btn.danger{background:transparent;color:var(--red);border-color:rgba(255,122,112,.5)}
.btn.sm{min-height:38px;padding:7px 12px;font-size:.9rem}
.btn:disabled{opacity:.55;cursor:progress}
.row{display:flex;gap:10px;flex-wrap:wrap;align-items:center}

/* landing */
.hero{padding:54px 0 30px}
.hero h1{font-size:clamp(2rem,7vw,3.4rem);line-height:1.08;margin:0 0 16px;letter-spacing:-.02em}
.hero h1 em{font-style:normal;color:var(--yellow)}
.hero p{font-size:1.1rem;color:var(--muted);max-width:640px;margin:0 0 24px}
section.block{padding:34px 0;border-top:1px solid var(--line)}
section.block h2{font-size:1.45rem;margin:0 0 14px}
.grid{display:grid;gap:14px;grid-template-columns:1fr}
@media(min-width:720px){.grid.g2{grid-template-columns:1fr 1fr}.grid.g3{grid-template-columns:repeat(3,1fr)}.grid.g4{grid-template-columns:repeat(2,1fr)}}
@media(min-width:960px){.grid.g4{grid-template-columns:repeat(4,1fr)}}
.card{background:var(--card);border:1px solid var(--line);border-radius:var(--radius);padding:18px}
.card h3{margin:0 0 6px;font-size:1.05rem}
.card p{margin:0;color:var(--muted)}
.step-n{display:inline-flex;width:30px;height:30px;border-radius:50%;align-items:center;justify-content:center;background:var(--yellow);color:#0F1A14;font-weight:700;margin-bottom:10px}
.ico{color:var(--green);font-size:1.3rem;margin-bottom:6px;display:block}
.proof dl{display:grid;grid-template-columns:1fr;gap:4px 16px;margin:0}
@media(min-width:720px){.proof dl{grid-template-columns:max-content 1fr}}
.proof dt{color:var(--muted)}
.proof dd{margin:0 0 8px}
footer{border-top:1px solid var(--line);padding:26px 0 90px;color:var(--muted)}

/* app */
.app main{padding:18px 0 100px}
.tabs{position:fixed;bottom:0;left:0;right:0;z-index:30;display:flex;background:rgba(19,33,26,.97);border-top:1px solid var(--line);padding:6px 4px calc(6px + env(safe-area-inset-bottom))}
.tabs a{flex:1;display:flex;flex-direction:column;align-items:center;gap:2px;padding:6px 2px;color:var(--muted);text-decoration:none;font-size:.72rem;border-radius:10px;min-height:48px;justify-content:center}
.tabs a .i{font-size:1.15rem;line-height:1}
.tabs a.on{color:var(--yellow);background:rgba(252,255,82,.07)}
@media(min-width:860px){
  .tabs{position:static;background:transparent;border:0;padding:0;gap:4px;justify-content:flex-start}
  .tabs a{flex:0 0 auto;flex-direction:row;font-size:.92rem;padding:8px 12px;min-height:40px}
  .app main{padding-bottom:40px}
}
.page-title{font-size:1.35rem;margin:6px 0 14px}
.stack{display:grid;gap:14px}
.kpis{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.kpi .v{font-size:1.6rem;font-weight:700;color:var(--yellow)}
.kpi .l{color:var(--muted);font-size:.85rem}
.list{display:grid;gap:8px;margin:8px 0 0;padding:0;list-style:none}
.list li{display:flex;justify-content:space-between;gap:10px;padding:10px 12px;background:var(--bg2);border:1px solid var(--line);border-radius:10px;font-size:.92rem}
.list li .r{text-align:right}
.badge{display:inline-block;padding:2px 9px;border-radius:999px;font-size:.78rem;border:1px solid var(--line);color:var(--muted)}
.badge.ok{color:var(--green);border-color:rgba(53,208,127,.45)}
.badge.warn{color:var(--yellow);border-color:rgba(252,255,82,.45)}
.badge.bad{color:var(--red);border-color:rgba(255,122,112,.45)}
label{display:block;margin:12px 0 5px;font-size:.92rem;color:var(--muted)}
input,select,textarea{width:100%;font:inherit;color:var(--fg);background:var(--bg2);border:1px solid var(--line);border-radius:10px;padding:11px 12px;min-height:46px}
textarea{min-height:84px;resize:vertical}
input:focus,select:focus,textarea:focus{outline:2px solid rgba(252,255,82,.5);outline-offset:1px}
.kv{display:grid;grid-template-columns:max-content 1fr;gap:6px 14px;margin:10px 0;font-size:.92rem}
.kv dt{color:var(--muted)}
.kv dd{margin:0;min-width:0;overflow-wrap:anywhere}
.status{margin-top:10px;font-size:.92rem;color:var(--muted);white-space:pre-line}
.status.ok{color:var(--green)} .status.err{color:var(--red)}
details{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:12px 14px}
details summary{cursor:pointer;font-weight:600}
details p{color:var(--muted);margin:8px 0 0}

/* checkout */
.co{max-width:560px;margin:0 auto;padding:22px 18px 60px}
.choice{display:flex;gap:10px;align-items:flex-start;margin:8px 0 0;padding:11px 12px;border:1px solid var(--line);border-radius:10px;background:var(--bg2);color:var(--fg);cursor:pointer}
.choice input{width:auto;min-height:0;margin-top:4px;accent-color:var(--yellow)}
.choice:has(input:checked){border-color:rgba(252,255,82,.55)}
.price{font-size:2.2rem;font-weight:800;color:var(--yellow);line-height:1.1}
.price small{font-size:1rem;color:var(--muted);font-weight:500}
`;
