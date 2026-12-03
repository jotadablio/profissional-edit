// Entrada do Worker da Cloudflare.
// As páginas (pasta public/) são servidas direto pela Cloudflare; só /api/* chega aqui.
import checkout from './handlers/checkout.js';
import verify from './handlers/verify.js';
import webhook from './handlers/webhook.js';
import stripeCheckout from './handlers/stripe-checkout.js';
import stripeWebhook from './handlers/stripe-webhook.js';
import pedido from './handlers/pedido.js';
import admin from './handlers/admin.js';
import { orderSettings, cleanup } from './lib/orders.js';

const routes = {
  '/api/checkout': checkout,
  '/api/verify': verify,
  '/api/webhook': webhook,
  '/api/stripe-checkout': stripeCheckout,
  '/api/stripe-webhook': stripeWebhook
};

function route(pathname) {
  const p = pathname.replace(/\/$/, '');
  if (routes[p]) return routes[p];
  if (p === '/api/pedido' || p.startsWith('/api/pedido/') || p === '/api/arquivo') return pedido;
  if (p.startsWith('/api/admin/')) return admin;
  return null;
}

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    const handler = route(pathname);
    if (handler) {
      try {
        return await handler(request, env, ctx);
      } catch (e) {
        console.error('erro em', pathname, e && e.stack || e);
        return new Response(JSON.stringify({ error: 'Erro interno. Tente novamente em instantes.' }), {
          status: 500, headers: { 'content-type': 'application/json; charset=utf-8' }
        });
      }
    }
    // Qualquer outro caminho: arquivos da pasta public/
    return env.ASSETS.fetch(request);
  },

  // Todo dia (cron em wrangler.jsonc): apaga vídeos com mais de KEEP_DAYS dias.
  async scheduled(event, env, ctx) {
    const o = orderSettings(env);
    if (!o.bucket) return;
    ctx.waitUntil(cleanup(o.bucket, o.keepDays).then(n => console.log('limpeza: vídeos apagados', n)));
  }
};
