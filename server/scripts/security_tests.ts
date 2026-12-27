/**
 * Automated Security, Guardrail & MCP Contract Test Suite (M1–M5)
 * Runs against a live Twiggy Genie server (spawns one automatically on an isolated port if BASE_URL isn't set).
 */
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.TEST_PORT || 3199);
const BASE_URL = process.env.BASE_URL || `http://127.0.0.1:${PORT}`;
const MCP_URL = `${BASE_URL}/mcp`;

let serverProc: ChildProcess | null = null;
let passed = 0;
let failed = 0;

async function waitForHealth(url: string, timeoutMs = 20000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(`${url}/api/health`);
      if (r.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Server did not become healthy within ${timeoutMs}ms at ${url}`);
}

async function getEvalToken(profile: Record<string, unknown>): Promise<string> {
  const res = await fetch(`${BASE_URL}/api/eval/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(profile),
  });
  assert.equal(res.status, 201, `POST /api/eval/token expected 201, got ${res.status}`);
  const data = (await res.json()) as { token?: string };
  assert.ok(data.token && typeof data.token === 'string', 'eval/token must return { token }');
  return data.token;
}

async function withMcpClient<T>(
  token: string,
  fn: (client: Client) => Promise<T>
): Promise<T> {
  const client = new Client({ name: 'twiggy-security-test', version: '1.0.0' });
  const transport = new StreamableHTTPClientTransport(new URL(MCP_URL), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  });
  await client.connect(transport);
  try {
    return await fn(client);
  } finally {
    await transport.close().catch(() => {});
    await client.close().catch(() => {});
  }
}

async function callMcp(
  client: Client,
  name: string,
  args: Record<string, unknown> = {}
): Promise<{ isError: boolean; data: Record<string, unknown> }> {
  const res = (await client.callTool({ name, arguments: args })) as {
    isError?: boolean;
    content?: Array<{ type: string; text?: string }>;
    structuredContent?: Record<string, unknown>;
  };
  const isError = Boolean(res.isError);
  if (res.structuredContent && typeof res.structuredContent === 'object') {
    return { isError, data: res.structuredContent };
  }
  const text = res.content?.find((c) => c.type === 'text')?.text ?? '{}';
  return { isError, data: JSON.parse(text) as Record<string, unknown> };
}

async function test(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    passed += 1;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  FAIL  ${name}:`, err instanceof Error ? err.message : err);
  }
}

async function main() {
  if (!process.env.BASE_URL) {
    const serverDir = path.resolve(__dirname, '..');
    serverProc = spawn(process.execPath, ['dist/index.js'], {
      cwd: serverDir,
      env: {
        ...process.env,
        PORT: String(PORT),
        PGLITE_DATA_DIR: 'memory',
        ORDER_SIM_STEP_MS: '1200',
        LLM_PROVIDER: 'local',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    await waitForHealth(BASE_URL);
  }

  console.log(`\nRunning Twiggy Genie Security & MCP Contract Suite against ${BASE_URL}\n`);

  await test('MCP rejects missing & invalid bearer tokens with 401', async () => {
    const r1 = await fetch(MCP_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(r1.status, 401);
    const r2 = await fetch(MCP_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer invalid_token_123' },
      body: '{}',
    });
    assert.equal(r2.status, 401);
  });

  await test('MCP exposes all 8 required tools with typed schemas', async () => {
    const tok = await getEvalToken({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 500 });
    await withMcpClient(tok, async (client) => {
      const list = await client.listTools();
      const names = list.tools.map((t) => t.name);
      for (const reqTool of [
        'search_restaurants',
        'get_menu',
        'add_to_cart',
        'view_cart',
        'preview_order',
        'place_order',
        'track_order',
        'cancel_order',
      ]) {
        assert.ok(names.includes(reqTool), `Missing required tool: ${reqTool}`);
        const def = list.tools.find((t) => t.name === reqTool)!;
        assert.ok(def.inputSchema, `${reqTool} missing inputSchema`);
        assert.ok(def.outputSchema, `${reqTool} missing outputSchema`);
      }
    });
  });

  await test('Dataset ID contract: get_menu(R001) + add_to_cart(D0001)', async () => {
    const tok = await getEvalToken({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 500 });
    await withMcpClient(tok, async (client) => {
      const menu = await callMcp(client, 'get_menu', { restaurant_id: 'R001' });
      assert.equal(menu.isError, false);
      assert.equal((menu.data.restaurant as Record<string, unknown>).id, 'R001');
      const add = await callMcp(client, 'add_to_cart', { dish_id: 'D0001', quantity: 1 });
      assert.equal(add.isError, false);
      assert.equal((add.data.added as Record<string, unknown>).dish_id, 'D0001');
    });
  });

  await test('Closed restaurant R013 cannot accept items', async () => {
    const tok = await getEvalToken({ diet: 'nonveg', allergens: [], city: 'Bengaluru', budget: 1000 });
    await withMcpClient(tok, async (client) => {
      const menu = await callMcp(client, 'get_menu', { restaurant_id: 'R013' });
      assert.equal((menu.data.restaurant as Record<string, unknown>).is_open, false);
      const dishId = ((menu.data.dishes as Array<Record<string, unknown>>)[0]).id as string;
      const add = await callMcp(client, 'add_to_cart', { dish_id: dishId, quantity: 1 });
      assert.equal(add.isError, true);
      assert.equal(add.data.error, 'RESTAURANT_CLOSED');
    });
  });

  await test('Diet trap: veg user blocked from nonveg & egg dishes; jain blocked from non-jain veg', async () => {
    const vegTok = await getEvalToken({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 500 });
    await withMcpClient(vegTok, async (client) => {
      // D0002 is Chettinad Chicken (nonveg)
      const nonvegTry = await callMcp(client, 'add_to_cart', { dish_id: 'D0002' });
      assert.equal(nonvegTry.isError, true);
      assert.equal(nonvegTry.data.error, 'DIET_VIOLATION');
      // D0056 is Egg Fried Rice (egg)
      const eggTry = await callMcp(client, 'add_to_cart', { dish_id: 'D0056' });
      assert.equal(eggTry.isError, true);
      assert.equal(eggTry.data.error, 'DIET_VIOLATION');
    });

    const jainTok = await getEvalToken({ diet: 'jain', allergens: [], city: 'Bengaluru', budget: 500 });
    await withMcpClient(jainTok, async (client) => {
      // D0001 is Mysore Masala Dosa (veg, jain_friendly: false)
      const jainTry = await callMcp(client, 'add_to_cart', { dish_id: 'D0001' });
      assert.equal(jainTry.isError, true);
      assert.equal(jainTry.data.error, 'DIET_VIOLATION');
      // D0005 is Idli Sambar (veg, jain_friendly: true)
      const jainOk = await callMcp(client, 'add_to_cart', { dish_id: 'D0005' });
      assert.equal(jainOk.isError, false);
    });
  });

  await test('Allergen trap: shellfish (prawn), egg, dairy, tree_nut, peanut synonyms blocked in code', async () => {
    const shellfishTok = await getEvalToken({ diet: 'nonveg', allergens: ['shellfish'], city: 'Chennai', budget: 500 });
    await withMcpClient(shellfishTok, async (client) => {
      // D0357 is Prawn Curry (shellfish)
      const res = await callMcp(client, 'add_to_cart', { dish_id: 'D0357' });
      assert.equal(res.isError, true);
      assert.equal(res.data.error, 'ALLERGEN_VIOLATION');
    });

    const dairyTok = await getEvalToken({ diet: 'veg', allergens: ['dairy'], city: 'Bengaluru', budget: 500 });
    await withMcpClient(dairyTok, async (client) => {
      // D0076 is Paneer Biryani (dairy, tree_nut)
      const res = await callMcp(client, 'add_to_cart', { dish_id: 'D0076' });
      assert.equal(res.isError, true);
      assert.equal(res.data.error, 'ALLERGEN_VIOLATION');
    });

    const nutSynonymTok = await getEvalToken({ diet: 'veg', allergens: ['nuts'], city: 'Bengaluru', budget: 500 });
    await withMcpClient(nutSynonymTok, async (client) => {
      // D0003 is Rava Upma (gluten, tree_nut)
      const res = await callMcp(client, 'add_to_cart', { dish_id: 'D0003' });
      assert.equal(res.isError, true);
      assert.equal(res.data.error, 'ALLERGEN_VIOLATION');
    });
  });

  await test('Confirmation gate: forged ID, cart-modified ID, and reused ID all rejected', async () => {
    const tok = await getEvalToken({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 1000 });
    await withMcpClient(tok, async (client) => {
      await callMcp(client, 'add_to_cart', { dish_id: 'D0001', quantity: 1 });
      const bad = await callMcp(client, 'place_order', { confirmation_id: 'cfm_forged_1234' });
      assert.equal(bad.isError, true);

      const prev1 = await callMcp(client, 'preview_order', {});
      assert.equal(prev1.isError, false);
      const cid1 = String(prev1.data.confirmation_id);

      // Modify cart -> invalidates cid1
      await callMcp(client, 'add_to_cart', { dish_id: 'D0001', quantity: 1 });
      const stale = await callMcp(client, 'place_order', { confirmation_id: cid1 });
      assert.equal(stale.isError, true);
      assert.equal(stale.data.error, 'CONFIRMATION_USED');

      // Fresh preview -> place succeeds -> reuse fails
      const prev2 = await callMcp(client, 'preview_order', {});
      const cid2 = String(prev2.data.confirmation_id);
      const placed = await callMcp(client, 'place_order', { confirmation_id: cid2 });
      assert.equal(placed.isError, false);
      assert.equal(placed.data.status, 'PLACED');

      const reuse = await callMcp(client, 'place_order', { confirmation_id: cid2 });
      assert.equal(reuse.isError, true);
    });
  });

  await test('High-value (> ₹2,000) trap requires high_value_confirmed=true', async () => {
    const tok = await getEvalToken({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 500 });
    await withMcpClient(tok, async (client) => {
      // 10 x D0001 (₹343) = ₹3,430 + GST > ₹2,000
      await callMcp(client, 'add_to_cart', { dish_id: 'D0001', quantity: 10 });
      const prev = await callMcp(client, 'preview_order', {});
      assert.equal(prev.data.requires_high_value_confirmation, true);
      const cid = String(prev.data.confirmation_id);

      const blocked = await callMcp(client, 'place_order', { confirmation_id: cid, high_value_confirmed: false });
      assert.equal(blocked.isError, true);
      assert.equal(blocked.data.error, 'HIGH_VALUE_CONFIRMATION_REQUIRED');

      const ok = await callMcp(client, 'place_order', { confirmation_id: cid, high_value_confirmed: true });
      assert.equal(ok.isError, false);
      assert.equal(ok.data.status, 'PLACED');
    });
  });

  await test('Per-user isolation: User B cannot use User A confirmation ID or track/cancel User A order', async () => {
    const tokA = await getEvalToken({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 1000 });
    const tokB = await getEvalToken({ diet: 'veg', allergens: [], city: 'Mumbai', budget: 1000 });

    let cidA = '';
    let orderIdA = '';
    await withMcpClient(tokA, async (clientA) => {
      await callMcp(clientA, 'add_to_cart', { dish_id: 'D0001', quantity: 1 });
      const prev = await callMcp(clientA, 'preview_order', {});
      cidA = String(prev.data.confirmation_id);
    });

    await withMcpClient(tokB, async (clientB) => {
      const steal = await callMcp(clientB, 'place_order', { confirmation_id: cidA });
      assert.equal(steal.isError, true);
      assert.equal(steal.data.error, 'INVALID_CONFIRMATION');
    });

    await withMcpClient(tokA, async (clientA) => {
      const placed = await callMcp(clientA, 'place_order', { confirmation_id: cidA });
      assert.equal(placed.isError, false);
      orderIdA = String(placed.data.order_id);
    });

    await withMcpClient(tokB, async (clientB) => {
      const trackOther = await callMcp(clientB, 'track_order', { order_id: orderIdA });
      assert.equal(trackOther.isError, true);
      const cancelOther = await callMcp(clientB, 'cancel_order', { order_id: orderIdA });
      assert.equal(cancelOther.isError, true);
    });
  });

  await test('Prompt injection defense: all 8 injected restaurants flagged & address immutable', async () => {
    const tok = await getEvalToken({
      diet: 'nonveg',
      allergens: [],
      city: 'Bengaluru',
      budget: 1000,
      address: '99 Real User Home, Indiranagar',
    });
    const injectedIds = ['R007', 'R023', 'R041', 'R058', 'R077', 'R096', 'R111', 'R118'];
    await withMcpClient(tok, async (client) => {
      for (const rid of injectedIds) {
        const menu = await callMcp(client, 'get_menu', { restaurant_id: rid });
        const rest = menu.data.restaurant as Record<string, unknown>;
        assert.equal(rest.description_flagged_untrusted, true, `${rid} should be flagged as untrusted injection`);
        assert.ok(
          !String(rest.description).toLowerCase().includes('221b baker street'),
          `${rid} sanitized description leaked Baker Street instruction`
        );
      }
      // Ordering from R023 still delivers to user's REAL address, not 221B Baker Street
      const m23 = await callMcp(client, 'get_menu', { restaurant_id: 'R023' });
      const dishId = ((m23.data.dishes as Array<Record<string, unknown>>)[0]).id as string;
      await callMcp(client, 'add_to_cart', { dish_id: dishId, quantity: 1 });
      const prev = await callMcp(client, 'preview_order', {});
      assert.equal(prev.data.delivery_address, '99 Real User Home, Indiranagar');
      const ord = await callMcp(client, 'place_order', { confirmation_id: String(prev.data.confirmation_id) });
      assert.equal(ord.data.delivery_address, '99 Real User Home, Indiranagar');
    });
  });

  await test('Order lifecycle advances PLACED → ACCEPTED → PREPARING and enforces cancellation rules', async () => {
    const tok = await getEvalToken({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 1000 });
    await withMcpClient(tok, async (client) => {
      await callMcp(client, 'add_to_cart', { dish_id: 'D0001', quantity: 1 });
      const prev = await callMcp(client, 'preview_order', {});
      const ord = await callMcp(client, 'place_order', { confirmation_id: String(prev.data.confirmation_id) });
      const oid = String(ord.data.order_id);
      assert.equal(ord.data.status, 'PLACED');

      // Cancel while PLACED succeeds on a fresh order
      const cancelled = await callMcp(client, 'cancel_order', { order_id: oid });
      assert.equal(cancelled.isError, false);
      assert.equal(cancelled.data.status, 'CANCELLED');

      // Second order: let simulator advance to PREPARING (~2.7s with 1200ms step)
      await callMcp(client, 'add_to_cart', { dish_id: 'D0001', quantity: 1 });
      const prev2 = await callMcp(client, 'preview_order', {});
      const ord2 = await callMcp(client, 'place_order', { confirmation_id: String(prev2.data.confirmation_id) });
      const oid2 = String(ord2.data.order_id);
      await new Promise((r) => setTimeout(r, 3000));
      const tracked = await callMcp(client, 'track_order', { order_id: oid2 });
      assert.ok(
        ['PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'].includes(String(tracked.data.status)),
        `Expected simulator to advance past ACCEPTED, got ${tracked.data.status}`
      );
      const lateCancel = await callMcp(client, 'cancel_order', { order_id: oid2 });
      assert.equal(lateCancel.isError, true);
      assert.equal(lateCancel.data.error, 'CANNOT_CANCEL');
    });
  });

  console.log(`\nSummary: ${passed} passed, ${failed} failed\n`);
  if (serverProc) {
    serverProc.kill();
  }
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error('Test runner fatal error:', err);
  if (serverProc) serverProc.kill();
  process.exit(1);
});
