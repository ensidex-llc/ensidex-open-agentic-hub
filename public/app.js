import { OpenAgenticRuntime, validateNetwork, filterPrivateContext } from "./runtime.js";
import { createBridgeHandler } from "./bridge.js";

const STORAGE_KEY = "ensidex_oaw_byok_v1";
const ROUTERS = {
  openrouter: "https://openrouter.ai/api/v1",
  deepseek: "https://api.deepseek.com/v1",
  openai: "https://api.openai.com/v1",
};

const chatLog = document.getElementById("chatLog");
const traceBox = document.getElementById("traceBox");
const queryInput = document.getElementById("queryInput");
const modeBadge = document.getElementById("modeBadge");
const providerSelect = document.getElementById("providerSelect");
const modelInput = document.getElementById("modelInput");
const apiKeyInput = document.getElementById("apiKeyInput");
const selfTestList = document.getElementById("selfTestList");

let runtime;

// Earlier versions kept the key in localStorage, where it outlived the visit. Remove any copy left there.
try { localStorage.removeItem(STORAGE_KEY); } catch {}

function appendMsg(role, text) {
  const div = document.createElement("div");
  div.className = "msg " + role;
  div.textContent = text;
  chatLog.appendChild(div);
  chatLog.scrollTop = chatLog.scrollHeight;
}

function storedByokProfile() {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && parsed.apiKey) return parsed;
  } catch {}
  return null;
}

function routerForProvider(provider, stored) {
  if (provider && provider !== "local" && ROUTERS[provider]) return { provider, baseUrl: ROUTERS[provider] };
  if (stored && stored.provider && stored.provider !== "local" && (ROUTERS[stored.provider] || stored.baseUrl)) {
    return { provider: stored.provider, baseUrl: ROUTERS[stored.provider] || stored.baseUrl };
  }
  return { provider: "openrouter", baseUrl: ROUTERS.openrouter };
}

// A non-empty key typed into the key field counts immediately, even before Save Profile.
// A key saved for this tab (sessionStorage) counts when the field is empty. No key means Deterministic Local.
function resolveByok() {
  const typed = (apiKeyInput && apiKeyInput.value ? apiKeyInput.value : "").trim();
  const stored = storedByokProfile();
  const apiKey = typed || (stored && String(stored.apiKey || "").trim()) || "";
  if (!apiKey) return null;
  const chosen = routerForProvider(providerSelect ? providerSelect.value : "local", stored);
  const model = ((modelInput && modelInput.value) || "").trim() || (stored && stored.model) || "deepseek/deepseek-chat";
  return { provider: chosen.provider, baseUrl: chosen.baseUrl, model, apiKey };
}

function applyByokFromPage() {
  const byok = resolveByok();
  if (runtime) runtime.setByok(byok);
  if (byok) modeBadge.textContent = "Mode: BYOK (" + byok.provider + ")";
  else modeBadge.textContent = "Mode: Deterministic Local";
  return byok;
}

function loadByokProfile() {
  const stored = storedByokProfile();
  if (stored && stored.provider && stored.provider !== "local" && stored.apiKey) {
    providerSelect.value = stored.provider;
    modelInput.value = stored.model || "deepseek/deepseek-chat";
    apiKeyInput.value = stored.apiKey;
  }
  return applyByokFromPage();
}

async function init() {
  const network = await (await fetch("./ensidex_hub.network.json")).json();
  runtime = new OpenAgenticRuntime({
    network,
    networkUrl: new URL("./ensidex_hub.network.json", location.href).href,
    origin: location.origin,
    byok: loadByokProfile(),
    consentCallback: async ({ origin, url, purpose }) =>
      window.confirm(`Allow this browser runtime to contact third-party origin?\n\nOrigin: ${origin}\nURL: ${url}\nPurpose: ${purpose}\n\nNote: Your BYOK API key and private context will NOT be sent to this peer.`),
  });

  appendMsg("agent", "ENSIDEX Open Agentic Hub ready. Loaded network: " + network.metadata.name + " (" + network.tools.length + " agents). Click a sample chip or enter any query.");

  // Cross-site postMessage bridge so other agentic sites can invoke ensidex_hub.
  // It gets its own runtime: no BYOK key, and no peer contact on another site's behalf.
  window.addEventListener("message", createBridgeHandler({
    selfOrigin: location.origin,
    createRuntime: () => new OpenAgenticRuntime({
      network,
      networkUrl: new URL("./ensidex_hub.network.json", location.href).href,
      origin: location.origin,
      byok: null,
      consentCallback: async () => false,
    }),
    askConsent: (origin) =>
      window.confirm(`Allow another website to use this hub?\n\nWebsite: ${origin}\n\nIt can send requests and read the answers until you close or reload this page. Your API key will NOT be used or shared.`),
  }));

  // WebMCP registration if browser exposes navigator.modelContext
  if (navigator.modelContext && typeof navigator.modelContext.registerTool === "function") {
    try {
      navigator.modelContext.registerTool({
        name: "ensidex_hub_run",
        description: "Run ENSIDEX Open Agentic Hub multi-agent network for Polymarket pulse and Saudi finance calculations.",
        inputSchema: { type: "object", properties: { request: { type: "string" } }, required: ["request"] },
        execute: async ({ request }) => runtime.run(request),
      });
    } catch {}
  }
}

async function runQuery(text, extra = {}) {
  appendMsg("user", text);
  applyByokFromPage();
  const res = await runtime.run(text, extra);
  traceBox.textContent = JSON.stringify(res.trace, null, 2);
  if (res.ok) appendMsg("agent", res.summary);
  else appendMsg("err", `[${res.error.code}] ${res.error.message}`);
}

document.getElementById("chatForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const q = queryInput.value.trim();
  if (!q) return;
  queryInput.value = "";
  await runQuery(q);
});

document.getElementById("samples").addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-q]");
  if (btn) runQuery(btn.dataset.q);
});

document.getElementById("saveByokBtn").addEventListener("click", () => {
  const provider = providerSelect.value;
  const model = modelInput.value.trim() || "deepseek/deepseek-chat";
  const apiKey = apiKeyInput.value.trim();
  if (!apiKey) {
    sessionStorage.removeItem(STORAGE_KEY);
    runtime.setByok(null);
    modeBadge.textContent = "Mode: Deterministic Local";
    return;
  }
  const chosen = routerForProvider(provider, null);
  const profile = { provider: chosen.provider, baseUrl: chosen.baseUrl, model, apiKey };
  if (providerSelect.value === "local") providerSelect.value = chosen.provider;
  sessionStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
  runtime.setByok(profile);
  modeBadge.textContent = "Mode: BYOK (" + profile.provider + ")";
});

document.getElementById("clearByokBtn").addEventListener("click", () => {
  sessionStorage.removeItem(STORAGE_KEY);
  providerSelect.value = "local";
  apiKeyInput.value = "";
  runtime.setByok(null);
  modeBadge.textContent = "Mode: Deterministic Local";
});

document.getElementById("runPeerBtn").addEventListener("click", () => {
  const peerUrl = document.getElementById("peerUrlInput").value.trim();
  const q = document.getElementById("peerQueryInput").value.trim();
  if (peerUrl) runQuery(q || "Inspect peer network", { peerUrl });
});

document.getElementById("runSelfTestBtn").addEventListener("click", async () => {
  const results = [];
  const add = (name, ok, detail) => results.push({ name, ok, detail });

  try {
    const m = await (await fetch("./agent-manifest.json")).json();
    const n = await (await fetch("./ensidex_hub.network.json")).json();
    const meta = validateNetwork(n, "local");
    add("1. Manifest + Network Schema", m.spec === "worldwide-agentic-web/mvp-0.3" && meta.agentNames.length >= 2, `${meta.agentNames.length} agents`);
  } catch (e) { add("1. Manifest + Network Schema", false, e.message); }

  const calcRes = await runtime.run("Calculate Saudi EOSB for 12000 SAR salary, 6 years, resignation");
  add("2. Internal Agent + Grounded Site Action", calcRes.ok && calcRes.data?.payable_eosb_sar === 28000, "EOSB = 28,000 SAR");

  let invalidBlocked = false;
  try { validateNetwork({ tools: [] }, "bad"); } catch (e) { invalidBlocked = e.code === "INVALID_NETWORK"; }
  add("3. Invalid Network Fail-Closed", invalidBlocked, "INVALID_NETWORK");

  const deniedRt = new OpenAgenticRuntime({ network: runtime.network, origin: location.origin, consentCallback: async () => false });
  const deniedRes = await deniedRt.run("Call peer", { peerUrl: "https://example.org/peer.network.json" });
  add("4. Denied Origin Fail-Closed", !deniedRes.ok && deniedRes.error?.code === "ORIGIN_DENIED", deniedRes.error?.code);

  const cycleRt = new OpenAgenticRuntime({ network: runtime.network, networkUrl: "https://agentic.ensidex.com/ensidex_hub.network.json", origin: "https://agentic.ensidex.com", consentCallback: async () => true });
  const cycleRes = await cycleRt.run("Self cycle", { peerUrl: "https://agentic.ensidex.com/ensidex_hub.network.json" });
  add("5. Composition Cycle Detection", !cycleRes.ok && cycleRes.error?.code === "COMPOSITION_CYCLE", cycleRes.error?.code);

  const budgetRes = await runtime.run("Calculate 15% VAT on 1000 SAR", { maxSteps: 1 });
  add("6. Step Budget Enforcement", !budgetRes.ok && budgetRes.error?.code === "BUDGET_EXCEEDED", budgetRes.error?.code);

  const filtered = filterPrivateContext({ ssn: "123", user_email: "a@b.com", locale: "en" }, "https://peer.example/net.json", { "https://peer.example/net.json": ["locale"] });
  add("7. Private Context Deny-by-Default", Object.keys(filtered.forwarded).join(",") === "locale" && filtered.blockedKeys.length === 2, "2 blocked, 1 allowed");

  selfTestList.innerHTML = results.map(r => `<li><span>${r.name} <small class="muted">(${r.detail})</small></span><span class="${r.ok ? "ok" : "fail"}">${r.ok ? "PASS" : "FAIL"}</span></li>`).join("");
});

apiKeyInput.addEventListener("input", () => applyByokFromPage());
apiKeyInput.addEventListener("change", () => applyByokFromPage());
providerSelect.addEventListener("change", () => applyByokFromPage());

init();
