// POST /api/stripe-webhook  (eventos da Stripe)
// Ouça os eventos: checkout.session.completed e checkout.session.async_payment_succeeded.
import { settings, json } from '../lib/shared.js';
import { orderSettings, missingConfig } from '../lib/orders.js';
import { ensurePaidOrder, paidOrderEmail } from './pedido.js';
import { stripeApi, checkSession, validStripeSignature } from '../lib/stripe.js';

export default async (req, env) => {
  const cfg = settings(env);
  const raw = await req.text();

  if (!(await validStripeSignature(raw, req.headers.get('stripe-signature'), cfg.stripeWebhookSecret))) {
    return json({ ok: false, reason: 'assinatura inválida' }, 400);
  }

  let event;
  try { event = JSON.parse(raw); } catch { return json({ ok: false }, 400); }

  const relevant = ['checkout.session.completed', 'checkout.session.async_payment_succeeded'];
  if (!relevant.includes(event.type)) return json({ ok: true, ignored: true });

  let s;
  try {
    // Busca a sessão de novo na API em vez de confiar só no corpo do evento.
    s = await stripeApi(`checkout/sessions/${encodeURIComponent(event.data.object.id)}`, cfg.stripeSecret);
  } catch (e) {
    console.error('stripe-webhook: falha ao consultar sessão', e.message);
    return json({ ok: false }, 500);
  }

  const check = checkSession(s, cfg.price);
  console.log('stripe-webhook', JSON.stringify({ id: s.id, type: event.type, payment_status: s.payment_status, product: check.isProduct }));
  if (!check.paid) return json({ ok: true });

  const o = orderSettings(env);
  const missing = missingConfig(o);
  if (missing) { console.error('stripe-webhook:', missing); return json({ ok: false }, 500); }
  const { order, created } = await ensurePaidOrder(o, {
    origem: 'stripe', paymentId: s.payment_intent || s.id, valor: s.amount_total / 100, email: s.customer_details?.email || ''
  });
  if (created) await paidOrderEmail(o, new URL(req.url).origin, order);
  return json({ ok: true, pedido: order.id });
};

