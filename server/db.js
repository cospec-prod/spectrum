// Turso (libSQL) behind the same small API the routes use on Cloudflare D1:
//   DB.prepare(sql).bind(...).first() / .all() / .run()   and   DB.batch([...])
import { createClient } from '@libsql/client';

const clean = (args) => args.map((a) => (a === undefined ? null : a));

function rowsToObjects(rs) {
  return rs.rows.map((row) => {
    const o = {};
    rs.columns.forEach((c, i) => {
      const v = row[i];
      o[c] = typeof v === 'bigint' ? Number(v) : v;
    });
    return o;
  });
}

function shape(rs) {
  return {
    results: rowsToObjects(rs),
    success: true,
    meta: { changes: rs.rowsAffected, last_row_id: rs.lastInsertRowid != null ? Number(rs.lastInsertRowid) : null },
  };
}

class Statement {
  constructor(client, sql, args = []) {
    this.client = client;
    this.sql = sql;
    this.args = args;
  }
  bind(...args) {
    return new Statement(this.client, this.sql, clean(args));
  }
  async all() {
    return shape(await this.client.execute({ sql: this.sql, args: this.args }));
  }
  async run() {
    return this.all();
  }
  async first(col) {
    const r = await this.all();
    const row = r.results[0];
    if (!row) return null;
    return col ? row[col] ?? null : row;
  }
}

export function makeDB({ url, authToken }) {
  const client = createClient({ url, authToken, intMode: 'number' });
  return {
    client,
    prepare: (sql) => new Statement(client, sql),
    async batch(stmts) {
      if (!stmts.length) return [];
      const out = await client.batch(stmts.map((s) => ({ sql: s.sql, args: s.args })), 'write');
      return out.map(shape);
    },
  };
}
