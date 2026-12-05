// Testes locais sem internet: simula Mercado Pago, Resend, D1 e R2.
// Rode com:  node tests/run.mjs
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { makeBucket } from './r2mock.mjs';
import { makeDb } from './d1mock.mjs';

process.removeAllListeners('warning');

const ENV = {
  MP_ACCESS_TOKEN: 'TEST-token',
  MP_WEBHOOK_SECRET: 'segredo123',
  RESEND_API_KEY: 're_test',
  EMAIL_FROM: 'Profissional Edit <ola@exemplo.com>',
  NOTIFY_EMAIL: 'equipe@exemplo.com',
  APP_SECRET: 'segredo-do-app-0123456789abcdef',
  ADMIN_TOKEN: 'senha-do-painel-123',
  PACOTES: '1:1:29.90,5:5:119,10:10:199',
  CREDITO_DIAS: '180',
  MAX_SECONDS: '180', MAX_MB: '1024', KEEP_DAYS: '7', DELIVERY_HOURS: '48',
  FILES: makeBucket(),
  DB: makeDb(),
  ASSETS: { fetch: () => new Response('pagina') }
};

const calls = [];
const payments = {};
globalThis.fetch = async (url, opts = {}) => {
  calls.push({ url: String(url), opts });
  const u = String(url);
  if (u === 'https://api.mercadopago.com/checkout/preferences') return new Response(JSON.stringify({ id: 'pref1', init_point: 'https://mp.test/pay?pref=pref1' }), { status: 201 });
  const m = u.match(/v1\/payments\/(\d+)/);
  if (m) return payments[m[1]] ? new Response(JSON.stringify(payments[m[1]]), { status: 200 }) : new Response('{}', { status: 404 });
  if (u === 'https://api.resend.com/emails') return new Response('{"id":"e1"}', { status: 200 });
  throw new Error('fetch inesperado: ' + u);
};

const worker = (await import('../src/worker.js')).default;
const { validSignature } = await import('../src/lib/shared.js');
const { PART_SIZE } = await import('../src/lib/files.js');
const { cleanup } = await import('../src/lib/cleanup.js');

const call = (path, opts = {}, env = ENV) => worker.fetch(new Request('https://site.com' + path, opts), env, { waitUntil: p => p });
const post = (path, body, headers = {}, env = ENV) => call(path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) }, env);
const lastMail = () => JSON.parse([...calls].reverse().find(c => c.url.includes('resend')).opts.body);
const ADMIN = { authorization: 'Bearer ' + ENV.ADMIN_TOKEN };

async function login(email, env = ENV) {
  let r = await post('/api/entrar/codigo', { email }, {}, env);
  assert.equal(r.status, 200, await r.clone().text());
  let code;
  if ((await r.json()).modoTeste) {
    const res = await (await call('/api/admin/resumo', { headers: ADMIN }, env)).json();
    code = res.codigos.find(c => c.email === email).codigo;
  } else code = lastMail().subject.match(/(\d{6})/)[1];
  r = await post('/api/entrar/verificar', { email, codigo: code }, {}, env);
  assert.equal(r.status, 200);
  const cookie = r.headers.get('set-cookie');
  assert.match(cookie, /^__Host-pe_sessao=[0-9a-f]{64}; Path=\/; HttpOnly; Secure; SameSite=Lax/);
  return { cookie: cookie.split(';')[0] };
}

// ---------- Login ----------
let res = await call('/api/entrar/codigo', { method: 'POST', body: JSON.stringify({ email: 'a@b.com' }) });
assert.equal(res.status, 400, 'sem content-type JSON (formulário de outro site) é recusado');
res = await post('/api/entrar/codigo', { email: 'a@b.com' }, { origin: 'https://malicioso.com' });
assert.equal(res.status, 400, 'origem de outro site é recusada');
assert.equal((await post('/api/entrar/codigo', { email: 'nao-e-email' })).status, 400);
res = await post('/api/entrar/codigo', { email: '  Bia@Gmail.com ' });
assert.equal(res.status, 200);
assert.equal((await res.json()).modoTeste, false);
const code = lastMail().subject.match(/(\d{6})/)[1];
assert.deepEqual(lastMail().to, ['bia@gmail.com']);
assert.equal((await post('/api/entrar/verificar', { email: 'bia@gmail.com', codigo: '000000' === code ? '111111' : '000000' })).status, 400);
res = await post('/api/entrar/verificar', { email: 'bia@gmail.com', codigo: code });
assert.equal(res.status, 200);
assert.equal((await res.json()).perfilCompleto, false);
const bia = { cookie: res.headers.get('set-cookie').split(';')[0] };
assert.equal((await post('/api/entrar/verificar', { email: 'bia@gmail.com', codigo: code })).status, 400, 'código não serve duas vezes');
for (let i = 0; i < 5; i++) await post('/api/entrar/codigo', { email: 'spam@x.com' });
assert.equal((await post('/api/entrar/codigo', { email: 'spam@x.com' })).status, 429, 'limite de códigos por hora');
// 5 tentativas erradas bloqueiam o código
await post('/api/entrar/codigo', { email: 'forca@x.com' });
const good = lastMail().subject.match(/(\d{6})/)[1];
for (let i = 0; i < 5; i++) await post('/api/entrar/verificar', { email: 'forca@x.com', codigo: good === '123456' ? '654321' : '123456' });
assert.equal((await post('/api/entrar/verificar', { email: 'forca@x.com', codigo: good })).status, 400, 'bloqueado após 5 erros');
console.log('ok  login por código: envio, validação, uso único, limites e proteção contra outros sites');

// ---------- Conta e checkout ----------
assert.equal((await call('/api/conta')).status, 401);
res = await call('/api/conta', { headers: bia });
let conta = await res.json();
assert.equal(conta.saldo, 0);
assert.deepEqual(conta.pacotes.map(p => [p.id, p.creditos, p.preco]), [['1', 1, 29.9], ['5', 5, 119], ['10', 10, 199]]);

res = await call('/api/checkout?pacote=5&src=b&v=jump-cut');
assert.equal(res.status, 303);
assert.equal(res.headers.get('location'), '/entrar/?volta=' + encodeURIComponent('/api/checkout?pacote=5&src=b&v=jump-cut'));
res = await call('/api/checkout?pacote=5&src=b&v=jump-cut&utm_campaign=teste', { headers: bia });
assert.equal(res.status, 303);
assert.equal(res.headers.get('location'), 'https://mp.test/pay?pref=pref1');
const pref = JSON.parse(calls.at(-1).opts.body);
assert.equal(pref.items[0].unit_price, 119);
assert.equal(pref.payer.email, 'bia@gmail.com');
const compraId = pref.external_reference;
assert.match(compraId, /^c[0-9a-f]{12}$/);
assert.equal(pref.metadata.compra_id, compraId);
assert.equal(pref.metadata.utm_campaign, 'teste');
assert.equal(pref.back_urls.success, `https://site.com/conta/?compra=${compraId}`);
console.log('ok  checkout exige login, volta depois do login e cria a preferência do pacote certo');

// Pagamento pendente não libera; aprovado libera 5 créditos uma única vez
payments['900'] = { id: 900, status: 'pending', transaction_amount: 119, currency_id: 'BRL', external_reference: compraId, metadata: { product: 'profissional-edit', compra_id: compraId } };
res = await call(`/api/conta/compra?id=${compraId}&payment_id=900`, { headers: bia });
assert.equal((await res.json()).status, 'pendente');
payments['900'].status = 'approved';
payments['900'].payment_type_id = 'bank_transfer';
res = await call(`/api/conta/compra?id=${compraId}&payment_id=900`, { headers: bia });
const comp = await res.json();
assert.equal(comp.status, 'aprovada');
assert.ok(new Date(comp.expira_em) - Date.now() > 179 * 86400000, 'validade de 180 dias');
const hook = () => call('/api/webhook?data.id=900&type=payment', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"type":"payment","data":{"id":"900"}}' });
assert.equal((await hook()).status, 200);
conta = await (await call('/api/conta', { headers: bia })).json();
assert.equal(conta.saldo, 5, 'retorno + webhook não creditam duas vezes');
assert.equal(conta.compras.length, 1);
// valor errado não libera
const other = await login('ze@gmail.com');
await call('/api/checkout?pacote=10', { headers: other });
const compra2 = JSON.parse(calls.at(-1).opts.body).external_reference;
payments['901'] = { id: 901, status: 'approved', transaction_amount: 29.9, currency_id: 'BRL', external_reference: compra2, metadata: { product: 'profissional-edit', compra_id: compra2 } };
await call('/api/webhook?data.id=901&type=payment', { method: 'POST', body: '{}' });
assert.equal((await (await call('/api/conta', { headers: other })).json()).saldo, 0, 'pagou menos que o pacote: sem créditos');
assert.equal((await call(`/api/conta/compra?id=${compraId}`, { headers: other })).status, 404, 'compra de outra pessoa');
console.log('ok  créditos liberados uma vez por pagamento aprovado, no valor certo e na conta certa');

// Recibo
res = await call(`/api/conta/recibo?id=${compraId}`, { headers: bia });
const recibo = await res.json();
assert.equal(recibo.valor, 119);
assert.equal(recibo.pagamentoId, '900');
assert.equal(recibo.cliente.email, 'bia@gmail.com');
assert.equal((await call(`/api/conta/recibo?id=${compraId}`, { headers: other })).status, 404);
console.log('ok  recibo só para o dono da compra');

// ---------- Pedido ----------
const file = { nome: 'meu vídeo.MOV', tipo: 'video/quicktime', tamanho: PART_SIZE + 1000, duracao: 95 };
const brief = { prompt: 'Tire as pausas e deixe a luz mais quente.', formato: 'vertical', aceite: true, arquivo: file };
res = await post('/api/conta/pedidos/iniciar', brief, bia);
assert.equal(res.status, 400);
assert.equal((await res.json()).perfil, true, 'pede nome e WhatsApp antes');
assert.equal((await post('/api/conta/perfil', { nome: 'Bia', whatsapp: '123' }, bia)).status, 400);
assert.equal((await post('/api/conta/perfil', { nome: 'Bia', whatsapp: '(11) 98888-7777' }, bia)).status, 200);
assert.equal((await post('/api/conta/pedidos/iniciar', { ...brief, aceite: false }, bia)).status, 400);
assert.equal((await post('/api/conta/pedidos/iniciar', { ...brief, arquivo: { ...file, duracao: 240 } }, bia)).status, 400);
res = await post('/api/conta/pedidos/iniciar', brief, bia);
assert.equal(res.status, 200);
const st = await res.json();
assert.equal(st.partes, 2);
const bytes = new Uint8Array(file.tamanho).map((_, i) => i % 251);
const put = (id, n, chunk, base = '/api/conta/pedidos/parte', headers = bia) =>
  call(`${base}?id=${id}&n=${n}`, { method: 'PUT', headers: { 'content-length': String(chunk.length), ...headers }, body: chunk });
assert.equal((await put(st.id, 1, bytes.slice(0, PART_SIZE), '/api/conta/pedidos/parte', other)).status, 404, 'outra conta não envia no pedido');
const p1 = await (await put(st.id, 1, bytes.slice(0, PART_SIZE))).json();
const p2 = await (await put(st.id, 2, bytes.slice(PART_SIZE))).json();
calls.length = 0;
res = await post('/api/conta/pedidos/concluir', { id: st.id, parts: [p2, p1] }, bia);
assert.equal(res.status, 200);
assert.equal((await res.json()).saldo, 4, 'desconta 1 crédito');
assert.deepEqual(lastMail().to, ['equipe@exemplo.com']);
assert.equal((await post('/api/conta/pedidos/concluir', { id: st.id, parts: [p1, p2] }, bia)).status, 409, 'não conclui duas vezes');
conta = await (await call('/api/conta', { headers: bia })).json();
assert.equal(conta.pedidos.length, 1);
assert.equal(conta.pedidos[0].status, 'recebido');
assert.equal(conta.pedidos[0].original.tamanho, file.tamanho);
console.log('ok  pedido: perfil, validações, envio em partes e débito de 1 crédito');

// Sem crédito não envia
const zeP = await post('/api/conta/perfil', { nome: 'Zé', whatsapp: '11977776666' }, other);
assert.equal(zeP.status, 200);
res = await post('/api/conta/pedidos/iniciar', brief, other);
assert.equal(res.status, 402);
console.log('ok  sem créditos, não deixa enviar');

// ---------- Painel ----------
assert.equal((await call('/api/admin/resumo')).status, 401);
let resumo = await (await call('/api/admin/resumo', { headers: ADMIN })).json();
const ped = resumo.pedidos.find(p => p.id === st.id);
assert.equal(ped.cliente.nome, 'Bia');
assert.equal(resumo.clientes.find(c => c.email === 'bia@gmail.com').saldo, 4);
assert.equal(resumo.codigos, null, 'com e-mail configurado, códigos não aparecem no painel');
const { url: dl } = await (await call(`/api/admin/link?id=${st.id}&tipo=original`, { headers: ADMIN })).json();
res = await call(dl);
assert.equal((await res.arrayBuffer()).byteLength, file.tamanho);
assert.equal((await call(dl.replace(/sig=\w/, 'sig=0'))).status, 403);
assert.equal((await post('/api/admin/status', { id: st.id, status: 'em_edicao' }, ADMIN)).status, 200);
const out = new TextEncoder().encode('video-editado');
await post('/api/admin/entrega/iniciar', { id: st.id, arquivo: { nome: 'final.mp4', tipo: 'video/mp4', tamanho: out.length } }, ADMIN);
const e1 = await (await put(st.id, 1, out, '/api/admin/entrega/parte', ADMIN)).json();
res = await post('/api/admin/entrega/concluir', { id: st.id, parts: [e1] }, ADMIN);
assert.equal((await res.json()).emailEnviado, true);
assert.deepEqual(lastMail().to, ['bia@gmail.com']);
res = await call(`/api/conta/pedidos/baixar?id=${st.id}`, { headers: bia });
assert.equal(await res.text(), 'video-editado');
assert.equal((await call(`/api/conta/pedidos/baixar?id=${st.id}`, { headers: other })).status, 404);
console.log('ok  painel: fila, download assinado, entrega e download pelo dono');

// Créditos de cortesia e cancelamento com devolução
res = await post('/api/admin/creditos', { email: 'Ze@Gmail.com', creditos: 2, nota: 'teste sócio' }, ADMIN);
assert.equal(res.status, 200);
assert.equal((await (await call('/api/conta', { headers: other })).json()).saldo, 2);
res = await post('/api/conta/pedidos/iniciar', { ...brief, arquivo: { nome: 'a.mp4', tipo: 'video/mp4', tamanho: 10 } }, other);
const ze = await res.json();
const z1 = await (await put(ze.id, 1, new Uint8Array(10), '/api/conta/pedidos/parte', other)).json();
await post('/api/conta/pedidos/concluir', { id: ze.id, parts: [z1] }, other);
assert.equal((await (await call('/api/conta', { headers: other })).json()).saldo, 1);
res = await post('/api/admin/status', { id: ze.id, status: 'cancelado' }, ADMIN);
assert.equal((await res.json()).creditoDevolvido, true);
await post('/api/admin/status', { id: ze.id, status: 'cancelado' }, ADMIN);
assert.equal((await (await call('/api/conta', { headers: other })).json()).saldo, 2, 'cancelar devolve o crédito uma vez só');
console.log('ok  créditos de cortesia e devolução ao cancelar');

// Estorno do pagamento: créditos restantes deixam de valer
payments['900'].status = 'refunded';
await hook();
assert.equal((await (await call('/api/conta', { headers: bia })).json()).saldo, 0);
console.log('ok  pagamento estornado cancela os créditos restantes');

// Validade
ENV.DB._sql.prepare(`UPDATE compras SET expira_em = '2000-01-01T00:00:00.000Z' WHERE usuario_id = (SELECT id FROM usuarios WHERE email = 'ze@gmail.com')`).run();
assert.equal((await (await call('/api/conta', { headers: other })).json()).saldo, 0);
console.log('ok  créditos vencidos não contam');

// ---------- Limpeza ----------
for (const k of ENV.FILES.store.keys()) if (k.startsWith('videos/')) ENV.FILES.age(k, 8);
const row = ENV.DB._sql.prepare('SELECT original, entrega FROM pedidos WHERE id = ?').get(st.id);
const old = new Date(Date.now() - 8 * 86400000).toISOString();
const o1 = JSON.parse(row.original); o1.enviadoEm = old;
const o2 = JSON.parse(row.entrega); o2.entregueEm = old;
ENV.DB._sql.prepare('UPDATE pedidos SET original = ?, entrega = ? WHERE id = ?').run(JSON.stringify(o1), JSON.stringify(o2), st.id);
assert.equal(await cleanup(ENV.DB, ENV.FILES, 7), 3);
conta = await (await call('/api/conta', { headers: bia })).json();
assert.equal(conta.pedidos[0].status, 'expirado');
assert.equal(conta.pedidos[0].entrega, null);
console.log('ok  limpeza diária apaga vídeos de mais de 7 dias');

// ---------- Sair ----------
res = await post('/api/sair', {}, bia);
assert.match(res.headers.get('set-cookie'), /Max-Age=0/);
assert.equal((await call('/api/conta', { headers: bia })).status, 401);
console.log('ok  sair encerra a sessão');

// ---------- Modo de teste (sem domínio): código aparece no painel ----------
const TEST_ENV = { ...ENV, RESEND_API_KEY: '', DB: makeDb(), FILES: makeBucket() };
calls.length = 0;
const t = await login('socio@gmail.com', TEST_ENV);
assert.ok(t.cookie);
assert.equal(calls.filter(c => c.url.includes('resend')).length, 0, 'sem e-mail no modo de teste');
console.log('ok  modo de teste: código de login visível no painel');

// ---------- Sem banco ----------
assert.equal((await call('/api/conta', { headers: bia }, { ...ENV, DB: undefined })).status, 503);
assert.equal((await call('/api/nao-existe')).status, 404);
assert.equal(await (await call('/conta/')).text(), 'pagina');

// ---------- Assinatura do webhook (exemplo da documentação montado à mão) ----------
function sign(dataId, reqId, ts, secret) {
  return `ts=${ts},v1=` + crypto.createHmac('sha256', secret).update(`id:${dataId};request-id:${reqId};ts:${ts};`).digest('hex');
}
const sig = sign('111', 'req-abc', '1704908010', 'segredo123');
assert.equal(await validSignature({ xSignature: sig, xRequestId: 'req-abc', dataId: '111', secret: 'segredo123' }), true);
assert.equal(await validSignature({ xSignature: sig, xRequestId: 'req-abc', dataId: '112', secret: 'segredo123' }), false);
assert.equal(await validSignature({ xSignature: 'lixo', xRequestId: 'x', dataId: '1', secret: 's' }), false);
console.log('ok  assinatura do webhook');

console.log('\nTodos os testes passaram.');
