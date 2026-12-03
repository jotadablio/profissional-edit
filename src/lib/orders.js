// Pedidos do serviço de edição.
// Tudo fica no R2 (binding FILES):
//   pedidos/<id>.json            dados do pedido (pequeno, fica 90 dias)
//   videos/<id>/original-*.ext   vídeo enviado pelo cliente (apagado em KEEP_DAYS)
//   videos/<id>/entrega-*.ext    vídeo editado (apagado KEEP_DAYS depois da entrega)
import { hmacHex, safeEqual } from './crypto.js';

export const PART_SIZE = 25 * 1024 * 1024; // 25 MB por parte (abaixo do limite de 100 MB por requisição)

export function orderSettings(env = {}) {
  const num = (name, fallback) => {
    const n = Number(env[name]);
    return Number.isFinite(n) && n > 0 ? n : fallback;
  };
  return {
    bucket: env.FILES || null,
    orderSecret: env.ORDER_SECRET || '',
    adminToken: env.ADMIN_TOKEN || '',
    maxSeconds: num('MAX_SECONDS', 180),
    maxBytes: num('MAX_MB', 1024) * 1024 * 1024,
    keepDays: num('KEEP_DAYS', 7),
    deliveryHours: num('DELIVERY_HOURS', 48),
    notifyEmail: env.NOTIFY_EMAIL || '',
    resendKey: env.RESEND_API_KEY || '',
    emailFrom: env.EMAIL_FROM || 'Profissional Edit <onboarding@resend.dev>',
    supportEmail: env.SUPPORT_EMAIL || ''
  };
}

// Por que um pedido não pode ser atendido agora (configuração faltando)?
export function missingConfig(o, { admin = false } = {}) {
  if (!o.bucket) return 'O armazenamento de vídeos (R2, binding FILES) não está ligado.';
  if (!o.orderSecret || o.orderSecret.length < 16) return 'O segredo ORDER_SECRET não está configurado (mínimo 16 caracteres).';
  if (admin && (!o.adminToken || o.adminToken.length < 12)) return 'A senha ADMIN_TOKEN não está configurada (mínimo 12 caracteres).';
  return '';
}

export const validId = id => typeof id === 'string' && /^[A-Za-z0-9_-]{4,80}$/.test(id);
const orderKey = id => `pedidos/${id}.json`;

export async function getOrder(bucket, id) {
  if (!validId(id)) return null;
  const obj = await bucket.get(orderKey(id));
  return obj ? obj.json() : null;
}

export async function saveOrder(bucket, order) {
  order.atualizadoEm = new Date().toISOString();
  await bucket.put(orderKey(order.id), JSON.stringify(order), {
    httpMetadata: { contentType: 'application/json' }
  });
  return order;
}

export function newOrder({ id, origem, pagamento = null, nota = '', email = '' }) {
  const now = new Date().toISOString();
  return {
    id,
    origem,              // 'mercadopago' | 'stripe' | 'teste'
    status: 'aguardando_envio',
    criadoEm: now,
    atualizadoEm: now,
    pagamento,           // { id, valor } ou null (teste)
    nota,                // anotação interna (pedidos de teste)
    cliente: { nome: '', whatsapp: '', email: email || '' },
    briefing: null,      // { prompt, formato }
    original: null,      // { key, nome, tipo, tamanho, duracao, enviadoEm, apagado }
    entrega: null,       // { key, nome, tipo, tamanho, entregueEm, apagado }
    envio: null          // envio em andamento: { kind, key, uploadId, nome, tipo, tamanho, duracao, iniciadoEm }
  };
}

// Token do link do pedido: HMAC do id. Não fica salvo em lugar nenhum.
export async function orderToken(secret, id) {
  return (await hmacHex(secret, 'pedido:' + id)).slice(0, 32);
}
export async function checkOrderToken(secret, id, token) {
  if (!secret || !validId(id) || typeof token !== 'string') return false;
  return safeEqual(await orderToken(secret, id), token);
}
export async function orderLink(origin, secret, id) {
  return `${origin}/pedido/?id=${encodeURIComponent(id)}&t=${await orderToken(secret, id)}`;
}

// Links temporários de download para o painel (o navegador não manda cabeçalho de senha num link).
export async function signFileLink(secret, id, kind, ttlSeconds = 900) {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const sig = (await hmacHex(secret, `arquivo:${id}:${kind}:${exp}`)).slice(0, 40);
  return `/api/arquivo?id=${encodeURIComponent(id)}&tipo=${kind}&exp=${exp}&sig=${sig}`;
}
export async function checkFileLink(secret, id, kind, exp, sig) {
  if (!secret || !validId(id) || !/^\d{9,12}$/.test(exp || '') || Number(exp) < Date.now() / 1000) return false;
  return safeEqual((await hmacHex(secret, `arquivo:${id}:${kind}:${exp}`)).slice(0, 40), sig || '');
}

// O que o cliente pode ver do próprio pedido.
export function publicView(order, o) {
  const expira = order.entrega?.entregueEm ? addDays(order.entrega.entregueEm, o.keepDays) : null;
  return {
    id: order.id,
    status: order.status,
    criadoEm: order.criadoEm,
    cliente: order.cliente,
    briefing: order.briefing,
    original: order.original ? pick(order.original, ['nome', 'tamanho', 'duracao', 'enviadoEm', 'apagado']) : null,
    entrega: order.entrega && !order.entrega.apagado ? { nome: order.entrega.nome, tamanho: order.entrega.tamanho, entregueEm: order.entrega.entregueEm, expiraEm: expira } : null,
    limites: { maxSegundos: o.maxSeconds, maxBytes: o.maxBytes, parte: PART_SIZE },
    prazoHoras: o.deliveryHours,
    diasGuardados: o.keepDays,
    teste: order.origem === 'teste'
  };
}

export function addDays(iso, days) {
  return new Date(new Date(iso).getTime() + days * 86400000).toISOString();
}
function pick(obj, keys) {
  const out = {};
  for (const k of keys) if (obj[k] !== undefined) out[k] = obj[k];
  return out;
}

// ---------- Envio em partes (multipart do R2), usado pelo cliente e pelo painel ----------

const EXT = { 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm', 'video/x-matroska': 'mkv', 'video/3gpp': '3gp', 'video/x-m4v': 'm4v' };

export function cleanFileName(name) {
  return String(name || 'video').normalize('NFKD').replace(/[^\w.\- ]+/g, '').replace(/\s+/g, '-').slice(0, 80) || 'video';
}

// Valida o arquivo e abre o envio. Se havia um envio pela metade, ele é cancelado.
export async function beginUpload(bucket, order, { kind, nome, tipo, tamanho, duracao }, o) {
  tipo = String(tipo || '').toLowerCase();
  tamanho = Number(tamanho);
  if (!tipo.startsWith('video/')) return { error: 'Envie um arquivo de vídeo (MP4, MOV ou WEBM).' };
  if (!Number.isFinite(tamanho) || tamanho <= 0) return { error: 'Arquivo vazio ou tamanho desconhecido.' };
  if (tamanho > o.maxBytes) return { error: `O vídeo passa de ${Math.round(o.maxBytes / 1048576)} MB.` };
  let dur = duracao === null || duracao === undefined || duracao === '' ? null : Number(duracao);
  if (dur !== null && !Number.isFinite(dur)) dur = null;
  if (kind === 'original' && dur !== null && dur > o.maxSeconds + 1) {
    return { error: `O vídeo tem ${Math.round(dur)} segundos. O limite é ${o.maxSeconds} segundos.` };
  }
  await abortPending(bucket, order);
  const ext = EXT[tipo] || (cleanFileName(nome).split('.').pop() || 'mp4').slice(0, 5).toLowerCase();
  const key = `videos/${order.id}/${kind}-${Date.now()}.${ext}`;
  const mpu = await bucket.createMultipartUpload(key, { httpMetadata: { contentType: tipo } });
  order.envio = { kind, key, uploadId: mpu.uploadId, nome: cleanFileName(nome), tipo, tamanho, duracao: dur, iniciadoEm: new Date().toISOString() };
  return { partSize: PART_SIZE, partes: Math.ceil(tamanho / PART_SIZE) };
}

export async function putPart(bucket, order, kind, n, request) {
  const env = order.envio;
  if (!env || env.kind !== kind) return { error: 'Nenhum envio em andamento. Recomece o envio.', status: 409 };
  const total = Math.ceil(env.tamanho / PART_SIZE);
  if (!Number.isInteger(n) || n < 1 || n > total) return { error: 'Parte inválida.', status: 400 };
  const len = Number(request.headers.get('content-length'));
  const expected = n < total ? PART_SIZE : env.tamanho - PART_SIZE * (total - 1);
  if (len !== expected) return { error: `Tamanho da parte ${n} inesperado.`, status: 400 };
  if (!request.body) return { error: 'Parte vazia.', status: 400 };
  const mpu = bucket.resumeMultipartUpload(env.key, env.uploadId);
  const part = await mpu.uploadPart(n, request.body);
  return { part: { partNumber: part.partNumber, etag: part.etag } };
}

export async function finishUpload(bucket, order, kind, parts) {
  const env = order.envio;
  if (!env || env.kind !== kind) return { error: 'Nenhum envio em andamento.', status: 409 };
  const total = Math.ceil(env.tamanho / PART_SIZE);
  if (!Array.isArray(parts) || parts.length !== total) return { error: 'Faltam partes do vídeo. Tente enviar de novo.', status: 400 };
  const clean = parts
    .map(p => ({ partNumber: Number(p.partNumber), etag: String(p.etag || '') }))
    .sort((a, b) => a.partNumber - b.partNumber);
  if (clean.some((p, i) => p.partNumber !== i + 1 || !p.etag)) return { error: 'Partes fora de ordem. Tente enviar de novo.', status: 400 };
  const mpu = bucket.resumeMultipartUpload(env.key, env.uploadId);
  const obj = await mpu.complete(clean);
  if (obj.size !== env.tamanho) {
    await bucket.delete(env.key);
    order.envio = null;
    return { error: 'O vídeo chegou incompleto. Tente enviar de novo.', status: 400 };
  }
  const file = { key: env.key, nome: env.nome, tipo: env.tipo, tamanho: obj.size, duracao: env.duracao };
  order.envio = null;
  return { file };
}

async function abortPending(bucket, order) {
  if (!order.envio) return;
  try { await bucket.resumeMultipartUpload(order.envio.key, order.envio.uploadId).abort(); } catch { /* já expirou */ }
  order.envio = null;
}

// ---------- Avisos por e-mail (Resend) ----------

export async function sendMail(o, { to, subject, text, idempotencyKey }) {
  if (!o.resendKey || !to) return false;
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${o.resendKey}`,
        'Content-Type': 'application/json',
        ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {})
      },
      body: JSON.stringify({ from: o.emailFrom, to: [to], reply_to: o.supportEmail || undefined, subject, text })
    });
    if (!res.ok && res.status !== 409) console.error('e-mail falhou', res.status, await res.text());
    return res.ok;
  } catch (e) {
    console.error('e-mail falhou', e.message);
    return false;
  }
}

// ---------- Limpeza diária (cron) ----------

export async function cleanup(bucket, keepDays, now = Date.now()) {
  const limit = now - keepDays * 86400000;
  let deleted = 0, cursor;
  do {
    const page = await bucket.list({ prefix: 'videos/', cursor });
    const old = page.objects.filter(obj => new Date(obj.uploaded).getTime() < limit).map(obj => obj.key);
    if (old.length) { await bucket.delete(old); deleted += old.length; }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);

  // Marca nos pedidos o que já foi apagado; dados do pedido somem após 90 dias.
  const orderLimit = now - 90 * 86400000;
  cursor = undefined;
  do {
    const page = await bucket.list({ prefix: 'pedidos/', cursor });
    for (const obj of page.objects) {
      const order = await (await bucket.get(obj.key))?.json();
      if (!order) continue;
      if (new Date(order.criadoEm).getTime() < orderLimit) { await bucket.delete(obj.key); continue; }
      let changed = false;
      if (order.original && !order.original.apagado && new Date(order.original.enviadoEm).getTime() < limit) {
        order.original.apagado = true; changed = true;
      }
      if (order.entrega && !order.entrega.apagado && new Date(order.entrega.entregueEm).getTime() < limit) {
        order.entrega.apagado = true; order.status = 'expirado'; changed = true;
      }
      if (changed) await saveOrder(bucket, order);
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return deleted;
}
