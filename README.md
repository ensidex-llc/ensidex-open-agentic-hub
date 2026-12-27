# ENSIDEX Open Agentic Hub

An open-source, zero-dependency **Worldwide Agentic Web (MVP Profile 0.3)** website and browser runtime built by **ENSIDEX Team** for the [Cognizant Open Agentic Web Challenge](https://cognizant-agenticweb.devpost.com/).

**Live site:** https://agentic.ensidex.com/

**Stage 1 conformance:** the official checker (`check_site.mjs`, `--scripted-only`) reports `Result: PASS`. The files and the page meet the Stage 1 criteria. The scripted run skips the real model request, so it does not confirm that a real model accepts the page's requests.

## What It Does
- **Portable Neuro SAN JSON Multi-Agent Network** (`public/ensidex_hub.network.json` + `public/agent-manifest.json`): 4 cooperating agents (`ensidex_orchestrator`, `market_pulse_analyst`, `saudi_finance_specialist`, `peer_federation_broker`).
- **Zero-Dependency Browser Runtime** (`public/runtime.js`): Executes the multi-agent graph directly in standard web browsers with:
  - **Deterministic Local Mode** (works out-of-the-box with zero API key or server LLM cost)
  - **Pluggable BYOK Inference** (OpenRouter, DeepSeek, OpenAI — key kept in `sessionStorage` for the current tab only, never sent to peers or logged in traces)
  - **Grounded Local Site Actions**: live Polymarket prediction-market feed (`https://market.ensidex.com/api/markets`) + deterministic Saudi Labor Law Article 84/85 EOSB, Saudi 15% VAT, and Loan EMI calculators
  - **Consent-Gated Cross-Origin Peer Federation**: loads and runs external `.network.json` peers after explicit user origin consent, with strict deny-by-default private-context filtering, composition cycle detection, and step/time budget enforcement
  - **Cross-Site Interoperability**: WebMCP (`navigator.modelContext`) + `window.postMessage` bridge (`public/bridge.js`). Listed ENSIDEX origins can call it; any other https origin needs the visitor's approval. Bridge requests always run without the visitor's API key and never contact peers.
- **Built-In 7-Point MVP 0.3 Conformance Self-Test** directly in the UI.
- **Bilingual UI** (English and Arabic), including a Saudi end-of-service sample query in Arabic.

## Published Files
The live site serves `public/` over HTTPS with `Access-Control-Allow-Origin: *`:

- https://agentic.ensidex.com/
- https://agentic.ensidex.com/agent-manifest.json
- https://agentic.ensidex.com/ensidex_hub.network.json
- https://agentic.ensidex.com/runtime.js

## Local Test
```bash
node test_oaw.mjs
```

Expected result: `ALL_OAW_TESTS_PASS 17/17`.

Serve the site locally with CORS enabled (the manifest and network files must be readable cross-origin):

```bash
cd public
python3 -m http.server 8766 --bind 127.0.0.1
```

A plain static server does not send `Access-Control-Allow-Origin: *`. The deployed site does, via `public/_headers`.

## License
MIT — ENSIDEX LLC
