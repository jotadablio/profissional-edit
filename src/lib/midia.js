// Vídeos e capas da página inicial (public/midia/). O Safari só toca vídeo se o servidor
// responder a pedidos de pedaços (cabeçalho Range), então o pedaço é cortado aqui.
export async function midia(request, env) {
  const range = request.headers.get('range');
  const h = new Headers(request.headers);
  h.delete('range');
  h.delete('if-range');
  const res = await env.ASSETS.fetch(new Request(request.url, { method: request.method, headers: h }));
  if (res.status !== 200) return res;

  const headers = new Headers(res.headers);
  headers.set('accept-ranges', 'bytes');
  headers.set('cache-control', 'public, max-age=86400');
  headers.set('x-content-type-options', 'nosniff');

  const m = /^bytes=(\d*)-(\d*)$/.exec((range || '').trim());
  if (request.method !== 'GET' || !m || (!m[1] && !m[2])) return new Response(res.body, { status: 200, headers });

  const buf = await res.arrayBuffer();
  const total = buf.byteLength;
  const ini = m[1] ? Number(m[1]) : Math.max(0, total - Number(m[2]));
  const fim = m[1] && m[2] ? Math.min(Number(m[2]), total - 1) : total - 1;
  if (ini > fim) {
    return new Response(null, { status: 416, headers: { 'content-range': `bytes */${total}` } });
  }
  headers.set('content-range', `bytes ${ini}-${fim}/${total}`);
  headers.set('content-length', String(fim - ini + 1));
  return new Response(buf.slice(ini, fim + 1), { status: 206, headers });
}
