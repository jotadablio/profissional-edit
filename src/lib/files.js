// Arquivos de vídeo no R2 (binding FILES), envio em partes, links assinados e e-mail.
//   videos/<pedido>/original-*.ext   vídeo enviado pelo cliente (apagado em KEEP_DAYS)
//   videos/<pedido>/entrega-*.ext    vídeo editado (apagado KEEP_DAYS depois da entrega)
import { hmacHex, safeEqual } from './crypto.js';

export const PART_SIZE = 25 * 1024 * 1024; // 25 MB por parte (abaixo do limite de 100 MB por requisição)

export function appSettings(env = {}) {
  const num = (name, fallback) => {
    const n = Number(env[name]);
    return Number.isFinite(n) && n > 0 ? n : fallback;
  };
  return {
    db: env.DB || null,
    bucket: env.FILES || null,
    secret: env.APP_SECRET || env.ORDER_SECRET || '',
    adminToken: env.ADMIN_TOKEN || '',
    maxSeconds: num('MAX_SECONDS', 180),
    maxBytes: num('MAX_MB', 1024) * 1024 * 1024,
    keepDays: num('KEEP_DAYS', 7),
    deliveryHours: num('DELIVERY_HOURS', 48),
    notifyEmail: env.NOTIFY_EMAIL || '',
    resendKey: env.RESEND_API_KEY || '',
    emailFrom: env.EMAIL_FROM || 'Profissional Edit <onboarding@resend.dev>',
    supportEmail: env.SUPPORT_EMAIL || '',
    // Enquanto não houver domínio para mandar e-mail, os códigos de login aparecem no painel da equipe.
    loginCodesInPanel: env.LOGIN_CODIGO_NO_PAINEL === '1' || !env.RESEND_API_KEY,
    seller: { nome: env.VENDEDOR_NOME || 'Profissional Edit', doc: env.VENDEDOR_DOC || '' }
  };
}

export function missingConfig(o, { admin = false, files = true } = {}) {
  if (!o.db) return 'O banco de dados (D1, binding DB) não está ligado.';
  if (files && !o.bucket) return 'O armazenamento de vídeos (R2, binding FILES) não está ligado.';
  if (!o.secret || o.secret.length < 16) return 'O segredo APP_SECRET (ou ORDER_SECRET) não está configurado (mínimo 16 caracteres).';
  if (admin && (!o.adminToken || o.adminToken.length < 12)) return 'A senha ADMIN_TOKEN não está configurada (mínimo 12 caracteres).';
  return '';
}

// Links temporários de download para o painel (o navegador não manda cabeçalho de senha num link).
export async function signFileLink(secret, id, kind, ttlSeconds = 900) {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const sig = (await hmacHex(secret, `arquivo:${id}:${kind}:${exp}`)).slice(0, 40);
  return `/api/arquivo?id=${encodeURIComponent(id)}&tipo=${kind}&exp=${exp}&sig=${sig}`;
}
const validId = id => typeof id === 'string' && /^[A-Za-z0-9_-]{4,80}$/.test(id);

export async function checkFileLink(secret, id, kind, exp, sig) {
  if (!secret || !validId(id) || !/^\d{9,12}$/.test(exp || '') || Number(exp) < Date.now() / 1000) return false;
  return safeEqual((await hmacHex(secret, `arquivo:${id}:${kind}:${exp}`)).slice(0, 40), sig || '');
}

export function addDays(iso, days) {
  return new Date(new Date(iso).getTime() + days * 86400000).toISOString();
}
// ---------- Envio em partes (multipart do R2), usado pelo cliente e pelo painel ----------

const EXT = { 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm', 'video/x-matroska': 'mkv', 'video/3gpp': '3gp', 'video/x-m4v': 'm4v',
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/svg+xml': 'svg', 'application/pdf': 'pdf' };

export function cleanFileName(name) {
  return String(name || 'video').normalize('NFKD').replace(/[^\w.\- ]+/g, '').replace(/\s+/g, '-').slice(0, 80) || 'video';
}

// Valida o arquivo e abre o envio. Se havia um envio pela metade, ele é cancelado.
export async function beginUpload(bucket, order, { kind, nome, tipo, tamanho, duracao }, o) {
  tipo = String(tipo || '').toLowerCase();
  tamanho = Number(tamanho);
  const anexo = kind === 'anexo';
  if (anexo ? !(tipo.startsWith('video/') || tipo.startsWith('image/') || tipo === 'application/pdf') : !tipo.startsWith('video/')) {
    return { error: anexo ? 'Arquivos extras podem ser vídeo, imagem ou PDF.' : 'Envie um arquivo de vídeo (MP4, MOV ou WEBM).' };
  }
  if (!Number.isFinite(tamanho) || tamanho <= 0) return { error: 'Arquivo vazio ou tamanho desconhecido.' };
  if (tamanho > o.maxBytes) return { error: `O arquivo passa do limite de ${o.maxBytes >= 1073741824 ? Math.round(o.maxBytes / 1073741824) + ' GB' : Math.round(o.maxBytes / 1048576) + ' MB'}.` };
  let dur = duracao === null || duracao === undefined || duracao === '' ? null : Number(duracao);
  if (dur !== null && !Number.isFinite(dur)) dur = null;
  if (kind === 'original' && dur !== null && dur > o.maxSeconds + 1) {
    const fmt = x => `${Math.floor(x / 60)}:${String(Math.round(x % 60)).padStart(2, '0')}`;
    return { error: `O vídeo tem ${fmt(dur)} min. O limite para esse tipo de vídeo é ${fmt(o.maxSeconds)} min de material bruto.` };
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
