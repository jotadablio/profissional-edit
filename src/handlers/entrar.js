// POST /api/entrar/codigo     { email }          manda um código de 6 dígitos
// POST /api/entrar/verificar  { email, codigo }  confere e abre a sessão (cookie)
// POST /api/sair
import { json } from '../lib/shared.js';
import { getDb } from '../lib/db.js';
import { appSettings, sendMail } from '../lib/files.js';
import { normEmail, validEmail, issueCode, checkCode, upsertUser, createSession, endSession, clearCookie, sameSiteJson } from '../lib/auth.js';

export default async (req, env) => {
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/$/, '');
  if (req.method !== 'POST' || !sameSiteJson(req)) return json({ error: 'Requisição inválida.' }, 400);
  const o = appSettings(env);
  const db = await getDb(env);
  if (!db || !o.secret) return json({ error: 'Login em manutenção. Tente de novo em alguns minutos.' }, 503);
  let body = {};
  try { body = await req.json(); } catch { /* vazio */ }

  if (path === '/api/sair') {
    await endSession(db, req);
    return json({ ok: true }, 200, { 'set-cookie': clearCookie });
  }

  const email = normEmail(body.email);
  if (!validEmail(email)) return json({ error: 'Digite um e-mail válido.' }, 400);

  if (path === '/api/entrar/codigo') {
    const r = await issueCode(db, o.secret, email, { keepForPanel: o.loginCodesInPanel });
    if (r.error) return json({ error: r.error }, 429);
    if (!o.loginCodesInPanel) {
      const sent = await sendMail(o, {
        to: email,
        subject: `Seu código de acesso: ${r.code}`,
        text: `Seu código para entrar na Profissional Edit é:\n\n${r.code}\n\nEle vale por 10 minutos. Se não foi você que pediu, ignore este e-mail.`
      });
      if (!sent) return json({ error: 'Não conseguimos enviar o e-mail agora. Tente de novo em instantes.' }, 502);
    }
    // Mesmo retorno para e-mail com ou sem conta (não revela quem é cliente).
    return json({ ok: true, modoTeste: o.loginCodesInPanel });
  }

  if (path === '/api/entrar/verificar') {
    const r = await checkCode(db, o.secret, email, body.codigo);
    if (r.error) return json({ error: r.error }, 400);
    const user = await upsertUser(db, email);
    const cookie = await createSession(db, user.id);
    return json({ ok: true, perfilCompleto: Boolean(user.nome && user.whatsapp) }, 200, { 'set-cookie': cookie });
  }

  return json({ error: 'Rota não encontrada.' }, 404);
};
