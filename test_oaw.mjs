import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { OpenAgenticRuntime, validateNetwork, filterPrivateContext } from "./public/runtime.js";
import { createBridgeHandler, isCallableOrigin, MAX_BRIDGE_REQUEST_CHARS } from "./public/bridge.js";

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

// --- postMessage bridge guard ---
function bridgeHarness({ consent = false } = {}) {
  const seen = { asked: [], modelCalls: 0, replies: [] };
  const handler = createBridgeHandler({
    selfOrigin: "https://agentic.ensidex.com",
    createRuntime: () => new OpenAgenticRuntime({
      network, origin: "https://agentic.ensidex.com", byok: null, consentCallback: async () => false,
      fetchImpl: async () => { seen.modelCalls++; throw new Error("no network expected"); },
    }),
    askConsent: async (origin) => { seen.asked.push(origin); return consent; },
  });
  const send = (origin, data) => handler({ origin, data, source: { postMessage: (m, target) => seen.replies.push({ m, target }) } });
  return { seen, send };
}
const vat = (requestId = "r1") => ({ type: "WWAW_INVOKE_ENSIDEX", requestId, request: "Calculate 15% VAT on 1000 SAR" });

await check("Bridge: unapproved origin is refused, asked once, and gets no result", async () => {
  const { seen, send } = bridgeHarness({ consent: false });
  await send("https://evil.example", vat());
  await send("https://evil.example", vat("r2"));
  assert.deepEqual(seen.asked, ["https://evil.example"]);
  assert.deepEqual(seen.replies.map(r => r.m.result.error.code), ["BRIDGE_ORIGIN_DENIED", "BRIDGE_ORIGIN_DENIED"]);
});

await check("Bridge: approved origin gets its answer, addressed to that origin only", async () => {
  const { seen, send } = bridgeHarness({ consent: true });
  await send("https://partner.example", vat());
  assert.equal(seen.replies[0].target, "https://partner.example");
  assert.equal(seen.replies[0].m.result.data.vat_sar, 150);
  assert.equal(seen.replies[0].m.requestId, "r1");
});

await check("Bridge: trusted ENSIDEX origin runs without a prompt", async () => {
  const { seen, send } = bridgeHarness();
  await send("https://calc.ensidex.com", vat());
  assert.equal(seen.asked.length, 0);
  assert.equal(seen.replies[0].m.result.ok, true);
});

await check("Bridge: opaque, http and look-alike origins are not trusted", async () => {
  assert.equal(isCallableOrigin("null"), false);
  assert.equal(isCallableOrigin("http://ensidex.com"), false);
  assert.equal(isCallableOrigin(""), false);
  const { seen, send } = bridgeHarness({ consent: false });
  await send("null", vat());
  await send("http://ensidex.com", vat());
  assert.equal(seen.replies.length, 0);
  await send("https://ensidex.com.evil.example", vat());
  assert.deepEqual(seen.asked, ["https://ensidex.com.evil.example"]);
});

await check("Bridge: never calls a model or a peer, even for a trusted origin", async () => {
  const { seen, send } = bridgeHarness();
  await send("https://ensidex.com", { type: "WWAW_INVOKE_ENSIDEX", request: "Run https://peer.example/a.network.json" });
  assert.equal(seen.replies[0].m.result.error.code, "ORIGIN_DENIED");
  assert.equal(seen.modelCalls, 0);
});

await check("Bridge: empty, oversized and non-string requests are rejected", async () => {
  const { seen, send } = bridgeHarness();
  for (const request of ["", "x".repeat(MAX_BRIDGE_REQUEST_CHARS + 1), { a: 1 }, undefined]) {
    await send("https://ensidex.com", { type: "WWAW_INVOKE_ENSIDEX", request });
  }
  assert.ok(seen.replies.length === 4 && seen.replies.every(r => r.m.result.error.code === "BRIDGE_INVALID_REQUEST"));
});

await check("Published files: six security headers, no inline styles or scripts, no persistent key storage", () => {
  const headers = fs.readFileSync(path.join(dir, "_headers"), "utf8");
  for (const h of ["Strict-Transport-Security", "Content-Security-Policy", "X-Frame-Options", "X-Content-Type-Options", "Referrer-Policy", "Permissions-Policy"]) assert.match(headers, new RegExp(`^  ${h}: `, "m"));
  const html = fs.readFileSync(path.join(dir, "index.html"), "utf8");
  assert.doesNotMatch(html, /\sstyle=|<script(?![^>]*\bsrc=)/);
  const app = fs.readFileSync(path.join(dir, "app.js"), "utf8");
  assert.doesNotMatch(app, /localStorage\.setItem|style=/);
});

console.log(`ALL_OAW_TESTS_PASS ${passed}/17`);
