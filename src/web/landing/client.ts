// Landing page behaviour (bundled to public/landing.js). Here: the hero's coin. Every full turn
// moves the highlight on the calendar strip one week, one charge. scroll.ts has the other sections.
import { coinFrame, REST_ANGLE } from "./coin.js";
import { plainHeader, startScroll, totals } from "./scroll.js";

const byId = (id: string) => document.getElementById(id);

const rail = byId("rail")!;
const marks = [...rail.querySelectorAll("li")];
let week = 0;
let playing = true;

function setWeek(n: number) {
  marks[week].classList.remove("on");
  week = n % marks.length;
  marks[week].classList.add("on");
  rail.style.setProperty("--at", String(week));
  // Only the number changes, so a translated sentence around it stays as it is.
  byId("count")!.textContent = String(week + 1);
  const pill = byId("pill")!;
  pill.classList.remove("hit");
  void pill.offsetWidth; // restart the animation
  pill.classList.add("hit");
}

function startCoin() {
  const coin = document.querySelector<SVGSVGElement>(".coin")!;
  const body = coin.querySelector(".body")!;
  const sheets = [...body.children];
  const face = (name: "front" | "back") => coin.querySelector(`[data-face=${name}]`)!;
  const faces = { front: face("front"), back: face("back") };
  let facing: "front" | "back" = "front"; // as the server drew it at REST_ANGLE

  const TURN = 10_000; // ms per turn = one billing period
  const FRAME = 1000 / 30; // 30 fps is plenty for a slow turn and kind to phones
  const INTRO = 1600; // the sheets build up and the mark appears first (see .intro in the styles)
  let visible = true, turned = 0, turns = 0, last = 0, raf = 0;

  // Slower when a face is towards the viewer, quicker when the coin is edge-on.
  const ease = (u: number) => u - Math.sin(4 * Math.PI * u) * 0.045;

  function draw(angle: number) {
    const frame = coinFrame(angle);
    frame.sheets.forEach((d, i) => sheets[i].setAttribute("d", d));
    for (const name of ["front", "back"] as const)
      frame[name].forEach((m, i) => faces[name].children[i].setAttribute("transform", m));
    if (frame.facing !== facing) {
      // The coin has turned past its edge: the other face now goes over the body.
      facing = frame.facing;
      body.before(faces[facing === "front" ? "back" : "front"]);
      body.after(faces[facing]);
    }
  }
  function tick(now: number) {
    raf = requestAnimationFrame(tick);
    const dt = now - last;
    if (dt < FRAME) return;
    last = now;
    turned += Math.min(dt, 100); // no jump after the tab was in the background
    if (Math.floor(turned / TURN) > turns) setWeek(week + 1), turns++;
    draw(REST_ANGLE + 2 * Math.PI * ease((turned % TURN) / TURN));
  }
  function update() {
    cancelAnimationFrame(raf);
    last = performance.now();
    if (playing && visible && !document.hidden && !coin.classList.contains("intro")) raf = requestAnimationFrame(tick);
  }

  const button = byId("motion")!;
  button.hidden = false;
  button.addEventListener("click", () => {
    playing = !playing;
    button.textContent = playing ? "Pause" : "Play";
    update();
    // The same button stops the other turning objects further down the page.
    document.documentElement.toggleAttribute("data-paused", !playing);
    document.dispatchEvent(new Event("pausechange"));
  });
  document.addEventListener("visibilitychange", update);
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    update();
  }).observe(coin);
  setTimeout(() => {
    coin.classList.remove("intro");
    update();
  }, INTRO);
}

// Reduced motion (see the script in page.ts): every section stays as the server drew it.
const motion = document.documentElement.classList.contains("motion");
totals(motion);
if (motion) {
  startCoin();
  startScroll();
} else plainHeader();
