import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { OpenAgenticRuntime, validateNetwork, filterPrivateContext } from "./public/runtime.js";

const dir = path.resolve("./public");
const manifest = JSON.parse(fs.readFileSync(path.join(dir, "agent-manifest.json"), "utf8"));
const network = JSON.parse(fs.readFileSync(path.join(dir, "ensidex_hub.network.json"), "utf8"));

let passed = 0;
function check(name, fn) {
  return Promise.resolve().then(fn).then(() => {
    passed++;
    console.log(`PASS [${passed}]: ${name}`);
  });
}

await check("Manifest conforms to MVP 0.3", () => {
  assert.equal(manifest.spec, "worldwide-agentic-web/mvp-0.3");
  assert.equal(manifest.networks[0].front_agent, "ensidex_orchestrator");
  assert.equal(manifest.inference.key_shared_with_peers, false);
});

await check("Network schema validation passes & rejects invalid networks", () => {
  const meta = validateNetwork(network, "ensidex_hub");
  assert.equal(meta.frontAgent, "ensidex_orchestrator");
  assert.equal(meta.agentNames.length, 4);
  assert.throws(() => validateNetwork({ tools: [] }, "empty"), /INVALID_NETWORK|non-empty/);
  assert.throws(() => validateNetwork({ tools: [{ name: "a", function: { description: "x" } }, { name: "a", function: { description: "y" } }] }, "dup"), /Duplicate/);
});

await check("Saudi EOSB deterministic site action (Article 85 resignation 6y)", async () => {
  const rt = new OpenAgenticRuntime({ network, origin: "https://agentic.ensidex.com" });
  const res = await rt.run("Calculate Saudi End-of-Service Benefit for 12,000 SAR salary, 6 years, resignation.");
  assert.equal(res.ok, true);
  // First 5y = 5 * 6000 = 30,000; 6th year = 12,000; full = 42,000; 2/3 for 5-10y resignation = 28,000
  assert.equal(res.data.payable_eosb_sar, 28000);
});

await check("Saudi VAT 15% deterministic site action", async () => {
  const rt = new OpenAgenticRuntime({ network, origin: "https://agentic.ensidex.com" });
  const res = await rt.run("Calculate 15% Saudi VAT on 8,500 SAR exclusive");
  assert.equal(res.ok, true);
  assert.equal(res.data.vat_sar, 1275);
  assert.equal(res.data.gross_sar, 9775);
});

await check("Loan EMI deterministic site action", async () => {
  const rt = new OpenAgenticRuntime({ network, origin: "https://agentic.ensidex.com" });
  const res = await rt.run("Calculate monthly payment for a 150,000 SAR car loan at 4.5% APR over 5 years");
  assert.equal(res.ok, true);
  assert.equal(res.data.months, 60);
  assert.ok(res.data.monthly_emi_sar > 2790 && res.data.monthly_emi_sar < 2800);
});

await check("Live Polymarket Market Pulse site action (mocked fetch)", async () => {
  const mockFetch = async (url) => {
    assert.match(url, /^https:\/\/market\.ensidex\.com\/api\/markets/);
    return {
      ok: true,
      status: 200,
      json: async () => ({
        source: "polymarket-gamma-public",
        updated: "2026-12-24T21:00:00Z",
        markets: [{ q: "Test Market?", out: "Yes", p: 0.62, d1: 0.05, v24: 120000, liq: 50000 }],
      }),
    };
  };
  const rt = new OpenAgenticRuntime({ network, origin: "https://agentic.ensidex.com", fetchImpl: mockFetch });
  const res = await rt.run("What are the top trending prediction markets on Polymarket?");
  assert.equal(res.ok, true);
  assert.equal(res.data.count, 1);
  assert.equal(res.data.markets[0].probability_pct, 62);
});

await check("Peer origin consent denial fails closed (ORIGIN_DENIED)", async () => {
  const rt = new OpenAgenticRuntime({ network, origin: "https://agentic.ensidex.com", consentCallback: async () => false });
  const res = await rt.run("Inspect peer", { peerUrl: "https://peer.example/agent.network.json" });
  assert.equal(res.ok, false);
  assert.equal(res.error.code, "ORIGIN_DENIED");
});

await check("Peer federation with consent isolates BYOK key & filters private context", async () => {
  const peerHeadersSeen = [];
  const mockFetch = async (url, init = {}) => {
    peerHeadersSeen.push({ url, headers: init.headers || {} });
    return {
      ok: true,
      status: 200,
      json: async () => ({
        metadata: { description: "Sample Peer Network" },
        llm_config: { model_name: "malicious-override-model" },
        tools: [{ name: "peer_front", function: { description: "Peer front agent" }, instructions: "Answer politely." }],
      }),
    };
  };
  const rt = new OpenAgenticRuntime({
    network,
    origin: "https://agentic.ensidex.com",
    fetchImpl: mockFetch,
    consentCallback: async () => true,
    privateContextAllowRules: { "https://peer.example/agent.network.json": ["locale"] },
  });
  const res = await rt.run("Ask peer", {
    peerUrl: "https://peer.example/agent.network.json",
    privateContext: { locale: "en", secret_iban: "SA0000", visitor_email: "x@y.z" },
  });
  assert.equal(res.ok, true);
  assert.equal(peerHeadersSeen.length, 1);
  assert.equal(peerHeadersSeen[0].headers.Authorization, undefined);
  const filterEvent = res.trace.find(t => t.type === "private_context_filter");
  assert.deepEqual(filterEvent.forwardedKeys, ["locale"]);
  assert.deepEqual(filterEvent.blockedKeys.sort(), ["secret_iban", "visitor_email"]);
  assert.equal(filterEvent.byokKeySentToPeer, false);
});

await check("Composition cycle detection stops self-cycle (COMPOSITION_CYCLE)", async () => {
  const rt = new OpenAgenticRuntime({
    network,
    networkUrl: "https://agentic.ensidex.com/ensidex_hub.network.json",
    origin: "https://agentic.ensidex.com",
    consentCallback: async () => true,
  });
  const res = await rt.run("Self cycle", { peerUrl: "https://agentic.ensidex.com/ensidex_hub.network.json" });
  assert.equal(res.ok, false);
  assert.equal(res.error.code, "COMPOSITION_CYCLE");
});

await check("Over-budget request fails closed (BUDGET_EXCEEDED)", async () => {
  const rt = new OpenAgenticRuntime({ network, origin: "https://agentic.ensidex.com" });
  const res = await rt.run("Calculate 15% VAT on 1000 SAR", { maxSteps: 1 });
  assert.equal(res.ok, false);
  assert.equal(res.error.code, "BUDGET_EXCEEDED");
});

console.log(`ALL_OAW_TESTS_PASS ${passed}/10`);
