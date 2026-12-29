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
  PACOTES: '1:1:59,10:10:490,20:20:860,30:30:1140,50:50:1700,100:100:2990',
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

const SENHA = 'senhaForte123';
async function login(email, env = ENV) {
  let r = await post('/api/entrar/cadastro', { email, senha: SENHA }, {}, env);
  assert.equal(r.status, 200, await r.clone().text());
  let code;
  if ((await r.json()).modoTeste) {
    const res = await (await call('/api/admin/resumo', { headers: ADMIN }, env)).json();
    code = res.codigos.find(c => c.email === email).codigo;
  } else code = lastMail().subject.match(/(\d{6})/)[1];
  r = await post('/api/entrar/confirmar', { email, codigo: code }, {}, env);
  assert.equal(r.status, 200);
  const cookie = r.headers.get('set-cookie');
  assert.match(cookie, /^__Host-pe_sessao=[0-9a-f]{64}; Path=\/; HttpOnly; Secure; SameSite=Lax/);
  return { cookie: cookie.split(';')[0] };
}

// ---------- Cadastro e login ----------
let res = await call('/api/entrar/cadastro', { method: 'POST', body: JSON.stringify({ email: 'a@b.com', senha: SENHA }) });
assert.equal(res.status, 400, 'sem content-type JSON (formulário de outro site) é recusado');
res = await post('/api/entrar/cadastro', { email: 'a@b.com', senha: SENHA }, { origin: 'https://malicioso.com' });
assert.equal(res.status, 400, 'origem de outro site é recusada');
assert.equal((await post('/api/entrar/cadastro', { email: 'nao-e-email', senha: SENHA })).status, 400);
assert.equal((await post('/api/entrar/cadastro', { email: 'bia@gmail.com', senha: '123' })).status, 400, 'senha curta');
assert.equal((await post('/api/entrar/cadastro', { email: 'bia@gmail.com', senha: '12345678' })).status, 400, 'só números');
res = await post('/api/entrar/cadastro', { email: '  Bia@Gmail.com ', senha: SENHA });
assert.equal(res.status, 200);
assert.equal((await res.json()).modoTeste, false);
const code = lastMail().subject.match(/(\d{6})/)[1];
assert.match(lastMail().subject, /Confirme seu cadastro/);
assert.deepEqual(lastMail().to, ['bia@gmail.com']);
assert.equal((await post('/api/entrar/login', { email: 'bia@gmail.com', senha: SENHA })).status, 400, 'antes de confirmar o e-mail não entra');
assert.equal((await post('/api/entrar/confirmar', { email: 'bia@gmail.com', codigo: '000000' === code ? '111111' : '000000' })).status, 400);
res = await post('/api/entrar/confirmar', { email: 'bia@gmail.com', codigo: code });
assert.equal(res.status, 200);
assert.equal((await res.json()).perfilCompleto, false);
const bia = { cookie: res.headers.get('set-cookie').split(';')[0] };
assert.equal((await post('/api/entrar/confirmar', { email: 'bia@gmail.com', codigo: code })).status, 400, 'código não serve duas vezes');
assert.equal((await post('/api/entrar/cadastro', { email: 'bia@gmail.com', senha: SENHA })).status, 409, 'e-mail já cadastrado');
// login com senha
assert.equal((await post('/api/entrar/login', { email: 'bia@gmail.com', senha: 'errada123' })).status, 400);
res = await post('/api/entrar/login', { email: 'BIA@gmail.com', senha: SENHA });
assert.equal(res.status, 200);
assert.match(res.headers.get('set-cookie'), /__Host-pe_sessao=/);
for (let i = 0; i < 8; i++) await post('/api/entrar/login', { email: 'bia@gmail.com', senha: 'errada' + i + 'x' });
assert.equal((await post('/api/entrar/login', { email: 'bia@gmail.com', senha: SENHA })).status, 429, 'bloqueia após 8 senhas erradas');
// esqueci a senha
res = await post('/api/entrar/recuperar', { email: 'bia@gmail.com' });
assert.equal(res.status, 200);
const rc = lastMail().subject.match(/(\d{6})/)[1];
assert.equal((await post('/api/entrar/confirmar', { email: 'bia@gmail.com', codigo: rc })).status, 400, 'nova senha é obrigatória');
res = await post('/api/entrar/recuperar', { email: 'bia@gmail.com' });
const rc2 = lastMail().subject.match(/(\d{6})/)[1];
res = await post('/api/entrar/confirmar', { email: 'bia@gmail.com', codigo: rc2, senha: 'outraSenha456' });
assert.equal(res.status, 200, 'nova senha libera o bloqueio');
assert.equal((await post('/api/entrar/login', { email: 'bia@gmail.com', senha: SENHA })).status, 400, 'senha antiga deixa de valer');
assert.equal((await post('/api/entrar/login', { email: 'bia@gmail.com', senha: 'outraSenha456' })).status, 200);
for (let i = 0; i < 5; i++) await post('/api/entrar/recuperar', { email: 'spam@x.com' });
assert.equal((await post('/api/entrar/recuperar', { email: 'spam@x.com' })).status, 429, 'limite de códigos por hora');
// 5 tentativas erradas bloqueiam o código
await post('/api/entrar/recuperar', { email: 'forca@x.com' });
const good = lastMail().subject.match(/(\d{6})/)[1];
for (let i = 0; i < 5; i++) await post('/api/entrar/confirmar', { email: 'forca@x.com', codigo: good === '123456' ? '654321' : '123456', senha: SENHA });
assert.equal((await post('/api/entrar/confirmar', { email: 'forca@x.com', codigo: good, senha: SENHA })).status, 400, 'bloqueado após 5 erros');
// conta antiga (criada por código ou pelo painel) sem senha
ENV.DB._sql.prepare("INSERT INTO usuarios (id, email, criado_em, verificado) VALUES ('uold', 'antigo@x.com', 'x', 1)").run();
res = await post('/api/entrar/login', { email: 'antigo@x.com', senha: SENHA });
assert.equal((await res.json()).semSenha, true);
console.log('ok  cadastro com código, login com senha, bloqueio, esqueci a senha e conta antiga sem senha');

// ---------- Conta e checkout ----------
assert.equal((await call('/api/conta')).status, 401);
res = await call('/api/conta', { headers: bia });
let conta = await res.json();
assert.equal(conta.saldo, 0);
assert.deepEqual(conta.pacotes.map(p => [p.id, p.creditos, p.preco]), [['1', 1, 59], ['10', 10, 490], ['20', 20, 860], ['30', 30, 1140], ['50', 50, 1700], ['100', 100, 2990]]);
assert.equal(conta.catalogo.tipos.length, 3);

res = await call('/api/checkout?pacote=10&src=b&v=jump-cut');
assert.equal(res.status, 303);
assert.equal(res.headers.get('location'), '/entrar/?volta=' + encodeURIComponent('/api/checkout?pacote=10&src=b&v=jump-cut'));
res = await call('/api/checkout?pacote=10&src=b&v=jump-cut&utm_campaign=teste', { headers: bia });
assert.equal(res.status, 303);
assert.equal(res.headers.get('location'), 'https://mp.test/pay?pref=pref1');
const pref = JSON.parse(calls.at(-1).opts.body);
assert.equal(pref.items[0].unit_price, 490);
assert.equal(pref.payer.email, 'bia@gmail.com');
const compraId = pref.external_reference;
assert.match(compraId, /^c[0-9a-f]{12}$/);
assert.equal(pref.metadata.compra_id, compraId);
assert.equal(pref.metadata.utm_campaign, 'teste');
assert.equal(pref.back_urls.success, `https://site.com/conta/?compra=${compraId}`);
// quantidade exata: valor por crédito do maior pacote já alcançado
const exato = async (n) => { const r = await call('/api/checkout?pacote=exato&creditos=' + n, { headers: bia }); return r.status === 303 ? JSON.parse(calls.at(-1).opts.body).items[0] : r.status; };
for (const [n, preco] of [['1.7', 100.3], ['4', 236], ['9.99', 589.41], ['12.3', 602.7], ['19.99', 979.51], ['20.5', 881.5], ['35', 1330], ['64.4', 2189.6], ['120', 3588]]) assert.equal((await exato(n)).unit_price, preco, n);
assert.equal((await exato('12.3')).title, 'Profissional Edit · 12,3 créditos de edição de vídeo');
for (const n of ['', '0', '0.99', '-12', '12,3', '1e2', '12.345', 'abc', '99999']) assert.equal(await exato(n), 400, 'recusa ' + n);
assert.equal(ENV.DB._sql.prepare("SELECT creditos FROM compras WHERE pacote = 'exato' AND valor = 602.7").get().creditos, 1230);
console.log('ok  quantidade exata de créditos');
console.log('ok  checkout exige login, volta depois do login e cria a preferência do pacote certo');

// Pagamento pendente não libera; aprovado libera 5 créditos uma única vez
payments['900'] = { id: 900, status: 'pending', transaction_amount: 490, currency_id: 'BRL', external_reference: compraId, metadata: { product: 'profissional-edit', compra_id: compraId } };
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
assert.equal(conta.saldo, 10, 'retorno + webhook não creditam duas vezes');
assert.equal(conta.compras[0].creditos, 10);
assert.equal(conta.compras.length, 1);
// valor errado não libera
const other = await login('ze@gmail.com');
await call('/api/checkout?pacote=20', { headers: other });
const compra2 = JSON.parse(calls.at(-1).opts.body).external_reference;
payments['901'] = { id: 901, status: 'approved', transaction_amount: 29.9, currency_id: 'BRL', external_reference: compra2, metadata: { product: 'profissional-edit', compra_id: compra2 } };
await call('/api/webhook?data.id=901&type=payment', { method: 'POST', body: '{}' });
assert.equal((await (await call('/api/conta', { headers: other })).json()).saldo, 0, 'pagou menos que o pacote: sem créditos');
assert.equal((await call(`/api/conta/compra?id=${compraId}`, { headers: other })).status, 404, 'compra de outra pessoa');
console.log('ok  créditos liberados uma vez por pagamento aprovado, no valor certo e na conta certa');

// Recibo
res = await call(`/api/conta/recibo?id=${compraId}`, { headers: bia });
const recibo = await res.json();
assert.equal(recibo.valor, 490);
assert.equal(recibo.creditos, 10);
assert.equal(recibo.pagamentoId, '900');
assert.equal(recibo.cliente.email, 'bia@gmail.com');
assert.equal((await call(`/api/conta/recibo?id=${compraId}`, { headers: other })).status, 404);
console.log('ok  recibo só para o dono da compra');

// ---------- Catálogo ----------
const { orcamento } = await import('../src/lib/catalogo.js');
assert.equal(orcamento({ tipo: 'curto' }).custo, 100);
assert.equal(orcamento({ tipo: 'curto', adicionais: { legendas: true, broll: 2 } }).custo, 100 + 15 + 30);
assert.equal(orcamento({ tipo: 'medio', adicionais: { tela: 1, verde: 1, gravacao: 1 } }).custo, 400 + 3 * 75, 'cada tela conta por minuto');
assert.equal(orcamento({ tipo: 'medio', adicionais: { pip: true, legendas: true, tela: true } }).custo, 400 + 50 + 45 + 75);
assert.equal(orcamento({ tipo: 'youtube', minutosExtras: 2, adicionais: { legendas: true } }).custo, 700 + 200 + 90);
assert.equal(orcamento({ tipo: 'curto', adicionais: { consultoria: true, motion_inter: 1 } }).custo, 100 + 400 + 45);
assert.equal(orcamento({ tipo: 'curto' }).brutoMaxSeg, 360);
assert.equal(orcamento({ tipo: 'curto', minutosExtras: 1 }).brutoMaxSeg, 540);
assert.ok(orcamento({ tipo: 'xx' }).error);
assert.ok(orcamento({ tipo: 'curto', adicionais: { broll: 11 } }).error);
assert.equal(orcamento({ tipo: 'curto', adicionais: { orbit: 2, glitch: 1, doodle: 1 } }).custo, 100 + 60 + 10 + 35);
assert.equal(orcamento({ tipo: 'medio', adicionais: { orbit: 2 } }).custo, 460, 'por cena não multiplica por minuto');
{ // a página inicial mostra os mesmos valores que o servidor cobra
  const { ADICIONAIS, GRUPOS } = await import('../src/lib/catalogo.js');
  const { readFileSync, existsSync } = await import('node:fs');
  const html = readFileSync(new URL('../public/a/index.html', import.meta.url), 'utf8');
  const itens = [...html.matchAll(/^ {2}\['(\w+)','[^']*','[^']*','[^']*',(\d+),'(\w+)'\]/gm)];
  assert.equal(itens.length, 27);
  for (const [, id, custo, ad] of itens) assert.equal(Number(custo), ADICIONAIS.find(a => a.id === ad)?.custo, id);
  for (const a of ADICIONAIS) {
    assert.ok(GRUPOS.some(g => g.id === a.grupo), a.id);
    if (a.clipe) for (const p of [`l/${a.clipe}.mp4`, `p/${a.clipe}.jpg`]) assert.ok(existsSync(new URL('../public/midia/' + p, import.meta.url)), p);
  }
}
console.log('ok  catálogo: custo por tipo, minuto extra e adicionais (planilha)');

// ---------- Pedido ----------
const file = { nome: 'meu vídeo.MOV', tipo: 'video/quicktime', tamanho: PART_SIZE + 1000, duracao: 300 };
const brief = {
  tipo: 'curto', adicionais: { legendas: true, broll: 2 }, formato: 'vertical',
  personalizacao: { fonte: 'Montserrat', cor: '#6e44ff', chamada: 'Oferta no final' },
  prompt: 'Tire as pausas e deixe a luz mais quente.', aceite: true, arquivo: file
};
res = await post('/api/conta/pedidos/iniciar', brief, bia);
assert.equal(res.status, 400);
assert.equal((await res.json()).perfil, true, 'pede nome e WhatsApp antes');
assert.equal((await post('/api/conta/perfil', { nome: 'Bia', whatsapp: '123' }, bia)).status, 400);
assert.equal((await post('/api/conta/perfil', { nome: 'Bia', whatsapp: '(11) 98888-7777' }, bia)).status, 200);
assert.equal((await post('/api/conta/pedidos/iniciar', { ...brief, aceite: false }, bia)).status, 400);
assert.equal((await post('/api/conta/pedidos/iniciar', { ...brief, tipo: 'nada' }, bia)).status, 400);
res = await post('/api/conta/pedidos/iniciar', { ...brief, arquivo: { ...file, duracao: 400 } }, bia);
assert.equal(res.status, 400, 'curto aceita até 6 min de bruto');
assert.match((await res.json()).error, /6:00/);
assert.equal((await post('/api/conta/pedidos/iniciar', { ...brief, arquivo: { ...file, tamanho: 4 * 1024 ** 3 } }, bia)).status, 400, 'curto até 3 GB');
res = await post('/api/conta/pedidos/iniciar', brief, bia);
assert.equal(res.status, 200);
const st = await res.json();
assert.equal(st.partes, 2);
assert.equal(st.custo, 145);
const bytes = new Uint8Array(file.tamanho).map((_, i) => i % 251);
const put = (id, n, chunk, base = '/api/conta/pedidos/parte', headers = bia) =>
  call(`${base}?id=${id}&n=${n}`, { method: 'PUT', headers: { 'content-length': String(chunk.length), ...headers }, body: chunk });
assert.equal((await put(st.id, 1, bytes.slice(0, PART_SIZE), '/api/conta/pedidos/parte', other)).status, 404, 'outra conta não envia no pedido');
const p1 = await (await put(st.id, 1, bytes.slice(0, PART_SIZE))).json();
const p2 = await (await put(st.id, 2, bytes.slice(PART_SIZE))).json();
assert.equal((await post('/api/conta/pedidos/concluir', { id: st.id }, bia)).status, 409, 'sem o vídeo fechado não conclui');
assert.equal((await post('/api/conta/pedidos/arquivo', { id: st.id, parts: [p2, p1] }, bia)).status, 200);
// arquivo extra (logo em PNG)
assert.equal((await post('/api/conta/pedidos/anexo', { id: st.id, arquivo: { nome: 'x.exe', tipo: 'application/x-msdownload', tamanho: 5 } }, bia)).status, 400);
for (const [nome, tipo] of [['manual.pdf', 'application/pdf'], ['foto.heic', 'image/heic'], ['cena.mov', 'video/quicktime']]) assert.equal((await post('/api/conta/pedidos/anexo', { id: st.id, arquivo: { nome, tipo, tamanho: 4 } }, bia)).status, 200, nome);
res = await post('/api/conta/pedidos/anexo', { id: st.id, arquivo: { nome: 'logo.png', tipo: 'image/png', tamanho: 4 } }, bia);
assert.equal(res.status, 200);
const a1 = await (await put(st.id, 1, new Uint8Array([1, 2, 3, 4]))).json();
assert.equal((await post('/api/conta/pedidos/arquivo', { id: st.id, parts: [a1] }, bia)).status, 200);
calls.length = 0;
res = await post('/api/conta/pedidos/concluir', { id: st.id }, bia);
assert.equal(res.status, 200);
assert.equal((await res.json()).saldo, 8.55, 'desconta 1,45 crédito');
const team = lastMail();
assert.deepEqual(team.to, ['equipe@exemplo.com']);
assert.match(team.subject, /1,45 crédito/);
assert.match(team.text, /Legendas dinâmicas/);
assert.match(team.text, /Montserrat/);
assert.equal((await post('/api/conta/pedidos/concluir', { id: st.id }, bia)).status, 409, 'não conclui duas vezes');
conta = await (await call('/api/conta', { headers: bia })).json();
assert.equal(conta.pedidos.length, 1);
assert.equal(conta.pedidos[0].status, 'recebido');
assert.equal(conta.pedidos[0].custo, 1.45);
assert.equal(conta.pedidos[0].original.tamanho, file.tamanho);
console.log('ok  pedido: tipo + adicionais, limites do tipo, vídeo + arquivo extra e débito fracionado (1,9)');

// Sem crédito suficiente não envia
const zeP = await post('/api/conta/perfil', { nome: 'Zé', whatsapp: '11977776666' }, other);
assert.equal(zeP.status, 200);
res = await post('/api/conta/pedidos/iniciar', brief, other);
assert.equal(res.status, 402);
console.log('ok  sem créditos, não deixa enviar');

// Conta de teste: envia sem gastar créditos
const outroEmail = 'ze@gmail.com';
assert.equal((await call('/api/admin/testador', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://x.test' }, body: JSON.stringify({ email: outroEmail }) })).status, 401);
res = await post('/api/admin/testador', { email: outroEmail }, ADMIN);
assert.equal(res.status, 200);
let cz = await (await call('/api/conta', { headers: other })).json();
assert.equal(cz.testador, true);
assert.equal(cz.saldo, 0);
const fz = { nome: 'teste.mp4', tipo: 'video/mp4', tamanho: 10, duracao: 30 };
res = await post('/api/conta/pedidos/iniciar', { ...brief, arquivo: fz }, other);
assert.equal(res.status, 200, 'testador inicia sem saldo');
const tz = await res.json();
const pz = await (await put(tz.id, 1, new Uint8Array(10), '/api/conta/pedidos/parte', other)).json();
assert.equal((await post('/api/conta/pedidos/arquivo', { id: tz.id, parts: [pz] }, other)).status, 200);
res = await post('/api/conta/pedidos/concluir', { id: tz.id }, other);
assert.equal(res.status, 200);
const rz = await res.json();
assert.equal(rz.teste, true);
assert.equal(rz.saldo, 0, 'não desconta nada');
assert.match(lastMail().subject, /^\[TESTE\]/);
cz = await (await call('/api/conta', { headers: other })).json();
assert.equal(cz.pedidos[0].teste, true);
let rs = await (await call('/api/admin/resumo', { headers: ADMIN })).json();
assert.equal(rs.pedidos.find(p => p.id === tz.id).teste, true);
assert.equal(rs.clientes.find(c => c.email === outroEmail).testador, true);
assert.equal((await post('/api/admin/status', { id: tz.id, status: 'cancelado' }, ADMIN)).status, 200);
assert.equal((await (await call('/api/conta', { headers: other })).json()).saldo, 0, 'cancelar pedido de teste não cria crédito');
assert.equal((await post('/api/admin/testador', { email: outroEmail, ativo: false }, ADMIN)).status, 200);
assert.equal((await post('/api/conta/pedidos/iniciar', { ...brief, arquivo: fz }, other)).status, 402, 'sem o modo teste volta a exigir créditos');
// Lista fixa pelo ambiente
const { isTester } = await import('../src/lib/auth.js');
assert.equal(isTester({ TESTADORES: 'a@x.com, B@Y.com' }, { email: 'b@y.com', testador: 0 }), true);
assert.equal(isTester({ TESTADORES: '' }, { email: 'b@y.com', testador: 0 }), false);
console.log('ok  conta de teste: envia sem gastar créditos, pedido marcado como teste, liga e desliga no painel');

// ---------- Painel ----------
assert.equal((await call('/api/admin/resumo')).status, 401);
let resumo = await (await call('/api/admin/resumo', { headers: ADMIN })).json();
const ped = resumo.pedidos.find(p => p.id === st.id);
assert.equal(ped.cliente.nome, 'Bia');
assert.equal(ped.custo, 1.45);
assert.equal(ped.itens.length, 3);
assert.equal(ped.personalizacao.cor, '#6E44FF');
assert.equal(ped.anexos.length, 1);
assert.equal(resumo.clientes.find(c => c.email === 'bia@gmail.com').saldo, 8.55);
assert.equal(resumo.codigos, null, 'com e-mail configurado, códigos não aparecem no painel');
const { url: dl } = await (await call(`/api/admin/link?id=${st.id}&tipo=original`, { headers: ADMIN })).json();
res = await call(dl);
assert.equal((await res.arrayBuffer()).byteLength, file.tamanho);
assert.equal((await call(dl.replace(/sig=\w/, 'sig=0'))).status, 403);
const { url: dlx } = await (await call(`/api/admin/link?id=${st.id}&tipo=anexo0`, { headers: ADMIN })).json();
res = await call(dlx);
assert.equal((await res.arrayBuffer()).byteLength, 4);
assert.match(res.headers.get('content-disposition'), /extra-1-/);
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
console.log('ok  painel: itens, personalização, arquivos extras, entrega e download pelo dono');

// Créditos de cortesia, débito em dois lotes e devolução ao cancelar
res = await post('/api/admin/creditos', { email: 'Ze@Gmail.com', creditos: 2, nota: 'teste sócio' }, ADMIN);
assert.equal(res.status, 200);
const medio = { ...brief, tipo: 'medio', adicionais: { pip: true }, arquivo: { nome: 'a.mp4', tipo: 'video/mp4', tamanho: 10, duracao: 800 } };
res = await post('/api/conta/pedidos/iniciar', medio, other);
assert.equal(res.status, 402, 'médio + PiP = 4,5 créditos; só tem 2');
await post('/api/admin/creditos', { email: 'ze@gmail.com', creditos: 3, nota: 'mais teste' }, ADMIN);
res = await post('/api/conta/pedidos/iniciar', medio, other);
assert.equal(res.status, 200, 'médio aceita 13 min de bruto');
const ze = await res.json();
const z1 = await (await put(ze.id, 1, new Uint8Array(10), '/api/conta/pedidos/parte', other)).json();
await post('/api/conta/pedidos/arquivo', { id: ze.id, parts: [z1] }, other);
res = await post('/api/conta/pedidos/concluir', { id: ze.id }, other);
assert.equal((await res.json()).saldo, 0.5);
res = await post('/api/admin/status', { id: ze.id, status: 'cancelado' }, ADMIN);
assert.equal((await res.json()).creditosDevolvidos, 4.5);
await post('/api/admin/status', { id: ze.id, status: 'cancelado' }, ADMIN);
assert.equal((await (await call('/api/conta', { headers: other })).json()).saldo, 5, 'cancelar devolve aos dois lotes, uma vez só');
console.log('ok  cortesia, débito em dois lotes e devolução ao cancelar');

// Apagar os vídeos pelo painel: some do armazenamento, responde certo e repetir não dá erro
const doZe = () => [...ENV.FILES.store.keys()].filter(k => k.startsWith(`videos/${ze.id}/`)).length;
assert.equal(doZe(), 1);
res = await post('/api/admin/apagar', { id: ze.id }, ADMIN);
assert.equal(res.status, 200);
assert.equal((await res.json()).apagados, 1);
assert.equal(doZe(), 0);
res = await post('/api/admin/apagar', { id: ze.id }, ADMIN);
assert.equal(res.status, 200);
assert.equal((await res.json()).apagados, 0);
console.log('ok  painel: apagar vídeos agora');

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
assert.equal(await cleanup(ENV.DB, ENV.FILES, 7), 4, 'inclui o vídeo do pedido de teste');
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

// ---------- Migração para créditos fracionados (banco criado na versão anterior) ----------
{
  const old = makeDb();
  old._sql.exec(`CREATE TABLE compras (id TEXT PRIMARY KEY, usuario_id TEXT NOT NULL, pacote TEXT NOT NULL, creditos INTEGER NOT NULL, valor REAL NOT NULL, origem TEXT NOT NULL, status TEXT NOT NULL, restantes INTEGER NOT NULL DEFAULT 0, pagamento_id TEXT UNIQUE, metodo TEXT, nota TEXT, criado_em TEXT NOT NULL, aprovado_em TEXT, expira_em TEXT);
    CREATE TABLE movimentos (id INTEGER PRIMARY KEY AUTOINCREMENT, usuario_id TEXT NOT NULL, compra_id TEXT, pedido_id TEXT, delta INTEGER NOT NULL, motivo TEXT NOT NULL, criado_em TEXT NOT NULL);
    CREATE TABLE pedidos (id TEXT PRIMARY KEY, usuario_id TEXT NOT NULL, compra_id TEXT, status TEXT NOT NULL, prompt TEXT NOT NULL DEFAULT '', formato TEXT NOT NULL DEFAULT 'manter', original TEXT, entrega TEXT, envio TEXT, nota TEXT, criado_em TEXT NOT NULL, atualizado_em TEXT NOT NULL);
    INSERT INTO compras VALUES ('c1','u1','cortesia',2,0,'cortesia','aprovada',1,NULL,'cortesia',NULL,'2026-12-05','2026-12-05','2027-06-01');
    INSERT INTO movimentos (usuario_id, compra_id, delta, motivo, criado_em) VALUES ('u1','c1',2,'compra','x'),('u1','c1',-1,'pedido','x');
    INSERT INTO pedidos (id, usuario_id, status, criado_em, atualizado_em) VALUES ('p1','u1','entregue','x','x');`);
  const { getDb } = await import('../src/lib/db.js');
  await getDb({ DB: old });
  await getDb({ DB: old });
  const c = old._sql.prepare('SELECT creditos, restantes FROM compras').get();
  assert.deepEqual([c.creditos, c.restantes], [200, 100]);
  assert.deepEqual(old._sql.prepare('SELECT delta FROM movimentos ORDER BY id').all().map(r => r.delta), [200, -100]);
  assert.equal(old._sql.prepare('SELECT custo FROM pedidos').get().custo, 100);
  const again = makeDb(); again._sql = old._sql; // uma segunda instância não multiplica de novo
  await getDb({ DB: { ...old, batch: old.batch, prepare: old.prepare } });
  assert.equal(old._sql.prepare('SELECT creditos FROM compras').get().creditos, 200);
  console.log('ok  migração: créditos antigos viram centésimos uma única vez');
}

// ---------- Vídeos da página inicial (/midia/) ----------
{
  const pedidos = [];
  const env = { ...ENV, ASSETS: { fetch: async r => { pedidos.push(r.headers.get('range')); return r.url.endsWith('x.mp4') ? new Response('0123456789', { headers: { 'content-type': 'video/mp4', etag: '"e"' } }) : new Response('nada', { status: 404 }); } } };
  const pede = (range, u = '/midia/v/x.mp4') => call(u, range ? { headers: { range } } : {}, env);
  let r = await pede();
  assert.equal(r.status, 200); assert.equal(r.headers.get('accept-ranges'), 'bytes'); assert.equal(await r.text(), '0123456789');
  for (const [range, corpo, cr] of [['bytes=0-1', '01', 'bytes 0-1/10'], ['bytes=4-', '456789', 'bytes 4-9/10'], ['bytes=-3', '789', 'bytes 7-9/10'], ['bytes=8-99', '89', 'bytes 8-9/10']]) {
    r = await pede(range);
    assert.equal(r.status, 206, range); assert.equal(r.headers.get('content-range'), cr); assert.equal(r.headers.get('content-type'), 'video/mp4'); assert.equal(await r.text(), corpo);
  }
  assert.equal((await pede('bytes=50-')).status, 416);
  assert.equal((await pede('bytes=0-1', '/midia/nao.mp4')).status, 404);
  assert.ok(pedidos.every(x => x === null));
  console.log('ok  vídeos: entrega inteira e em pedaços');
}

console.log('\nTodos os testes passaram.');
