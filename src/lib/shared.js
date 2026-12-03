// Funções e configuração compartilhadas entre os endpoints.
import { hmacHex, safeEqual } from './crypto.js';

export const PRODUCT_ID = 'profissional-edit';

export function settings(env = {}) {
  const get = (name, fallback = '') => {
    const v = env[name];
    return v === undefined || v === null || v === '' ? fallback : String(v);
  };
  return {
    token: get('MP_ACCESS_TOKEN'),
    price: Number(get('PRICE', '49.90')),
    productName: get('PRODUCT_NAME', 'Profissional Edit - Edicao de video com IA e revisao humana'),
    webhookSecret: get('MP_WEBHOOK_SECRET'),
    resendKey: get('RESEND_API_KEY'),
    emailFrom: get('EMAIL_FROM'),
    supportEmail: get('SUPPORT_EMAIL'),
    statementDescriptor: get('STATEMENT_DESCRIPTOR', 'PROFEDIT'),
    stripeSecret: get('STRIPE_SECRET_KEY'),
    stripeWebhookSecret: get('STRIPE_WEBHOOK_SECRET')
  };
}

export function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra }
  });
}

// Busca um pagamento na API do Mercado Pago (fonte da verdade, nunca confie no navegador).
export async function getPayment(id, token) {
  const res = await fetch(`https://api.mercadopago.com/v1/payments/${encodeURIComponent(id)}`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  if (!res.ok) {
    const err = new Error(`Mercado Pago respondeu ${res.status} ao consultar o pagamento`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

// O pagamento é deste produto, foi aprovado e no valor certo?
export function checkPayment(p, price) {
  const isProduct = p?.metadata?.product === PRODUCT_ID;
  const amountOk = Number(p?.transaction_amount) >= price - 0.01 && p?.currency_id === 'BRL';
  return {
    isProduct,
    amountOk,
    status: p?.status,
    approved: isProduct && amountOk && p?.status === 'approved'
  };
}

// Valida o cabeçalho x-signature do webhook (documentação do Mercado Pago):
// manifest = "id:<data.id>;request-id:<x-request-id>;ts:<ts>;"  ->  HMAC-SHA256 com a chave secreta.
export async function validSignature({ xSignature, xRequestId, dataId, secret }) {
  if (!xSignature || !secret) return false;
  let ts = '', v1 = '';
  for (const part of xSignature.split(',')) {
    const [k, val] = part.split('=').map(s => (s || '').trim());
    if (k === 'ts') ts = val;
    if (k === 'v1') v1 = val;
  }
  if (!ts || !v1) return false;
  let manifest = '';
  if (dataId) manifest += `id:${/^[a-z0-9]+$/i.test(dataId) ? dataId.toLowerCase() : dataId};`;
  if (xRequestId) manifest += `request-id:${xRequestId};`;
  manifest += `ts:${ts};`;
  return safeEqual(await hmacHex(secret, manifest), v1);
}
