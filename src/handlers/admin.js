// Painel da equipe. Toda rota exige o cabeçalho  Authorization: Bearer <ADMIN_TOKEN>.
//   GET  /api/admin/pedidos                 lista de pedidos (mais recentes primeiro)
//   GET  /api/admin/link?id&tipo            link temporário para baixar original/entrega
//   POST /api/admin/teste      { nota }     cria um pedido de teste (sem pagamento) e devolve o link
//   POST /api/admin/status     { id, status }
//   POST /api/admin/apagar     { id }       apaga os vídeos do pedido agora (pedido de exclusão LGPD)
//   POST /api/admin/entrega/iniciar   { id, arquivo }
//   PUT  /api/admin/entrega/parte?id&n
//   POST /api/admin/entrega/concluir  { id, parts }
import { json } from '../lib/shared.js';
import { safeEqual } from '../lib/crypto.js';
import {
  orderSettings, missingConfig, getOrder, saveOrder, newOrder, orderLink, signFileLink,
  beginUpload, putPart, finishUpload, sendMail, addDays
} from '../lib/orders.js';
import { readJson, streamFile } from './pedido.js';

const STATUS = ['aguardando_envio', 'recebido', 'em_edicao', 'entregue', 'cancelado'];

export default async (req, env) => {
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/$/, '');
  const o = orderSettings(env);
  const missing = missingConfig(o, { admin: true });
  if (missing) return json({ error: missing }, 503);

  const auth = req.headers.get('authorization') || '';
  if (!safeEqual(auth, `Bearer ${o.adminToken}`)) {
    await new Promise(r => setTimeout(r, 400)); // freia tentativas de adivinhar a senha
    return json({ error: 'Senha incorreta.' }, 401);
  }

  if (path === '/api/admin/pedidos' && req.method === 'GET') {
    const orders = [];
    let cursor;
    do {
      const page = await o.bucket.list({ prefix: 'pedidos/', cursor });
      const got = await Promise.all(page.objects.map(obj => o.bucket.get(obj.key).then(x => x && x.json())));
      orders.push(...got.filter(Boolean));
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
    orders.sort((a, b) => (b.criadoEm || '').localeCompare(a.criadoEm || ''));
    const out = await Promise.all(orders.map(async x => ({
      ...x,
      envio: x.envio ? { iniciadoEm: x.envio.iniciadoEm, kind: x.envio.kind } : null,
      linkCliente: await orderLink(url.origin, o.orderSecret, x.id),
      expiraEm: x.entrega?.entregueEm ? addDays(x.entrega.entregueEm, o.keepDays) : null,
      originalApagaEm: x.original?.enviadoEm ? addDays(x.original.enviadoEm, o.keepDays) : null
    })));
    return json({ pedidos: out, prazoHoras: o.deliveryHours, diasGuardados: o.keepDays });
  }

  if (path === '/api/admin/link' && req.method === 'GET') {
    const kind = url.searchParams.get('tipo') === 'entrega' ? 'entrega' : 'original';
    const order = await getOrder(o.bucket, url.searchParams.get('id') || '');
    if (!order?.[kind] || order[kind].apagado) return json({ error: 'Arquivo não disponível.' }, 404);
    return json({ url: await signFileLink(o.adminToken, order.id, kind) });
  }

  if (path === '/api/admin/teste' && req.method === 'POST') {
    const body = await readJson(req);
    const rand = crypto.getRandomValues(new Uint8Array(6));
    const id = 'teste-' + [...rand].map(b => b.toString(16).padStart(2, '0')).join('');
    const order = newOrder({ id, origem: 'teste', nota: String(body.nota || '').slice(0, 120) });
    await saveOrder(o.bucket, order);
    return json({ id, link: await orderLink(url.origin, o.orderSecret, id) });
  }

  const body = req.method === 'POST' ? await readJson(req) : {};
  const id = String(body.id || url.searchParams.get('id') || '');
  const order = await getOrder(o.bucket, id);
  if (!order) return json({ error: 'Pedido não encontrado.' }, 404);

  if (path === '/api/admin/status' && req.method === 'POST') {
    if (!STATUS.includes(body.status)) return json({ error: 'Situação inválida.' }, 400);
    order.status = body.status;
    await saveOrder(o.bucket, order);
    return json({ ok: true, status: order.status });
  }

  if (path === '/api/admin/apagar' && req.method === 'POST') {
    const keys = [order.original, order.entrega].filter(f => f && !f.apagado).map(f => f.key);
    if (keys.length) await o.bucket.delete(keys);
    if (order.original) order.original.apagado = true;
    if (order.entrega) order.entrega.apagado = true;
    await saveOrder(o.bucket, order);
    return json({ ok: true, apagados: keys.length });
  }

  if (path === '/api/admin/entrega/iniciar' && req.method === 'POST') {
    const a = body.arquivo || {};
    const r = await beginUpload(o.bucket, order, { kind: 'entrega', nome: a.nome, tipo: a.tipo, tamanho: a.tamanho, duracao: a.duracao }, { ...o, maxBytes: 4 * 1024 * 1024 * 1024 });
    if (r.error) return json({ error: r.error }, 400);
    await saveOrder(o.bucket, order);
    return json(r);
  }

  if (path === '/api/admin/entrega/parte' && req.method === 'PUT') {
    const r = await putPart(o.bucket, order, 'entrega', Number(url.searchParams.get('n')), req);
    return r.error ? json({ error: r.error }, r.status) : json(r.part);
  }

  if (path === '/api/admin/entrega/concluir' && req.method === 'POST') {
    const r = await finishUpload(o.bucket, order, 'entrega', body.parts);
    if (r.error) { await saveOrder(o.bucket, order); return json({ error: r.error }, r.status); }
    const replaced = order.entrega && !order.entrega.apagado ? order.entrega.key : null;
    order.entrega = { ...r.file, entregueEm: new Date().toISOString(), apagado: false };
    order.status = 'entregue';
    await saveOrder(o.bucket, order);
    if (replaced && replaced !== order.entrega.key) await o.bucket.delete(replaced);
    const link = await orderLink(url.origin, o.orderSecret, order.id);
    const emailed = order.cliente?.email ? await sendMail(o, {
      to: order.cliente.email,
      subject: 'Seu vídeo editado está pronto',
      text: `Olá, ${order.cliente.nome || 'tudo bem'}!\n\nSeu vídeo editado está pronto. Baixe por este link (fica disponível por ${o.keepDays} dias):\n${link}\n\n` +
        (o.supportEmail ? `Dúvidas ou ajustes: ${o.supportEmail}` : ''),
      idempotencyKey: `pe-entrega-${order.entrega.key}`
    }) : false;
    return json({ ok: true, link, emailEnviado: emailed });
  }

  if (path === '/api/admin/baixar' && req.method === 'GET') {
    const kind = url.searchParams.get('tipo') === 'entrega' ? 'entrega' : 'original';
    if (!order[kind] || order[kind].apagado) return json({ error: 'Arquivo não disponível.' }, 404);
    return streamFile(o.bucket, order[kind], `${kind}-${order.id}`);
  }

  return json({ error: 'Rota não encontrada.' }, 404);
};
