// Login por e-mail + código de 6 dígitos, e sessões por cookie.
import { hmacHex, safeEqual } from './crypto.js';
import { nowIso, randomId } from './db.js';

export const COOKIE = '__Host-pe_sessao';
const CODE_MINUTES = 10;
const MAX_TRIES = 5;
const MAX_CODES_PER_HOUR = 5;
const SESSION_DAYS = 30;

export const normEmail = e => String(e || '').trim().toLowerCase().slice(0, 120);
export const validEmail = e => /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(e);

async function sha256(text) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}

// Cria um código e devolve-o (o chamador decide se manda por e-mail ou guarda para o painel).
export async function issueCode(db, secret, email, { keepForPanel = false } = {}) {
  const now = Date.now();
  const recent = await db.prepare('SELECT COUNT(*) AS n FROM codigos WHERE email = ? AND criado_em > ?')
    .bind(email, now - 3600000).first();
  if (recent.n >= MAX_CODES_PER_HOUR) return { error: 'Muitos códigos pedidos. Espere alguns minutos e tente de novo.' };
  const n = crypto.getRandomValues(new Uint32Array(1))[0] % 1000000;
  const code = String(n).padStart(6, '0');
  await db.prepare('INSERT INTO codigos (email, hash, expira_em, criado_em, codigo_teste) VALUES (?, ?, ?, ?, ?)')
    .bind(email, await hmacHex(secret, `login:${email}:${code}`), now + CODE_MINUTES * 60000, now, keepForPanel ? code : null).run();
  return { code };
}

export async function checkCode(db, secret, email, code) {
  code = String(code || '').replace(/\D/g, '');
  const row = await db.prepare('SELECT id, hash, tentativas FROM codigos WHERE email = ? AND expira_em > ? ORDER BY id DESC LIMIT 1')
    .bind(email, Date.now()).first();
  if (!row) return { error: 'Código expirado. Peça um novo.' };
  if (row.tentativas >= MAX_TRIES) return { error: 'Muitas tentativas. Peça um novo código.' };
  if (code.length !== 6 || !safeEqual(await hmacHex(secret, `login:${email}:${code}`), row.hash)) {
    await db.prepare('UPDATE codigos SET tentativas = tentativas + 1 WHERE id = ?').bind(row.id).run();
    return { error: 'Código incorreto.' };
  }
  await db.prepare('DELETE FROM codigos WHERE email = ?').bind(email).run();
  return { ok: true };
}

export async function upsertUser(db, email) {
  let user = await db.prepare('SELECT * FROM usuarios WHERE email = ?').bind(email).first();
  if (!user) {
    const id = randomId('u', 8);
    await db.prepare('INSERT INTO usuarios (id, email, criado_em) VALUES (?, ?, ?) ON CONFLICT(email) DO NOTHING').bind(id, email, nowIso()).run();
    user = await db.prepare('SELECT * FROM usuarios WHERE email = ?').bind(email).first();
  }
  return user;
}

export async function createSession(db, userId) {
  const token = randomId('', 32);
  const now = Date.now();
  await db.prepare('INSERT INTO sessoes (hash, usuario_id, expira_em, criado_em) VALUES (?, ?, ?, ?)')
    .bind(await sha256(token), userId, now + SESSION_DAYS * 86400000, now).run();
  await db.prepare('UPDATE usuarios SET ultimo_acesso = ? WHERE id = ?').bind(nowIso(), userId).run();
  return `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}`;
}

export const clearCookie = `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;

function readToken(req) {
  const m = (req.headers.get('cookie') || '').match(new RegExp(`(?:^|;\\s*)${COOKIE.replace(/[-]/g, '\\-')}=([a-f0-9]{64})`));
  return m ? m[1] : null;
}

export async function currentUser(db, req) {
  const token = readToken(req);
  if (!token) return null;
  return db.prepare(
    `SELECT u.* FROM sessoes s JOIN usuarios u ON u.id = s.usuario_id WHERE s.hash = ? AND s.expira_em > ?`
  ).bind(await sha256(token), Date.now()).first();
}

export async function endSession(db, req) {
  const token = readToken(req);
  if (token) await db.prepare('DELETE FROM sessoes WHERE hash = ?').bind(await sha256(token)).run();
}

// Pedidos que mudam algo precisam vir do próprio site, em JSON (barra formulários de outros sites).
export function sameSiteJson(req) {
  const origin = req.headers.get('origin');
  if (origin && origin !== new URL(req.url).origin) return false;
  return (req.headers.get('content-type') || '').includes('application/json');
}

// Só aceita voltar para caminhos do próprio site.
export function safeReturn(path) {
  return typeof path === 'string' && /^\/(?!\/)[\w\-./?=&%]*$/.test(path) ? path : '/conta/';
}
