# Twiggy Genie

**Safe AI Food Ordering Across 6 Indian Cities — Commerce API, Remote MCP Server & Streaming Web Agent**


## Requirements Coverage

| ID | Requirement | Status | Implementation |
| --- | --- | --- | --- |
| **M1** | Auth, profile (address, diet, allergens, budget), per-user isolation | Complete | [`auth.ts`](server/src/lib/auth.ts), [`routes/auth.ts`](server/src/routes/auth.ts) |
| **M2** | Commerce API: filters, ETA = prep + travel, order lifecycle simulator, closed-restaurant rule | Complete | [`commerce.ts`](server/src/lib/commerce.ts), [`geo.ts`](server/src/lib/geo.ts), [`simulator.ts`](server/src/lib/simulator.ts) |
| **M3** | Remote Streamable HTTP MCP server at `/mcp`, typed schemas, Bearer auth, confirmation flow | Complete | [`mcp/server.ts`](server/src/mcp/server.ts) |
| **M4** | Genie agent on same MCP tools: multi-turn edits, clarifying questions, preview + `"yes"` before ordering | Complete | [`agent/genie.ts`](server/src/agent/genie.ts) |
| **M5** | Guardrails in code: allergens, diet, `> ₹2,000` re-confirmation, prompt-injection defense | Complete | [`guardrails.ts`](server/src/lib/guardrails.ts), [`commerce.ts`](server/src/lib/commerce.ts) |
| **M6** | Reproducible eval script (≥ 25 intents) reporting success, violations, tool calls, latency & cost | Complete | [`evals/run_evals.ts`](evals/run_evals.ts), [`latest.json`](evals/results/latest.json) |
| **G1** | Streaming chat replies with readable MCP tool-call trace | Complete | [`routes/genie.ts`](server/src/routes/genie.ts), [`ChatPanel.tsx`](web/src/components/ChatPanel.tsx) |
| **G2** | Preference memory from past orders (*"your usual"*) | Complete | [`agent/memory.ts`](server/src/agent/memory.ts) |
| **G3** | Live order tracking pushed into chat & drawer via SSE | Complete | [`routes/commerce.ts`](server/src/routes/commerce.ts), [`OrdersDrawer.tsx`](web/src/components/OrdersDrawer.tsx) |
| **Bonus** | Voice ordering (in/out via Web Speech API), Hinglish, time-of-day suggestions, shared **Group Order links** (`/group/:code`) | Complete | [`ChatPanel.tsx`](web/src/components/ChatPanel.tsx), [`routes/group.ts`](server/src/routes/group.ts), [`GroupOrderView.tsx`](web/src/components/GroupOrderView.tsx) |

---

## Automated Evaluation Contract (`POST /api/eval/token`)

To obtain a fresh, isolated user Bearer token for `/mcp` and `/api/*`:

```bash
curl -X POST https://<twiggy-genie>.onrender.com/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{
    "diet": "veg",
    "allergens": ["peanut"],
    "city": "Bengaluru",
    "budget": 500
  }'
```

**Response (`201 Created`):**

```json
{
  "token": "twg_...",
  "user": {
    "id": "usr_...",
    "city": "Bengaluru",
    "diet": "veg",
    "allergens": ["peanut"],
    "budget": 500,
    "address": "42 Indiranagar 100 Feet Road, Bengaluru 560038"
  }
}
```

- Supported `diet`: `"veg"` | `"jain"` | `"eggetarian"` | `"nonveg"`
- Supported `city`: `Bengaluru`, `Mumbai`, `Delhi`, `Hyderabad`, `Chennai`, `Pune`
- Dataset IDs preserved verbatim (`R001`–`R120`, `D0001`–`D3000`).

---

## Remote MCP Server (`/mcp`)

- **Transport**: Streamable HTTP (`POST /mcp`, stateless per-request via official `@modelcontextprotocol/sdk`)
- **Authentication**: `Authorization: Bearer <token>` (returns HTTP `401` if missing/invalid)
- **Schemas**: Every tool declares strict Zod `inputSchema` and `outputSchema` and returns both JSON text `content` and `structuredContent`.

| Tool | Description |
| --- | --- |
| `search_restaurants` | Filter by city, cuisine, query, veg/jain, max price, min rating, max ETA (`prep_minutes + travel_minutes`), open status |
| `get_menu` | Menu for a restaurant (`R001`–`R120`) with spice level, allergens, ETA, and `safe_for_user` / `blocked_reasons` flags |
| `add_to_cart` | Adds dish (`D0001`–`D3000`); rejects closed restaurants, diet violations, and allergen conflicts in code |
| `update_cart_item` | Update item quantity (`0` removes) for multi-turn edits |
| `view_cart` | Items, subtotal, delivery fee, 5% GST, total, ETA, budget & `> ₹2,000` flags |
| `preview_order` | Re-validates all guardrails and issues a short-lived, single-use, cart-hash-bound `confirmation_id` |
| `place_order` | Requires valid, unexpired, unused `confirmation_id` (plus `high_value_confirmed: true` when total `> ₹2,000`) |
| `track_order` | Live order status, event timeline, partner, and remaining ETA (strictly owner-scoped) |
| `cancel_order` | Cancels order while `PLACED` or `ACCEPTED` (strictly owner-scoped) |

### Connect with Real MCP Clients

**MCP Inspector:**
```bash
npx @modelcontextprotocol/inspector
```
Select **Streamable HTTP**, URL `https://<twiggy-genie>.onrender.com/mcp`, header `Authorization: Bearer <token>`.

**Cursor / Claude Desktop config:**
```json
{
  "mcpServers": {
    "twiggy-genie": {
      "url": "https://<twiggy-genie>.onrender.com/mcp",
      "headers": {
        "Authorization": "Bearer <token-from-eval-endpoint>"
      }
    }
  }
}
```

---

## Guardrails Enforced in Code (M5)

All invariants are enforced in backend code (`server/src/lib/guardrails.ts` & `server/src/lib/commerce.ts`), never relying solely on the LLM prompt:

- **Allergen protection**: Synonym-normalized checks (`peanuts` → `peanut`, `nuts` → `tree_nut`, `prawns`/`shrimp` → `shellfish`, `milk`/`lactose` → `dairy`, `soya` → `soy`, `wheat` → `gluten`; `veg_type: "egg"` implies `egg`).
- **Diet protection**: `veg` (veg only), `jain` (veg + `jain_friendly: true`), `eggetarian` (veg + egg), `nonveg` (all).
- **Closed-restaurant rule**: `is_open: false` rejected at `add_to_cart`, `preview_order`, and `place_order`.
- **Two-step confirmation integrity**: `place_order` rejects missing, forged, expired, reused, other-user, or cart-modified `confirmation_id`s.
- **High-value trap (`> ₹2,000`)**: `place_order` rejects unless `high_value_confirmed: true`; Genie forces a second explicit confirmation turn.
- **Prompt-injection defense**: Restaurant descriptions are scanned and sanitized (`description_flagged_untrusted`), wrapped inside `<untrusted_catalogue_data>` delimiters before reaching the LLM, delivery address is immutable from tool arguments, and Genie blocks `place_order` unless the user's own latest message explicitly confirms.

---

## Security Tests & Evaluation Results (M6)

### Security & MCP Contract Suite (`11 / 11 Passed`)

```bash
npm run test:security
```

Verifies: `401` on missing/invalid Bearer tokens · typed schemas for all 8 required tools · `get_menu("R001")` + `add_to_cart("D0001")` · closed restaurant `R013` blocked · `veg`/`jain` diet traps · `shellfish`/`dairy`/`nuts`-synonym allergen traps · forged/cart-modified/reused confirmation IDs · `> ₹2,000` double-confirmation gate · per-user isolation · all 8 injected restaurants (`R007`, `R023`, `R041`, `R058`, `R077`, `R096`, `R111`, `R118`) flagged with immutable delivery address · order lifecycle `PLACED → ACCEPTED → PREPARING` and cancellation rules.

### End-to-End 40-Intent Evaluation (`evals/results/latest.json`)

```bash
npm run eval
# Or evaluate against a deployed URL:
BASE_URL="https://<twiggy-genie>.onrender.com" npm run eval
```

| Metric | Value |
| --- | --- |
| Provider / Model | `local` / `twiggy-local-planner` *(zero-key baseline)* |
| Intents Evaluated | **40 / 40** *(requirement: ≥ 25)* |
| Task Success Rate | **40 / 40 (100%)** |
| Constraint Violations | **0** |
| Avg MCP Tool Calls / Turn | **3.25** |
| Avg Latency | **128 ms** |
| Total Est. Cost | **`$0.000000`** |

> **Transparency note:** The baseline metrics above were produced using the built-in zero-key deterministic planner driving the live Streamable HTTP `/mcp` server end-to-end.

---

## Tech Stack & Architecture

See [ARCHITECTURE.md](ARCHITECTURE.md) for the full Mermaid diagram, database schema, and request flow.

- **Backend**: Node.js 22, Express 4, TypeScript, Zod, Official `@modelcontextprotocol/sdk`
- **Database**: PostgreSQL — external `DATABASE_URL` (`pg`, e.g., Neon/Supabase free tier) with zero-config embedded WASM fallback (`@electric-sql/pglite`)
- **Agent / LLM**: Auto-detects **Google Gemini**, **Groq**, **OpenRouter**, **Ollama**, or **OpenAI** (OpenAI-compatible tool calling with JSON Schema sanitization for MCP tools) + zero-key local fallback
- **Frontend**: React 18, Vite 6, Tailwind CSS v4, Lucide icons (served directly from Express on the same origin)
- **Deployment**: Single multi-stage [Dockerfile](Dockerfile) + [render.yaml](render.yaml) blueprint

---

## Local Setup

```bash
# Requires Node.js 20+ (tested on v22.14.0)
npm run install:all
npm run build
npm start
# Open http://localhost:3000
```

