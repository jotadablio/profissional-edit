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
export async function issueCode(db, secret, email, { keepForPanel = false, finalidade = 'login', senhaPendente = null } = {}) {
  const now = Date.now();
  const recent = await db.prepare('SELECT COUNT(*) AS n FROM codigos WHERE email = ? AND criado_em > ?')
    .bind(email, now - 3600000).first();
  if (recent.n >= MAX_CODES_PER_HOUR) return { error: 'Muitos códigos pedidos. Espere alguns minutos e tente de novo.' };
  const n = crypto.getRandomValues(new Uint32Array(1))[0] % 1000000;
  const code = String(n).padStart(6, '0');
  await db.prepare('INSERT INTO codigos (email, hash, expira_em, criado_em, codigo_teste, finalidade, senha_pendente) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(email, await hmacHex(secret, `login:${email}:${code}`), now + CODE_MINUTES * 60000, now, keepForPanel ? code : null, finalidade, senhaPendente).run();
  return { code };
}

export async function checkCode(db, secret, email, code) {
  code = String(code || '').replace(/\D/g, '');
  const row = await db.prepare('SELECT id, hash, tentativas, finalidade, senha_pendente FROM codigos WHERE email = ? AND expira_em > ? ORDER BY id DESC LIMIT 1')
    .bind(email, Date.now()).first();
  if (!row) return { error: 'Código expirado. Peça um novo.' };
  if (row.tentativas >= MAX_TRIES) return { error: 'Muitas tentativas. Peça um novo código.' };
  if (code.length !== 6 || !safeEqual(await hmacHex(secret, `login:${email}:${code}`), row.hash)) {
    await db.prepare('UPDATE codigos SET tentativas = tentativas + 1 WHERE id = ?').bind(row.id).run();
    return { error: 'Código incorreto.' };
  }
  await db.prepare('DELETE FROM codigos WHERE email = ?').bind(email).run();
  return { ok: true, finalidade: row.finalidade || 'login', senhaPendente: row.senha_pendente || null };
}

// ---------- Senhas ----------
// PBKDF2-SHA256 com sal por usuário e "pimenta" (o APP_SECRET, que não fica no banco).
// O número de iterações fica gravado no hash, então dá para aumentar depois (plano pago da Cloudflare)
// sem invalidar as senhas antigas: elas são refeitas no próximo login.
export const PBKDF2_ITERS = 50000;
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = str => Uint8Array.from(atob(str), c => c.charCodeAt(0));

async function derive(secret, senha, salt, iters) {
  const peppered = await hmacHex(secret, 'senha:' + senha);
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(peppered), 'PBKDF2', false, ['deriveBits']);
  return crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iters }, key, 256);
}

export function passwordProblem(senha) {
  if (typeof senha !== 'string' || senha.length < 8) return 'A senha precisa ter pelo menos 8 caracteres.';
  if (senha.length > 128) return 'A senha pode ter no máximo 128 caracteres.';
  if (/^\d+$/.test(senha) || /^(.)\1+$/.test(senha)) return 'Escolha uma senha mais difícil (misture letras e números).';
  return '';
}

export async function hashPassword(secret, senha, iters = PBKDF2_ITERS) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `p1$${iters}$${b64(salt)}$${b64(await derive(secret, senha, salt, iters))}`;
}

export async function checkPassword(secret, senha, stored) {
  const [v, iters, salt, hash] = String(stored || '').split('$');
  if (v !== 'p1' || !hash) return false;
  return safeEqual(b64(await derive(secret, String(senha || ''), unb64(salt), Number(iters))), hash);
}
export const needsRehash = stored => Number(String(stored || '').split('$')[1]) < PBKDF2_ITERS;

// Até 8 senhas erradas a cada 15 minutos por e-mail.
const MAX_FAILS = 8, FAIL_WINDOW = 15 * 60000;
export async function tooManyFailures(db, email) {
  const r = await db.prepare('SELECT COUNT(*) AS n FROM falhas_login WHERE email = ? AND criado_em > ?').bind(email, Date.now() - FAIL_WINDOW).first();
  return r.n >= MAX_FAILS;
}
export async function recordFailure(db, email) {
  await db.prepare('INSERT INTO falhas_login (email, criado_em) VALUES (?, ?)').bind(email, Date.now()).run();
}
export async function clearFailures(db, email) {
  await db.prepare('DELETE FROM falhas_login WHERE email = ? OR criado_em < ?').bind(email, Date.now() - 86400000).run();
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

// Conta de teste: marcada no painel (usuarios.testador) ou listada em TESTADORES (e-mails separados por vírgula).
// Envia pedidos sem gastar créditos; o pedido fica marcado como teste.
export function isTester(env, user) {
  if (!user) return false;
  if (Number(user.testador) === 1) return true;
  const lista = String(env.TESTADORES || '').split(/[\s,;]+/).map(normEmail).filter(Boolean);
  return lista.includes(normEmail(user.email));
}
