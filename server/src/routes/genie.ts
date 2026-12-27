import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config.js';
import { query } from '../db/index.js';
import { extractBearerToken, requireAuth, type AuthedRequest } from '../lib/auth.js';
import { runGenieChat } from '../agent/genie.js';
import { getContextualSuggestions } from '../agent/memory.js';

export const genieRouter = Router();

genieRouter.use(requireAuth);

const ChatSchema = z.object({
  message: z.string().min(1).max(1000),
});

genieRouter.get('/suggestions', async (req: AuthedRequest, res, next) => {
  try {
    const data = await getContextualSuggestions(req.user!);
    res.json({
      ...data,
      llm_provider: config.llm.provider,
      llm_model: config.llm.model,
    });
  } catch (err) {
    next(err);
  }
});

genieRouter.get('/history', async (req: AuthedRequest, res, next) => {
  try {
    const rows = await query<Record<string, unknown>>(
      `SELECT id, role, content, tool_calls, metadata, created_at
       FROM chat_messages
       WHERE user_id = $1
       ORDER BY id ASC
       LIMIT 60`,
      [req.user!.id]
    );
    res.json({
      messages: rows.rows.map((r) => ({
        id: Number(r.id),
        role: String(r.role),
        content: String(r.content),
        tool_calls: Array.isArray(r.tool_calls) ? r.tool_calls : [],
        metadata: r.metadata ?? {},
        created_at:
          r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
      })),
    });
  } catch (err) {
    next(err);
  }
});

genieRouter.delete('/history', async (req: AuthedRequest, res, next) => {
  try {
    await query(`DELETE FROM chat_messages WHERE user_id = $1`, [req.user!.id]);
    res.json({ cleared: true });
  } catch (err) {
    next(err);
  }
});

/**
 * SSE streaming chat endpoint (G1).
 * Streams: tool_start, tool_end, token, cart_update, preview, order_placed, done, error.
 */
genieRouter.post('/chat', async (req: AuthedRequest, res) => {
  const parsed = ChatSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Please provide a non-empty message.' });
    return;
  }

  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'UNAUTHORIZED', message: 'Missing bearer token.' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();

  const sendSse = (event: string, data: unknown) => {
    if (res.writableEnded) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  try {
    await runGenieChat({
      user: req.user!,
      bearerToken: token,
      message: parsed.data.message.trim(),
      mcpUrl: `http://127.0.0.1:${config.port}/mcp`,
      persist: true,
      onEvent: (evt) => {
        sendSse(evt.type, evt.data);
      },
    });
  } catch (err) {
    console.error('[genie/chat] Error:', err);
    sendSse('error', {
      message: err instanceof Error ? err.message : 'Something went wrong in Genie chat.',
    });
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
});
