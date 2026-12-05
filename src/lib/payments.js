// Liga um pagamento do Mercado Pago à compra de créditos correspondente.
import { PRODUCT_ID } from './shared.js';
import { approvePurchase, revokePurchase, creditDays } from './credits.js';

// Confere o pagamento (vindo da API, nunca do navegador) e libera ou cancela os créditos.
// Devolve { compraId, status } onde status é o da compra depois da sincronização.
export async function syncPayment(db, env, p) {
  const compraId = String(p?.metadata?.compra_id || p?.external_reference || '');
  if (p?.metadata?.product !== PRODUCT_ID || !/^c[0-9a-f]{12}$/.test(compraId)) return { ignored: 'outro produto' };
  const compra = await db.prepare('SELECT * FROM compras WHERE id = ?').bind(compraId).first();
  if (!compra) return { ignored: 'compra inexistente' };
  if (compra.pagamento_id && compra.pagamento_id !== String(p.id) && compra.status === 'aprovada') {
    return { compraId, status: compra.status }; // já paga por outro pagamento
  }
  const amountOk = Number(p.transaction_amount) >= compra.valor - 0.01 && p.currency_id === 'BRL';
  if (p.status === 'approved') {
    if (!amountOk) {
      console.error('pagamento com valor errado', p.id, p.transaction_amount, compra.valor);
      return { compraId, status: compra.status, error: 'valor' };
    }
    await approvePurchase(db, compraId, { pagamentoId: String(p.id), metodo: p.payment_type_id || null, dias: creditDays(env) });
  } else if (['refunded', 'charged_back', 'cancelled'].includes(p.status) && compra.pagamento_id === String(p.id)) {
    await revokePurchase(db, compraId, p.status === 'charged_back' ? 'contestacao' : 'estorno_pagamento');
  } else if (p.status === 'rejected' && compra.status === 'pendente') {
    await db.prepare(`UPDATE compras SET status = 'recusada' WHERE id = ? AND status = 'pendente'`).bind(compraId).run();
  }
  const after = await db.prepare('SELECT status FROM compras WHERE id = ?').bind(compraId).first();
  return { compraId, status: after.status, paymentStatus: p.status };
}
