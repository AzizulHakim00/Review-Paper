import {DurableObject} from 'cloudflare:workers';

const MiB = 1024 * 1024;
const chunkSize = 512 * 1024;
const maxPaper = 25 * MiB;
const maxImage = 8 * MiB;
const paperQuota = 448 * MiB;
const imageQuota = 128 * MiB;
const paperShards = [
  'papers-0', 'papers-1', 'papers-2', 'papers-3', 'papers-4', 'papers-5', 'papers-6', 'references',
];

function shardFor(key) {
  const candidate = /^papers\/FTD-(\d{3})\.pdf$/.exec(key);
  if (candidate && Number(candidate[1]) >= 1 && Number(candidate[1]) <= 700) {
    return paperShards[Math.floor((Number(candidate[1]) - 1) / 100)];
  }
  if (/^papers\/(REF|PROJECT)-\d{2}\.pdf$/.test(key)) return 'references';
  if (/^figures\/[a-f0-9-]{36}$/.test(key)) return 'figures';
  throw new Error('Invalid media key');
}

function mediaHeaders(row) {
  const headers = new Headers({'content-type': row.content_type, 'x-media-size': String(row.size)});
  if (row.sha256) headers.set('x-media-sha256', row.sha256);
  return headers;
}

// Each shard owns its metadata and chunks. A transaction makes a new object visible all at once.
export class ResearchMedia extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.storage = ctx.storage;
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS objects (
      key TEXT PRIMARY KEY, size INTEGER NOT NULL, content_type TEXT NOT NULL, sha256 TEXT
    ) WITHOUT ROWID`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS chunks (
      key TEXT NOT NULL, part INTEGER NOT NULL, body BLOB NOT NULL, PRIMARY KEY (key, part)
    ) WITHOUT ROWID`);
  }

  find(key) {
    return this.sql.exec('SELECT size, content_type, sha256 FROM objects WHERE key = ?', key).toArray()[0];
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (request.method === 'GET' && url.pathname === '/list') {
      return Response.json(this.sql.exec('SELECT key FROM objects ORDER BY key').toArray());
    }

    const key = url.searchParams.get('key') || '';
    const shard = shardFor(key);
    if (request.method === 'PUT') {
      const isImage = shard === 'figures';
      const limit = isImage ? maxImage : maxPaper;
      const size = Number(request.headers.get('x-media-size'));
      if (!Number.isSafeInteger(size) || size <= 0 || size > limit) {
        return new Response(null, {status: 413});
      }
      const body = await request.arrayBuffer();
      if (body.byteLength !== size) return new Response(null, {status: 400});
      const type = request.headers.get('content-type') || 'application/octet-stream';
      const hash = request.headers.get('x-media-sha256');
      const quota = isImage ? imageQuota : paperQuota;
      return this.storage.transactionSync(() => {
        if (this.find(key)) return new Response(null, {status: 412});
        const {used} = this.sql.exec('SELECT COALESCE(SUM(size), 0) AS used FROM objects').one();
        if (used + size > quota) return new Response(null, {status: 507});
        this.sql.exec('INSERT INTO objects VALUES (?, ?, ?, ?)', key, size, type, hash);
        for (let offset = 0; offset < size; offset += chunkSize) {
          this.sql.exec('INSERT INTO chunks VALUES (?, ?, ?)', key, offset / chunkSize, body.slice(offset, offset + chunkSize));
        }
        return new Response(null, {status: 201});
      });
    }

    const row = this.find(key);
    if (!row) return new Response(null, {status: 404});
    const headers = mediaHeaders(row);
    if (request.method === 'HEAD') return new Response(null, {headers});
    if (request.method !== 'GET') return new Response(null, {status: 405});

    let offset = Number(url.searchParams.get('offset') ?? 0);
    const length = Number(url.searchParams.get('length') ?? row.size);
    if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length) ||
        offset < 0 || length <= 0 || length > row.size - offset) {
      return new Response(null, {status: 416});
    }
    const end = offset + length;
    const sql = this.sql;
    return new Response(new ReadableStream({
      pull(controller) {
        const part = Math.floor(offset / chunkSize);
        const {body} = sql.exec('SELECT body FROM chunks WHERE key = ? AND part = ?', key, part).one();
        const withinChunk = offset % chunkSize;
        const output = new Uint8Array(body, withinChunk, Math.min(end - offset, body.byteLength - withinChunk));
        controller.enqueue(output);
        offset += output.byteLength;
        if (offset === end) controller.close();
      },
    }), {headers});
  }
}

export function createMediaBucket(namespace, HttpError) {
  const stubFor = shard => namespace.get(namespace.idFromName(shard));
  const urlFor = key => {
    const url = new URL('https://media.internal/object');
    url.searchParams.set('key', key);
    return url;
  };
  const object = response => ({
    size: Number(response.headers.get('x-media-size')),
    body: response.body,
    httpMetadata: {contentType: response.headers.get('content-type')},
    customMetadata: {sha256: response.headers.get('x-media-sha256')},
  });
  async function read(key, method, range) {
    const url = urlFor(key);
    if (range) {
      url.searchParams.set('offset', range.offset);
      url.searchParams.set('length', range.length);
    }
    const response = await stubFor(shardFor(key)).fetch(url, {method});
    if (response.status === 404) return null;
    if (!response.ok) throw new HttpError(503, 'Private media storage is unavailable.');
    return object(response);
  }
  return {
    head: key => read(key, 'HEAD'),
    get: (key, options) => read(key, 'GET', options?.range),
    async list({prefix}) {
      if (prefix !== 'papers/') return {objects: [], truncated: false};
      const lists = await Promise.all(paperShards.map(async shard => {
        const response = await stubFor(shard).fetch('https://media.internal/list');
        if (!response.ok) throw new HttpError(503, 'Private paper storage is unavailable.');
        return response.json();
      }));
      return {objects: lists.flat(), truncated: false};
    },
    async put(key, bytes, options) {
      const headers = mediaHeaders({
        size: bytes.byteLength,
        content_type: options.httpMetadata.contentType,
        sha256: options.customMetadata?.sha256,
      });
      const response = await stubFor(shardFor(key)).fetch(urlFor(key), {method: 'PUT', headers, body: bytes});
      if (response.status === 412 && options.onlyIf?.etagDoesNotMatch === '*') return null;
      if (response.status === 507) throw new HttpError(507, 'Private media storage has reached its configured capacity.');
      if (!response.ok) throw new HttpError(503, 'Private media storage is unavailable.');
      return {size: bytes.byteLength};
    },
  };
}
