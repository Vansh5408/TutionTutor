import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  finalizeConfirmedBookingEscrow,
  verifyRazorpayWebhookSignature,
  verifyStripeWebhookSignature,
} from '../../services/payment.service.js';

type RawBodyRequest = FastifyRequest & { rawBody?: string };

export async function webhookRoutes(app: FastifyInstance): Promise<void> {
  // Capture exact wire JSON bytes within this plugin scope for strict HMAC signature verification
  app.addContentTypeParser(
    'application/json',
    { parseAs: 'buffer' },
    (request, payload, done) => {
      const raw = payload.toString('utf8');
      (request as RawBodyRequest).rawBody = raw;
      if (!raw) {
        return done(null, {});
      }
      try {
        return done(null, JSON.parse(raw));
      } catch (err) {
        return done(err as Error);
      }
    },
  );

  app.post('/api/v1/webhooks/razorpay', async (request, reply) => {
    const signature = String(request.headers['x-razorpay-signature'] ?? '');
    const rawBody =
      (request as RawBodyRequest).rawBody ?? JSON.stringify(request.body ?? {});

    if (!verifyRazorpayWebhookSignature(rawBody, signature)) {
      return reply.code(401).send({
        code: 'INVALID_WEBHOOK_SIGNATURE',
        message: 'Razorpay webhook signature check failed.',
      });
    }

    const payload = request.body as {
      event?: string;
      payload?: { payment?: { entity?: { id?: string; order_id?: string; notes?: { bookingId?: string; userId?: string } } } };
    };

    if (payload.event === 'payment.captured') {
      const entity = payload.payload?.payment?.entity;
      const bookingId = entity?.notes?.bookingId;
      const payerUserId = entity?.notes?.userId;
      if (bookingId && payerUserId && entity?.id) {
        await finalizeConfirmedBookingEscrow({
          bookingId,
          payerUserId,
          provider: 'RAZORPAY',
          providerOrderId: entity.order_id ?? entity.id,
          providerPaymentId: entity.id,
          paymentMethod: 'RAZORPAY',
          idempotencyKey: `rzp_wh_${entity.id}`,
          useWalletBalance: false,
        }).catch(() => undefined);
      }
    }

    return reply.send({ received: true });
  });

  app.post('/api/v1/webhooks/stripe', async (request, reply) => {
    const signature = String(request.headers['stripe-signature'] ?? '');
    const rawBody =
      (request as RawBodyRequest).rawBody ?? JSON.stringify(request.body ?? {});

    if (!verifyStripeWebhookSignature(rawBody, signature)) {
      return reply.code(401).send({
        code: 'INVALID_WEBHOOK_SIGNATURE',
        message: 'Stripe webhook signature check failed.',
      });
    }

    const event = request.body as {
      type?: string;
      data?: { object?: { id?: string; metadata?: { bookingId?: string; userId?: string } } };
    };

    if (event.type === 'payment_intent.succeeded') {
      const obj = event.data?.object;
      const bookingId = obj?.metadata?.bookingId;
      const payerUserId = obj?.metadata?.userId;
      if (bookingId && payerUserId && obj?.id) {
        await finalizeConfirmedBookingEscrow({
          bookingId,
          payerUserId,
          provider: 'STRIPE',
          providerOrderId: obj.id,
          providerPaymentId: obj.id,
          paymentMethod: 'STRIPE',
          idempotencyKey: `stripe_wh_${obj.id}`,
          useWalletBalance: false,
        }).catch(() => undefined);
      }
    }

    return reply.send({ received: true });
  });
}
