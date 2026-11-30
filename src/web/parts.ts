// Markup used both by the server (first paint) and by the browser code: icons and loading
// placeholders. Keep it free of Node and DOM code.

const icon = (d: string) => `<svg class="ic" viewBox="0 0 20 20" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>`;

export const ICON = {
  dashboard: icon("M2 17.2h16M5 17V11M10 17V3.5M15 17V8"),
  plans: icon("M2.8 4h10.4l4 4v8H6.8l-4-4zM7 8.5h4M9 12h5"), // a ticket, like the panels
  subscriptions: icon("M3.5 10a6.5 6.5 0 0 1 11-4.7L17 7.6M17 3.4v4.2h-4.2M16.500 10a6.500 6.500 0 0 1-11 4.700L3 12.400M3 16.600v-4.200h4.200"),
  profile: icon("M10 10.400a3.400 3.400 0 1 0 0-6.800 3.400 3.400 0 0 0 0 6.800zM3.500 17.200c.6-3 3.200-4.600 6.500-4.600s5.900 1.600 6.500 4.600"),
  help: icon("M10 17.600a7.600 7.600 0 1 0 0-15.200 7.600 7.600 0 0 0 0 15.200zM7.700 8.100a2.300 2.300 0 1 1 3.500 2c-.8.500-1.200.9-1.200 1.800M10 13.400v1.400"),
  copy: icon("M7.500 7.500h9v9h-9zM12.500 7.500v-4h-9v9h4"),
  check: icon("M4 10.600l4 4L16 5.700"),
  cross: icon("M5 5l10 10M15 5L5 15"),
  out: icon("M6 14l8-8M7.500 6H14v6.500"),
  refresh: icon("M16.500 10a6.500 6.500 0 1 1-2-4.700L17 7.600M17 3.400v4.200h-4.200"),
};

const bone = (width: string, height: string) => `<span class="bone" style="width:${width};height:${height}"></span>`;
const loading = `<p class="vh" role="status">Loading…</p>`;

/** Grey blocks in the shape of what is loading. The page title stays real text. */
export function skeleton(page: "app" | "checkout", title = ""): string {
  if (page === "checkout")
    return `${loading}<div class="co-grid" aria-hidden="true">
      <div class="ticket mossy">${bone("30%", "12px")}${bone("80%", "40px")}${bone("60%", "18px")}${bone("45%", "64px")}</div>
      <div class="flow"><div class="box">${bone("40%", "26px")}${bone("100%", "48px")}${bone("100%", "72px")}${bone("100%", "72px")}</div>
      <div class="box">${bone("30%", "26px")}${bone("55%", "44px")}</div></div></div>`;
  const row = `<div class="box">${bone("45%", "26px")}${bone("25%", "14px")}${bone("100%", "50px")}</div>`;
  return `${title ? `<h1>${title}</h1>` : ""}${loading}<div class="stack" aria-hidden="true">${row}${row}</div>`;
}
