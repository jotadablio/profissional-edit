// Área do cliente (exige sessão):
//   GET  /api/conta                         perfil, saldo, pedidos, compras, pacotes
//   POST /api/conta/perfil                  { nome, whatsapp }
//   GET  /api/conta/compra?id&payment_id    confere a compra na volta do Mercado Pago
//   GET  /api/conta/recibo?id               dados do recibo de uma compra
//   POST /api/conta/pedidos/iniciar         { tipo, minutosExtras, adicionais, personalizacao, formato, prompt, aceite, arquivo }
//   POST /api/conta/pedidos/anexo           { id, arquivo }  arquivo extra (B-roll, logo, referência)
//   PUT  /api/conta/pedidos/parte?id&n      parte do arquivo em envio (25 MB)
//   POST /api/conta/pedidos/arquivo         { id, parts }  fecha o arquivo em envio
//   POST /api/conta/pedidos/concluir        { id }  -> desconta os créditos do pedido e coloca na fila
//   GET  /api/conta/pedidos/baixar?id       vídeo editado
import { json, settings, getPayment } from '../lib/shared.js';
import { getDb, nowIso, randomId, getOrder, saveOrderFiles } from '../lib/db.js';
import { currentUser, sameSiteJson, isTester } from '../lib/auth.js';
import { appSettings, missingConfig, beginUpload, putPart, finishUpload, sendMail, addDays, PART_SIZE } from '../lib/files.js';
import { balance, packages, spendCredits, creditDays } from '../lib/credits.js';
import { orcamento, fmtCreditos, catalogo, FORMATOS, FONTES } from '../lib/catalogo.js';
import { syncPayment } from '../lib/payments.js';

const clip = (v, max) => String(v ?? '').trim().slice(0, max);

export default async (req, env, ctx) => {
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/$/, '');
  const o = appSettings(env);
  const missing = missingConfig(o, { files: false });
  if (missing) { console.error('conta:', missing); return json({ error: 'Área do cliente em manutenção. Tente de novo em alguns minutos.' }, 503); }
  const db = await getDb(env);
  const user = await currentUser(db, req);
  if (!user) return json({ error: 'Entre na sua conta.', login: true }, 401);
  if (req.method === 'POST' && !sameSiteJson(req)) return json({ error: 'Requisição inválida.' }, 400);
  const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};

  if (path === '/api/conta' && req.method === 'GET') return json(await overview(db, env, o, user));

  if (path === '/api/conta/perfil' && req.method === 'POST') {
    const nome = clip(body.nome, 80), whatsapp = clip(body.whatsapp, 30).replace(/[^\d+()\- ]/g, '');
    if (nome.length < 2) return json({ error: 'Informe seu nome.' }, 400);
    if (whatsapp.replace(/\D/g, '').length < 10) return json({ error: 'Informe o WhatsApp com DDD.' }, 400);
    await db.prepare('UPDATE usuarios SET nome = ?, whatsapp = ? WHERE id = ?').bind(nome, whatsapp, user.id).run();
    return json({ ok: true });
  }

  if (path === '/api/conta/compra' && req.method === 'GET') {
    const compra = await db.prepare('SELECT * FROM compras WHERE id = ? AND usuario_id = ?').bind(url.searchParams.get('id') || '', user.id).first();
    if (!compra) return json({ error: 'Compra não encontrada.' }, 404);
    const pid = url.searchParams.get('payment_id') || '';
    const token = settings(env).token;
    if (compra.status !== 'aprovada' && /^\d{1,20}$/.test(pid) && token) {
      try {
        const p = await getPayment(pid, token);
        if (String(p.external_reference) === compra.id) await syncPayment(db, env, p);
      } catch (e) { console.error('conta/compra:', e.message); }
    }
    const now = await db.prepare('SELECT id, pacote, creditos, valor, status, aprovado_em, expira_em FROM compras WHERE id = ?').bind(compra.id).first();
    return json({ ...now, creditos: now.creditos / 100 });
  }

  if (path === '/api/conta/recibo' && req.method === 'GET') {
    const c = await db.prepare(`SELECT * FROM compras WHERE id = ? AND usuario_id = ? AND status IN ('aprovada', 'estornada')`)
      .bind(url.searchParams.get('id') || '', user.id).first();
    if (!c) return json({ error: 'Recibo não encontrado.' }, 404);
    return json({
      id: c.id, pacote: c.pacote, creditos: c.creditos / 100, valor: c.valor, origem: c.origem, metodo: c.metodo,
      pagamentoId: c.pagamento_id, aprovadoEm: c.aprovado_em, expiraEm: c.expira_em, status: c.status,
      cliente: { nome: user.nome, email: user.email }, vendedor: o.seller, suporte: o.supportEmail
    });
  }

  // ---------- Pedidos ----------
  const bucketMissing = missingConfig(o);
  if (path.startsWith('/api/conta/pedidos/') && bucketMissing) {
    console.error('conta:', bucketMissing);
    return json({ error: 'O envio de vídeos está em manutenção. Tente de novo em alguns minutos.' }, 503);
  }

  if (path === '/api/conta/pedidos/iniciar' && req.method === 'POST') {
    if (!user.nome || !user.whatsapp) return json({ error: 'Complete seu nome e WhatsApp antes de enviar.', perfil: true }, 400);
    const orc = orcamento(body);
    if (orc.error) return json({ error: orc.error }, 400);
    const { saldo } = await balance(db, user.id);
    if (saldo < orc.custo && !isTester(env, user)) {
      return json({ error: `Este pedido usa ${fmtCreditos(orc.custo)} crédito(s) e você tem ${fmtCreditos(saldo)}. Compre um pacote para enviar.`, semCredito: true }, 402);
    }
    const prompt = clip(body.prompt, 3000);
    const formato = FORMATOS.includes(body.formato) ? body.formato : 'manter';
    if (prompt.length < 10) return json({ error: 'Descreva como quer o vídeo (pelo menos uma frase).' }, 400);
    if (body.aceite !== true) return json({ error: 'É preciso aceitar os termos para enviar o vídeo.' }, 400);
    const p = body.personalizacao || {};
    const personalizacao = {
      fonte: FONTES.includes(p.fonte) ? p.fonte : FONTES[0],
      cor: /^#[0-9a-f]{6}$/i.test(p.cor || '') ? p.cor.toUpperCase() : '',
      chamada: clip(p.chamada, 300),
      modelo: String(p.modelo || '').replace(/[^a-z0-9_-]/gi, '').slice(0, 40)
    };
    const extras = { minutosExtras: orc.minutosExtras, adicionais: orc.adicionais, itens: orc.itens, finalMin: orc.finalMin };
    // Reaproveita um envio interrompido do mesmo cliente, para não acumular rascunhos.
    const draftId = (await db.prepare(`SELECT id FROM pedidos WHERE usuario_id = ? AND status = 'enviando' ORDER BY criado_em DESC LIMIT 1`).bind(user.id).first())?.id;
    let order = draftId ? await getOrder(db, draftId) : null;
    if (order) {
      const old = [order.original, ...(order.anexos || [])].filter(Boolean).map(f => f.key);
      if (old.length) await o.bucket.delete(old);
      order.original = null; order.anexos = [];
    } else {
      const id = randomId('p', 6);
      const now = nowIso();
      await db.prepare(`INSERT INTO pedidos (id, usuario_id, status, prompt, formato, criado_em, atualizado_em) VALUES (?, ?, 'enviando', ?, ?, ?, ?)`)
        .bind(id, user.id, prompt, formato, now, now).run();
      order = await getOrder(db, id);
    }
    const a = body.arquivo || {};
    const r = await beginUpload(o.bucket, order, { kind: 'original', nome: a.nome, tipo: a.tipo, tamanho: a.tamanho, duracao: a.duracao },
      { ...o, maxBytes: orc.maxBytes, maxSeconds: orc.brutoMaxSeg });
    if (r.error) { await saveOrderFiles(db, order); return json({ error: r.error }, 400); }
    await saveOrderFiles(db, order, { prompt, formato, tipo: orc.tipo, extras, custo: orc.custo, personalizacao });
    return json({ ...r, id: order.id, custo: orc.custo });
  }

  const id = String(body.id || url.searchParams.get('id') || '');
  const order = await getOrder(db, id);
  if (!order || order.usuario_id !== user.id) return json({ error: 'Pedido não encontrado.' }, 404);

  // Arquivos extras (B-roll, logo, referências): até 10 por pedido, 1 GB cada.
  if (path === '/api/conta/pedidos/anexo' && req.method === 'POST') {
    if (order.status !== 'enviando') return json({ error: 'Este pedido já foi enviado.' }, 409);
    if (!order.original) return json({ error: 'Envie o vídeo principal primeiro.' }, 409);
    if ((order.anexos || []).length >= 10) return json({ error: 'Máximo de 10 arquivos extras por pedido.' }, 400);
    const a = body.arquivo || {};
    const r = await beginUpload(o.bucket, order, { kind: 'anexo', nome: a.nome, tipo: a.tipo, tamanho: a.tamanho }, { ...o, maxBytes: 1024 ** 3 });
    if (r.error) return json({ error: r.error }, 400);
    await saveOrderFiles(db, order);
    return json({ ...r, id: order.id });
  }

  if (path === '/api/conta/pedidos/parte' && req.method === 'PUT') {
    if (order.status !== 'enviando') return json({ error: 'Este pedido já foi enviado.' }, 409);
    const kind = order.envio?.kind || 'original';
    const r = await putPart(o.bucket, order, kind, Number(url.searchParams.get('n')), req);
    return r.error ? json({ error: r.error }, r.status) : json(r.part);
  }

  // Fecha o envio do arquivo em andamento (vídeo principal ou extra).
  if (path === '/api/conta/pedidos/arquivo' && req.method === 'POST') {
    if (order.status !== 'enviando' || !order.envio) return json({ error: 'Nenhum envio em andamento.' }, 409);
    const kind = order.envio.kind;
    const r = await finishUpload(o.bucket, order, kind, body.parts);
    if (r.error) { await saveOrderFiles(db, order); return json({ error: r.error }, r.status); }
    const file = { ...r.file, enviadoEm: nowIso(), apagado: false };
    if (kind === 'anexo') order.anexos = [...(order.anexos || []), file];
    else order.original = file;
    await saveOrderFiles(db, order);
    return json({ ok: true, id: order.id, kind });
  }

  // Confere tudo, desconta os créditos e coloca o pedido na fila.
  if (path === '/api/conta/pedidos/concluir' && req.method === 'POST') {
    if (order.status !== 'enviando') return json({ error: 'Este pedido já foi enviado.' }, 409);
    if (!order.original) return json({ error: 'O vídeo principal ainda não chegou. Envie de novo.' }, 409);
    const custo = Number(order.custo) || 100;
    const teste = isTester(env, user);
    // Conta de teste: não desconta créditos; o pedido fica marcado como teste.
    const lotes = teste ? [{ compraId: null }] : await spendCredits(db, user.id, order.id, custo);
    if (!lotes) {
      return json({ error: `Seus créditos não cobrem este pedido (${fmtCreditos(custo)} crédito(s)). Compre um pacote e envie de novo.`, semCredito: true }, 402);
    }
    order.status = 'recebido';
    order.envio = null;
    order.original.enviadoEm = nowIso(); // o prazo conta a partir do pedido completo
    await saveOrderFiles(db, order, teste ? { teste: 1 } : { compra_id: lotes[0].compraId });
    const itens = (order.extras?.itens || []).map(i => `- ${i.nome}: ${fmtCreditos(i.custo)}`).join('\n');
    const pz = order.personalizacao || {};
    const notify = sendMail(o, {
      to: o.notifyEmail,
      subject: `${teste ? '[TESTE] ' : ''}Novo vídeo para editar · ${user.nome} · ${fmtCreditos(custo)} crédito(s)`,
      text: `Pedido ${order.id}\nCliente: ${user.nome} · ${user.email} · WhatsApp ${user.whatsapp}\nFormato: ${order.formato}\n\n` +
        `Itens:\n${itens}\nTotal: ${fmtCreditos(custo)} crédito(s)\n\n` +
        `Fonte: ${pz.fonte || '-'} · Cor: ${pz.cor || '-'}\nChamada: ${pz.chamada || '-'}\n${pz.modelo ? `Modelo do site: ${pz.modelo}\n` : ''}` +
        `Vídeo: ${order.original.nome} (${Math.round(order.original.tamanho / 1048576)} MB${order.original.duracao ? `, ${Math.round(order.original.duracao)} s` : ''})\n` +
        `Arquivos extras: ${(order.anexos || []).length}\n\nPedido do cliente:\n${order.prompt}\n\nAbra o painel: ${url.origin}/admin/`,
      idempotencyKey: `pe-recebido-${order.id}`
    });
    if (ctx?.waitUntil) ctx.waitUntil(notify); else await notify;
    return json({ ok: true, id: order.id, custo, teste, saldo: (await balance(db, user.id)).saldo / 100 });
  }

  if (path === '/api/conta/pedidos/baixar' && req.method === 'GET') {
    if (!order.entrega || order.entrega.apagado) return json({ error: 'O vídeo editado não está disponível.' }, 404);
    const obj = await o.bucket.get(order.entrega.key);
    if (!obj) return json({ error: 'Arquivo não encontrado.' }, 404);
    return new Response(obj.body, {
      headers: {
        'content-type': order.entrega.tipo || 'video/mp4',
        'content-length': String(obj.size),
        'content-disposition': `attachment; filename="profissional-edit-${order.id}.${order.entrega.key.split('.').pop()}"`,
        'cache-control': 'no-store'
      }
    });
  }

  return json({ error: 'Rota não encontrada.' }, 404);
};

async function overview(db, env, o, user) {
  const { saldo, lotes } = await balance(db, user.id);
  const { results: pedidos } = await db.prepare(
    `SELECT id, status, prompt, formato, tipo, extras, custo, teste, original, entrega, anexos, criado_em FROM pedidos WHERE usuario_id = ? AND status != 'enviando' ORDER BY criado_em DESC LIMIT 100`
  ).bind(user.id).all();
  const { results: compras } = await db.prepare(
    `SELECT id, pacote, creditos, valor, origem, status, restantes, aprovado_em, expira_em, criado_em FROM compras
     WHERE usuario_id = ? AND status IN ('aprovada', 'estornada') ORDER BY criado_em DESC LIMIT 100`
  ).bind(user.id).all();
  return {
    usuario: { email: user.email, nome: user.nome, whatsapp: user.whatsapp },
    saldo: saldo / 100,
    testador: isTester(env, user),
    lotes: lotes.map(l => ({ restantes: l.restantes / 100, expiraEm: l.expira_em })),
    pedidos: pedidos.map(p => {
      const orig = p.original ? JSON.parse(p.original) : null, ent = p.entrega ? JSON.parse(p.entrega) : null;
      return {
        id: p.id, status: p.status, prompt: p.prompt, formato: p.formato, criadoEm: p.criado_em,
        tipo: p.tipo || 'curto', custo: (Number(p.custo) || 100) / 100, teste: !!p.teste,
        itens: (p.extras ? JSON.parse(p.extras).itens || [] : []).map(i => i.nome),
        // "Pasta" do pedido: o que o cliente enviou e o que a equipe entregou, com a data em que somem.
        original: orig ? { nome: orig.nome, tamanho: orig.tamanho, duracao: orig.duracao, enviadoEm: orig.enviadoEm, apagado: !!orig.apagado, apagaEm: orig.enviadoEm ? addDays(orig.enviadoEm, o.keepDays) : null } : null,
        anexos: (p.anexos ? JSON.parse(p.anexos) : []).map(a => ({ nome: a.nome, tamanho: a.tamanho, apagado: !!a.apagado })),
        entrega: ent && !ent.apagado ? { entregueEm: ent.entregueEm, expiraEm: addDays(ent.entregueEm, o.keepDays) } : null,
        prazoEm: orig ? new Date(new Date(orig.enviadoEm).getTime() + o.deliveryHours * 3600000).toISOString() : null
      };
    }),
    compras: compras.map(c => ({ ...c, creditos: c.creditos / 100, restantes: c.restantes / 100 })),
    pacotes: packages(env),
    catalogo: catalogo(),
    validadeDias: creditDays(env),
    limites: { maxSegundos: o.maxSeconds, maxBytes: o.maxBytes, parte: PART_SIZE },
    prazoHoras: o.deliveryHours,
    diasGuardados: o.keepDays
  };
}
