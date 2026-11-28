// ERC-8004 registration file. agentId 10173's tokenURI on the Identity Registry points here,
// so updating this JSON updates the agent's public record without a transaction.
import { Hono } from "hono";
import { cfg } from "../lib/config.js";

export function createAgentCardApp() {
  const app = new Hono();
  app.get("/.well-known/agent-card.json", (c) => {
    const base = cfg.publicUrl();
    return c.json({
      type: "https://eips.ethereum.org/EIPS/eip-8004#registration-v1",
      name: "Recurra",
      description:
        "Recurring USDT payments on Celo. Recurra's agent charges each due billing period from the subscriber's own Altana smart wallet, under a session key that can only call RecurraBilling.pay, at most the plan price per period, until the agreed last period. The subscriber cancels by revoking the key in one transaction.",
      image: `${base}/logo.png`,
      services: [
        { name: "web", endpoint: `${base}/` },
        { name: "app", endpoint: `${cfg.appUrl()}/` },
      ],
      x402Support: false,
      active: true,
      supportedTrust: ["reputation"],
      registrations: cfg.agentId
        ? [{ agentId: Number(cfg.agentId), agentRegistry: `eip155:42220:${cfg.identityRegistry}` }]
        : [],
      contracts: [{ name: "RecurraBilling", chainId: 42220, address: cfg.billing }],
    });
  });
  return app;
}
