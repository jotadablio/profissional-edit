// Entrada do Worker da Cloudflare.
// As páginas (pasta public/) são servidas direto pela Cloudflare; só /api/* chega aqui.
import checkout from './handlers/checkout.js';
import webhook from './handlers/webhook.js';
import entrar from './handlers/entrar.js';
import conta from './handlers/conta.js';
import admin from './handlers/admin.js';
import { getDb } from './lib/db.js';
import { appSettings } from './lib/files.js';
import { cleanup } from './lib/cleanup.js';
import { packages, creditDays, EXATO_MIN } from './lib/credits.js';
import { catalogo } from './lib/catalogo.js';
import { midia } from './lib/midia.js';

const pacotes = (req, env) => new Response(JSON.stringify({ pacotes: packages(env), exatoMin: EXATO_MIN, validadeDias: creditDays(env), catalogo: catalogo() }), {
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=300' }
});

function route(pathname) {
  const p = pathname.replace(/\/$/, '');
  if (p === '/api/checkout') return checkout;
  if (p === '/api/pacotes' || p === '/api/catalogo') return pacotes;
  if (p === '/api/webhook') return webhook;
  if (p.startsWith('/api/entrar/') || p === '/api/sair') return entrar;
  if (p === '/api/conta' || p.startsWith('/api/conta/')) return conta;
  if (p.startsWith('/api/admin/') || p === '/api/arquivo') return admin;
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
    if (pathname.startsWith('/api/')) {
      return new Response(JSON.stringify({ error: 'Rota não encontrada.' }), { status: 404, headers: { 'content-type': 'application/json; charset=utf-8' } });
    }
    if (pathname.startsWith('/midia/')) return midia(request, env);
    return env.ASSETS.fetch(request);
  },

  // Todo dia (cron em wrangler.jsonc): apaga vídeos com mais de KEEP_DAYS dias e registros vencidos.
  async scheduled(event, env, ctx) {
    const o = appSettings(env);
    ctx.waitUntil((async () => {
      const db = await getDb(env);
      const n = await cleanup(db, o.bucket, o.keepDays);
      console.log('limpeza: vídeos apagados', n);
    })());
  }
};
