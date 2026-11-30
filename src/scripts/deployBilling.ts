// Deploy RecurraBilling to Celo mainnet from the agent wallet and create the demo plans.
// Every transaction carries the ERC-8021 tag (vn_brief_agent + the Loops-assigned code).
//
//   (cd contracts && forge build)            # artifact: contracts/out/RecurraBilling.sol/RecurraBilling.json
//   npm run deploy:billing                   # dry run: checks, estimates, sends nothing
//   npm run deploy:billing -- --send         # deploys + creates the demo plans
//   npm run deploy:billing -- --plans-only   # (with BILLING_ADDRESS set) only creates missing demo plans
import { readFileSync } from "node:fs";
import {
  createPublicClient, createWalletClient, http, encodeAbiParameters, formatEther, isAddressEqual, concat,
  type Abi, type Address, type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { celo } from "viem/chains";
import { withAttribution, toDataSuffix, verifyTx } from "@celo/attribution-tags";
import { cfg, TOKENS } from "../lib/config.js";

const DEMO_PAYOUT = "0xd1AffC3b88E23bCBfF209b36267744f8e2035BFB" as Address;
const DEMO_PLANS = [
  { name: "0xTu Alpha", price: 1_000_000n, period: 1, description: "Monthly alpha notes from 0xTu. Demo plan for Recurra on Celo." },
  { name: "0xTu Alpha Weekly", price: 250_000n, period: 0, description: "Weekly alpha notes from 0xTu. Demo plan for Recurra on Celo." },
] as const; // period: 0 = Week, 1 = Month (RecurraBilling.Period)

const send = process.argv.includes("--send");
const plansOnly = process.argv.includes("--plans-only");

const artifact = JSON.parse(readFileSync("contracts/out/RecurraBilling.sol/RecurraBilling.json", "utf8")) as {
  abi: Abi;
  bytecode: { object: Hex };
};
const abi = artifact.abi;
const codes = cfg.appCodes();
const account = privateKeyToAccount(cfg.ownerKey());
if (!isAddressEqual(account.address, cfg.agentWallet)) throw new Error(`key is ${account.address}, not the agent wallet ${cfg.agentWallet}`);

const pub = createPublicClient({ chain: celo, transport: http(cfg.rpc) });
const wallet = createWalletClient({ account, chain: celo, transport: http(cfg.rpc) }).extend(withAttribution(codes));
const usdt = TOKENS.USDT.address;

/** forno is load-balanced: a node can lag the one that served the receipt by a block or two. */
async function readFresh<T>(read: () => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await read();
    } catch (e) {
      if (i >= 9) throw e;
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
}

async function checkTag(hash: Hex, what: string) {
  const t = await verifyTx({ client: pub, hash });
  const ok = t?.codes.includes(codes[1]) ?? false;
  console.log(`  ${what} tag: ${t?.codes.join(",") ?? "none"} ${ok ? "✅" : "❌"}`);
  if (!ok) throw new Error(`${what} is not tagged. Stop and fix it before sending anything else`);
}

const [balance, gasPrice] = await Promise.all([pub.getBalance({ address: account.address }), pub.getGasPrice()]);
console.log(`from     ${account.address} (${formatEther(balance)} CELO)`);
console.log(`tags     ${codes.join(",")}`);
console.log(`token    USDT ${usdt}`);

let billing = (process.env.BILLING_ADDRESS || "") as Address;

if (!plansOnly) {
  // Constructor args, then the ERC-8021 suffix: the constructor decodes only its one word.
  const initcode = concat([artifact.bytecode.object, encodeAbiParameters([{ type: "address" }], [usdt]), toDataSuffix(codes)]);
  const deployGas = await pub.estimateGas({ account, data: initcode });
  console.log(`deploy   ~${formatEther(deployGas * gasPrice)} CELO (gas ${deployGas})`);
  console.log(`plans    ${DEMO_PLANS.length} x ~${formatEther(250_000n * gasPrice)} CELO (estimate, 250k gas each)`);
  if (!send) {
    console.log("\nDry run only. Re-run with `-- --send`.");
    process.exit(0);
  }
  // sendTransaction (not deployContract) so the data is exactly initcode + suffix, sent once.
  const hash = await createWalletClient({ account, chain: celo, transport: http(cfg.rpc) }).sendTransaction({ data: initcode, to: null });
  console.log(`deploy tx ${hash}`);
  const r = await pub.waitForTransactionReceipt({ hash });
  if (r.status !== "success" || !r.contractAddress) throw new Error(`deploy failed: ${r.status}`);
  billing = r.contractAddress;
  console.log(`RecurraBilling ${billing}  (block ${r.blockNumber})`);
  await checkTag(hash, "deploy");
  const token = await readFresh(() => pub.readContract({ address: billing, abi, functionName: "token" }));
  if (!isAddressEqual(token as Address, usdt)) throw new Error(`token() = ${token}, expected USDT`);
} else if (!billing) {
  throw new Error("--plans-only needs BILLING_ADDRESS");
}

// Demo plans: create the ones that don't exist yet (by name, owned by the agent wallet).
const count = (await readFresh(() => pub.readContract({ address: billing, abi, functionName: "planCount" }))) as bigint;
const existing: string[] = [];
for (let i = 0n; i < count; i++) {
  const p = (await pub.readContract({ address: billing, abi, functionName: "getPlan", args: [i] })) as { owner: Address; name: string };
  if (isAddressEqual(p.owner, account.address)) existing.push(p.name);
}
for (const plan of DEMO_PLANS) {
  if (existing.includes(plan.name)) {
    console.log(`plan "${plan.name}" exists, skipped`);
    continue;
  }
  if (!send) {
    console.log(`would create "${plan.name}"`);
    continue;
  }
  const hash = await wallet.writeContract({
    address: billing,
    abi,
    functionName: "createPlan",
    args: [DEMO_PAYOUT, plan.price, plan.period, plan.name, plan.description],
  });
  const r = await pub.waitForTransactionReceipt({ hash });
  if (r.status !== "success") throw new Error(`createPlan "${plan.name}" failed`);
  console.log(`plan "${plan.name}" tx ${hash}`);
  await checkTag(hash, `createPlan "${plan.name}"`);
}
const after = (await readFresh(() => pub.readContract({ address: billing, abi, functionName: "planCount" }))) as bigint;
console.log(`\nplans on chain: ${after}. Set BILLING_ADDRESS=${billing} in .env and on Vercel.`);
console.log(`balance left: ${formatEther(await pub.getBalance({ address: account.address }))} CELO`);
