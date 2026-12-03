// Fluxo completo do serviço: pagamento -> pedido -> envio do vídeo -> painel -> entrega -> download -> limpeza.
import assert from 'node:assert/strict';
import { makeBucket } from './r2mock.mjs';

export async function run({ ENV, calls }) {
  const worker = (await import('../src/worker.js')).default;
  const { PART_SIZE, cleanup } = await import('../src/lib/orders.js');
  const call = (path, opts = {}, env = ENV) => worker.fetch(new Request('https://site.com' + path, opts), env, { waitUntil: p => p });
  const post = (path, body, headers = {}) => call(path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  const ADMIN = { authorization: 'Bearer ' + ENV.ADMIN_TOKEN };

  // Abre o pedido a partir do pagamento aprovado
  let res = await post('/api/pedido/abrir', { payment_id: '444' });
  assert.equal(res.status, 200);
  const { id, t } = await res.json();
  assert.equal(id, 'mp-444');
  assert.match(t, /^[0-9a-f]{32}$/);
  assert.equal((await (await post('/api/pedido/abrir', { payment_id: '444' })).json()).t, t, 'reabrir dá o mesmo link');
  assert.equal((await post('/api/pedido/abrir', { payment_id: '222' })).status, 200); // pendente
  assert.equal((await (await post('/api/pedido/abrir', { payment_id: '222' })).json()).status, 'pending');
  assert.equal((await post('/api/pedido/abrir', { payment_id: '333' })).status, 403); // outro produto
  console.log('ok  pedido aberto só com pagamento aprovado');

  res = await call(`/api/pedido?id=${id}&t=${t}`);
  let v = await res.json();
  assert.equal(v.status, 'aguardando_envio');
  assert.equal(v.limites.maxSegundos, 180);
  assert.equal((await call(`/api/pedido?id=${id}&t=errado`)).status, 403);
  assert.equal((await call(`/api/pedido?id=mp-111&t=${t}`)).status, 403, 'token de um pedido não abre outro');
  console.log('ok  link do pedido protegido por token');

  // Validações do envio
  const brief = { id, t, nome: 'Bia', whatsapp: '(11) 99999-0000', email: 'bia@gmail.com', prompt: 'Cortes rápidos, legenda e luz mais quente.', formato: 'vertical', aceite: true };
  const size = PART_SIZE + 1000;
  const file = { nome: 'meu vídeo.MOV', tipo: 'video/quicktime', tamanho: size, duracao: 95.2 };
  assert.equal((await post('/api/pedido/envio/iniciar', { ...brief, aceite: false, arquivo: file })).status, 400);
  assert.equal((await post('/api/pedido/envio/iniciar', { ...brief, arquivo: { ...file, duracao: 240 } })).status, 400);
  assert.equal((await post('/api/pedido/envio/iniciar', { ...brief, arquivo: { ...file, tamanho: 2 * 1024 ** 3 } })).status, 400);
  assert.equal((await post('/api/pedido/envio/iniciar', { ...brief, arquivo: { ...file, tipo: 'application/zip' } })).status, 400);
  assert.equal((await post('/api/pedido/envio/iniciar', { ...brief, whatsapp: '123', arquivo: file })).status, 400);
  console.log('ok  envio recusa sem aceite, vídeo longo/grande, não-vídeo e WhatsApp inválido');

  res = await post('/api/pedido/envio/iniciar', { ...brief, arquivo: file });
  assert.equal(res.status, 200);
  const st = await res.json();
  assert.equal(st.partes, 2);

  const bytes = new Uint8Array(size).map((_, i) => i % 251);
  const putPart = (n, chunk, base = `/api/pedido/envio/parte?id=${id}&t=${t}`, headers = {}) =>
    call(`${base}&n=${n}`, { method: 'PUT', headers: { 'content-length': String(chunk.length), ...headers }, body: chunk });
  assert.equal((await putPart(1, bytes.slice(0, 100))).status, 400, 'parte com tamanho errado');
  const p1 = await (await putPart(1, bytes.slice(0, PART_SIZE))).json();
  const p2 = await (await putPart(2, bytes.slice(PART_SIZE))).json();
  assert.equal((await post('/api/pedido/envio/concluir', { id, t, parts: [p1] })).status, 400, 'faltando parte');
  // como o envio falhou, recomeça
  await post('/api/pedido/envio/iniciar', { ...brief, arquivo: file });
  const q1 = await (await putPart(1, bytes.slice(0, PART_SIZE))).json();
  const q2 = await (await putPart(2, bytes.slice(PART_SIZE))).json();
  let before = calls.length;
  res = await post('/api/pedido/envio/concluir', { id, t, parts: [q2, q1] });
  assert.equal(res.status, 200);
  v = await res.json();
  assert.equal(v.status, 'recebido');
  assert.equal(v.original.tamanho, size);
  assert.equal(v.cliente.whatsapp, '(11) 99999-0000');
  const team = calls.slice(before).find(c => c.url.includes('resend'));
  assert.ok(team, 'equipe é avisada');
  assert.deepEqual(JSON.parse(team.opts.body).to, ['equipe@exemplo.com']);
  assert.ok(JSON.parse(team.opts.body).text.includes('luz mais quente'));
  const origKeys = [...ENV.FILES.store.keys()].filter(k => k.startsWith('videos/mp-444/original-'));
  assert.equal(origKeys.length, 1);
  assert.ok(origKeys[0].endsWith('.mov'));
  console.log('ok  vídeo em 2 partes chega inteiro e a equipe recebe aviso');

  // Painel
  assert.equal((await call('/api/admin/pedidos')).status, 401);
  assert.equal((await call('/api/admin/pedidos', { headers: { authorization: 'Bearer errada' } })).status, 401);
  res = await call('/api/admin/pedidos', { headers: ADMIN });
  const lista = (await res.json()).pedidos;
  const mine = lista.find(x => x.id === id);
  assert.equal(mine.status, 'recebido');
  assert.ok(mine.linkCliente.includes(`t=${t}`));
  assert.equal(mine.envio, null);
  const { url: dl } = await (await call(`/api/admin/link?id=${id}&tipo=original`, { headers: ADMIN })).json();
  res = await call(dl);
  assert.equal(res.status, 200);
  assert.equal((await res.arrayBuffer()).byteLength, size);
  assert.equal((await call(dl.replace(/sig=\w/, 'sig=0'))).status, 403, 'link adulterado');
  assert.equal((await call(dl.replace('tipo=original', 'tipo=entrega'))).status, 403);
  console.log('ok  painel lista pedidos e baixa o original por link assinado');

  // Cliente não pode trocar o vídeo depois que a edição começou
  assert.equal((await post('/api/admin/status', { id, status: 'em_edicao' }, ADMIN)).status, 200);
  assert.equal((await post('/api/pedido/envio/iniciar', { ...brief, arquivo: file })).status, 409);

  // Entrega
  const out = new TextEncoder().encode('video-editado');
  res = await post('/api/admin/entrega/iniciar', { id, arquivo: { nome: 'final.mp4', tipo: 'video/mp4', tamanho: out.length } }, ADMIN);
  assert.equal(res.status, 200);
  const e1 = await (await putPart(1, out, `/api/admin/entrega/parte?id=${id}`, ADMIN)).json();
  before = calls.length;
  res = await post('/api/admin/entrega/concluir', { id, parts: [e1] }, ADMIN);
  const ent = await res.json();
  assert.equal(ent.ok, true);
  assert.equal(ent.emailEnviado, true);
  const cmail = calls.slice(before).find(c => c.url.includes('resend'));
  assert.deepEqual(JSON.parse(cmail.opts.body).to, ['bia@gmail.com']);
  v = await (await call(`/api/pedido?id=${id}&t=${t}`)).json();
  assert.equal(v.status, 'entregue');
  assert.ok(v.entrega.expiraEm);
  res = await call(`/api/pedido/baixar?id=${id}&t=${t}`);
  assert.equal(res.status, 200);
  assert.equal(await res.text(), 'video-editado');
  assert.match(res.headers.get('content-disposition'), /attachment; filename="profissional-edit-mp-444\.mp4"/);
  console.log('ok  entrega pelo painel, e-mail ao cliente e download pelo link do pedido');

  // Pedido de teste (sócios)
  res = await post('/api/admin/teste', { nota: 'Teste do João' }, ADMIN);
  const teste = await res.json();
  assert.match(teste.id, /^teste-[0-9a-f]{12}$/);
  const tu = new URL(teste.link);
  v = await (await call(`/api/pedido?id=${tu.searchParams.get('id')}&t=${tu.searchParams.get('t')}`)).json();
  assert.equal(v.status, 'aguardando_envio');
  assert.equal(v.teste, true);
  console.log('ok  pedido de teste sem pagamento');

  // Limpeza de 7 dias
  for (const k of ENV.FILES.store.keys()) if (k.startsWith('videos/')) ENV.FILES.age(k, 8);
  const apagados = await cleanup(ENV.FILES, 7);
  assert.equal(apagados, 2);
  assert.equal([...ENV.FILES.store.keys()].filter(k => k.startsWith('videos/')).length, 0);
  // datas do pedido também envelhecem para o pedido refletir a exclusão
  const order = await (await ENV.FILES.get('pedidos/mp-444.json')).json();
  order.original.enviadoEm = order.entrega.entregueEm = new Date(Date.now() - 8 * 86400000).toISOString();
  await ENV.FILES.put('pedidos/mp-444.json', JSON.stringify(order));
  await cleanup(ENV.FILES, 7);
  v = await (await call(`/api/pedido?id=${id}&t=${t}`)).json();
  assert.equal(v.status, 'expirado');
  assert.equal(v.entrega, null);
  assert.equal((await call(`/api/pedido/baixar?id=${id}&t=${t}`)).status, 404);
  console.log('ok  limpeza apaga vídeos com mais de 7 dias e marca o pedido como expirado');

  // Sem R2 configurado: resposta clara, nada quebra
  const noR2 = { ...ENV, FILES: undefined };
  res = await call(`/api/pedido?id=${id}&t=${t}`, {}, noR2);
  assert.equal(res.status, 503);
  res = await call('/api/admin/pedidos', { headers: ADMIN }, { ...ENV, ADMIN_TOKEN: '' });
  assert.equal(res.status, 503);
  console.log('ok  sem armazenamento ou senha configurados, responde 503 com explicação');

  // Rotas estáticas continuam indo para os arquivos
  const assetsEnv = { ...ENV, ASSETS: { fetch: () => new Response('pagina') } };
  assert.equal(await (await call('/pedido/', {}, assetsEnv)).text(), 'pagina');
  void makeBucket;
}
