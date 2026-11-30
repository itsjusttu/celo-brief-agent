// How the sliced solids (solid.ts) are projected and drawn. Shared by the server, which draws each
// one at rest, and the browser, which turns them. The browser never cuts a solid itself: a sheet's
// height and its drawn outline are enough to work out its shape again, so it reads them back from
// the server's SVG.
import { COS, SIN, type Pt } from "./coin.js";

/** One horizontal cut: closed outlines as (x, z). `lift` marks the part that can be raised. */
export type Sheet = { y: number; lift: boolean; outlines: Pt[][] };

/** The angle the server draws at. */
export const SOLID_REST = -0.5;
/** Top of the lock's body, and the raised dial that carries its keyhole. */
export const BODY_TOP = 12;
export const DIAL = { y: -40, r: 30, z: 33 };

/** Path data for one sheet, as seen when the solid is turned by `angle`. */
export function sheetPath({ outlines }: Sheet, y: number, angle: number, digits = 1): string {
  const c = Math.cos(angle), s = Math.sin(angle);
  const point = ([x, z]: Pt) => `${(x * c + z * s).toFixed(digits)} ${(-y * COS + (z * c - x * s) * SIN).toFixed(digits)}`;
  return outlines.map((pts) => `M${pts.map(point).join("L")}Z`).join("");
}

/** A raised sheet that is still inside the lock's body is not drawn. */
export const hidden = (sheet: Sheet, lift: number) => sheet.lift && sheet.y + lift < BODY_TOP;

/** Path data for every sheet, bottom first. `lift` raises the lock's shackle. */
export const solidFrame = (sheets: Sheet[], angle: number, lift = 0) =>
  sheets.map((sheet) => (hidden(sheet, lift) ? "" : sheetPath(sheet, sheet.y + (sheet.lift ? lift : 0), angle)));

/** Where the dial's face, which carries the keyhole, is at this angle. */
export function keyholeMatrix(angle: number): string {
  const c = Math.cos(angle), s = Math.sin(angle);
  return `matrix(${[c, -s * SIN, 0, -COS, DIAL.z * s, DIAL.z * c * SIN].map((n) => n.toFixed(4)).join(" ")})`;
}

/** The inverse of sheetPath(): the solid's sheets, from the paths the server drew at rest. */
export function readSheets(paths: SVGPathElement[]): Sheet[] {
  const c = Math.cos(SOLID_REST), s = Math.sin(SOLID_REST);
  return paths.map((path) => {
    const y = Number(path.dataset.y);
    const outlines = (path.dataset.d ?? path.getAttribute("d")!)
      .split("Z")
      .filter(Boolean)
      .map((outline) =>
        outline
          .slice(1)
          .split("L")
          .map((p): Pt => {
            const [across, down] = p.split(" ").map(Number);
            const depth = (down + y * COS) / SIN;
            return [across * c - depth * s, across * s + depth * c];
          }),
      );
    return { y, lift: "lift" in path.dataset, outlines };
  });
}
