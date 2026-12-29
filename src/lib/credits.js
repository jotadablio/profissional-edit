// Pacotes, saldo e movimentação de créditos.
import { nowIso, randomId } from './db.js';

// Formato da variável PACOTES: "1:1:59,10:10:490"  (id:créditos:preço). Créditos inteiros aqui;
// no banco tudo é guardado em centésimos de crédito (1 crédito = 100).
export function packages(env = {}) {
  const raw = env.PACOTES || '1:1:59,10:10:490,20:20:860,30:30:1140,50:50:1700,100:100:2990';
  return raw.split(',').map(s => s.trim()).filter(Boolean).map(s => {
    const [id, creditos, preco] = s.split(':');
    return { id: String(id), creditos: Number(creditos), preco: Number(preco) };
  }).filter(p => /^[a-z0-9_-]{1,20}$/i.test(p.id) && p.creditos > 0 && p.preco > 0);
}

// Compra da quantidade exata: a partir de quantos centésimos de crédito ela é oferecida.
export const EXATO_MIN = 100;

// Pacote sob medida (ex.: 12,3 créditos). O valor por crédito é o do maior pacote já alcançado:
// de 1 a menos de 10 vale o avulso, de 10 a menos de 20 vale o unitário do pacote de 10, de 20 a menos de 30 o do de 20, e assim por diante.
// Mesma regra em public/assets/montagem.js -> exato(). Devolve null se a quantidade não vale.
export function exactPackage(env, raw) {
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(String(raw || ''))) return null;
  const centi = Math.round(Number(raw) * 100);
  if (centi < EXATO_MIN) return null;
  const base = packages(env).filter(p => p.creditos * 100 <= centi).sort((a, b) => b.creditos - a.creditos)[0];
  if (!base) return null;
  return { id: 'exato', creditos: centi / 100, preco: Math.round(centi * base.preco / base.creditos) / 100 };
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

// Tira `amount` centésimos de crédito, começando pelos lotes que vencem primeiro.
// Devolve a lista de lotes usados ou null se não houver saldo suficiente (nada é descontado).
export async function spendCredits(db, userId, pedidoId, amount) {
  const { saldo, lotes } = await balance(db, userId);
  if (saldo < amount) return null;
  const now = nowIso();
  const taken = [];
  let left = amount;
  for (const lote of lotes) {
    if (left <= 0) break;
    const take = Math.min(left, lote.restantes);
    const r = await db.prepare('UPDATE compras SET restantes = restantes - ? WHERE id = ? AND restantes >= ?').bind(take, lote.id, take).run();
    if (!r.meta.changes) {
      // Outro débito mexeu no lote ao mesmo tempo: desfaz o que já foi tirado e desiste.
      for (const t of taken) await db.prepare('UPDATE compras SET restantes = restantes + ? WHERE id = ?').bind(t.qtd, t.compraId).run();
      return null;
    }
    taken.push({ compraId: lote.id, qtd: take });
    left -= take;
  }
  await db.batch(taken.map(t => db.prepare(
    `INSERT INTO movimentos (usuario_id, compra_id, pedido_id, delta, motivo, criado_em) VALUES (?, ?, ?, ?, 'pedido', ?)`
  ).bind(userId, t.compraId, pedidoId, -t.qtd, now)));
  return taken;
}

// Devolve os créditos de um pedido cancelado aos mesmos lotes (os que ainda estiverem na validade).
export async function refundCredit(db, order) {
  const already = await db.prepare(`SELECT 1 FROM movimentos WHERE pedido_id = ? AND motivo = 'estorno'`).bind(order.id).first();
  if (already) return 0;
  const { results } = await db.prepare(
    `SELECT compra_id, -SUM(delta) AS qtd FROM movimentos WHERE pedido_id = ? AND motivo = 'pedido' GROUP BY compra_id`
  ).bind(order.id).all();
  const now = nowIso();
  let devolvido = 0;
  for (const m of results) {
    if (!(m.qtd > 0)) continue;
    const r = await db.prepare(`UPDATE compras SET restantes = restantes + ? WHERE id = ? AND status = 'aprovada' AND expira_em > ?`)
      .bind(m.qtd, m.compra_id, now).run();
    if (!r.meta.changes) continue;
    await db.prepare(`INSERT INTO movimentos (usuario_id, compra_id, pedido_id, delta, motivo, criado_em) VALUES (?, ?, ?, ?, 'estorno', ?)`)
      .bind(order.usuario_id, m.compra_id, order.id, m.qtd, now).run();
    devolvido += m.qtd;
  }
  return devolvido;
}

export async function createPurchase(db, { userId, pkg, origem = 'mercadopago', nota = null }) {
  const id = randomId('c', 6);
  await db.prepare(`INSERT INTO compras (id, usuario_id, pacote, creditos, valor, origem, status, criado_em, nota) VALUES (?, ?, ?, ?, ?, ?, 'pendente', ?, ?)`)
    .bind(id, userId, pkg.id, Math.round(pkg.creditos * 100), pkg.preco, origem, nowIso(), nota).run();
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
