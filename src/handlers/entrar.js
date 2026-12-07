// Contas: cadastro com e-mail + senha (o e-mail é confirmado por código só no cadastro)
// e, nos acessos seguintes, login com e-mail + senha.
//   POST /api/entrar/cadastro   { email, senha }          manda o código de confirmação
//   POST /api/entrar/confirmar  { email, codigo, senha? }  confirma o código (cadastro ou nova senha) e abre a sessão
//   POST /api/entrar/login      { email, senha }
//   POST /api/entrar/recuperar  { email }                 manda o código para criar uma nova senha
//   POST /api/sair
import { json } from '../lib/shared.js';
import { getDb } from '../lib/db.js';
import { appSettings, sendMail } from '../lib/files.js';
import {
  normEmail, validEmail, issueCode, checkCode, upsertUser, createSession, endSession, clearCookie, sameSiteJson,
  passwordProblem, hashPassword, checkPassword, needsRehash, tooManyFailures, recordFailure, clearFailures
} from '../lib/auth.js';

const ASSUNTO = {
  cadastro: c => `Confirme seu cadastro: ${c}`,
  senha: c => `Código para criar sua senha: ${c}`
};
const TEXTO = {
  cadastro: c => `Seu código para confirmar o cadastro na Profissional Edit é:\n\n${c}\n\nEle vale por 10 minutos. Se não foi você que pediu, ignore este e-mail.`,
  senha: c => `Seu código para criar uma nova senha na Profissional Edit é:\n\n${c}\n\nEle vale por 10 minutos. Se não foi você que pediu, ignore este e-mail: sua senha atual continua valendo.`
};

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
  const user = await db.prepare('SELECT * FROM usuarios WHERE email = ?').bind(email).first();

  const send = async (finalidade, senhaPendente = null) => {
    const r = await issueCode(db, o.secret, email, { keepForPanel: o.loginCodesInPanel, finalidade, senhaPendente });
    if (r.error) return json({ error: r.error }, 429);
    if (!o.loginCodesInPanel) {
      const sent = await sendMail(o, { to: email, subject: ASSUNTO[finalidade](r.code), text: TEXTO[finalidade](r.code) });
      if (!sent) return json({ error: 'Não conseguimos enviar o e-mail agora. Tente de novo em instantes.' }, 502);
    }
    return json({ ok: true, modoTeste: o.loginCodesInPanel });
  };

  if (path === '/api/entrar/cadastro') {
    const problem = passwordProblem(body.senha);
    if (problem) return json({ error: problem }, 400);
    if (user?.senha) return json({ error: 'Este e-mail já tem cadastro. Entre com sua senha ou use "Esqueci a senha".', jaExiste: true }, 409);
    return send('cadastro', await hashPassword(o.secret, body.senha));
  }

  if (path === '/api/entrar/recuperar') {
    // Mesma resposta para e-mail com ou sem conta (não revela quem é cliente).
    return send('senha');
  }

  if (path === '/api/entrar/confirmar') {
    let novaSenha = null;
    if (body.senha !== undefined && body.senha !== null && body.senha !== '') {
      const problem = passwordProblem(body.senha);
      if (problem) return json({ error: problem }, 400);
    }
    const r = await checkCode(db, o.secret, email, body.codigo);
    if (r.error) return json({ error: r.error }, 400);
    if (r.finalidade === 'cadastro') novaSenha = r.senhaPendente;
    else if (r.finalidade === 'senha') {
      if (!body.senha) return json({ error: 'Escolha a nova senha.' }, 400);
      novaSenha = await hashPassword(o.secret, body.senha);
    }
    const u = await upsertUser(db, email);
    await db.prepare('UPDATE usuarios SET verificado = 1, senha = COALESCE(?, senha) WHERE id = ?').bind(novaSenha, u.id).run();
    await clearFailures(db, email);
    const cookie = await createSession(db, u.id);
    return json({ ok: true, perfilCompleto: Boolean(u.nome && u.whatsapp) }, 200, { 'set-cookie': cookie });
  }

  if (path === '/api/entrar/login') {
    if (await tooManyFailures(db, email)) {
      return json({ error: 'Muitas tentativas erradas. Espere 15 minutos ou use "Esqueci a senha".' }, 429);
    }
    if (user && !user.senha) {
      return json({ error: 'Sua conta ainda não tem senha. Use "Esqueci a senha" para criar uma.', semSenha: true }, 400);
    }
    const ok = user && await checkPassword(o.secret, body.senha, user.senha);
    if (!ok) {
      await recordFailure(db, email);
      return json({ error: 'E-mail ou senha incorretos.' }, 400);
    }
    if (needsRehash(user.senha)) {
      await db.prepare('UPDATE usuarios SET senha = ? WHERE id = ?').bind(await hashPassword(o.secret, body.senha), user.id).run();
    }
    await clearFailures(db, email);
    const cookie = await createSession(db, user.id);
    return json({ ok: true, perfilCompleto: Boolean(user.nome && user.whatsapp) }, 200, { 'set-cookie': cookie });
  }

  return json({ error: 'Rota não encontrada.' }, 404);
};
