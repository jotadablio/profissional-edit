// Rotas do cliente (o link do pedido carrega id + token):
//   POST /api/pedido/abrir              { payment_id } ou { session_id }  -> confere o pagamento e abre o pedido
//   GET  /api/pedido?id&t               situação do pedido
//   POST /api/pedido/envio/iniciar      dados do briefing + informações do arquivo
//   PUT  /api/pedido/envio/parte?id&t&n parte do vídeo (25 MB)
//   POST /api/pedido/envio/concluir     { id, t, parts }
//   GET  /api/pedido/baixar?id&t        vídeo editado
//   GET  /api/arquivo?id&tipo&exp&sig   link temporário assinado (usado pelo painel)
import { json } from '../lib/shared.js';
import verify from './verify.js';
import {
  orderSettings, missingConfig, getOrder, saveOrder, newOrder, orderToken, checkOrderToken, orderLink,
  checkFileLink, publicView, beginUpload, putPart, finishUpload, sendMail, validId
} from '../lib/orders.js';

export default async (req, env, ctx) => {
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/$/, '');
  const o = orderSettings(env);
  const missing = missingConfig(o);
  if (missing) {
    console.error('pedido:', missing);
    return json({ error: 'O envio de vídeos está em manutenção. Tente de novo em alguns minutos.' }, 503);
  }

  if (path === '/api/arquivo' && req.method === 'GET') return signedFile(url, o);
  if (path === '/api/pedido/abrir' && req.method === 'POST') return open(req, env, o, url.origin);

  // Daqui para baixo, toda rota exige o link do pedido.
  const isJson = req.method === 'POST';
  const body = isJson ? await readJson(req) : {};
  const id = String(body.id || url.searchParams.get('id') || '');
  const t = String(body.t || url.searchParams.get('t') || '');
  if (!(await checkOrderToken(o.orderSecret, id, t))) return json({ error: 'Link do pedido inválido.' }, 403);
  const order = await getOrder(o.bucket, id);
  if (!order) return json({ error: 'Pedido não encontrado.' }, 404);

  if (path === '/api/pedido' && req.method === 'GET') return json(publicView(order, o));

  if (path === '/api/pedido/envio/iniciar' && req.method === 'POST') {
    if (!['aguardando_envio', 'recebido'].includes(order.status)) {
      return json({ error: 'Este pedido já está em edição. Para trocar o vídeo, fale com o suporte.' }, 409);
    }
    const nome = clip(body.nome, 80), whatsapp = clip(body.whatsapp, 30).replace(/[^\d+()\- ]/g, '');
    const email = clip(body.email, 120), prompt = clip(body.prompt, 3000);
    const formato = ['vertical', 'horizontal', 'quadrado', 'manter'].includes(body.formato) ? body.formato : 'manter';
    if (nome.length < 2) return json({ error: 'Informe seu nome.' }, 400);
    if (whatsapp.replace(/\D/g, '').length < 10) return json({ error: 'Informe um WhatsApp com DDD.' }, 400);
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: 'E-mail inválido.' }, 400);
    if (prompt.length < 10) return json({ error: 'Descreva como quer o vídeo (pelo menos uma frase).' }, 400);
    if (body.aceite !== true) return json({ error: 'É preciso aceitar os termos para enviar o vídeo.' }, 400);
    const a = body.arquivo || {};
    const r = await beginUpload(o.bucket, order, { kind: 'original', nome: a.nome, tipo: a.tipo, tamanho: a.tamanho, duracao: a.duracao }, o);
    if (r.error) return json({ error: r.error }, 400);
    order.cliente = { nome, whatsapp, email: email || order.cliente?.email || '' };
    order.briefing = { prompt, formato };
    await saveOrder(o.bucket, order);
    return json(r);
  }

  if (path === '/api/pedido/envio/parte' && req.method === 'PUT') {
    const r = await putPart(o.bucket, order, 'original', Number(url.searchParams.get('n')), req);
    return r.error ? json({ error: r.error }, r.status) : json(r.part);
  }

  if (path === '/api/pedido/envio/concluir' && req.method === 'POST') {
    const r = await finishUpload(o.bucket, order, 'original', body.parts);
    if (r.error) { await saveOrder(o.bucket, order); return json({ error: r.error }, r.status); }
    const replaced = order.original && !order.original.apagado ? order.original.key : null;
    order.original = { ...r.file, enviadoEm: new Date().toISOString(), apagado: false };
    order.status = 'recebido';
    await saveOrder(o.bucket, order);
    if (replaced && replaced !== order.original.key) await o.bucket.delete(replaced);
    const notify = sendMail(o, {
      to: o.notifyEmail,
      subject: `Novo vídeo para editar · ${order.cliente.nome}${order.origem === 'teste' ? ' (teste)' : ''}`,
      text: `Pedido ${order.id}\nCliente: ${order.cliente.nome} · WhatsApp ${order.cliente.whatsapp}\n` +
        `Formato: ${order.briefing.formato}\nVídeo: ${order.original.nome} (${Math.round(order.original.tamanho / 1048576)} MB` +
        (order.original.duracao ? `, ${Math.round(order.original.duracao)} s` : '') + `)\n\nPedido do cliente:\n${order.briefing.prompt}\n\n` +
        `Abra o painel: ${url.origin}/admin/`,
      idempotencyKey: `pe-recebido-${order.original.key}`
    });
    if (ctx?.waitUntil) ctx.waitUntil(notify); else await notify;
    return json(publicView(order, o));
  }

  if (path === '/api/pedido/baixar' && req.method === 'GET') {
    if (!order.entrega || order.entrega.apagado) return json({ error: 'O vídeo editado não está disponível.' }, 404);
    return streamFile(o.bucket, order.entrega, `profissional-edit-${order.id}`);
  }

  return json({ error: 'Rota não encontrada.' }, 404);
};

// Abre (ou reabre) o pedido de um pagamento aprovado. Chamado pela página de obrigado.
async function open(req, env, o, origin) {
  const body = await readJson(req);
  const params = new URLSearchParams();
  if (body.session_id) params.set('session_id', String(body.session_id));
  else params.set('payment_id', String(body.payment_id || ''));
  const res = await verify(new Request(`${origin}/api/verify?${params}`), env);
  const d = await res.json();
  if (d.status !== 'approved') return json({ status: d.status || 'invalid' }, res.status);
  const origem = body.session_id ? 'stripe' : 'mercadopago';
  const { order } = await ensurePaidOrder(o, { origem, paymentId: d.paymentId, valor: d.value });
  return json({ status: 'approved', id: order.id, t: await orderToken(o.orderSecret, order.id), value: d.value, paymentId: d.paymentId });
}

// Usado também pelo webhook: o pedido existe mesmo se o cliente fechar a aba depois de pagar.
export async function ensurePaidOrder(o, { origem, paymentId, valor, email = '' }) {
  const id = (origem === 'stripe' ? 'st-' : 'mp-') + String(paymentId).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 70);
  const existing = await getOrder(o.bucket, id);
  if (existing) return { order: existing, created: false };
  const order = newOrder({ id, origem, pagamento: { id: String(paymentId), valor: Number(valor) }, email });
  await saveOrder(o.bucket, order);
  return { order, created: true };
}

// E-mail com o link do pedido (só funciona com o Resend configurado e domínio próprio).
export async function paidOrderEmail(o, origin, order) {
  if (!order.cliente?.email) return;
  const link = await orderLink(origin, o.orderSecret, order.id);
  await sendMail(o, {
    to: order.cliente.email,
    subject: 'Pagamento aprovado: envie seu vídeo',
    text: `Obrigado! Seu pagamento foi aprovado.\n\nEnvie o vídeo e diga como quer a edição por este link (guarde-o, é por ele que você vai baixar o vídeo pronto):\n${link}\n\n` +
      (o.supportEmail ? `Dúvidas: ${o.supportEmail}` : ''),
    idempotencyKey: `pe-pago-${order.id}`
  });
}

async function signedFile(url, o) {
  const q = url.searchParams;
  const id = q.get('id') || '', kind = q.get('tipo') === 'entrega' ? 'entrega' : 'original';
  if (!(await checkFileLink(o.adminToken || o.orderSecret, id, kind, q.get('exp'), q.get('sig')))) {
    return json({ error: 'Link expirado. Gere outro no painel.' }, 403);
  }
  const order = await getOrder(o.bucket, id);
  const file = order?.[kind];
  if (!file || file.apagado) return json({ error: 'Arquivo não disponível (já pode ter sido apagado).' }, 404);
  return streamFile(o.bucket, file, `${kind}-${order.id}`);
}

export async function streamFile(bucket, file, baseName) {
  const obj = await bucket.get(file.key);
  if (!obj) return json({ error: 'Arquivo não encontrado.' }, 404);
  const ext = file.key.split('.').pop();
  return new Response(obj.body, {
    headers: {
      'content-type': file.tipo || 'application/octet-stream',
      'content-length': String(obj.size),
      'content-disposition': `attachment; filename="${baseName}.${ext}"`,
      'cache-control': 'no-store'
    }
  });
}

export async function readJson(req) {
  try { return (await req.json()) || {}; } catch { return {}; }
}
function clip(v, max) { return String(v ?? '').trim().slice(0, max); }
export { validId };
