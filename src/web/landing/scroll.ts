// Scroll effects below the hero (bundled into public/landing.js). docs/EFFECTS.md lists them.
//
// One loop: a scroll or resize wakes it, it eases every visible scene towards its scroll position,
// and it stops when nothing moves any more. Scenes only change transforms, opacity and custom
// properties. The line-art solids turn at 30 fps, and only while they are on screen.
import { keyholeMatrix, readSheets, solidFrame, SOLID_REST, type Sheet } from "./solid-view.js";

const all = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document) => [...root.querySelectorAll<T>(sel)];
const one = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector<T>(sel)!;
const clamp = (n: number) => Math.min(1, Math.max(0, n));
/** How far p is between a and b, 0 to 1. */
const part = (p: number, a: number, b: number) => clamp((p - a) / (b - a));
const easeOut = (t: number) => 1 - (1 - t) ** 3;

/** Calls `run` once, when the element scrolls into view. */
function onceSeen(els: Iterable<Element>, run: (el: HTMLElement) => void, threshold = 0.2) {
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries)
        if (e.isIntersecting) {
          io.unobserve(e.target);
          run(e.target as HTMLElement);
        }
    },
    { threshold },
  );
  for (const el of els) io.observe(el);
}

// ---------- header ----------

/** Compact once the page has scrolled, dark while a dark panel is under it, and measured for the styles. */
function header(isDark: () => boolean) {
  const hd = one(".hd");
  new ResizeObserver(() => document.documentElement.style.setProperty("--hdh", `${hd.offsetHeight}px`)).observe(hd);
  // While the hero's own buttons are on screen below the header, phones hide the header's copies (styles.ts).
  const go = document.querySelector(".hero .go");
  if (go) new IntersectionObserver(([e]) => hd.classList.toggle("go-seen", e.isIntersecting), { rootMargin: "-64px 0px 0px 0px" }).observe(go);
  const update = () => {
    hd.classList.toggle("mini", scrollY > 24);
    hd.classList.toggle("dark", isDark());
  };
  return update;
}

// ---------- solids ----------

type Turning = { angle: (t: number) => number; lift?: () => number };

/** Turns a solid while it is on screen and the page's motion is not paused. */
function turn(svg: SVGSVGElement, how: Turning) {
  const paths = all<SVGPathElement>(".s", svg);
  let sheets: Sheet[] | undefined; // read from the server's drawing before the first redraw
  const mark = svg.querySelector(".m");
  let visible = false, raf = 0, last = 0, t = 0;
  const draw = () => {
    const angle = how.angle(t);
    sheets ??= readSheets(paths);
    solidFrame(sheets, angle, how.lift?.()).forEach((d, i) => paths[i].setAttribute("d", d));
    mark?.setAttribute("transform", keyholeMatrix(angle));
  };
  const tick = (now: number) => {
    raf = requestAnimationFrame(tick);
    const dt = now - last;
    if (dt < 1000 / 30) return;
    last = now;
    t += Math.min(dt, 100) / 1000;
    draw();
  };
  const update = () => {
    cancelAnimationFrame(raf);
    last = performance.now();
    if (visible && !document.hidden && document.documentElement.dataset.paused === undefined) raf = requestAnimationFrame(tick);
  };
  new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    update();
  }).observe(svg);
  document.addEventListener("visibilitychange", update);
  document.addEventListener("pausechange", update);
}

// ---------- scenes ----------

type Scene = {
  el: HTMLElement;
  /** `p`: 0 when the section reaches the top of the screen, 1 when it lets go. `enter`: 0 to 1 while it comes in. */
  draw: (p: number, enter: number) => void;
  p: number;
  enter: number;
  /** It was on screen in the last frame. */
  live: boolean;
};

function whyScene(el: HTMLElement) {
  const inks = all(".ink", el), pin = one(".pin", el), markers = all(".edge i", el);
  const months = all(".hand li", el), strip = one(".hand", el);
  const sheets = all<SVGPathElement>(".wire .s", el);
  const length = inks.map((s) => s.textContent!.length), total = length.reduce((a, b) => a + b);
  strip.classList.add("wait");
  turn(one<SVGSVGElement>(".wire", el), { angle: (t) => SOLID_REST + t * 0.3 });
  let shown = sheets.length;
  return (p: number, enter: number) => {
    // Starts a little before the section is pinned and leaves time to read at the end.
    const q = clamp((enter - 0.75) * 0.4 + part(p, 0, 0.86) * 0.9);
    let before = 0;
    inks.forEach((ink, i) => {
      ink.style.setProperty("--p", part(q, before / total, (before + length[i]) / total).toFixed(4));
      before += length[i];
    });
    for (const m of markers) m.style.transform = `translateY(${((0.12 + 0.76 * p) * pin.offsetHeight).toFixed(1)}px)`;
    months.forEach((li, i) => li.classList.toggle("on", q > (i + 0.6) / months.length));
    const n = Math.round(sheets.length * (0.15 + 0.85 * q));
    for (let i = Math.min(n, shown); i < Math.max(n, shown); i++) sheets[i].style.opacity = i < n ? "1" : "0";
    shown = n;
  };
}

function nightScene(el: HTMLElement) {
  const sky = one(".sky", el), panel = one(".panel", el), answer = one(".answer", el), tag = one(".tag", el);
  const [first, second] = all(".words span", el);
  const floats = all("[data-float]", sky);
  const amounts = floats.map((f) => f.querySelector<HTMLElement>("[data-amount]"));
  let from: [number, number][] = [];
  const measure = () => {
    // Where each one starts: on its way out from the middle of the screen, but clear of the words.
    // Where they are stacked (phones) they only move a little, so they never cross each other.
    const words = one(".words", sky), gap = 8, stacked = innerWidth <= 720;
    from = floats.map((f) => {
      const above = f.offsetTop < words.offsetTop;
      const room = above ? words.offsetTop - f.offsetTop - f.offsetHeight - gap : words.offsetTop + words.offsetHeight + gap - f.offsetTop;
      const y = stacked ? (above ? 12 : -12) : (sky.offsetHeight / 2 - f.offsetTop - f.offsetHeight / 2) * 0.55;
      return [(sky.offsetWidth / 2 - f.offsetLeft - f.offsetWidth / 2) * 0.4, above ? Math.min(y, Math.max(0, room)) : Math.max(y, Math.min(0, room))];
    });
  };
  measure();
  new ResizeObserver(measure).observe(sky);
  const state = { dark: 1 };
  const draw = (p: number, enter: number) => {
    const out = part(p, 0.6, 0.72);
    state.dark = 1 - part(p, 0.64, 0.8);
    panel.style.setProperty("--i", part(enter, 0.4, 1).toFixed(4));
    panel.style.opacity = state.dark.toFixed(3);
    const a = part(enter, 0.55, 0.95), b = part(p, 0.04, 0.16);
    first.style.cssText = `opacity:${a};transform:translateY(${(1 - easeOut(a)) * 40}px)`;
    second.style.cssText = `opacity:${b};transform:translateY(${(1 - easeOut(b)) * 40}px)`;
    sky.style.opacity = (1 - out).toFixed(3);
    sky.style.visibility = out === 1 ? "hidden" : "";
    tag.style.opacity = part(p, 0.2, 0.3).toFixed(3);
    floats.forEach((f, i) => {
      // Every second one starts later, and each keeps drifting at its own pace.
      const start = 0.08 + ((i * 3) % floats.length) * 0.035;
      const t = part(p, start, start + 0.2), e = easeOut(t);
      const drift = (0.35 - p) * (8 + (i % 3) * 6);
      f.style.opacity = part(t, 0.15, 0.7).toFixed(3);
      f.style.transform = `translate(${(from[i][0] * (1 - e)).toFixed(1)}px,${(from[i][1] * (1 - e) + drift * e).toFixed(1)}px) scale(${(0.7 + 0.3 * e).toFixed(3)})`;
      const amount = amounts[i];
      if (amount) {
        const full = amount.dataset.amount!;
        const text = `−${(Number(full) * e).toFixed(full.split(".")[1]?.length ?? 0)} USDT`;
        if (amount.textContent !== text) amount.textContent = text;
      }
    });
    const c = part(p, 0.69, 0.82);
    answer.style.cssText = `opacity:${c};visibility:${c ? "visible" : "hidden"};transform:translateY(${((1 - easeOut(c)) * 48).toFixed(1)}px)`;
  };
  return { draw, state };
}

function howScene(el: HTMLElement) {
  const frame = one(".frame", el), steps = all(".steps li", el), key = one("[data-scramble]", frame);
  let step = 0, lift = 26, side = 0.5;
  turn(one<SVGSVGElement>(".wire", frame), {
    angle: (t) => {
      // The shackle drops when the key is granted; from step to step the lock turns the other way.
      lift += ((step === 1 ? 26 : 0) - lift) * 0.14;
      side += ((step === 2 ? -0.55 : 0.5) - side) * 0.07;
      return side + Math.sin(t * 0.9) * 0.16;
    },
    lift: () => lift,
  });
  return () => {
    // The step nearest the reading line: the middle of what is left beside or below the padlock.
    const beside = getComputedStyle(one(".duo", el)).display === "grid";
    const line = beside ? innerHeight * 0.5 : innerHeight * 0.68;
    let next = 1;
    steps.forEach((li, i) => {
      if (li.getBoundingClientRect().top < line) next = i + 1;
    });
    if (next === step) return;
    if (next === 2 && step === 1) scramble(key);
    step = next;
    frame.dataset.step = String(step);
    steps.forEach((li, i) => li.classList.toggle("on", i + 1 === step));
  };
}

// ---------- small effects ----------

/** Random characters that settle, left to right, into the real value. */
function scramble(el: HTMLElement) {
  const text = (el.dataset.text ??= el.textContent!);
  const start = performance.now();
  const step = (now: number) => {
    const done = Math.floor((text.length * (now - start)) / 900);
    el.textContent =
      text.slice(0, done) + text.slice(done).replace(/[0-9a-z]/gi, () => "0123456789abcdef"[(Math.random() * 16) | 0]);
    if (done < text.length) requestAnimationFrame(step);
    else el.textContent = text;
  };
  requestAnimationFrame(step);
}

type Totals = { block: number; subscribers: number; charges: number; collectedUsdt: string };

/** Loads the contract's totals shortly before they come into view, then counts up to them. */
export function totals(animate: boolean) {
  const card = document.getElementById("stats")!;
  const cell = (name: string) => one(`[data-stat=${name}]`, card);
  const fail = () => (one(".failed", card).hidden = false);

  async function load(tries = 5): Promise<Totals> {
    const r = await fetch("/api/stats").catch(() => null);
    if (r?.ok) return r.json();
    if (tries <= 1) throw new Error("totals unavailable");
    await new Promise((done) => setTimeout(done, 4000));
    return load(tries - 1);
  }
  function show(s: Totals) {
    const decimals = Number(s.collectedUsdt) === 0 ? 0 : Math.max(2, s.collectedUsdt.split(".")[1]?.length ?? 0);
    const values: [name: string, value: number, decimals: number][] = [
      ["subscribers", s.subscribers, 0], ["collected", Number(s.collectedUsdt), decimals], ["charges", s.charges, 0], ["block", s.block, 0],
    ];
    const text = (value: number, digits: number) =>
      value.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
    const longest = Math.max(3, ...values.slice(0, 3).map(([, value, digits]) => text(value, digits).length));
    one("dl", card).style.setProperty("--n", String(longest));
    const write = (t: number) => {
      for (const [name, value, digits] of values) cell(name).textContent = text(value * t, digits);
    };
    if (!animate) return write(1);
    onceSeen([card], () => {
      const start = performance.now();
      const step = (now: number) => {
        const t = clamp((now - start) / 1800);
        write(easeOut(t));
        if (t < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }, 0.35);
  }
  const near = new IntersectionObserver(
    ([e]) => {
      if (!e.isIntersecting) return;
      near.disconnect();
      load().then(show, fail);
    },
    { rootMargin: "900px 0px" },
  );
  near.observe(card);
}

// ---------- start ----------

export function startScroll() {
  const seen = (el: HTMLElement) => {
    el.classList.add("in");
    // By now it has appeared: headings drop their mask, cards only answer to hover.
    setTimeout(() => el.classList.add("done"), 1500);
  };
  onceSeen([...all(".wipe"), ...all(".ledger [data-in]")], seen, 0.4);
  onceSeen([one(".frame"), one(".yellow"), ...all(".card")], seen);
  onceSeen(all(".ledger [data-scramble]"), scramble, 1);

  const scene = (name: string, draw: Scene["draw"]): Scene => ({ el: one(`[data-scene=${name}]`), draw, p: 0, enter: 0, live: false });
  const el = (name: string) => one(`[data-scene=${name}]`);
  const night = nightScene(el("night"));
  const how = howScene(el("how"));
  const endPanel = one(".panel", el("end"));
  turn(one<SVGSVGElement>(".wire", el("end")), { angle: (t) => SOLID_REST + t * 0.35 });
  const scenes = [
    scene("why", whyScene(el("why"))),
    scene("night", night.draw),
    scene("how", how),
    scene("end", (_p, enter) => endPanel.style.setProperty("--i", part(enter, 0.35, 0.95).toFixed(4))),
  ];

  const LINE = 28; // the middle of the compact header
  const updateHeader = header(() => {
    const n = el("night").getBoundingClientRect();
    return (n.top <= LINE && n.bottom > LINE && night.state.dark > 0.5) || el("end").getBoundingClientRect().top <= LINE;
  });

  let raf = 0, last = 0, started = false; // the first frame draws every scene
  function frame(now: number) {
    raf = 0;
    const dt = Math.min(now - last, 50);
    last = now;
    // Wheels scroll in jumps; easing towards the position hides them. Touch feels immediate.
    const k = 1 - Math.exp(-dt / 70);
    const vh = document.documentElement.clientHeight;
    let moving = false;
    for (const s of scenes) {
      const r = s.el.getBoundingClientRect();
      const first = !started;
      if (!first && (r.top > vh || r.bottom < 0)) {
        s.live = false;
        continue;
      }
      const pin = s.el.querySelector<HTMLElement>(":scope>.pin");
      const p = clamp(-r.top / Math.max(1, r.height - (pin?.offsetHeight ?? vh)));
      const enter = clamp((vh - r.top) / Math.min(vh, r.height));
      const jump = !s.live;
      s.p = jump || Math.abs(p - s.p) < 0.0004 ? p : s.p + (p - s.p) * k;
      s.enter = jump || Math.abs(enter - s.enter) < 0.0004 ? enter : s.enter + (enter - s.enter) * k;
      if (s.p !== p || s.enter !== enter) moving = true;
      s.live = true;
      s.draw(s.p, s.enter);
    }
    started = true;
    updateHeader();
    if (moving) raf = requestAnimationFrame(frame);
  }
  const wake = () => {
    if (raf) return;
    last = performance.now() - 16;
    raf = requestAnimationFrame(frame);
  };
  addEventListener("scroll", wake, { passive: true });
  addEventListener("resize", wake);
  wake();
}

/** Reduced motion: no effects, but the header still follows what is under it. */
export function plainHeader() {
  const dark = all(".night .sky,.end");
  const update = header(() => dark.some((d) => { const r = d.getBoundingClientRect(); return r.top <= 28 && r.bottom > 28; }));
  addEventListener("scroll", update, { passive: true });
  update();
}
