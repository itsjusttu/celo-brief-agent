// Local CLI: run one charging pass to completion (same claims and contract checks as the cron,
// so it cannot double-charge).   npm run charge:once
import { runChargeBatch } from "../agent/charger.js";

let after: number | undefined;
for (;;) {
  const r = await runChargeBatch({ budgetMs: 10 * 60_000, startAfter: after });
  console.log(`processed=${r.processed} charged=${r.charged} remaining=${r.remaining} ${r.ms}ms`);
  if (r.remaining === 0 || r.lastId === undefined) break;
  after = r.lastId;
}
