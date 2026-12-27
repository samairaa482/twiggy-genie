import { EventEmitter } from 'node:events';
import { config } from '../config.js';
import { query, queryOne } from '../db/index.js';

export const ORDER_LIFECYCLE = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
] as const;

export type OrderStatus = (typeof ORDER_LIFECYCLE)[number] | 'CANCELLED';

const STATUS_MESSAGES: Record<OrderStatus, string> = {
  PLACED: 'Order placed with the restaurant. Waiting for confirmation.',
  ACCEPTED: 'Restaurant accepted your order and queued it for the kitchen.',
  PREPARING: 'Chefs are freshly preparing your dishes.',
  OUT_FOR_DELIVERY: 'Delivery partner picked up your order and is on the way!',
  DELIVERED: 'Order delivered. Enjoy your meal!',
  CANCELLED: 'Order was cancelled.',
};

export interface OrderUpdateEvent {
  order_id: string;
  user_id: string;
  status: OrderStatus;
  message: string;
  timestamp: string;
}

class OrderSimulator extends EventEmitter {
  private timers = new Map<string, NodeJS.Timeout>();

  scheduleNextStep(orderId: string, userId: string, delayMs = config.orderSimStepMs): void {
    this.clearTimer(orderId);

    const timer = setTimeout(async () => {
      this.timers.delete(orderId);
      try {
        const order = await queryOne<{ status: OrderStatus; user_id: string }>(
          `SELECT status, user_id FROM orders WHERE id = $1`,
          [orderId]
        );
        if (!order || order.status === 'CANCELLED' || order.status === 'DELIVERED') {
          return;
        }
        const currentIdx = ORDER_LIFECYCLE.indexOf(
          order.status as (typeof ORDER_LIFECYCLE)[number]
        );
        if (currentIdx === -1 || currentIdx >= ORDER_LIFECYCLE.length - 1) {
          return;
        }
        const nextStatus = ORDER_LIFECYCLE[currentIdx + 1];
        const msg = STATUS_MESSAGES[nextStatus];
        const now = new Date().toISOString();

        // Atomic guard against racing with cancel_order
        const updated = await queryOne<{ id: string }>(
          `UPDATE orders
           SET status = $2, updated_at = $3
           WHERE id = $1 AND status = $4
           RETURNING id`,
          [orderId, nextStatus, now, order.status]
        );
        if (!updated) return;

        await query(
          `INSERT INTO order_events (order_id, status, message, created_at)
           VALUES ($1, $2, $3, $4)`,
          [orderId, nextStatus, msg, now]
        );

        const event: OrderUpdateEvent = {
          order_id: orderId,
          user_id: userId,
          status: nextStatus,
          message: msg,
          timestamp: now,
        };
        this.emit(`order:${orderId}`, event);
        this.emit(`user:${userId}`, event);

        if (nextStatus !== 'DELIVERED') {
          this.scheduleNextStep(orderId, userId, config.orderSimStepMs);
        }
      } catch (err) {
        console.error(`[simulator] Error advancing order ${orderId}:`, err);
      }
    }, delayMs);

    // Don't block Node process exit during tests/CLI scripts
    if (typeof timer.unref === 'function') {
      timer.unref();
    }
    this.timers.set(orderId, timer);
  }

  emitEvent(event: OrderUpdateEvent): void {
    this.emit(`order:${event.order_id}`, event);
    this.emit(`user:${event.user_id}`, event);
  }

  clearTimer(orderId: string): void {
    const existing = this.timers.get(orderId);
    if (existing) {
      clearTimeout(existing);
      this.timers.delete(orderId);
    }
  }

  shutdown(): void {
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();
  }
}

export const orderSimulator = new OrderSimulator();
orderSimulator.setMaxListeners(100);
