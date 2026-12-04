// D1 em memória para os testes, usando o SQLite que vem no Node 22.
import { DatabaseSync } from 'node:sqlite';

export function makeDb() {
  const sql = new DatabaseSync(':memory:');
  const norm = a => a.map(v => (v === undefined ? null : v));
  const plain = r => (r ? { ...r } : null);
  const stmt = (q, args = []) => ({
    bind: (...a) => stmt(q, norm(a)),
    first: async col => { const r = plain(sql.prepare(q).get(...args)); return r && col ? r[col] : r; },
    all: async () => ({ results: sql.prepare(q).all(...args).map(plain) }),
    run: async () => { const r = sql.prepare(q).run(...args); return { meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; }
  });
  return {
    _sql: sql,
    prepare: q => stmt(q),
    async batch(list) {
      sql.exec('BEGIN');
      try { const out = []; for (const s of list) out.push(await s.run()); sql.exec('COMMIT'); return out; }
      catch (e) { sql.exec('ROLLBACK'); throw e; }
    }
  };
}
