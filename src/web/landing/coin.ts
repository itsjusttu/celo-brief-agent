// The hero's line-art coin: a real 3D solid drawn as stacked contour slices (no three.js).
//
// The coin turns about its vertical axis. Its body is cut into horizontal sheets; seen from
// slightly above, painting the sheets bottom to top, each filled with the page colour, hides
// whatever is behind it. The marks are true vector paths lying on planes parallel to the faces:
// a plane projects to one affine matrix, so their edges stay smooth at every angle. Each mark is
// a short stack of such planes, and its top carries the same contour lines as the body.
//
// Pure maths, shared by the server (first frame, so the coin is there without JavaScript) and
// the browser (one frame per tick). Units: coin radius = 100.

const R = 100;
const HALF = 15; // half thickness
const BEVEL = 7; // the edge is rounded over this width
const RELIEF = 7; // how far the marks stand off the face
const PITCH = 0.44; // camera tilt, radians
export const SIN = Math.sin(PITCH);
export const COS = Math.cos(PITCH);
const LAYERS = [0, 0.5, 1]; // a mark's planes, face to top
const SLICES = 52;

// Edge-on, the coin is a full 100 tall above and below its centre.
export const VIEWBOX = "-102 -101 204 202";

export type Pt = [number, number];
const sliceY = (i: number) => -R + ((i + 0.5) * 2 * R) / SLICES;

// ---------- body ----------

/** Drops points that lie on a straight line (Ramer-Douglas-Peucker). */
export function simplify(pts: Pt[], tol: number): Pt[] {
  if (pts.length < 3) return pts;
  const [ax, ay] = pts[0], [bx, by] = pts[pts.length - 1];
  const len = Math.hypot(bx - ax, by - ay) || 1;
  let far = 0, at = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = Math.abs((by - ay) * pts[i][0] - (bx - ax) * pts[i][1] + bx * ay - by * ax) / len;
    if (d > far) [far, at] = [d, i];
  }
  if (far <= tol) return [pts[0], pts[pts.length - 1]];
  return [...simplify(pts.slice(0, at + 1), tol).slice(0, -1), ...simplify(pts.slice(at), tol)];
}

const halfThickness = (r: number) => {
  const over = Math.min(1, Math.max(0, (r - (R - BEVEL)) / BEVEL));
  return HALF * Math.sqrt(1 - over * over);
};

/** One sheet's outline as (x, z). Points crowd towards the ends, where the edge curves. */
function sheet(y: number): Pt[] {
  const w = Math.sqrt(R * R - y * y), n = 44;
  const front = simplify(
    Array.from({ length: n + 1 }, (_, i): Pt => {
      const x = w * Math.sin((i / n - 0.5) * Math.PI);
      return [x, halfThickness(Math.hypot(x, y))];
    }),
    0.08,
  );
  return [...front, ...front.slice(1, -1).reverse().map(([x, z]): Pt => [x, -z])];
}
const sheets = Array.from({ length: SLICES }, (_, i) => ({ y: sliceY(i), pts: sheet(sliceY(i)) }));

// ---------- marks ----------

/** A closed path through `pts` with its corners rounded. */
export function rounded(pts: Pt[], radius: number): string {
  const f = (n: number) => +n.toFixed(2);
  const part = pts.map((p, i) => {
    const towards = (q: Pt): Pt => {
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const k = Math.min(radius, len / 2) / len;
      return [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k];
    };
    const a = towards(pts[(i + pts.length - 1) % pts.length]), b = towards(pts[(i + 1) % pts.length]);
    return `${i ? "L" : "M"}${f(a[0])} ${f(a[1])}Q${f(p[0])} ${f(p[1])} ${f(b[0])} ${f(b[1])}`;
  });
  return part.join("") + "Z";
}

/** Front: the tugrik sign people write USD₮ with, as one outline. Not traced from any logo. */
function tugrik(): string {
  const bar = 46, stem = 10.5, top = 56, under = 37, foot = -58, reach = 34, slope = 0.36, half = 5.6;
  const at = (x: number, mid: number, side: number) => mid + slope * x + side * half;
  const right = (mid: number): Pt[] => [
    [stem, at(stem, mid, 1)], [reach, at(reach, mid, 1)], [reach, at(reach, mid, -1)], [stem, at(stem, mid, -1)],
  ];
  const left = (mid: number): Pt[] => [
    [-stem, at(-stem, mid, -1)], [-reach, at(-reach, mid, -1)], [-reach, at(-reach, mid, 1)], [-stem, at(-stem, mid, 1)],
  ];
  return rounded(
    [
      [-bar, top], [bar, top], [bar, under], [stem, under],
      ...right(8), ...right(-15),
      [stem, foot], [-stem, foot],
      ...left(-15), ...left(8),
      [-stem, under], [-bar, under],
    ],
    2.6,
  );
}

/** Back: Recurra's own mark, from the shapes of the logo (512-unit artboard). */
const logo = (...poly: Pt[]) => rounded(poly.map(([x, y]): Pt => [(x - 263) * 0.42, (256 - y) * 0.42]), 2.6);

type Mark = { id: string; body: string; fold: string };
const FRONT: Mark = { id: "mf", body: tugrik(), fold: "" };
const BACK: Mark = {
  id: "mb",
  body:
    logo([162, 118], [236, 118], [196, 394], [122, 394]) +
    logo([236, 118], [340, 118], [392, 196], [288, 196]) +
    logo([236, 274], [320, 274], [404, 394], [312, 394]),
  fold: logo([392, 196], [340, 274], [236, 274], [288, 196]),
};

/** The body's contour lines, continued across the top of a mark. */
const HATCH = sheets.filter(({ y }) => Math.abs(y) < 62).map(({ y }) => `M-64 ${y.toFixed(2)}H64`).join("");

// ---------- projection ----------

export type Frame = {
  /** Path data for every sheet of the body, bottom first. */
  sheets: string[];
  /** SVG matrices for the planes of each face's mark, face to top. */
  front: string[];
  back: string[];
  /** Which face is towards the viewer: draw it over the body, and the other one behind it. */
  facing: "front" | "back";
};

/** The coin turned by `angle` radians. */
export function coinFrame(angle: number): Frame {
  const c = Math.cos(angle), s = Math.sin(angle);
  // The marks sink into the faces as the coin turns edge-on, where bare planes would come apart.
  const t = Math.min(1, Math.abs(c) / 0.6), relief = RELIEF * t * t * (3 - 2 * t);
  // side = 1 for the front plane, -1 for the back one, whose x axis is mirrored so it reads
  // the right way round from behind.
  const plane = (side: 1 | -1) => (k: number) => {
    const z = HALF + relief * k;
    return `matrix(${[side * c, -side * s * SIN, 0, -COS, side * z * s, side * z * c * SIN].map((n) => n.toFixed(4)).join(" ")})`;
  };
  return {
    sheets: sheets.map(
      ({ y, pts }) =>
        `M${pts.map(([x, z]) => `${(x * c + z * s).toFixed(1)} ${(-y * COS + (z * c - x * s) * SIN).toFixed(1)}`).join("L")}Z`,
    ),
    front: LAYERS.map(plane(1)),
    back: LAYERS.map(plane(-1)),
    facing: c >= 0 ? "front" : "back",
  };
}

/** The resting pose: turned enough to show the coin's thickness. Also the reduced-motion frame. */
export const REST_ANGLE = -0.5;

/** Static SVG for the server. `--i` staggers the sheets when the page loads. */
export function coinSvg(angle = REST_ANGLE): string {
  const frame = coinFrame(angle);
  const face = (name: "front" | "back", m: Mark) => {
    const shape = `<path class="m" d="${m.body}"/>${m.fold && `<path class="m fold" d="${m.fold}"/>`}`;
    const top = `${shape}<path class="h" clip-path="url(#${m.id})" d="${HATCH}"/>`;
    const planes = frame[name].map((t, k) => `<g transform="${t}">${k === 0 ? '<circle class="rim" r="79"/>' : ""}${k === 2 ? top : shape}</g>`);
    return `<g class="face" data-face="${name}">${planes.join("")}</g>`;
  };
  const clip = (m: Mark) => `<clipPath id="${m.id}"><path d="${m.body}${m.fold}"/></clipPath>`;
  const faces = { front: face("front", FRONT), back: face("back", BACK) };
  const body = frame.sheets.map((d, i) => `<path class="s" style="--i:${i}" d="${d}"/>`).join("");
  const [behind, over] = frame.facing === "front" ? [faces.back, faces.front] : [faces.front, faces.back];
  return `<svg class="coin intro" viewBox="${VIEWBOX}" aria-hidden="true" focusable="false"><defs>${clip(FRONT)}${clip(BACK)}</defs>${behind}<g class="body">${body}</g>${over}</svg>`;
}
