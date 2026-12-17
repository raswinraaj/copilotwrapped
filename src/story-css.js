export const STORY_CSS = `
*,*::before,*::after{box-sizing:border-box}
html,body{margin:0;padding:0;height:100%;background:#04050a;color:#f6f7fb;overflow:hidden}
body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}
button{font:inherit;color:inherit}
#stage{--accent:#b8ff3d;position:relative;width:100vw;height:100vh;overflow:hidden;background:radial-gradient(110% 80% at 50% 0%,#121733 0%,#070914 55%,#03040a 100%)}
#stage::before{content:"";position:absolute;inset:-20%;pointer-events:none;background:radial-gradient(40% 35% at 50% 45%,var(--accent),transparent 72%);opacity:.10;filter:blur(30px);transition:background .5s ease}
#viewport{position:absolute;inset:0;overflow:hidden;touch-action:pan-y;cursor:pointer;user-select:none;-webkit-user-select:none}
#deck{--scale:.5;position:absolute;left:50%;top:50%;width:1080px;height:1920px;transform:translate(-50%,-50%) scale(var(--scale));transform-origin:center center;overflow:hidden;background:#070915;box-shadow:0 30px 100px rgba(0,0,0,.55)}
#deck.framed{border-radius:42px;box-shadow:0 40px 140px rgba(0,0,0,.65),0 0 0 1px rgba(255,255,255,.09)}
.slide{--accent:#b8ff3d;--accent2:#7c5cff;--bg1:rgba(124,92,255,.34);--bg2:rgba(184,255,61,.18);position:absolute;inset:0;padding:130px 64px 250px;display:flex;flex-direction:column;overflow:hidden;color:#f7f8fc;background:radial-gradient(90% 62% at 100% 0%,var(--bg1),transparent 62%),radial-gradient(80% 62% at 0% 100%,var(--bg2),transparent 62%),linear-gradient(160deg,#0c0f22 0%,#070915 52%,#04050a 100%);opacity:0;visibility:hidden;pointer-events:none;transition:opacity .45s ease,visibility .45s ease}
.slide.active{opacity:1;visibility:visible;pointer-events:auto;z-index:2}
.slide[data-slide="intro"]{--bg1:rgba(124,92,255,.42);--bg2:rgba(184,255,61,.22)}
.slide[data-slide="volume"]{--accent:#5cf2d6;--accent2:#4f7dff;--bg1:rgba(79,125,255,.34);--bg2:rgba(92,242,214,.18)}
.slide[data-slide="activity"]{--accent:#b8ff3d;--accent2:#22c9a5;--bg1:rgba(34,201,165,.28);--bg2:rgba(184,255,61,.20)}
.slide[data-slide="records"]{--accent:#ffb84d;--accent2:#ff5d7a;--bg1:rgba(255,93,122,.30);--bg2:rgba(255,184,77,.20)}
.slide[data-slide="models"]{--accent:#9d8cff;--accent2:#5ad8ff;--bg1:rgba(157,140,255,.34);--bg2:rgba(90,216,255,.16)}
.slide[data-slide="projects"]{--accent:#ff7ac6;--accent2:#8f6bff;--bg1:rgba(255,122,198,.28);--bg2:rgba(143,107,255,.24)}
.slide[data-slide="tools"]{--accent:#5ad8ff;--accent2:#b8ff3d;--bg1:rgba(90,216,255,.28);--bg2:rgba(184,255,61,.16)}
.slide[data-slide="peak"]{--accent:#ffd55c;--accent2:#ff8a5c;--bg1:rgba(255,138,92,.28);--bg2:rgba(255,213,92,.18)}
.slide[data-slide="tokens"]{--accent:#7cf2b0;--accent2:#4f9dff;--bg1:rgba(79,157,255,.30);--bg2:rgba(124,242,176,.20)}
.slide[data-slide="personality"]{--accent:#ff9f6b;--accent2:#c17cff;--bg1:rgba(193,124,255,.32);--bg2:rgba(255,159,107,.20)}
.slide[data-slide="summary"]{--accent:#b8ff3d;--accent2:#7c5cff;--bg1:rgba(124,92,255,.36);--bg2:rgba(184,255,61,.18)}
.slide[data-slide="coverage"]{--accent:#a0b4ff;--accent2:#5cf2d6;--bg1:rgba(92,242,214,.22);--bg2:rgba(160,180,255,.22)}
.bg-orbs{position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:0}
.orb{position:absolute;border-radius:50%;filter:blur(110px);opacity:.24;animation:drift 16s ease-in-out infinite alternate}
.orb-a{width:560px;height:560px;right:-140px;top:-120px;background:var(--accent)}
.orb-b{width:640px;height:640px;left:-220px;bottom:-140px;background:var(--accent2);animation-duration:20s;animation-direction:alternate-reverse}
.gridlines{position:absolute;inset:0;pointer-events:none;z-index:0;opacity:.7;background-image:repeating-linear-gradient(90deg,rgba(255,255,255,.035) 0 1px,transparent 1px 90px),repeating-linear-gradient(0deg,rgba(255,255,255,.03) 0 1px,transparent 1px 90px);mask-image:radial-gradient(90% 75% at 50% 35%,#000 20%,transparent 100%);-webkit-mask-image:radial-gradient(90% 75% at 50% 35%,#000 20%,transparent 100%)}
.brandbar{position:relative;z-index:3;display:flex;justify-content:space-between;align-items:center;gap:16px;flex:none}
.brand{display:flex;align-items:center;gap:14px;font-size:24px;font-weight:800;letter-spacing:.13em;text-transform:uppercase;color:rgba(247,248,252,.82)}
.mark{display:inline-block;width:30px;height:30px;border-radius:9px;background:linear-gradient(135deg,var(--accent),var(--accent2));box-shadow:0 0 24px var(--accent);position:relative;flex:none}
.mark::after{content:"";position:absolute;inset:9px;border-radius:3px;background:#070915;transform:rotate(45deg)}
.brand-right{display:flex;align-items:center;gap:10px;flex-wrap:wrap;justify-content:flex-end}
.pill{display:inline-flex;align-items:center;gap:10px;padding:11px 22px;border-radius:999px;font-size:23px;font-weight:700;line-height:1.1;background:rgba(255,255,255,.09);border:1px solid rgba(255,255,255,.15);color:#f7f8fc;white-space:nowrap}
.pill.subtle{color:rgba(247,248,252,.78);font-weight:600}
.pill.accent{color:#070915;background:linear-gradient(135deg,var(--accent),var(--accent2));border-color:transparent;font-weight:800}
.pill.synthetic{background:rgba(255,184,77,.16);border-color:rgba(255,184,77,.55);color:#ffd391;font-weight:800;letter-spacing:.04em}
.pill.partial{background:rgba(255,184,77,.15);border-color:rgba(255,184,77,.45);color:#ffd391}
.pill.recorded{background:rgba(124,242,176,.13);border-color:rgba(124,242,176,.4);color:#b9ffd6}
.pill.unavailable{background:rgba(255,255,255,.06);border-color:rgba(255,255,255,.14);color:rgba(247,248,252,.55)}
.content{position:relative;z-index:2;flex:1;display:flex;flex-direction:column;min-height:0;gap:26px}
.slidefoot{position:relative;z-index:2;flex:none;display:flex;justify-content:space-between;gap:16px;font-size:22px;font-weight:600;letter-spacing:.04em;color:rgba(247,248,252,.42);text-transform:uppercase}
.eyebrow{display:flex;align-items:center;gap:16px;font-size:26px;font-weight:800;letter-spacing:.2em;text-transform:uppercase;color:var(--accent);flex:none}
.eyebrow::before{content:"";width:36px;height:4px;border-radius:999px;background:var(--accent);flex:none}
.h1{margin:0;font-size:172px;line-height:.9;font-weight:900;letter-spacing:-.055em}
.h2{margin:0;font-size:88px;line-height:1.02;font-weight:900;letter-spacing:-.038em;color:#f7f8fc}
.h2 .txt-accent,.txt-accent{background:linear-gradient(135deg,var(--accent),var(--accent2));-webkit-background-clip:text;background-clip:text;color:transparent}
.lead{margin:0;font-size:38px;line-height:1.36;font-weight:500;color:rgba(247,248,252,.74)}
.giant{margin:0;font-size:230px;line-height:.84;font-weight:900;letter-spacing:-.065em;background:linear-gradient(135deg,#fff 8%,var(--accent) 62%,var(--accent2));-webkit-background-clip:text;background-clip:text;color:transparent}
.card{background:rgba(255,255,255,.065);border:1px solid rgba(255,255,255,.12);border-radius:36px;padding:34px 38px;position:relative;overflow:hidden}
.card-label{font-size:24px;font-weight:800;letter-spacing:.18em;text-transform:uppercase;color:var(--accent)}
.card-head{display:flex;justify-content:space-between;align-items:baseline;gap:16px;font-size:30px;font-weight:800;color:#f7f8fc}
.card-note{font-size:25px;line-height:1.34;color:rgba(247,248,252,.58);font-weight:500}
.muted{color:rgba(247,248,252,.5);font-weight:600;font-size:23px}
.fineprint{margin:0;font-size:26px;line-height:1.4;color:rgba(247,248,252,.55);font-weight:500}
.callout{display:flex;gap:18px;align-items:flex-start;padding:26px 30px;border-radius:26px;background:rgba(255,184,77,.10);border:1px solid rgba(255,184,77,.32);font-size:27px;line-height:1.36;color:#ffe0ae;font-weight:600}
.callout .callout-mark{flex:none;width:34px;height:34px;border-radius:50%;background:#ffb84d;color:#1b1200;font-weight:900;display:grid;place-items:center;font-size:22px}
.reveal{opacity:0}
.slide.active .reveal{animation:rise .78s cubic-bezier(.16,.84,.24,1) both;animation-delay:calc(120ms + var(--i,0)*105ms)}
.slide.active .reveal.pop{animation-name:pop;animation-duration:.72s}
.slide.active .reveal.left{animation-name:slidein}
.slide.active .bar>i{animation:grow 1s cubic-bezier(.2,.8,.2,1) both;animation-delay:calc(380ms + var(--i,0)*90ms)}
.slide.active .mbar-track>i{animation:growy .9s cubic-bezier(.2,.8,.2,1) both;animation-delay:calc(300ms + var(--i,0)*45ms)}
.slide.active .sb-seg{animation:grow 1s cubic-bezier(.2,.8,.2,1) .35s both}
@keyframes rise{from{opacity:0;transform:translateY(44px) scale(.985)}to{opacity:1;transform:none}}
@keyframes pop{0%{opacity:0;transform:scale(.72)}68%{opacity:1;transform:scale(1.035)}100%{opacity:1;transform:scale(1)}}
@keyframes slidein{from{opacity:0;transform:translateX(-54px)}to{opacity:1;transform:none}}
@keyframes grow{from{transform:scaleX(0)}to{transform:scaleX(1)}}
@keyframes growy{from{transform:scaleY(0)}to{transform:scaleY(1)}}
@keyframes drift{from{transform:translate3d(-30px,-16px,0) scale(1)}to{transform:translate3d(56px,42px,0) scale(1.16)}}
@keyframes floaty{from{transform:translateY(0) rotate(-2deg)}to{transform:translateY(-22px) rotate(2deg)}}
@keyframes pulse{0%,100%{transform:scale(1);opacity:.9}50%{transform:scale(1.06);opacity:1}}

/* Intro */
.intro-content{gap:24px;justify-content:center}
.intro-pill{align-self:flex-start}
.intro-title{display:flex;flex-direction:column;align-items:flex-start}
.h1.outline{color:transparent;-webkit-text-stroke:2px rgba(255,255,255,.78);letter-spacing:-.045em}
.h1.grad{background:linear-gradient(135deg,#fff 4%,var(--accent) 55%,var(--accent2) 100%);-webkit-background-clip:text;background-clip:text;color:transparent}
.year-lockup{display:flex;align-items:flex-end;gap:24px;margin-top:4px}
.year-label{font-size:170px;line-height:.86;font-weight:900;letter-spacing:-.06em;background:linear-gradient(120deg,var(--accent),var(--accent2));-webkit-background-clip:text;background-clip:text;color:transparent}
.year-sub{font-size:34px;font-weight:700;color:rgba(247,248,252,.62);padding-bottom:14px;line-height:1.15}
.intro-name{font-size:46px;font-weight:800;color:#f7f8fc}
.intro-name span{color:var(--accent)}
.intro-lead{max-width:850px}
.synth-banner{display:inline-flex;align-items:center;gap:14px;align-self:flex-start;padding:18px 26px;border-radius:22px;background:rgba(255,184,77,.14);border:1px solid rgba(255,184,77,.5);color:#ffe0ae;font-size:28px;font-weight:800}
.synth-banner::before{content:"DEMO";font-size:20px;letter-spacing:.12em;background:#ffb84d;color:#1b1200;padding:7px 12px;border-radius:10px;font-weight:900}
.intro-pills{display:flex;gap:14px;flex-wrap:wrap;margin-top:8px}
.intro-hint{display:flex;align-items:center;gap:16px;margin-top:12px;font-size:28px;font-weight:600;color:rgba(247,248,252,.55)}
.hint-arrow{display:inline-grid;place-items:center;width:54px;height:54px;border-radius:50%;border:1.5px solid rgba(255,255,255,.3);color:var(--accent);font-size:28px;animation:floaty 2.2s ease-in-out infinite alternate}
.floating-glyphs{position:absolute;inset:0;pointer-events:none;z-index:1;overflow:hidden}
.floating-glyphs span{position:absolute;font-weight:900;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:rgba(255,255,255,.12);animation:floaty 4.5s ease-in-out infinite alternate}
.floating-glyphs span:nth-child(1){top:210px;right:86px;font-size:74px;color:var(--accent);opacity:.55}
.floating-glyphs span:nth-child(2){top:360px;right:200px;font-size:54px;animation-delay:-1.2s}
.floating-glyphs span:nth-child(3){bottom:420px;right:120px;font-size:62px;color:var(--accent2);opacity:.8;animation-delay:-2.1s}
.floating-glyphs span:nth-child(4){top:840px;left:70px;font-size:46px;animation-delay:-.6s}

/* Volume */
.hero-volume{display:grid;grid-template-columns:1.08fr .92fr;gap:20px;align-items:stretch}
.vol-card{padding:36px 40px;display:flex;flex-direction:column;gap:10px}
.vol-num{font-size:206px;line-height:.86;font-weight:900;letter-spacing:-.06em;white-space:nowrap;background:linear-gradient(135deg,#fff 4%,var(--accent) 64%,var(--accent2));-webkit-background-clip:text;background-clip:text;color:transparent}
.vol-num.small{font-size:170px;background:none;color:#f7f8fc;-webkit-text-fill-color:#f7f8fc}
.vol-label{font-size:32px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:rgba(247,248,252,.8)}
.vol-sub{font-size:27px;font-weight:600;color:rgba(247,248,252,.55);line-height:1.3}
.source-grid{display:grid;grid-template-columns:1fr 1fr;gap:20px}
.source-card{padding:30px 34px;display:flex;flex-direction:column;gap:14px}
.source-card.cli{--src:#5cf2d6;--src2:#4f7dff}
.source-card.vs{--src:#9d8cff;--src2:#5ad8ff}
.source-name{display:flex;align-items:center;gap:14px;font-size:28px;font-weight:800;color:#f7f8fc}
.source-dot{width:18px;height:18px;border-radius:50%;background:var(--src);box-shadow:0 0 18px var(--src);flex:none}
.source-big{display:flex;align-items:baseline;gap:12px}
.source-big b{font-size:82px;line-height:.9;font-weight:900;letter-spacing:-.04em;white-space:nowrap;color:var(--src)}
.source-big span{font-size:28px;font-weight:700;color:rgba(247,248,252,.62)}
.source-meta{font-size:26px;font-weight:600;color:rgba(247,248,252,.6)}
.bar{height:18px;border-radius:999px;background:rgba(255,255,255,.11);overflow:hidden}
.bar>i{display:block;height:100%;width:var(--w,0%);border-radius:inherit;background:linear-gradient(90deg,var(--src,var(--accent)),var(--src2,var(--accent2)));transform-origin:left center}
.split-card{padding:26px 34px;display:flex;flex-direction:column;gap:16px}
.split-bar{display:flex;height:22px;border-radius:999px;overflow:hidden;background:rgba(255,255,255,.09)}
.sb-seg{display:block;height:100%;transform-origin:left center}
.sb-cli{background:linear-gradient(90deg,#5cf2d6,#4f7dff)}
.sb-vs{background:linear-gradient(90deg,#9d8cff,#5ad8ff)}
.split-legend{display:flex;justify-content:space-between;gap:16px;font-size:25px;font-weight:600;color:rgba(247,248,252,.68)}
.split-legend b{color:#f7f8fc;font-weight:800}
.empty-note{font-size:34px;font-weight:700;color:rgba(247,248,252,.75);line-height:1.35}

/* Activity */
.activity-top{display:grid;grid-template-columns:1.25fr .75fr;gap:20px}
.time-card{display:flex;flex-direction:column;gap:8px;padding:32px 36px}
.time-big{font-size:118px;line-height:.95;font-weight:900;letter-spacing:-.045em;white-space:nowrap;color:#f7f8fc}
.time-big span{font-size:42px;font-weight:800;color:var(--accent);margin-left:12px;letter-spacing:0}
.mini-card{display:flex;flex-direction:column;justify-content:center;gap:8px;padding:30px 34px}
.mini-big{font-size:86px;line-height:.92;font-weight:900;letter-spacing:-.04em;white-space:nowrap;color:var(--accent)}
.mini-label{font-size:26px;font-weight:700;color:rgba(247,248,252,.62);line-height:1.25}
.heat-card{display:flex;flex-direction:column;gap:20px;padding:30px 34px}
.heatmap{display:grid;grid-auto-flow:column;grid-template-rows:repeat(7,14px);grid-auto-columns:1fr;gap:3px 2px;height:116px}
.hc{display:block;border-radius:4px;background:rgba(255,255,255,.07)}
.hc.empty{background:transparent}
.hc.lv1{background:rgba(184,255,61,.26)}
.hc.lv2{background:rgba(184,255,61,.48)}
.hc.lv3{background:rgba(184,255,61,.72)}
.hc.lv4{background:#b8ff3d;box-shadow:0 0 10px rgba(184,255,61,.45)}
.heat-legend{display:flex;align-items:center;justify-content:flex-end;gap:8px;font-size:22px;font-weight:600;color:rgba(247,248,252,.5)}
.heat-legend i{display:inline-block;width:14px;height:14px;border-radius:4px}
.months-card{display:flex;flex-direction:column;gap:18px;padding:28px 34px;flex:none}
.months{display:flex;align-items:flex-end;gap:10px;height:214px;flex:none;padding-top:6px}
.mbar{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;gap:8px;height:100%;min-width:0}
.mbar-track{width:100%;max-width:54px;height:150px;flex:none;display:flex;align-items:flex-end;justify-content:center}
.mbar>i,.mbar-track>i{display:block;width:100%;max-width:54px;height:var(--h,0%);min-height:0;border-radius:10px 10px 4px 4px;background:linear-gradient(180deg,var(--accent),var(--accent2));transform-origin:bottom center}
.mbar.zero .mbar-track>i{height:4px;background:rgba(255,255,255,.12)}
.mbar-label{font-size:21px;font-weight:700;color:rgba(247,248,252,.55);white-space:nowrap}
.mbar-val{font-size:20px;font-weight:700;color:rgba(247,248,252,.45)}

/* Records */
.record-grid{display:grid;grid-template-columns:1fr 1fr;gap:20px}
.record{padding:34px 36px;display:flex;flex-direction:column;gap:10px;min-height:330px}
.record-k{font-size:25px;font-weight:800;letter-spacing:.15em;text-transform:uppercase;color:var(--accent)}
.record-v{display:flex;align-items:baseline;gap:14px;margin-top:auto}
.record-num{font-size:172px;line-height:.82;font-weight:900;letter-spacing:-.06em;white-space:nowrap;color:#f7f8fc}
.record-num.accent{background:linear-gradient(135deg,#fff 6%,var(--accent) 60%,var(--accent2));-webkit-background-clip:text;background-clip:text;color:transparent}
.record-unit{font-size:40px;font-weight:800;color:var(--accent)}
.record-meta{font-size:27px;font-weight:600;color:rgba(247,248,252,.65);line-height:1.3}
.record-marathon{margin-top:0;padding:36px 40px;display:flex;flex-direction:column;gap:8px;flex:1}
.marathon-num{font-size:112px;line-height:.9;font-weight:900;letter-spacing:-.045em;white-space:nowrap;color:#f7f8fc;margin-top:10px}
.marathon-num span{font-size:40px;font-weight:800;color:var(--accent);margin-left:14px;letter-spacing:0}
.marathon-meta{font-size:30px;font-weight:700;color:rgba(247,248,252,.78);line-height:1.35}
.marathon-sub{font-size:25px;font-weight:600;color:rgba(247,248,252,.55);line-height:1.35}

/* Lineup slides (models, projects, tools) */
.hero-model{padding:36px 40px;display:flex;flex-direction:column;gap:10px}
.hero-big-name{font-size:96px;line-height:1.04;font-weight:900;letter-spacing:-.04em;color:#f7f8fc;overflow-wrap:anywhere;word-break:break-word}
.hero-big-name.grad{background:linear-gradient(135deg,#fff 4%,var(--accent) 62%,var(--accent2));-webkit-background-clip:text;background-clip:text;color:transparent}
.hero-big-name.md{font-size:82px}
.hero-meta{font-size:36px;font-weight:700;color:rgba(247,248,252,.78)}
.hero-meta b{color:var(--accent);font-weight:900}
.lineup-card{padding:30px 36px;display:flex;flex-direction:column;gap:18px;flex:1;min-height:0}
.lineup-title{display:flex;justify-content:space-between;align-items:baseline;gap:12px;font-size:29px;font-weight:800;color:#f7f8fc}
.lineup{display:flex;flex-direction:column;flex:1;justify-content:center;gap:24px}
.lineup-row{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px 18px;align-items:center}
.lineup-name{font-size:29px;font-weight:700;color:rgba(247,248,252,.9);overflow-wrap:anywhere;line-height:1.2}
.lineup-val{font-size:28px;font-weight:800;color:#f7f8fc;white-space:nowrap}
.lineup-val small{font-size:22px;font-weight:600;color:rgba(247,248,252,.52);margin-left:8px}
.lineup-row .bar{grid-column:1 / -1;height:14px}
.lineup-row .bar>i{background:linear-gradient(90deg,var(--accent),var(--accent2))}
.lineup-more{font-size:24px;font-weight:600;color:rgba(247,248,252,.5)}
.files-card{padding:26px 34px;display:flex;flex-direction:column;gap:14px}
.files-chips{display:flex;flex-wrap:wrap;gap:10px}
.chip{display:inline-flex;align-items:center;gap:10px;padding:11px 20px;border-radius:999px;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.14);font-size:25px;font-weight:700;color:rgba(247,248,252,.86);line-height:1.15}
.chip b{color:var(--accent);font-weight:800}
.chip.mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:23px}
.tools-hero{padding:32px 38px;display:flex;flex-direction:column;gap:8px}
.tool-outcome{font-size:25px;font-weight:700;color:rgba(247,248,252,.6)}
.tool-outcome.ok{color:#b9ffd6}
.tool-outcome.fail{color:#ffb3b3}
.tool-row-outcome{font-size:21px;font-weight:600;color:rgba(247,248,252,.5);white-space:nowrap}
.tool-row-outcome.ok{color:#a8f3c6}
.tool-row-outcome.fail{color:#ffb3b3}
.note-line{font-size:25px;line-height:1.36;color:rgba(247,248,252,.55);font-weight:500}
.pill-row{display:flex;flex-wrap:wrap;gap:12px}

/* Peak */
.clock-wrap{position:relative;width:100%;display:flex;flex-direction:column;align-items:center;gap:14px;flex:1;min-height:0;justify-content:center}
.clock{position:relative;width:620px;height:600px;flex:none}
.clock-ring{position:absolute;left:50%;top:50%;width:460px;height:460px;margin:-230px 0 0 -230px;border-radius:50%;border:2px solid rgba(255,255,255,.1);box-shadow:inset 0 0 80px rgba(0,0,0,.25)}
.clock-glow{position:absolute;left:50%;top:50%;width:340px;height:340px;margin:-170px 0 0 -170px;border-radius:50%;background:radial-gradient(circle,color-mix(in srgb,var(--accent) 24%,transparent),transparent 68%);filter:blur(8px)}
.tick{position:absolute;left:50%;top:50%;width:18px;height:0;transform-origin:center center;transform:rotate(var(--deg,0deg))}
.tick i{position:absolute;left:0;bottom:148px;width:18px;height:var(--len,8px);border-radius:999px;background:rgba(255,255,255,.16);transform-origin:bottom center}
.slide.active .tick i{animation:growy .8s cubic-bezier(.2,.8,.2,1) both;animation-delay:calc(200ms + var(--i,0)*22ms)}
.tick.on i{background:color-mix(in srgb,var(--accent) 58%,#ffffff)}
.tick.peak i{background:linear-gradient(to top,var(--accent),#fff);box-shadow:0 0 26px var(--accent)}
.clock-center{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:0 120px}
.clock-cap{font-size:22px;font-weight:800;letter-spacing:.18em;color:rgba(247,248,252,.5);text-transform:uppercase}
.clock-time{font-size:108px;line-height:1;font-weight:900;letter-spacing:-.045em;color:#f7f8fc}
.clock-time.small{font-size:54px;letter-spacing:-.02em;line-height:1.05;text-align:center}
.clock-sub{font-size:31px;font-weight:700;color:var(--accent);margin-top:6px}
.clock-cardinal{position:absolute;font-size:23px;font-weight:800;color:rgba(247,248,252,.45);letter-spacing:.06em}
.clock-cardinal.n{left:50%;top:12px;transform:translateX(-50%)}
.clock-cardinal.e{right:2px;top:50%;transform:translateY(-50%)}
.clock-cardinal.s{left:50%;bottom:6px;transform:translateX(-50%)}
.clock-cardinal.w{left:2px;top:50%;transform:translateY(-50%)}
.weekday-card{padding:28px 36px;display:flex;flex-direction:column;gap:16px;flex:none}
.weekday-head{display:flex;justify-content:space-between;align-items:baseline;font-size:29px;font-weight:800;color:#f7f8fc}
.weekday-head span{color:var(--accent)}
.weekday-bars{display:grid;grid-template-columns:repeat(7,1fr);gap:14px;align-items:end;height:178px}
.wd{display:flex;flex-direction:column;align-items:center;justify-content:flex-end;gap:8px;height:100%}
.wd-bar{width:100%;max-width:70px;height:var(--h,4px);min-height:4px;border-radius:12px 12px 5px 5px;background:rgba(255,255,255,.12);transform-origin:bottom center}
.wd.busy .wd-bar{background:linear-gradient(180deg,var(--accent),var(--accent2));box-shadow:0 0 30px color-mix(in srgb,var(--accent) 45%,transparent)}
.slide.active .wd-bar{animation:growy .85s cubic-bezier(.2,.8,.2,1) both;animation-delay:calc(350ms + var(--i,0)*55ms)}
.wd-name{font-size:25px;font-weight:800;color:rgba(247,248,252,.6)}
.wd.busy .wd-name{color:var(--accent)}
.wd-val{font-size:21px;font-weight:700;color:rgba(247,248,252,.45)}

/* Tokens */
.cost-card{padding:32px 38px;display:flex;flex-direction:column;gap:8px}
.cost-big{font-size:116px;line-height:.95;font-weight:900;letter-spacing:-.045em;white-space:nowrap;background:linear-gradient(135deg,#fff 6%,var(--accent) 62%,var(--accent2));-webkit-background-clip:text;background-clip:text;color:transparent}
.token-grid{display:grid;grid-template-columns:1fr 1fr;gap:20px}
.token-card{padding:28px 32px;display:flex;flex-direction:column;gap:8px;min-height:188px}
.token-label{font-size:24px;font-weight:800;letter-spacing:.13em;text-transform:uppercase;color:rgba(247,248,252,.62)}
.token-value{font-size:66px;line-height:1;font-weight:900;letter-spacing:-.035em;color:#f7f8fc;overflow-wrap:anywhere}
.token-foot{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:auto}
.token-unit{font-size:23px;font-weight:600;color:rgba(247,248,252,.48)}

/* Personality */
.persona-card{padding:40px 44px;display:flex;flex-direction:column;gap:22px;background:linear-gradient(150deg,rgba(255,255,255,.10),rgba(255,255,255,.045));border-color:rgba(255,255,255,.16);flex:none}
.persona-kicker{font-size:26px;font-weight:800;letter-spacing:.2em;text-transform:uppercase;color:var(--accent)}
.persona-title{margin:0;font-size:108px;line-height:.98;font-weight:900;letter-spacing:-.045em;color:#f7f8fc;display:flex;flex-direction:column;gap:2px}
.persona-title .pt-time{color:#f7f8fc}
.persona-title .pt-source{background:linear-gradient(135deg,var(--accent),var(--accent2));-webkit-background-clip:text;background-clip:text;color:transparent}
.persona-blurb{margin:0;font-size:36px;line-height:1.36;font-weight:500;color:rgba(247,248,252,.8)}
.traits{display:flex;flex-wrap:wrap;gap:12px;margin-top:4px}
.trait{padding:14px 24px;border-radius:999px;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.16);font-size:27px;font-weight:700;color:rgba(247,248,252,.9);line-height:1.2}
.persona-glow{position:absolute;width:420px;height:420px;right:-140px;top:-160px;border-radius:50%;background:var(--accent2);filter:blur(90px);opacity:.25;pointer-events:none}
.persona-label-row{display:flex;gap:12px;flex-wrap:wrap;position:relative;z-index:1}
.persona-label-row .trait{background:rgba(255,255,255,.06)}

/* Summary / share card */
.summary-content{justify-content:flex-start}
.share-card{padding:46px 44px;display:flex;flex-direction:column;gap:22px;background:radial-gradient(110% 80% at 100% 0%,rgba(184,255,61,.24),transparent 55%),radial-gradient(100% 80% at 0% 100%,rgba(124,92,255,.36),transparent 60%),linear-gradient(155deg,#141a35 0%,#0a0d1e 58%,#070915 100%);border:2px solid rgba(255,255,255,.16);border-radius:44px;box-shadow:0 30px 80px rgba(0,0,0,.4);position:relative;overflow:hidden}
.share-card::before{content:"";position:absolute;inset:0;border-radius:inherit;padding:2px;background:linear-gradient(135deg,rgba(184,255,61,.65),rgba(124,92,255,.15) 45%,rgba(124,92,255,.65));-webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;mask-composite:exclude;pointer-events:none}
.share-top{display:flex;justify-content:space-between;align-items:center;gap:12px;position:relative;z-index:1}
.share-name{font-size:72px;line-height:1.02;font-weight:900;letter-spacing:-.035em;color:#f7f8fc;overflow-wrap:anywhere;position:relative;z-index:1}
.share-sub{font-size:31px;font-weight:600;color:rgba(247,248,252,.72);position:relative;z-index:1;line-height:1.35}
.share-grid{display:grid;grid-template-columns:1fr 1fr;gap:16px;position:relative;z-index:1;margin-top:4px}
.share-stat{padding:24px 26px;border-radius:26px;background:rgba(255,255,255,.065);border:1px solid rgba(255,255,255,.11);display:flex;flex-direction:column;gap:8px;min-width:0}
.share-stat span{font-size:21px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:rgba(247,248,252,.52)}
.share-stat b{font-size:40px;line-height:1.12;font-weight:900;letter-spacing:-.025em;color:#f7f8fc;overflow-wrap:anywhere}
.share-stat b.accent{color:var(--accent)}
.share-persona{padding:22px 26px;border-radius:26px;background:rgba(184,255,61,.09);border:1px solid rgba(184,255,61,.3);font-size:33px;font-weight:800;color:#f7f8fc;position:relative;z-index:1;line-height:1.3}
.share-persona small{display:block;font-size:21px;font-weight:800;letter-spacing:.16em;text-transform:uppercase;color:var(--accent);margin-bottom:6px}
.share-synth{padding:14px 20px;border-radius:18px;background:rgba(255,184,77,.15);border:1px solid rgba(255,184,77,.55);color:#ffe0ae;font-size:24px;font-weight:800;position:relative;z-index:1;align-self:flex-start}
.share-foot{margin-top:auto;display:flex;justify-content:space-between;gap:16px;align-items:center;padding-top:14px;border-top:1px solid rgba(255,255,255,.12);font-size:24px;font-weight:700;color:rgba(247,248,252,.55);position:relative;z-index:1;line-height:1.3}

/* Coverage */
.coverage-hero{display:flex;align-items:center;gap:24px;padding:30px 36px}
.coverage-badge{flex:none;padding:14px 24px;border-radius:18px;font-size:29px;font-weight:900;letter-spacing:.03em;text-transform:uppercase}
.coverage-badge.complete{background:rgba(124,242,176,.16);color:#b9ffd6;border:1px solid rgba(124,242,176,.45)}
.coverage-badge.partial{background:rgba(255,184,77,.15);color:#ffd391;border:1px solid rgba(255,184,77,.45)}
.coverage-badge.limited{background:rgba(255,125,145,.14);color:#ffc1cb;border:1px solid rgba(255,125,145,.42)}
.coverage-hero-text{display:flex;flex-direction:column;gap:6px;min-width:0}
.coverage-hero-text b{font-size:34px;font-weight:900;color:#f7f8fc}
.coverage-hero-text span{font-size:26px;font-weight:600;color:rgba(247,248,252,.62);line-height:1.32}
.coverage-sources{display:grid;grid-template-columns:1fr 1fr;gap:20px}
.cov-source{padding:26px 32px;display:flex;flex-direction:column;gap:8px}
.cov-source-title{font-size:27px;font-weight:800;color:rgba(247,248,252,.82)}
.cov-source-big{font-size:72px;line-height:.95;font-weight:900;letter-spacing:-.04em;white-space:nowrap;color:var(--accent)}
.cov-source-big small{font-size:25px;font-weight:700;color:rgba(247,248,252,.55);margin-left:10px;letter-spacing:0}
.cov-source-meta{font-size:24px;font-weight:600;color:rgba(247,248,252,.58);line-height:1.35}
.metrics-card{padding:28px 34px;display:flex;flex-direction:column;gap:16px}
.metric-grid{display:grid;grid-template-columns:1fr 1fr;gap:14px 24px}
.metric-item{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 20px;border-radius:18px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.09);min-width:0}
.metric-name{font-size:25px;font-weight:800;color:rgba(247,248,252,.88);white-space:nowrap}
.metric-state{font-size:21px;font-weight:800;letter-spacing:.05em;text-transform:uppercase;white-space:nowrap}
.metric-state.available{color:#b9ffd6}
.metric-state.partial{color:#ffd391}
.metric-state.unavailable{color:rgba(247,248,252,.42)}
.warn-card{padding:24px 32px;display:flex;flex-direction:column;gap:14px}
.warn-list{display:flex;flex-wrap:wrap;gap:10px}
.warn-chip{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:21px;font-weight:600;padding:9px 16px;border-radius:12px;background:rgba(255,184,77,.11);border:1px solid rgba(255,184,77,.3);color:#ffe0ae;line-height:1.2}
.hash-line{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:21px;color:rgba(247,248,252,.42);overflow-wrap:anywhere}

/* Chrome overlay (not exported to PNG) */
#chrome{position:absolute;left:50%;top:0;transform:translateX(-50%);width:min(100vw,max(calc(100vh * 9 / 16),560px));height:100vh;display:flex;flex-direction:column;justify-content:space-between;padding:max(12px,env(safe-area-inset-top)) clamp(10px,2.4vw,26px) max(10px,env(safe-area-inset-bottom));pointer-events:none;z-index:20}
.progress{display:flex;gap:7px;pointer-events:auto;padding:4px 2px;flex:none}
.seg{position:relative;flex:1;height:22px;border:0;padding:0;margin:0;background:none;cursor:pointer;border-radius:8px}
.seg::before{content:"";position:absolute;left:0;right:0;top:9px;height:4px;border-radius:999px;background:rgba(255,255,255,.24)}
.fill{position:absolute;left:0;top:9px;height:4px;width:0%;border-radius:999px;background:#fff;pointer-events:none;box-shadow:0 0 10px rgba(255,255,255,.35)}
.seg.done .fill{opacity:.84}
.seg.current .fill{background:var(--accent,#b8ff3d);box-shadow:0 0 12px var(--accent,#b8ff3d)}
.seg:hover::before{background:rgba(255,255,255,.42)}
.seg:focus-visible,.ctl:focus-visible{outline:2px solid var(--accent,#b8ff3d);outline-offset:3px}
.controls{display:flex;flex-direction:column;align-items:center;gap:9px;pointer-events:none;flex:none}
.transport{display:flex;align-items:center;gap:10px;padding:6px 8px;border-radius:999px;background:rgba(7,9,20,.78);border:1px solid rgba(255,255,255,.15);box-shadow:0 10px 30px rgba(0,0,0,.35);pointer-events:auto;backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px)}
.utility{display:flex;align-items:center;justify-content:center;gap:8px;flex-wrap:wrap;pointer-events:auto}
.ctl{display:inline-flex;align-items:center;justify-content:center;gap:7px;border:1px solid rgba(255,255,255,.16);background:rgba(7,9,20,.78);color:#f7f8fc;cursor:pointer;border-radius:999px;font-weight:700;transition:background .16s ease,border-color .16s ease,transform .16s ease,opacity .16s ease;pointer-events:auto;backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px)}
.ctl:hover{background:rgba(28,34,64,.92);border-color:rgba(255,255,255,.3)}
.ctl:active{transform:scale(.96)}
.ctl:disabled{opacity:.32;cursor:default;transform:none}
.ctl.icon{width:44px;height:44px;padding:0;flex:none}
.ctl.primary{width:56px;height:56px;padding:0;border:0;background:linear-gradient(135deg,#b8ff3d,#7c5cff);color:#070915;flex:none;box-shadow:0 0 26px rgba(184,255,61,.22)}
.ctl.primary:hover{filter:brightness(1.07)}
.ctl.chipbtn{height:38px;padding:0 15px;font-size:14px;letter-spacing:.01em}
.ctl.accent{background:linear-gradient(135deg,rgba(184,255,61,.18),rgba(124,92,255,.26));border-color:rgba(184,255,61,.42)}
.ctl svg{width:22px;height:22px;display:block}
.ico{display:none}
#pauseBtn[data-state="playing"] .ico-pause{display:block}
#pauseBtn[data-state="paused"] .ico-play{display:block}
#pauseBtn[data-state="replay"] .ico-replay{display:block}
.sr-only{position:absolute!important;width:1px!important;height:1px!important;padding:0!important;margin:-1px!important;overflow:hidden!important;clip:rect(0,0,0,0)!important;white-space:nowrap!important;border:0!important}
#exportNote{font-size:12px;font-weight:600;color:rgba(255,255,255,.62);text-align:center;padding:0 8px;text-shadow:0 1px 4px rgba(0,0,0,.8);min-height:0}
#exportNote:empty{display:none}

/* Still / reduced motion */
#deck.still .reveal{opacity:1 !important;animation:none !important;transform:none !important}
#deck.still .slide *{animation:none !important;transition:none !important}
#deck.still .bar>i,#deck.still .mbar>i,#deck.still .mbar-track>i,#deck.still .wd-bar,#deck.still .tick i,#deck.still .sb-seg{transform:none !important}
#deck.still .orb{animation:none !important}
@media (prefers-reduced-motion: reduce){
  *,*::before,*::after{animation:none !important;transition:none !important;scroll-behavior:auto !important}
  .reveal{opacity:1 !important;transform:none !important}
  .bar>i,.mbar>i,.mbar-track>i,.wd-bar,.tick i,.sb-seg{transform:none !important}
}
@media (max-width:520px){
  .ctl.chipbtn{height:36px;padding:0 12px;font-size:13px}
  .ctl.icon{width:42px;height:42px}
  .ctl.primary{width:52px;height:52px}
  .transport{gap:8px}
  .utility{gap:6px}
}
`;
