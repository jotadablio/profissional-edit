// R2 em memória para os testes (só o que o código usa).
export function makeBucket() {
  const store = new Map(); // key -> { bytes, uploaded, contentType }
  const uploads = new Map(); // uploadId -> { key, parts: Map }
  let seq = 0;
  const toBytes = async v => {
    if (v == null) return new Uint8Array();
    if (typeof v === 'string') return new TextEncoder().encode(v);
    if (v instanceof Uint8Array) return v;
    if (v instanceof ArrayBuffer) return new Uint8Array(v);
    return new Uint8Array(await new Response(v).arrayBuffer()); // ReadableStream
  };
  const obj = (key, rec) => ({
    key, size: rec.bytes.length, uploaded: rec.uploaded,
    get body() { return new Response(rec.bytes).body; },
    text: async () => new TextDecoder().decode(rec.bytes),
    json: async () => JSON.parse(new TextDecoder().decode(rec.bytes)),
    arrayBuffer: async () => rec.bytes.buffer.slice(rec.bytes.byteOffset, rec.bytes.byteOffset + rec.bytes.length)
  });
  return {
    store,
    async get(key) { const r = store.get(key); return r ? obj(key, r) : null; },
    async head(key) { const r = store.get(key); return r ? obj(key, r) : null; },
    async put(key, value, opts = {}) {
      store.set(key, { bytes: await toBytes(value), uploaded: new Date(), contentType: opts.httpMetadata?.contentType });
      return obj(key, store.get(key));
    },
    async delete(keys) { for (const k of [].concat(keys)) store.delete(k); },
    async list({ prefix = '' } = {}) {
      const objects = [...store.entries()].filter(([k]) => k.startsWith(prefix)).map(([k, r]) => obj(k, r));
      return { objects, truncated: false };
    },
    async createMultipartUpload(key) {
      const uploadId = 'up' + (++seq);
      uploads.set(uploadId, { key, parts: new Map() });
      return { key, uploadId };
    },
    resumeMultipartUpload(key, uploadId) {
      const bucket = this;
      return {
        async uploadPart(n, body) {
          const u = uploads.get(uploadId);
          if (!u || u.key !== key) throw new Error('upload inexistente');
          u.parts.set(n, await toBytes(body));
          return { partNumber: n, etag: 'etag-' + n };
        },
        async complete(parts) {
          const u = uploads.get(uploadId);
          if (!u) throw new Error('upload inexistente');
          const chunks = parts.map(p => u.parts.get(p.partNumber));
          const total = chunks.reduce((s, c) => s + c.length, 0);
          const all = new Uint8Array(total);
          let off = 0;
          for (const c of chunks) { all.set(c, off); off += c.length; }
          uploads.delete(uploadId);
          return bucket.put(key, all);
        },
        async abort() { uploads.delete(uploadId); }
      };
    },
    // Envelhece um objeto (para testar a limpeza)
    age(key, days) { const r = store.get(key); if (r) r.uploaded = new Date(Date.now() - days * 86400000); }
  };
}
