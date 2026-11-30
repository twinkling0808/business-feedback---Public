import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import vm from 'node:vm';

/** Code.gs 를 구글 없이 실행해 볼 수 있게 해 주는 가짜 시트·캐시·UrlFetch 환경 (테스트 전용) */
class FakeRange {
  constructor(private sh: FakeSheet, private r: number, private c: number, private nr: number, private nc: number) {}
  getValues() { return this.sh.slice(this.r, this.c, this.nr, this.nc); }
  getDisplayValues() { return this.sh.slice(this.r, this.c, this.nr, this.nc).map((row) => row.map((v) => String(v ?? ''))); }
  setValues(v: unknown[][]) { v.forEach((row, i) => row.forEach((x, j) => this.sh.set(this.r + i, this.c + j, x))); return this; }
  setValue(v: unknown) { this.sh.set(this.r, this.c, v); return this; }
  setFontWeight() { return this; }
  setBackground() { return this; }
  setNumberFormat() { return this; }
}

class FakeSheet {
  data: unknown[][] = [];
  constructor(public name: string) {}
  getName() { return this.name; }
  setName(n: string) { this.name = n; }
  set(r: number, c: number, v: unknown) {
    while (this.data.length < r) this.data.push([]);
    const row = this.data[r - 1];
    while (row.length < c) row.push('');
    row[c - 1] = v;
  }
  slice(r: number, c: number, nr: number, nc: number) {
    const out: unknown[][] = [];
    for (let i = 0; i < nr; i++) {
      const row = this.data[r - 1 + i] ?? [];
      out.push(Array.from({ length: nc }, (_, j) => row[c - 1 + j] ?? ''));
    }
    return out;
  }
  getLastRow() { return this.data.length; }
  getLastColumn() { return Math.max(1, ...this.data.map((r) => r.length)); }
  getMaxRows() { return Math.max(1000, this.data.length); }
  getDataRange() { return new FakeRange(this, 1, 1, Math.max(1, this.data.length), this.getLastColumn()); }
  getRange(r: number, c: number, nr = 1, nc = 1) { return new FakeRange(this, r, c, nr, nc); }
  appendRow(row: unknown[]) { this.data.push([...row]); }
  setFrozenRows() {}
  clear() { this.data = []; }
}

class FakeSpreadsheet {
  sheets: FakeSheet[] = [];
  getSheetByName(n: string) { return this.sheets.find((s) => s.name === n) ?? null; }
  insertSheet(n: string) {
    if (this.getSheetByName(n)) throw new Error(`duplicate sheet ${n}`);
    const s = new FakeSheet(n);
    this.sheets.push(s);
    return s;
  }
  getSheets() { return this.sheets; }
}

export interface GatewayCall { url: string; payload?: Record<string, unknown>; auth?: string }
export type GatewayReply = { code: number; body: unknown };
type Scripted = GatewayReply | ((payload: Record<string, any> | undefined) => GatewayReply);

export function createEnv() {
  const props: Record<string, string> = { ADMIN_PASSWORD: 'admin-pass-1', ACCESS_CODE: 'class2025', MINDLOGIC_API_KEY: 'prof-key-1234567890' };
  const cache: Record<string, string> = {};
  const ss = new FakeSpreadsheet();
  const calls: GatewayCall[] = [];
  const replies: Scripted[] = [];
  const reply = (code: number, body: unknown) => replies.push({ code, body });
  const replyWith = (fn: (payload: Record<string, any> | undefined) => GatewayReply) => replies.push(fn);

  const ctx: Record<string, unknown> = {
    console,
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k: string) => props[k] ?? null,
        setProperty: (k: string, v: string) => { props[k] = v; },
        deleteProperty: (k: string) => { delete props[k]; },
      }),
    },
    CacheService: {
      getScriptCache: () => ({
        get: (k: string) => cache[k] ?? null,
        put: (k: string, v: string) => { cache[k] = v; },
        remove: (k: string) => { delete cache[k]; },
      }),
    },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    Utilities: {
      getUuid: () => randomUUID(),
      formatDate: () => '2026-03-02 10:00:00',
      sleep() {},
    },
    ContentService: {
      MimeType: { JSON: 'json' },
      createTextOutput: (s: string) => ({ getContent: () => s, setMimeType() { return this; } }),
    },
    SpreadsheetApp: { getActive: () => ss },
    UrlFetchApp: {
      fetch: (url: string, opts: { payload?: string; headers?: Record<string, string> }) => {
        calls.push({ url, payload: opts.payload ? JSON.parse(opts.payload) : undefined, auth: opts.headers?.Authorization });
        const next = replies.shift();
        const payload = opts.payload ? JSON.parse(opts.payload) : undefined;
        const r = typeof next === 'function' ? next(payload) : (next ?? { code: 500, body: 'no scripted reply' });
        return { getResponseCode: () => r.code, getContentText: () => (typeof r.body === 'string' ? r.body : JSON.stringify(r.body)) };
      },
    },
  };
  vm.createContext(ctx);
  vm.runInContext(readFileSync(new URL('./Code.gs', import.meta.url), 'utf8'), ctx);

  const post = (body: Record<string, unknown>) => {
    const out = (ctx.doPost as (e: unknown) => { getContent(): string })({ postData: { contents: JSON.stringify(body) } });
    return JSON.parse(out.getContent()) as Record<string, any>;
  };
  return { ctx, props, cache, ss, calls, reply, replyWith, post };
}


export const llm = (content: unknown) => ({ choices: [{ message: { content: typeof content === 'string' ? content : JSON.stringify(content) } }] });
