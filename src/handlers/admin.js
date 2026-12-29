// Painel da equipe. Toda rota exige  Authorization: Bearer <ADMIN_TOKEN>.
//   GET  /api/admin/resumo                    pedidos, clientes e códigos de login em modo de teste
//   GET  /api/admin/link?id&tipo              link temporário para baixar original/entrega
//   POST /api/admin/status     { id, status } (cancelar devolve o crédito)
//   POST /api/admin/apagar     { id }         apaga os vídeos do pedido agora
//   POST /api/admin/creditos   { email, creditos, nota }   dá créditos (testes, cortesias)
//   POST /api/admin/entrega/iniciar   { id, arquivo }
//   PUT  /api/admin/entrega/parte?id&n
//   POST /api/admin/entrega/concluir  { id, parts }
// E, sem senha, o link assinado:  GET /api/arquivo?id&tipo&exp&sig
import { json } from '../lib/shared.js';
import { safeEqual } from '../lib/crypto.js';
import { getDb, getOrder, saveOrderFiles } from '../lib/db.js';
import { appSettings, missingConfig, signFileLink, checkFileLink, beginUpload, putPart, finishUpload, sendMail, addDays } from '../lib/files.js';
import { refundCredit, grantCredits, creditDays } from '../lib/credits.js';
import { normEmail, validEmail, upsertUser, isTester } from '../lib/auth.js';

const STATUS = ['recebido', 'em_edicao', 'entregue', 'cancelado'];

export default async (req, env) => {
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/$/, '');
  const o = appSettings(env);
  const missing = missingConfig(o, { admin: true });
  if (missing) return json({ error: missing }, 503);
  const db = await getDb(env);

  if (path === '/api/arquivo') return signedFile(url, o, db);

  if (!safeEqual(req.headers.get('authorization') || '', `Bearer ${o.adminToken}`)) {
    await new Promise(r => setTimeout(r, 400)); // freia tentativas de adivinhar a senha
    return json({ error: 'Senha incorreta.' }, 401);
  }

  if (path === '/api/admin/resumo' && req.method === 'GET') {
    const { results: pedidos } = await db.prepare(
      `SELECT p.*, u.email, u.nome, u.whatsapp FROM pedidos p JOIN usuarios u ON u.id = p.usuario_id
       WHERE p.status != 'enviando' ORDER BY p.criado_em DESC LIMIT 300`).all();
    const { results: clientes } = await db.prepare(
      `SELECT u.id, u.email, u.nome, u.whatsapp, u.criado_em, u.ultimo_acesso, u.testador,
         COALESCE((SELECT SUM(restantes) FROM compras c WHERE c.usuario_id = u.id AND c.status = 'aprovada' AND c.expira_em > ?), 0) AS saldo,
         COALESCE((SELECT SUM(valor) FROM compras c WHERE c.usuario_id = u.id AND c.status = 'aprovada'), 0) AS gasto,
         (SELECT COUNT(*) FROM pedidos p WHERE p.usuario_id = u.id AND p.status != 'enviando') AS pedidos
       FROM usuarios u ORDER BY u.criado_em DESC LIMIT 500`).bind(new Date().toISOString()).all();
    const { results: compras } = await db.prepare(
      `SELECT c.id, c.pacote, c.creditos, c.valor, c.origem, c.status, c.metodo, c.aprovado_em, c.criado_em, c.nota, u.email
       FROM compras c JOIN usuarios u ON u.id = c.usuario_id WHERE c.status IN ('aprovada', 'estornada') ORDER BY c.criado_em DESC LIMIT 200`).all();
    const codigos = o.loginCodesInPanel ? (await db.prepare(
      `SELECT email, codigo_teste AS codigo, expira_em FROM codigos WHERE codigo_teste IS NOT NULL AND expira_em > ? ORDER BY id DESC LIMIT 20`
    ).bind(Date.now()).all()).results : null;
    return json({
      pedidos: pedidos.map(p => {
        const orig = p.original ? JSON.parse(p.original) : null, ent = p.entrega ? JSON.parse(p.entrega) : null;
        return {
          id: p.id, status: p.status, prompt: p.prompt, formato: p.formato, criadoEm: p.criado_em, nota: p.nota, compraId: p.compra_id,
          cliente: { email: p.email, nome: p.nome, whatsapp: p.whatsapp },
          tipo: p.tipo || 'curto', custo: (Number(p.custo) || 100) / 100, teste: !!p.teste,
          itens: p.extras ? (JSON.parse(p.extras).itens || []).map(i => ({ nome: i.nome, creditos: i.custo / 100 })) : [],
          personalizacao: p.personalizacao ? JSON.parse(p.personalizacao) : null,
          anexos: (p.anexos ? JSON.parse(p.anexos) : []).map((a, i) => ({ n: i, nome: a.nome, tamanho: a.tamanho, apagado: a.apagado })),
          original: orig, entrega: ent,
          originalApagaEm: orig?.enviadoEm ? addDays(orig.enviadoEm, o.keepDays) : null,
          entregaApagaEm: ent?.entregueEm ? addDays(ent.entregueEm, o.keepDays) : null,
          prazoEm: orig ? new Date(new Date(orig.enviadoEm).getTime() + o.deliveryHours * 3600000).toISOString() : null
        };
      }),
      clientes: clientes.map(c => ({ ...c, saldo: c.saldo / 100, testador: isTester(env, c), testadorFixo: !c.testador && isTester(env, c) })),
      compras: compras.map(c => ({ ...c, creditos: c.creditos / 100 })),
      codigos,
      diasGuardados: o.keepDays, validadeDias: creditDays(env)
    });
  }

  if (path === '/api/admin/creditos' && req.method === 'POST') {
    const body = await req.json().catch(() => ({}));
    const email = normEmail(body.email);
    const creditos = Math.floor(Number(body.creditos));
    if (!validEmail(email)) return json({ error: 'E-mail inválido.' }, 400);
    if (!(creditos >= 1 && creditos <= 100)) return json({ error: 'Informe de 1 a 100 créditos.' }, 400);
    const user = await upsertUser(db, email);
    const compraId = await grantCredits(db, { userId: user.id, creditos, nota: String(body.nota || 'cortesia').slice(0, 120), dias: creditDays(env) });
    return json({ ok: true, compraId, entrar: `${url.origin}/entrar/?email=${encodeURIComponent(email)}` });
  }

  // Conta de teste: envia pedidos sem gastar créditos. Cria a conta se o e-mail ainda não existir.
  if (path === '/api/admin/testador' && req.method === 'POST') {
    const body = await req.json().catch(() => ({}));
    const email = normEmail(body.email);
    if (!validEmail(email)) return json({ error: 'E-mail inválido.' }, 400);
    const user = await upsertUser(db, email);
    await db.prepare('UPDATE usuarios SET testador = ? WHERE id = ?').bind(body.ativo === false ? 0 : 1, user.id).run();
    return json({ ok: true, email, ativo: body.ativo !== false, entrar: `${url.origin}/entrar/?email=${encodeURIComponent(email)}` });
  }

  if (path === '/api/admin/link' && req.method === 'GET') {
    const kind = fileKind(url.searchParams.get('tipo'));
    const order = await getOrder(db, url.searchParams.get('id') || '');
    const file = order && fileOf(order, kind);
    if (!file || file.apagado) return json({ error: 'Arquivo não disponível.' }, 404);
    return json({ url: await signFileLink(o.adminToken, order.id, kind) });
  }

  const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
  const order = await getOrder(db, String(body.id || url.searchParams.get('id') || ''));
  if (!order || order.status === 'enviando') return json({ error: 'Pedido não encontrado.' }, 404);

  if (path === '/api/admin/status' && req.method === 'POST') {
    if (!STATUS.includes(body.status)) return json({ error: 'Situação inválida.' }, 400);
    let devolvido = 0;
    if (body.status === 'cancelado' && order.status !== 'cancelado') devolvido = await refundCredit(db, order);
    order.status = body.status;
    await saveOrderFiles(db, order);
    return json({ ok: true, status: order.status, creditoDevolvido: devolvido > 0, creditosDevolvidos: devolvido / 100 });
  }

  if (path === '/api/admin/apagar' && req.method === 'POST') {
    const files = [order.original, order.entrega, ...(order.anexos || [])].filter(f => f && !f.apagado);
    if (files.length) await o.bucket.delete(files.map(f => f.key));
    for (const f of files) f.apagado = true;
    await saveOrderFiles(db, order);
    return json({ ok: true, apagados: files.length });
  }

  if (path === '/api/admin/entrega/iniciar' && req.method === 'POST') {
    const a = body.arquivo || {};
    const r = await beginUpload(o.bucket, order, { kind: 'entrega', nome: a.nome, tipo: a.tipo, tamanho: a.tamanho, duracao: a.duracao }, { ...o, maxBytes: 4 * 1024 ** 3 });
    if (r.error) return json({ error: r.error }, 400);
    await saveOrderFiles(db, order);
    return json(r);
  }

  if (path === '/api/admin/entrega/parte' && req.method === 'PUT') {
    const r = await putPart(o.bucket, order, 'entrega', Number(url.searchParams.get('n')), req);
    return r.error ? json({ error: r.error }, r.status) : json(r.part);
  }

  if (path === '/api/admin/entrega/concluir' && req.method === 'POST') {
    const r = await finishUpload(o.bucket, order, 'entrega', body.parts);
    if (r.error) { await saveOrderFiles(db, order); return json({ error: r.error }, r.status); }
    const replaced = order.entrega && !order.entrega.apagado ? order.entrega.key : null;
    order.entrega = { ...r.file, entregueEm: new Date().toISOString(), apagado: false };
    order.status = 'entregue';
    await saveOrderFiles(db, order);
    if (replaced && replaced !== order.entrega.key) await o.bucket.delete(replaced);
    const user = await db.prepare('SELECT email, nome FROM usuarios WHERE id = ?').bind(order.usuario_id).first();
    const emailed = o.loginCodesInPanel ? false : await sendMail(o, {
      to: user.email,
      subject: 'Seu vídeo editado está pronto',
      text: `Olá, ${user.nome || 'tudo bem'}!\n\nSeu vídeo editado está pronto. Entre na sua conta para baixar (fica disponível por ${o.keepDays} dias):\n${url.origin}/conta/\n\n` +
        (o.supportEmail ? `Dúvidas ou ajustes: ${o.supportEmail}` : ''),
      idempotencyKey: `pe-entrega-${order.entrega.key}`
    });
    return json({ ok: true, emailEnviado: emailed });
  }

  return json({ error: 'Rota não encontrada.' }, 404);
};

// tipo do arquivo: 'original', 'entrega' ou 'anexo0'..'anexo59'
const fileKind = t => (t === 'entrega' ? 'entrega' : /^anexo\d{1,2}$/.test(t || '') ? t : 'original');
const fileOf = (order, kind) => (kind.startsWith('anexo') ? (order.anexos || [])[Number(kind.slice(5))] : order[kind]);

async function signedFile(url, o, db) {
  const q = url.searchParams;
  const id = q.get('id') || '', kind = fileKind(q.get('tipo'));
  if (!(await checkFileLink(o.adminToken, id, kind, q.get('exp'), q.get('sig')))) return json({ error: 'Link expirado. Gere outro no painel.' }, 403);
  const order = await getOrder(db, id);
  const file = order && fileOf(order, kind);
  if (!file || file.apagado) return json({ error: 'Arquivo não disponível (pode já ter sido apagado).' }, 404);
  const obj = await o.bucket.get(file.key);
  if (!obj) return json({ error: 'Arquivo não encontrado.' }, 404);
  const base = kind.startsWith('anexo') ? `extra-${Number(kind.slice(5)) + 1}-${order.id}` : `${kind}-${order.id}`;
  return new Response(obj.body, {
    headers: {
      'content-type': file.tipo || 'application/octet-stream',
      'content-length': String(obj.size),
      'content-disposition': `attachment; filename="${base}.${file.key.split('.').pop()}"`,
      'cache-control': 'no-store'
    }
  });
}
