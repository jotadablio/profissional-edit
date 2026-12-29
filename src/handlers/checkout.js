// GET /api/checkout?pacote=10&src=a&v=jump-cut&utm_...   ou   ?pacote=exato&creditos=12.3 (quantidade exata)
// Precisa estar logado (os créditos vão para a conta). Sem login, manda para /entrar/ e volta aqui depois.
import { settings, PRODUCT_ID } from '../lib/shared.js';
import { getDb } from '../lib/db.js';
import { currentUser } from '../lib/auth.js';
import { packages, exactPackage, createPurchase } from '../lib/credits.js';

const clean = (s, max = 40) => String(s || '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, max);
const text = (msg, status) => new Response(msg, { status, headers: { 'content-type': 'text/plain; charset=utf-8' } });

export default async (req, env) => {
  const cfg = settings(env);
  const url = new URL(req.url);
  if (!cfg.token) return text('Checkout ainda não configurado: defina MP_ACCESS_TOKEN na Cloudflare.', 500);
  const db = await getDb(env);
  if (!db) return text('Loja em manutenção. Tente de novo em alguns minutos.', 503);

  const exato = url.searchParams.get('pacote') === 'exato';
  const pkg = exato ? exactPackage(env, url.searchParams.get('creditos')) : packages(env).find(p => p.id === url.searchParams.get('pacote')) || packages(env)[0];
  if (!pkg) return text('Quantidade de créditos inválida. Volte e monte o vídeo de novo.', 400);
  const user = await currentUser(db, req);
  if (!user) {
    const volta = `/api/checkout?${url.searchParams}`;
    return new Response(null, { status: 303, headers: { Location: `/entrar/?volta=${encodeURIComponent(volta)}`, 'cache-control': 'no-store' } });
  }

  const src = clean(url.searchParams.get('src')) || 'a';
  const v = clean(url.searchParams.get('v')) || 'geral';
  const utm = {};
  for (const k of ['utm_source', 'utm_campaign', 'utm_content', 'utm_term']) {
    const val = url.searchParams.get(k);
    if (val) utm[k] = String(val).slice(0, 60);
  }
  const compraId = await createPurchase(db, { userId: user.id, pkg, nota: `${src}/${v}` });
  const qtd = String(pkg.creditos).replace('.', ',');
  const titulo = pkg.creditos === 1 ? '1 crédito de edição de vídeo' : `${qtd} créditos de edição de vídeo`;

  const preference = {
    items: [{
      id: `${PRODUCT_ID}-${pkg.id}`,
      title: `Profissional Edit · ${titulo}`,
      description: `${qtd} crédito(s) de edição de vídeo com IA e revisão humana`,
      category_id: 'services',
      quantity: 1,
      currency_id: 'BRL',
      unit_price: pkg.preco
    }],
    payer: { email: user.email, ...(user.nome ? { name: user.nome } : {}) },
    external_reference: compraId,
    metadata: { product: PRODUCT_ID, compra_id: compraId, pacote: pkg.id, page: src, video: v, ...utm },
    back_urls: {
      success: `${url.origin}/conta/?compra=${compraId}`,
      pending: `${url.origin}/conta/?compra=${compraId}`,
      failure: `${url.origin}/conta/?compra=${compraId}`
    },
    auto_return: 'approved',
    notification_url: `${url.origin}/api/webhook?source_news=webhooks`,
    statement_descriptor: cfg.statementDescriptor,
    payment_methods: { excluded_payment_types: [{ id: 'ticket' }], installments: 12 },
    expires: true,
    expiration_date_to: new Date(Date.now() + 24 * 3600 * 1000).toISOString()
  };

  const res = await fetch('https://api.mercadopago.com/checkout/preferences', {
    method: 'POST',
    headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json', 'X-Idempotency-Key': compraId },
    body: JSON.stringify(preference)
  });
  if (!res.ok) {
    console.error('Erro ao criar preferência', res.status, await res.text());
    return text('Não foi possível abrir o pagamento agora. Tente novamente em instantes.', 502);
  }
  const data = await res.json();
  return new Response(null, { status: 303, headers: { Location: data.init_point || data.sandbox_init_point, 'cache-control': 'no-store' } });
};
