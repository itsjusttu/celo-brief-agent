// The page's other line-art objects: a padlock, and a loop of arrows. Same pen and camera as the
// coin (coin.ts), but any shape: each solid is a formula (negative inside), cut into horizontal
// sheets. The sheets are painted bottom to top, so nearer ones hide what is behind them, and
// turning the solid about its vertical axis only moves points. No library, no images.
// This file runs on the server only; solid-view.ts is what the browser needs.
import { rounded, simplify, type Pt } from "./coin.js";
import { BODY_TOP, DIAL, SOLID_REST, hidden, keyholeMatrix, sheetPath, type Sheet } from "./solid-view.js";

type Formula = (x: number, y: number, z: number) => number;
export type SolidName = "lock" | "loop" | "broken";

const STEP = 3.6; // distance between sheets
const CELL = 2.4; // grid the outlines are traced on

/** Which cell edges an outline joins, by which corners are inside (marching squares). */
const JOIN: number[][] = [
  [], [3, 0], [0, 1], [3, 1], [1, 2], [3, 0, 1, 2], [0, 2], [3, 2],
  [2, 3], [2, 0], [0, 1, 2, 3], [2, 1], [1, 3], [1, 0], [0, 3], [],
];

function trace(f: (x: number, z: number) => number, halfX: number, halfZ: number): Pt[][] {
  const nx = Math.ceil((2 * halfX) / CELL), nz = Math.ceil((2 * halfZ) / CELL);
  const at = (i: number, j: number): Pt => [i * CELL - halfX, j * CELL - halfZ];
  const v: number[] = [];
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) v.push(f(...at(i, j)));
  const val = (i: number, j: number) => v[j * (nx + 1) + i];

  const next = new Map<number, number>(), point = new Map<number, Pt>();
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const join = JOIN[+(val(i, j) < 0) + 2 * +(val(i + 1, j) < 0) + 4 * +(val(i + 1, j + 1) < 0) + 8 * +(val(i, j + 1) < 0)];
      if (!join.length) continue;
      const corners: Pt[] = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]];
      // This cell's edges, numbered so that the neighbour sharing an edge uses the same number.
      const cell = 2 * (j * (nx + 1) + i), below = cell + 2 * (nx + 1);
      const edges = [cell, cell + 3, below, cell + 1];
      for (let k = 0; k < join.length; k += 2) {
        next.set(edges[join[k]], edges[join[k + 1]]);
        for (const e of [join[k], join[k + 1]]) {
          const a = corners[e], b = corners[(e + 1) % 4];
          const va = val(...a), t = va / (va - val(...b));
          const pa = at(...a), pb = at(...b);
          point.set(edges[e], [pa[0] + (pb[0] - pa[0]) * t, pa[1] + (pb[1] - pa[1]) * t]);
        }
      }
    }

  const outlines: Pt[][] = [];
  while (next.size) {
    const pts: Pt[] = [];
    let e: number | undefined = next.keys().next().value;
    while (e !== undefined && next.has(e)) {
      const to: number = next.get(e)!;
      next.delete(e);
      pts.push(point.get(e)!);
      e = to;
    }
    if (pts.length < 6) continue;
    const half = pts.length >> 1; // a closed outline is simplified as two halves
    outlines.push([
      ...simplify(pts.slice(0, half + 1), 0.09).slice(0, -1),
      ...simplify([...pts.slice(half), pts[0]], 0.09).slice(0, -1),
    ]);
  }
  return outlines;
}

function cut(f: Formula, yMin: number, yMax: number, halfX: number, halfZ: number, lift = false): Sheet[] {
  const sheets: Sheet[] = [];
  for (let y = yMin + STEP / 2; y < yMax; y += STEP) {
    const outlines = trace((x, z) => f(x, y, z), halfX, halfZ);
    if (outlines.length) sheets.push({ y, lift, outlines });
  }
  return sheets;
}

// ---------- shapes ----------

/** The lock's body: a rounded block with a raised dial, which the contour lines climb. */
const lockBody: Formula = (x, y, z) => {
  const r = 13;
  const a = Math.abs(x) - 64 + r, b = Math.abs(y + 41) - 53 + r, c = Math.abs(z) - 25 + r;
  const block = Math.hypot(Math.max(a, 0), Math.max(b, 0), Math.max(c, 0)) + Math.min(Math.max(a, b, c), 0) - r;
  const dial = Math.max(Math.hypot(x, y - DIAL.y) - DIAL.r - (DIAL.z - z) * 0.5, z - DIAL.z, -z);
  return Math.min(block, dial);
};

/** The shackle. Its left leg is short, so it comes free of the body when the shackle is raised. */
const lockShackle: Formula = (x, y, z) => {
  if (y > 46) return Math.hypot(Math.hypot(x, y - 46) - 37, z) - 10;
  if (x < 0 && y < BODY_TOP - 6) return 9;
  return Math.hypot(Math.abs(x) - 37, z) - 10;
};

/** The larger of the two, rounded where they meet, so edges do not turn jagged when cut. */
const softMax = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.max(a, b) + (h * h * k) / 4;
};

/** An arrow bent round the z axis, clockwise from angle `from` for `sweep` radians, then its head. */
function arrow(from: number, sweep: number): Formula {
  const R = 66, TUBE = 12, HEAD = 33, LENGTH = 50, SLANT = Math.hypot(HEAD, LENGTH), TAU = 2 * Math.PI;
  const to = from - sweep;
  const sx = R * Math.cos(from), sy = R * Math.sin(from), ex = R * Math.cos(to), ey = R * Math.sin(to);
  // The head follows the curve a little, not just its tangent.
  const tx = Math.sin(to - 0.3), ty = -Math.cos(to - 0.3);
  return (x, y, z) => {
    let turned = from - Math.atan2(y, x);
    turned -= Math.floor(turned / TAU) * TAU;
    const shaft = turned <= sweep ? Math.hypot(Math.hypot(x, y) - R, z) - TUBE : Math.hypot(x - sx, y - sy, z) - TUBE;
    const t = (x - ex) * tx + (y - ey) * ty;
    const off = Math.hypot(x - ex - t * tx, y - ey - t * ty, z);
    const cone = (off * LENGTH + (t - LENGTH) * HEAD) / SLANT;
    return Math.min(shaft, softMax(cone, -t, 9));
  };
}
const either = (f: Formula, g: Formula): Formula => (x, y, z) => Math.min(f(x, y, z), g(x, y, z));
const deg = Math.PI / 180;

const BUILD: Record<SolidName, () => Sheet[]> = {
  lock: () => [...cut(lockBody, -94, BODY_TOP, 66, 36), ...cut(lockShackle, -30, 94, 50, 13, true)],
  loop: () => cut(either(arrow(200 * deg, 118 * deg), arrow(20 * deg, 118 * deg)), -100, 100, 102, 31),
  broken: () => cut(arrow(152 * deg, 206 * deg), -100, 100, 102, 31),
};

/** The keyhole's outline on the dial, y up: a round hole over a widening slot. */
function keyhole(): string {
  const y = DIAL.y + 6, r = 9.5, gap = 0.5, n = 18;
  const ring = Array.from({ length: n + 1 }, (_, i): Pt => {
    const a = -Math.PI / 2 - gap - ((2 * Math.PI - 2 * gap) * i) / n;
    return [r * Math.cos(a), y + r * Math.sin(a)];
  });
  return rounded([...ring, [9, y - 26], [-9, y - 26]], 1.5);
}

// ---------- drawing ----------

const VIEWBOX: Record<SolidName, string> = {
  lock: "-84 -122 168 230",
  loop: "-102 -104 204 208",
  broken: "-102 -104 204 208",
};

/**
 * The finished solid at rest, as SVG. `--i` staggers the sheets. The browser reads the shape back
 * from here (solid-view.ts), hence data-y, and data-d for sheets that start hidden.
 */
function draw(name: SolidName): string {
  const body = BUILD[name]()
    .map((sheet, i) => {
      const d = sheetPath(sheet, sheet.y, SOLID_REST, 2);
      const shape = hidden(sheet, 0) ? `data-d="${d}"` : `d="${d}"`;
      return `<path class="s" style="--i:${i}" data-y="${+sheet.y.toFixed(2)}"${sheet.lift ? " data-lift" : ""} ${shape}/>`;
    })
    .join("");
  const mark = name === "lock" ? `<path class="m" transform="${keyholeMatrix(SOLID_REST)}" d="${keyhole()}"/>` : "";
  return `<svg class="wire" viewBox="${VIEWBOX[name]}" aria-hidden="true" focusable="false"><g class="body">${body}</g>${mark}</svg>`;
}

const drawn = new Map<SolidName, string>();
/** Each solid is cut and drawn once per server instance. */
export function solidSvg(name: SolidName): string {
  const svg = drawn.get(name) ?? draw(name);
  drawn.set(name, svg);
  return svg;
}
