/**
 * 구글 서비스(스프레드시트·속성·캐시·잠금·UrlFetch)를 흉내 내는 가짜 구현.
 * Node 테스트(fakeEnv.ts)와 브라우저 체험판(src/demo)이 함께 씁니다. Node 전용 모듈은 쓰지 않습니다.
 */

export interface FetchOptions {
  method?: string;
  payload?: string;
  headers?: Record<string, string>;
}
export interface FetchResponse {
  getResponseCode(): number;
  getContentText(): string;
}
export type FetchImpl = (url: string, opts: FetchOptions) => FetchResponse;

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

export class FakeSheet {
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
  deleteRow(n: number) { this.data.splice(n - 1, 1); }
}

export class FakeSpreadsheet {
  sheets: FakeSheet[] = [];
  getSheetByName(n: string) { return this.sheets.find((s) => s.name === n) ?? null; }
  insertSheet(n: string) {
    if (this.getSheetByName(n)) throw new Error(`duplicate sheet ${n}`);
    const s = new FakeSheet(n);
    this.sheets.push(s);
    return s;
  }
  getSheets() { return this.sheets; }
  deleteSheet(sh: FakeSheet) { this.sheets = this.sheets.filter((s) => s !== sh); }
}

/** 보안 연결이 아닌 환경에서는 crypto.randomUUID 를 쓸 수 없어 대체 구현을 둡니다. */
function uuid(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  const hex = (n: number) => Array.from({ length: n }, () => Math.floor(Math.random() * 16).toString(16)).join('');
  return `${hex(8)}-${hex(4)}-4${hex(3)}-a${hex(3)}-${hex(12)}`;
}

export function createFakeServices(initialProps: Record<string, string>, fetchImpl: FetchImpl) {
  const props = { ...initialProps };
  const cache: Record<string, string> = {};
  const ss = new FakeSpreadsheet();
  const services: Record<string, unknown> = {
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
      getUuid: uuid,
      formatDate: (d: Date) => {
        const p = (n: number) => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
      },
      sleep() {},
    },
    ContentService: {
      MimeType: { JSON: 'json' },
      createTextOutput: (s: string) => ({ getContent: () => s, setMimeType() { return this; } }),
    },
    SpreadsheetApp: { getActive: () => ss },
    UrlFetchApp: { fetch: fetchImpl },
  };
  return { services, props, cache, ss };
}
