/**
 * Test helper (not a test): an in-memory stand-in for the Mongoose model calls
 * the invitation services make. Used by the invitation specs only.
 */

import { Types } from 'mongoose';

/* ---------------------------------------------------------- tiny fake store */

export type Doc = Record<string, any>;
const get = (o: Doc, path: string): any => path.split('.').reduce((v, k) => (v == null ? undefined : v[k]), o);
const same = (a: any, b: any) => (a instanceof Types.ObjectId || b instanceof Types.ObjectId ? String(a) === String(b) : a instanceof Date && b instanceof Date ? a.getTime() === b.getTime() : a === b);

function matchValue(v: any, cond: any): boolean {
  if (cond instanceof RegExp) return Array.isArray(v) ? v.some((x) => typeof x === 'string' && cond.test(x)) : typeof v === 'string' && cond.test(v);
  if (cond && typeof cond === 'object' && !(cond instanceof Types.ObjectId) && !(cond instanceof Date) && !Array.isArray(cond)) {
    return Object.entries(cond).every(([op, c]) => {
      if (op === '$ne') return Array.isArray(v) ? !v.some((x) => same(x, c)) : !same(v ?? null, c);
      if (op === '$nin') return !(c as any[]).some((x) => (Array.isArray(v) ? v.some((y) => same(y, x)) : same(v ?? null, x)));
      if (op === '$in') return (c as any[]).some((x) => (Array.isArray(v) ? v.some((y) => same(y, x)) : same(v, x)));
      if (op === '$gte') return v != null && v >= (c as any);
      if (op === '$lt') return v != null && v < (c as any);
      if (op === '$gt') return v != null && v > (c as any);
      if (op === '$lte') return v != null && v <= (c as any);
      if (op === '$elemMatch') return Array.isArray(v) && v.some((x) => matches(x, c as Doc));
      if (op === '$exists') return c ? v !== undefined : v === undefined;
      throw new Error(`op ${op}`);
    });
  }
  if (cond === null) return v == null;
  return Array.isArray(v) ? v.some((x) => same(x, cond)) : same(v, cond);
}

function matches(doc: Doc, filter: Doc): boolean {
  return Object.entries(filter).every(([k, c]) => {
    if (k === '$or') return (c as Doc[]).some((f) => matches(doc, f));
    // array of sub-documents with a dotted path ("attendance.key")
    const [head, ...rest] = k.split('.');
    if (rest.length && Array.isArray(doc[head])) {
      const values = doc[head].map((x: Doc) => get(x, rest.join('.')));
      return matchValue(values, c);
    }
    return matchValue(get(doc, k), c);
  });
}

function clone<T>(v: T): T {
  if (v instanceof Types.ObjectId || v instanceof Date || v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map(clone) as T;
  return Object.fromEntries(Object.entries(v as Doc).map(([k, x]) => [k, clone(x)])) as T;
}

function setPath(o: Doc, path: string, v: any) {
  const ks = path.split('.');
  let cur = o;
  ks.slice(0, -1).forEach((k) => (cur = cur[k] ??= {}));
  cur[ks[ks.length - 1]] = v;
}

function applyUpdate(doc: Doc, u: Doc) {
  for (const [k, v] of Object.entries(u.$set ?? {})) setPath(doc, k, v);
  for (const [k, v] of Object.entries(u.$push ?? {})) {
    const list = (doc[k] ??= []);
    if (v && typeof v === 'object' && Array.isArray((v as Doc).$each)) list.push(...(v as Doc).$each);
    else list.push(v);
  }
  for (const [k, v] of Object.entries(u.$addToSet ?? {})) {
    doc[k] ??= [];
    const items = v && typeof v === 'object' && Array.isArray((v as Doc).$each) ? (v as Doc).$each : [v];
    for (const it of items) if (!doc[k].some((x: any) => same(x, it))) doc[k].push(it);
  }
  for (const [k, v] of Object.entries(u.$inc ?? {})) doc[k] = (doc[k] ?? 0) + (v as number);
  for (const [k, v] of Object.entries(u.$pull ?? {})) doc[k] = (doc[k] ?? []).filter((x: Doc) => !matches(x, v as Doc));
}

function query(rows: Doc[]) {
  let out = rows;
  const q: any = {
    select: () => q,
    sort: () => q,
    skip: (n: number) => ((out = out.slice(n)), q),
    limit: (n: number) => ((out = out.slice(0, n)), q),
    lean: () => q,
    exec: async () => out.map((r) => clone(r)),
    then: (res: any, rej: any) => q.exec().then(res, rej),
  };
  return q;
}

export function fakeModel(unique: string[][] = []) {
  const rows: Doc[] = [];
  const m: any = {
    rows,
    find: (f: Doc = {}) => query(rows.filter((r) => matches(r, f))),
    findOne: (f: Doc = {}) => {
      const q = query(rows.filter((r) => matches(r, f)).slice(0, 1));
      const exec = q.exec;
      q.exec = async () => (await exec())[0] ?? null;
      return q;
    },
    findById: (id: any) => m.findOne({ _id: id }),
    exists: async (f: Doc) => (rows.some((r) => matches(r, f)) ? { _id: 1 } : null),
    countDocuments: async (f: Doc = {}) => rows.filter((r) => matches(r, f)).length,
    create: async (d: Doc) => {
      const doc = { _id: new Types.ObjectId(), createdAt: new Date(), ...clone(d) };
      for (const keys of unique) {
        // Like a partial unique index: missing / null values never collide.
        if (keys.some((k) => get(doc, k) == null)) continue;
        if (rows.some((r) => keys.every((k) => same(get(r, k), get(doc, k))))) throw Object.assign(new Error('dup'), { code: 11000 });
      }
      rows.push(doc);
      return { ...doc, toObject: () => clone(doc) };
    },
    insertMany: async (ds: Doc[]) => {
      for (const d of ds) await m.create(d);
      return ds;
    },
    updateOne: (f: Doc, u: Doc, opts: Doc = {}) => ({
      exec: async () => {
        const doc = rows.find((r) => matches(r, f));
        if (!doc) {
          if (opts.upsert) {
            const d: Doc = { _id: new Types.ObjectId(), createdAt: new Date() };
            for (const [k, v] of Object.entries(f)) if (typeof v !== 'object' || v instanceof Types.ObjectId) setPath(d, k, v);
            applyUpdate(d, { $set: { ...(u.$setOnInsert ?? {}), ...(u.$set ?? {}) }, $push: u.$push });
            rows.push(d);
            return { modifiedCount: 0, upsertedCount: 1 };
          }
          return { modifiedCount: 0 };
        }
        applyUpdate(doc, u);
        return { modifiedCount: 1 };
      },
    }),
    updateMany: (f: Doc, u: Doc) => ({
      exec: async () => {
        const hit = rows.filter((r) => matches(r, f));
        hit.forEach((d) => applyUpdate(d, u));
        return { modifiedCount: hit.length };
      },
    }),
    deleteOne: (f: Doc) => ({
      exec: async () => {
        const i = rows.findIndex((r) => matches(r, f));
        if (i >= 0) rows.splice(i, 1);
        return { deletedCount: i >= 0 ? 1 : 0 };
      },
    }),
    deleteMany: (f: Doc) => ({
      exec: async () => {
        const keep = rows.filter((r) => !matches(r, f));
        const n = rows.length - keep.length;
        rows.splice(0, rows.length, ...keep);
        return { deletedCount: n };
      },
    }),
    findOneAndUpdate: (f: Doc, u: Doc, opts: Doc = {}) => {
      const run = async () => {
        let doc = rows.find((r) => matches(r, f));
        if (!doc && opts.upsert) {
          doc = { createdAt: new Date() } as Doc;
          for (const [k, v] of Object.entries(f)) if (typeof v !== 'object' || v instanceof Types.ObjectId) setPath(doc, k, v);
          if (!('_id' in doc)) doc._id = new Types.ObjectId();
          // Like MongoDB: an upsert whose filter missed an existing _id collides.
          else if (rows.some((r) => same(r._id, doc!._id))) throw Object.assign(new Error('dup'), { code: 11000 });
          rows.push(doc);
        }
        if (!doc) return null;
        applyUpdate(doc, u);
        return clone(doc);
      };
      const q: any = { lean: () => q, exec: run, then: (a: any, b: any) => run().then(a, b) };
      return q;
    },
    /** updateOne / $setOnInsert upserts only (what the services use). */
    bulkWrite: async (ops: Doc[]) => {
      let upsertedCount = 0;
      for (const op of ops) {
        const r = await m.updateOne(op.updateOne.filter, op.updateOne.update, { upsert: op.updateOne.upsert }).exec();
        upsertedCount += r.upsertedCount ?? 0;
      }
      return { upsertedCount };
    },
    aggregate: () => ({ exec: async () => [] }),
  };
  return m;
}

