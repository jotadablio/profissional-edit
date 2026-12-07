// Banco de dados (Cloudflare D1, binding DB).
// As tabelas são criadas sozinhas na primeira requisição: não há passo manual de migração.

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS usuarios (
     id TEXT PRIMARY KEY,
     email TEXT NOT NULL UNIQUE,
     nome TEXT NOT NULL DEFAULT '',
     whatsapp TEXT NOT NULL DEFAULT '',
     criado_em TEXT NOT NULL,
     ultimo_acesso TEXT)`,
  `CREATE TABLE IF NOT EXISTS codigos (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     email TEXT NOT NULL,
     hash TEXT NOT NULL,
     expira_em INTEGER NOT NULL,
     tentativas INTEGER NOT NULL DEFAULT 0,
     criado_em INTEGER NOT NULL,
     codigo_teste TEXT)`,
  `CREATE INDEX IF NOT EXISTS codigos_email ON codigos (email, criado_em)`,
  `CREATE TABLE IF NOT EXISTS sessoes (
     hash TEXT PRIMARY KEY,
     usuario_id TEXT NOT NULL,
     expira_em INTEGER NOT NULL,
     criado_em INTEGER NOT NULL)`,
  // Cada compra aprovada é um "lote" de créditos com validade própria.
  `CREATE TABLE IF NOT EXISTS compras (
     id TEXT PRIMARY KEY,
     usuario_id TEXT NOT NULL,
     pacote TEXT NOT NULL,
     creditos INTEGER NOT NULL,
     valor REAL NOT NULL,
     origem TEXT NOT NULL,
     status TEXT NOT NULL,
     restantes INTEGER NOT NULL DEFAULT 0,
     pagamento_id TEXT UNIQUE,
     metodo TEXT,
     nota TEXT,
     criado_em TEXT NOT NULL,
     aprovado_em TEXT,
     expira_em TEXT)`,
  `CREATE INDEX IF NOT EXISTS compras_usuario ON compras (usuario_id, status, expira_em)`,
  // Extrato: toda entrada e saída de crédito.
  `CREATE TABLE IF NOT EXISTS movimentos (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     usuario_id TEXT NOT NULL,
     compra_id TEXT,
     pedido_id TEXT,
     delta INTEGER NOT NULL,
     motivo TEXT NOT NULL,
     criado_em TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS movimentos_usuario ON movimentos (usuario_id, id)`,
  `CREATE TABLE IF NOT EXISTS pedidos (
     id TEXT PRIMARY KEY,
     usuario_id TEXT NOT NULL,
     compra_id TEXT,
     status TEXT NOT NULL,
     prompt TEXT NOT NULL DEFAULT '',
     formato TEXT NOT NULL DEFAULT 'manter',
     original TEXT,
     entrega TEXT,
     envio TEXT,
     nota TEXT,
     criado_em TEXT NOT NULL,
     atualizado_em TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS pedidos_usuario ON pedidos (usuario_id, criado_em)`,
  `CREATE INDEX IF NOT EXISTS pedidos_status ON pedidos (status, criado_em)`,
  `CREATE TABLE IF NOT EXISTS meta (chave TEXT PRIMARY KEY, valor TEXT NOT NULL)`,
  `INSERT OR IGNORE INTO meta (chave, valor) VALUES ('versao', '1')`
];

// Versão 2: créditos fracionados (tudo em centésimos) e pedidos com tipo, adicionais e anexos.
const V2_COLUMNS = ['tipo TEXT', 'extras TEXT', 'custo INTEGER', 'personalizacao TEXT', 'anexos TEXT'];
async function migrate(db) {
  let v = Number((await db.prepare(`SELECT valor FROM meta WHERE chave = 'versao'`).first())?.valor || 1);
  if (v < 2) { await migrateV2(db); v = 2; }
  if (v < 3) { await migrateV3(db); v = 3; }
  if (v < 4) await migrateV4(db);
}

// Versão 4: contas de teste (enviam pedidos sem gastar créditos) e marca de pedido de teste.
async function migrateV4(db) {
  for (const sql of ['ALTER TABLE usuarios ADD COLUMN testador INTEGER NOT NULL DEFAULT 0', 'ALTER TABLE pedidos ADD COLUMN teste INTEGER NOT NULL DEFAULT 0']) {
    try { await db.prepare(sql).run(); } catch { /* já existe */ }
  }
  await db.prepare(`UPDATE meta SET valor = '4' WHERE chave = 'versao' AND valor = '3'`).run();
}

// Versão 3: login com senha. Quem já entrou por código está com o e-mail verificado.
async function migrateV3(db) {
  for (const sql of ['ALTER TABLE usuarios ADD COLUMN senha TEXT', 'ALTER TABLE usuarios ADD COLUMN verificado INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE codigos ADD COLUMN finalidade TEXT', 'ALTER TABLE codigos ADD COLUMN senha_pendente TEXT']) {
    try { await db.prepare(sql).run(); } catch { /* já existe */ }
  }
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS falhas_login (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL, criado_em INTEGER NOT NULL)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS falhas_email ON falhas_login (email, criado_em)`),
    db.prepare(`UPDATE usuarios SET verificado = 1 WHERE (SELECT valor FROM meta WHERE chave = 'versao') = '2'`),
    db.prepare(`UPDATE meta SET valor = '3' WHERE chave = 'versao' AND valor = '2'`)
  ]);
}

async function migrateV2(db) {
  for (const col of V2_COLUMNS) {
    try { await db.prepare(`ALTER TABLE pedidos ADD COLUMN ${col}`).run(); } catch { /* já existe */ }
  }
  const isV1 = `(SELECT valor FROM meta WHERE chave = 'versao') = '1'`;
  await db.batch([
    db.prepare(`UPDATE compras SET creditos = creditos * 100, restantes = restantes * 100 WHERE ${isV1}`),
    db.prepare(`UPDATE movimentos SET delta = delta * 100 WHERE ${isV1}`),
    db.prepare(`UPDATE pedidos SET custo = 100 WHERE custo IS NULL AND ${isV1}`),
    db.prepare(`UPDATE meta SET valor = '2' WHERE chave = 'versao' AND valor = '1'`)
  ]);
}

const ready = new WeakMap();

export function ensureSchema(db) {
  if (!ready.has(db)) {
    const p = db.batch(SCHEMA.map(sql => db.prepare(sql))).then(() => migrate(db)).catch(e => { ready.delete(db); throw e; });
    ready.set(db, p);
  }
  return ready.get(db);
}

export async function getDb(env) {
  if (!env.DB) return null;
  await ensureSchema(env.DB);
  return env.DB;
}

export const nowIso = () => new Date().toISOString();

export function randomId(prefix, bytes = 8) {
  const b = crypto.getRandomValues(new Uint8Array(bytes));
  return prefix + [...b].map(x => x.toString(16).padStart(2, '0')).join('');
}

// Pedidos guardam arquivos como JSON em texto.
export function rowToOrder(r) {
  if (!r) return null;
  const parse = v => { try { return v ? JSON.parse(v) : null; } catch { return null; } };
  return {
    ...r, original: parse(r.original), entrega: parse(r.entrega), envio: parse(r.envio),
    extras: parse(r.extras), personalizacao: parse(r.personalizacao), anexos: parse(r.anexos) || []
  };
}

export async function getOrder(db, id) {
  return rowToOrder(await db.prepare('SELECT * FROM pedidos WHERE id = ?').bind(id).first());
}

export async function saveOrderFiles(db, order, extra = {}) {
  const fields = { status: order.status, original: order.original, entrega: order.entrega, envio: order.envio, anexos: order.anexos || [], ...extra };
  const JSON_COLS = ['original', 'entrega', 'envio', 'anexos', 'extras', 'personalizacao'];
  const cols = Object.keys(fields);
  const vals = cols.map(c => (JSON_COLS.includes(c) ? (fields[c] ? JSON.stringify(fields[c]) : null) : fields[c]));
  await db.prepare(`UPDATE pedidos SET ${cols.map(c => `${c} = ?`).join(', ')}, atualizado_em = ? WHERE id = ?`)
    .bind(...vals, nowIso(), order.id).run();
}
