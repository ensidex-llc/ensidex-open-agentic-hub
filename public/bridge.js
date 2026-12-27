// Cross-site postMessage bridge guard for the ENSIDEX Open Agentic Hub.
// MIT License — ENSIDEX Team
//
// Rules, all fail-closed:
//  - Only top-level https origins can call. Opaque ("null") and http origins are refused.
//  - An origin outside the trusted list runs only after the visitor approves it for this session.
//  - The bridge runs on its own runtime, which never holds the visitor's API key and never contacts peers.
//  - One request at a time per origin, with a bounded size. Replies go to the exact calling origin.

export const TRUSTED_BRIDGE_ORIGINS = Object.freeze([
  "https://ensidex.com",
  "https://www.ensidex.com",
  "https://market.ensidex.com",
  "https://calc.ensidex.com",
]);

export const MAX_BRIDGE_REQUEST_CHARS = 2000;
const MAX_REQUEST_ID_CHARS = 128;

export function isCallableOrigin(origin) {
  if (typeof origin !== "string") return false;
  try {
    const url = new URL(origin);
    return url.protocol === "https:" && url.origin === origin;
  } catch {
    return false;
  }
}

function safeRequestId(id) {
  if (typeof id === "number" && Number.isFinite(id)) return id;
  if (typeof id === "string" && id.length <= MAX_REQUEST_ID_CHARS) return id;
  return null;
}

export function createBridgeHandler({ createRuntime, askConsent, selfOrigin, trustedOrigins = TRUSTED_BRIDGE_ORIGINS }) {
  const trusted = new Set(trustedOrigins);
  const decisions = new Map(); // origin -> Promise<boolean>, kept for this page session only
  const busy = new Set();

  return async function onMessage(ev) {
    const msg = ev.data;
    if (!msg || typeof msg !== "object" || msg.type !== "WWAW_INVOKE_ENSIDEX") return;
    const origin = ev.origin;
    if (!isCallableOrigin(origin) && origin !== selfOrigin) return;

    const requestId = safeRequestId(msg.requestId);
    const reply = (result) => ev.source?.postMessage({ type: "WWAW_INVOKE_RESULT", requestId, result }, origin);
    const refuse = (code, message) => reply({ ok: false, error: { code, message } });

    if (typeof msg.request !== "string" || !msg.request.trim() || msg.request.length > MAX_BRIDGE_REQUEST_CHARS) {
      refuse("BRIDGE_INVALID_REQUEST", `request must be a non-empty string of at most ${MAX_BRIDGE_REQUEST_CHARS} characters.`);
      return;
    }
    if (busy.has(origin)) {
      refuse("BRIDGE_BUSY", "A request from this origin is already running.");
      return;
    }

    busy.add(origin);
    try {
      if (origin !== selfOrigin && !trusted.has(origin)) {
        if (!decisions.has(origin)) decisions.set(origin, Promise.resolve(askConsent(origin)).then((v) => v === true, () => false));
        if (!(await decisions.get(origin))) {
          refuse("BRIDGE_ORIGIN_DENIED", "The visitor did not allow this origin to use the hub.");
          return;
        }
      }
      reply(await createRuntime().run(msg.request));
    } catch {
      refuse("BRIDGE_FAILED", "The hub could not complete this request.");
    } finally {
      busy.delete(origin);
    }
  };
}
