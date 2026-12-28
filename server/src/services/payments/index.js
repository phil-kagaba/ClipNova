/**
 * Payment providers behind one interface.
 *   stripe -> Stripe Checkout (subscription mode) + Billing Portal + signed webhooks
 *   manual -> for markets without Stripe: the user gets payment instructions (bank transfer, mobile money ...),
 *             a `pending` payment is recorded, and an admin confirms it in Admin → Payments, which activates the plan.
 * To add another gateway (Paystack, Flutterwave, PayPal, Razorpay ...) implement createCheckout/handleWebhook
 * and register it in `providers` below.
 */
import { env } from '../../config/env.js';
import { one, query } from '../../db/pool.js';
import { activatePlan } from '../billing.js';
import { badRequest } from '../../utils/errors.js';
import { logger } from '../../utils/logger.js';

let stripeClient;
async function stripe() {
  if (!env.payments.stripeSecret) throw badRequest('Stripe is not configured (STRIPE_SECRET_KEY).');
  if (!stripeClient) {
    const Stripe = (await import('stripe')).default;
    stripeClient = new Stripe(env.payments.stripeSecret);
  }
  return stripeClient;
}

const stripeProvider = {
  name: 'stripe',
  async createCheckout({ user, plan }) {
    if (!plan.stripe_price_id) throw badRequest(`Plan "${plan.name}" has no Stripe price id. Set it in Admin → Plans.`);
    const s = await stripe();
    const sub = await one('SELECT provider_customer_id FROM subscriptions WHERE user_id=$1', [user.id]);
    const session = await s.checkout.sessions.create({
      mode: 'subscription',
      line_items: [{ price: plan.stripe_price_id, quantity: 1 }],
      customer: sub?.provider_customer_id || undefined,
      customer_email: sub?.provider_customer_id ? undefined : user.email,
      client_reference_id: user.id,
      metadata: { userId: user.id, planId: plan.id },
      subscription_data: { metadata: { userId: user.id, planId: plan.id } },
      success_url: `${env.appUrl}/app/billing?status=success`,
      cancel_url: `${env.appUrl}/app/billing?status=canceled`,
    });
    return { type: 'redirect', url: session.url };
  },
  async portal({ user }) {
    const sub = await one('SELECT provider_customer_id FROM subscriptions WHERE user_id=$1', [user.id]);
    if (!sub?.provider_customer_id) throw badRequest('No Stripe customer for this account yet.');
    const s = await stripe();
    const p = await s.billingPortal.sessions.create({ customer: sub.provider_customer_id, return_url: `${env.appUrl}/app/billing` });
    return { url: p.url };
  },
  async handleWebhook(rawBody, signature) {
    const s = await stripe();
    const event = s.webhooks.constructEvent(rawBody, signature, env.payments.stripeWebhookSecret);
    const obj = event.data.object;
    switch (event.type) {
      case 'checkout.session.completed': {
        const { userId, planId } = obj.metadata || {};
        if (!userId || !planId) break;
        await activatePlan(userId, planId, { provider: 'stripe', customerId: obj.customer, subscriptionId: obj.subscription });
        await query(
          `INSERT INTO payments (user_id, plan_id, provider, provider_ref, amount_cents, currency, status)
           VALUES ($1,$2,'stripe',$3,$4,$5,'succeeded')`,
          [userId, planId, obj.id, obj.amount_total || 0, obj.currency || 'usd'],
        );
        break;
      }
      case 'customer.subscription.updated':
      case 'customer.subscription.created': {
        const { userId, planId } = obj.metadata || {};
        if (!userId) break;
        const status = { active: 'active', trialing: 'trialing', past_due: 'past_due', unpaid: 'past_due', canceled: 'canceled' }[obj.status] || 'pending';
        const periodEnd = obj.current_period_end || obj.items?.data?.[0]?.current_period_end;
        await query(
          `UPDATE subscriptions SET status=$2, plan_id=COALESCE($3::uuid, plan_id), cancel_at_period_end=$4,
                  current_period_end=COALESCE(to_timestamp($5), current_period_end), updated_at=now()
            WHERE user_id=$1`,
          [userId, status, planId || null, !!obj.cancel_at_period_end, periodEnd || null],
        );
        break;
      }
      case 'customer.subscription.deleted': {
        const userId = obj.metadata?.userId;
        if (userId) {
          const free = await one(`SELECT id FROM plans WHERE code='free'`);
          await query(`UPDATE subscriptions SET plan_id=$2, status='active', provider='none', updated_at=now() WHERE user_id=$1`, [userId, free.id]);
        }
        break;
      }
      case 'invoice.payment_failed':
        await query(`UPDATE subscriptions SET status='past_due', updated_at=now() WHERE provider_customer_id=$1`, [obj.customer]);
        break;
      default:
        logger.debug({ type: event.type }, 'unhandled stripe event');
    }
    return { received: true };
  },
};

const manualProvider = {
  name: 'manual',
  async createCheckout({ user, plan }) {
    const p = await one(
      `INSERT INTO payments (user_id, plan_id, provider, amount_cents, currency, status, note)
       VALUES ($1,$2,'manual',$3,$4,'pending','Awaiting manual confirmation') RETURNING id`,
      [user.id, plan.id, plan.price_cents, plan.currency],
    );
    return {
      type: 'instructions',
      paymentId: p.id,
      reference: `CN-${p.id.slice(0, 8).toUpperCase()}`,
      amount_cents: plan.price_cents,
      currency: plan.currency,
      instructions: env.payments.manualInstructions,
    };
  },
  async portal() {
    throw badRequest('Manual billing has no self-service portal. Contact support to change or cancel your plan.');
  },
  async handleWebhook() {
    throw badRequest('Manual provider has no webhook.');
  },
};

const providers = { stripe: stripeProvider, manual: manualProvider };
export const payments = providers[env.payments.provider] || manualProvider;
