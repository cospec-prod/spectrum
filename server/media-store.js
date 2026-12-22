// Photos and videos stored in Turso, in 512 KB pieces, behind the same small API
// the routes use on Cloudflare R2: put / get (with byte ranges) / head / delete.
// Pieces keep every request small, and let videos seek without loading the whole file.
const PIECE = 512 * 1024;

export async function setupMediaTables(client) {
  await client.batch([
    'CREATE TABLE IF NOT EXISTS blob_files (key TEXT PRIMARY KEY, type TEXT, size INTEGER NOT NULL, created_at INTEGER NOT NULL)',
    'CREATE TABLE IF NOT EXISTS blob_pieces (key TEXT NOT NULL, n INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY (key, n))',
  ], 'write');
}

async function* bytesOf(body) {
  if (body == null) return;
  if (typeof body === 'string') { yield new TextEncoder().encode(body); return; }
  if (body instanceof ArrayBuffer) { yield new Uint8Array(body); return; }
  if (ArrayBuffer.isView(body)) { yield new Uint8Array(body.buffer, body.byteOffset, body.byteLength); return; }
  if (typeof body.getReader === 'function') {
    const reader = body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      yield value;
    }
  }
  if (typeof body.arrayBuffer === 'function') { yield new Uint8Array(await body.arrayBuffer()); return; }
  throw new Error('Unsupported upload body');
}

export function makeMediaStore(client) {
  async function remove(keys) {
    const list = Array.isArray(keys) ? keys : [keys];
    for (let i = 0; i < list.length; i += 100) {
      const part = list.slice(i, i + 100);
      const qs = part.map(() => '?').join(',');
      await client.batch([
        { sql: `DELETE FROM blob_pieces WHERE key IN (${qs})`, args: part },
        { sql: `DELETE FROM blob_files WHERE key IN (${qs})`, args: part },
      ], 'write');
    }
  }

  return {
    async put(key, body, opts = {}) {
      await remove(key);
      let buf = new Uint8Array(PIECE), fill = 0, n = 0, size = 0;
      const flush = async () => {
        if (!fill) return;
        await client.execute({ sql: 'INSERT INTO blob_pieces (key, n, data) VALUES (?,?,?)', args: [key, n++, buf.slice(0, fill)] });
        fill = 0;
      };
      try {
        for await (const chunk of bytesOf(body)) {
          let off = 0;
          while (off < chunk.length) {
            const take = Math.min(PIECE - fill, chunk.length - off);
            buf.set(chunk.subarray(off, off + take), fill);
            fill += take; off += take; size += take;
            if (fill === PIECE) await flush();
          }
        }
        await flush();
      } catch (e) {
        await remove(key);
        throw e;
      }
      const type = (opts.httpMetadata && opts.httpMetadata.contentType) || 'application/octet-stream';
      await client.execute({ sql: 'INSERT INTO blob_files (key, type, size, created_at) VALUES (?,?,?,?)', args: [key, type, size, Date.now()] });
      return { key, size };
    },

    async head(key) {
      const r = await client.execute({ sql: 'SELECT type, size FROM blob_files WHERE key = ?', args: [key] });
      if (!r.rows.length) return null;
      return { key, size: Number(r.rows[0].size), httpMetadata: { contentType: r.rows[0].type } };
    },

    async get(key, opts = {}) {
      const head = await this.head(key);
      if (!head) return null;
      let start = 0, end = head.size; // end is exclusive
      if (opts.range) {
        start = Math.max(0, opts.range.offset || 0);
        end = Math.min(head.size, opts.range.length != null ? start + opts.range.length : head.size);
      }
      const first = Math.floor(start / PIECE);
      const last = Math.max(first, Math.ceil(end / PIECE) - 1);
      let n = first;
      const body = new ReadableStream({
        async pull(controller) {
          if (n > last || start >= end) { controller.close(); return; }
          const r = await client.execute({ sql: 'SELECT data FROM blob_pieces WHERE key = ? AND n = ?', args: [key, n] });
          if (!r.rows.length) { controller.close(); return; }
          let data = new Uint8Array(r.rows[0].data);
          const pieceStart = n * PIECE;
          const from = Math.max(0, start - pieceStart);
          const to = Math.min(data.length, end - pieceStart);
          controller.enqueue(data.subarray(from, to));
          n++;
        },
      });
      return { ...head, body };
    },

    delete: remove,
  };
}
