// Limpeza diária (cron): apaga vídeos com mais de KEEP_DAYS dias e registros vencidos.
import { rowToOrder, saveOrderFiles } from './db.js';

export async function cleanup(db, bucket, keepDays, now = Date.now()) {
  const limit = now - keepDays * 86400000;
  let deleted = 0, cursor;
  if (bucket) {
    do {
      const page = await bucket.list({ prefix: 'videos/', cursor });
      const old = page.objects.filter(obj => new Date(obj.uploaded).getTime() < limit).map(obj => obj.key);
      if (old.length) { await bucket.delete(old); deleted += old.length; }
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
  }
  if (!db) return deleted;

  // Marca nos pedidos o que foi apagado.
  const since = new Date(now - 90 * 86400000).toISOString();
  const { results } = await db.prepare(
    `SELECT * FROM pedidos WHERE status IN ('recebido', 'em_edicao', 'entregue', 'cancelado') AND criado_em > ?`).bind(since).all();
  for (const row of results) {
    const order = rowToOrder(row);
    let changed = false;
    if (order.original && !order.original.apagado && new Date(order.original.enviadoEm).getTime() < limit) {
      order.original.apagado = true; changed = true;
      for (const a of order.anexos || []) a.apagado = true;
    }
    if (order.entrega && !order.entrega.apagado && new Date(order.entrega.entregueEm).getTime() < limit) {
      order.entrega.apagado = true; order.status = 'expirado'; changed = true;
    }
    if (changed) await saveOrderFiles(db, order);
  }

  // Envios abandonados há mais de 2 dias.
  const { results: stale } = await db.prepare(`SELECT * FROM pedidos WHERE status = 'enviando' AND atualizado_em < ?`)
    .bind(new Date(now - 2 * 86400000).toISOString()).all();
  for (const row of stale) {
    const order = rowToOrder(row);
    if (bucket && order.envio) { try { await bucket.resumeMultipartUpload(order.envio.key, order.envio.uploadId).abort(); } catch { /* expirou */ } }
    await db.prepare('DELETE FROM pedidos WHERE id = ?').bind(order.id).run();
  }

  await db.prepare('DELETE FROM codigos WHERE expira_em < ?').bind(now - 86400000).run();
  await db.prepare('DELETE FROM sessoes WHERE expira_em < ?').bind(now).run();
  await db.prepare(`UPDATE compras SET status = 'abandonada' WHERE status = 'pendente' AND criado_em < ?`)
    .bind(new Date(now - 7 * 86400000).toISOString()).run();
  return deleted;
}
