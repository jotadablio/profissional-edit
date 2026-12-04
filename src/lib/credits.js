// Pacotes, saldo e movimentação de créditos.
import { nowIso, randomId } from './db.js';

// Formato da variável PACOTES: "1:1:29.90,5:5:119,10:10:199"  (id:créditos:preço)
export function packages(env = {}) {
  const raw = env.PACOTES || '1:1:29.90,5:5:119,10:10:199';
  return raw.split(',').map(s => s.trim()).filter(Boolean).map(s => {
    const [id, creditos, preco] = s.split(':');
    return { id: String(id), creditos: Number(creditos), preco: Number(preco) };
  }).filter(p => /^[a-z0-9_-]{1,20}$/i.test(p.id) && p.creditos > 0 && p.preco > 0);
}

export function creditDays(env = {}) {
  const n = Number(env.CREDITO_DIAS);
  return Number.isFinite(n) && n > 0 ? n : 180;
}

// Lotes válidos (com créditos e dentro da validade), do que vence primeiro ao último.
export async function balance(db, userId) {
  const { results } = await db.prepare(
    `SELECT id, pacote, creditos, restantes, expira_em, origem FROM compras
     WHERE usuario_id = ? AND status = 'aprovada' AND restantes > 0 AND expira_em > ?
     ORDER BY expira_em`).bind(userId, nowIso()).all();
  return { saldo: results.reduce((s, r) => s + r.restantes, 0), lotes: results };
}

// Tira 1 crédito do lote que vence primeiro. Devolve o id do lote ou null se não houver saldo.
export async function spendCredit(db, userId, pedidoId) {
  const now = nowIso();
  const row = await db.prepare(
    `UPDATE compras SET restantes = restantes - 1
     WHERE id = (SELECT id FROM compras WHERE usuario_id = ? AND status = 'aprovada' AND restantes > 0 AND expira_em > ? ORDER BY expira_em LIMIT 1)
       AND restantes > 0
     RETURNING id`).bind(userId, now).first();
  if (!row) return null;
  await db.prepare(`INSERT INTO movimentos (usuario_id, compra_id, pedido_id, delta, motivo, criado_em) VALUES (?, ?, ?, -1, 'pedido', ?)`)
    .bind(userId, row.id, pedidoId, now).run();
  return row.id;
}

// Devolve o crédito de um pedido cancelado ao mesmo lote (se ainda estiver na validade).
export async function refundCredit(db, order) {
  if (!order.compra_id) return false;
  const already = await db.prepare(`SELECT 1 FROM movimentos WHERE pedido_id = ? AND motivo = 'estorno'`).bind(order.id).first();
  if (already) return false;
  const now = nowIso();
  const r = await db.prepare(`UPDATE compras SET restantes = restantes + 1 WHERE id = ? AND status = 'aprovada' AND expira_em > ?`)
    .bind(order.compra_id, now).run();
  if (!r.meta.changes) return false;
  await db.prepare(`INSERT INTO movimentos (usuario_id, compra_id, pedido_id, delta, motivo, criado_em) VALUES (?, ?, ?, 1, 'estorno', ?)`)
    .bind(order.usuario_id, order.compra_id, order.id, now).run();
  return true;
}

export async function createPurchase(db, { userId, pkg, origem = 'mercadopago', nota = null }) {
  const id = randomId('c', 6);
  await db.prepare(`INSERT INTO compras (id, usuario_id, pacote, creditos, valor, origem, status, criado_em, nota) VALUES (?, ?, ?, ?, ?, ?, 'pendente', ?, ?)`)
    .bind(id, userId, pkg.id, pkg.creditos, pkg.preco, origem, nowIso(), nota).run();
  return id;
}

// Libera os créditos de uma compra. Idempotente: chamar duas vezes não credita duas vezes.
export async function approvePurchase(db, compraId, { pagamentoId = null, metodo = null, dias = 180 } = {}) {
  const now = new Date();
  const expira = new Date(now.getTime() + dias * 86400000).toISOString();
  const r = await db.prepare(
    `UPDATE compras SET status = 'aprovada', restantes = creditos, aprovado_em = ?, expira_em = ?, pagamento_id = COALESCE(?, pagamento_id), metodo = ?
     WHERE id = ? AND status IN ('pendente', 'recusada')`).bind(now.toISOString(), expira, pagamentoId, metodo, compraId).run();
  if (!r.meta.changes) return false;
  const c = await db.prepare('SELECT usuario_id, creditos FROM compras WHERE id = ?').bind(compraId).first();
  await db.prepare(`INSERT INTO movimentos (usuario_id, compra_id, delta, motivo, criado_em) VALUES (?, ?, ?, 'compra', ?)`)
    .bind(c.usuario_id, compraId, c.creditos, now.toISOString()).run();
  return true;
}

// Pagamento estornado/contestado: os créditos que sobraram deixam de valer.
export async function revokePurchase(db, compraId, motivo = 'estorno_pagamento') {
  const c = await db.prepare(`SELECT usuario_id, restantes, status FROM compras WHERE id = ?`).bind(compraId).first();
  if (!c || c.status !== 'aprovada') return false;
  await db.prepare(`UPDATE compras SET status = 'estornada', restantes = 0 WHERE id = ?`).bind(compraId).run();
  if (c.restantes > 0) {
    await db.prepare(`INSERT INTO movimentos (usuario_id, compra_id, delta, motivo, criado_em) VALUES (?, ?, ?, ?, ?)`)
      .bind(c.usuario_id, compraId, -c.restantes, motivo, nowIso()).run();
  }
  return true;
}

// Créditos dados pela equipe (testes dos sócios, cortesias, compensações).
export async function grantCredits(db, { userId, creditos, nota, dias }) {
  const id = await createPurchase(db, { userId, pkg: { id: 'cortesia', creditos, preco: 0 }, origem: 'cortesia', nota });
  await approvePurchase(db, id, { metodo: 'cortesia', dias });
  return id;
}
