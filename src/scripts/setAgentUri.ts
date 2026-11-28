// Point ERC-8004 agent AGENT_ID at a new agent card URL (Identity Registry setAgentURI), from the
// agent wallet, tagged with ERC-8021.
//
//   npm run set:agent-uri -- https://recurra.pro/.well-known/agent-card.json          -> dry run
//   npm run set:agent-uri -- https://recurra.pro/.well-known/agent-card.json --send   -> sends
import { createPublicClient, createWalletClient, http, parseAbi, formatEther, encodeFunctionData, isAddressEqual } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { celo } from "viem/chains";
import { withAttribution, toDataSuffix } from "@celo/attribution-tags";
import { cfg } from "../lib/config.js";

const abi = parseAbi([
  "function setAgentURI(uint256 agentId, string newURI)",
  "function tokenURI(uint256 tokenId) view returns (string)",
  "function ownerOf(uint256 tokenId) view returns (address)",
  "event URIUpdated(uint256 agentId, string newURI, address updatedBy)",
]);
const newUri = process.argv.find((a) => a.startsWith("https://"));
const send = process.argv.includes("--send");
if (!newUri) throw new Error("usage: npm run set:agent-uri -- https://<host>/.well-known/agent-card.json [--send]");
if (!cfg.agentId) throw new Error("AGENT_ID missing");
const agentId = BigInt(cfg.agentId);

const codes = cfg.appCodes();
const account = privateKeyToAccount(cfg.ownerKey());
if (!isAddressEqual(account.address, cfg.agentWallet)) throw new Error(`key is ${account.address}, not the agent wallet ${cfg.agentWallet}`);
const pub = createPublicClient({ chain: celo, transport: http(cfg.rpc) });
const wallet = createWalletClient({ account, chain: celo, transport: http(cfg.rpc) }).extend(withAttribution(codes));

const owner = await pub.readContract({ address: cfg.identityRegistry, abi, functionName: "ownerOf", args: [agentId] });
if (!isAddressEqual(owner, account.address)) throw new Error(`agent ${agentId} is owned by ${owner}, not the agent wallet`);
const current = await pub.readContract({ address: cfg.identityRegistry, abi, functionName: "tokenURI", args: [agentId] });

// The registry should only ever point at a card that is reachable and is this agent's.
const res = await fetch(newUri).catch(() => null);
const card = res?.ok ? ((await res.json()) as { registrations?: { agentId: number }[] }) : null;
if (!card) throw new Error(`agent card not reachable at ${newUri} (${res?.status ?? "network error"})`);
if (!card.registrations?.some((r) => BigInt(r.agentId) === agentId)) throw new Error(`card at ${newUri} does not list agentId ${agentId}`);

const data = (encodeFunctionData({ abi, functionName: "setAgentURI", args: [agentId, newUri] }) + toDataSuffix(codes).slice(2)) as `0x${string}`;
const [gas, gasPrice, balance] = await Promise.all([
  pub.estimateGas({ account, to: cfg.identityRegistry, data }),
  pub.getGasPrice(),
  pub.getBalance({ address: account.address }),
]);
console.log(`agent    ${agentId} (owner ${owner}, balance ${formatEther(balance)} CELO)`);
console.log(`current  ${current}`);
console.log(`new      ${newUri}`);
console.log(`tags     ${codes.join(",")}`);
console.log(`cost     ~${formatEther(gas * gasPrice)} CELO (gas ${gas})`);
if (current === newUri) {
  console.log("Already set, nothing to do.");
  process.exit(0);
}
if (!send) {
  console.log("\nDry run only. Re-run with `--send`.");
  process.exit(0);
}
const hash = await wallet.writeContract({ address: cfg.identityRegistry, abi, functionName: "setAgentURI", args: [agentId, newUri] });
console.log("tx", hash);
const r = await pub.waitForTransactionReceipt({ hash });
console.log("status", r.status, "block", r.blockNumber);
