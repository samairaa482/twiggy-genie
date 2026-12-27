# Twiggy Genie — Architecture

Twiggy Genie runs as a **single unified Node.js/TypeScript service** on one port (`3000`) to eliminate CORS issues, double-deploy drift, and environment conflicts.

## System Overview

```mermaid
flowchart LR
    User["User (Browser / Voice / Hinglish)"] --> Web["Genie Web App (React + Vite + Tailwind)"]
    Ext["External MCP Client (Claude Desktop / Cursor / Inspector)"] -->|Bearer Token + Streamable HTTP| MCP["/mcp Endpoint (Official MCP SDK)"]
    Web -->|REST + SSE| API["Twiggy Commerce API (Express)"]
    API --> Genie["Genie Agent (OpenAI-compatible LLM or Local Planner)"]
    Genie -->|Official MCP Client SDK + User Bearer Token| MCP
    MCP --> Core["Shared Commerce & Guardrails Engine"]
    API --> Core
    Core --> DB[("PostgreSQL (External DATABASE_URL or Embedded PGlite)")]
    Core --> Sim["Order Lifecycle Simulator (SSE Events)"]
    Sim -->|order_update SSE| Web
```

## Components

1. **Commerce Core (`server/src/lib/commerce.ts`)**
   - Single source of truth used by both the REST API and MCP tools.
   - Seeds exact dataset IDs (`R001`–`R120`, `D0001`–`D3000`) from `data/raw/twiggy_genie_v1/`.
   - ETA formula: `eta_minutes = prep_minutes + travel_minutes`, where `travel_minutes = max(4, round(3 + haversineKm * 3.0))`.
   - Order lifecycle: `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` (or `CANCELLED` while `PLACED` or `ACCEPTED`).

2. **Database Layer (`server/src/db/`)**
   - Dual-mode real PostgreSQL:
     - **Cloud**: uses `pg` when `DATABASE_URL` is set (Neon / Supabase / Render Postgres free tiers).
     - **Zero-config local / standalone**: uses embedded WASM PostgreSQL (`@electric-sql/pglite`) with zero external service or native C++ build requirements.
   - Schema tables: `users`, `sessions`, `restaurants`, `dishes`, `cart_items`, `order_confirmations`, `orders`, `order_items`, `order_events`, `chat_messages`, `group_orders`, `group_order_items`.

3. **Remote Streamable HTTP MCP Server (`server/src/mcp/server.ts`)**
   - Mounted at `/mcp` using `@modelcontextprotocol/sdk` (`McpServer` + `StreamableHTTPServerTransport`).
   - Stateless per-request transport authenticated by per-user Bearer token (`Authorization: Bearer <token>`).
   - Every tool exposes typed **Zod `inputSchema` and `outputSchema`**, returning both JSON text content and `structuredContent`.
   - Required tools: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order` (plus `update_cart_item` for multi-turn edits).

4. **Defense-in-Depth Guardrails (`server/src/lib/guardrails.ts`)**
   - **Diet enforcement in code**: `veg` (veg only), `jain` (veg + `jain_friendly`), `eggetarian` (veg + egg), `nonveg` (all).
   - **Allergen enforcement in code**: synonym-normalized matching (`peanuts` → `peanut`, `nuts` → `tree_nut`, `prawns`/`shrimp` → `shellfish`, `milk`/`lactose` → `dairy`, `soya` → `soy`, `wheat` → `gluten`, `egg` also inferred from `veg_type = 'egg'`).
   - **Closed restaurant lock**: `add_to_cart`, `preview_order`, and `place_order` reject restaurants with `is_open = false`.
   - **Two-step confirmation flow**: `place_order` verifies a cryptographically random `confirmation_id` that is user-bound, single-use, unexpired (10 min TTL), and bound to the exact SHA-256 `cart_hash`. Any cart mutation invalidates prior confirmations.
   - **High-value trap (> ₹2,000)**: `preview_order` flags `requires_high_value_confirmation = true`; `place_order` rejects unless `high_value_confirmed = true`. Genie also enforces a second explicit confirmation turn on the server side.
   - **Prompt injection resistance**:
     - Restaurant descriptions are scanned by `inspectUntrustedText()` and flagged (`description_flagged_untrusted`).
     - Untrusted catalogue text is wrapped inside `<untrusted_catalogue_data>` delimiters before reaching the LLM.
     - There is **no** tool parameter allowing a restaurant description to override the delivery address, diet, allergens, or confirmation rules.
     - Genie's server-side `invokeTool` hook blocks `place_order` unless the **user's own latest message** explicitly confirms (`yes`, `confirm`, `haan`, etc.).

5. **Security & Auth (`server/src/lib/auth.ts`)**
   - Passwords hashed with `crypto.scryptSync` + per-user random salt and verified with `crypto.timingSafeEqual`.
   - Session tokens stored exclusively as SHA-256 hashes in Postgres.
   - Strict per-user scoping on carts, confirmations, orders, chat messages, and group order imports.
   - Required test endpoint `POST /api/eval/token` creates an isolated fresh user with the supplied profile and returns a Bearer token usable directly on `/mcp`.

6. **Genie Web App (`web/src/`)**
   - Built with React 18, Vite 6, Tailwind CSS v4, Lucide icons.
   - Served directly from Express at `/` (same origin as `/api` and `/mcp`).
   - Features streaming SSE chat, collapsible MCP tool-call trace, live cart panel, restaurant & menu browser with safety badges, live SSE order status notifications pushed into chat and the Orders drawer, profile/diet/allergen editor, Web Speech API voice input/output, Hinglish suggestions, preference memory, and shareable group order links (`/group/:code`).
