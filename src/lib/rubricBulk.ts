/** 루브릭 엑셀(.xlsx) 여러 개, 또는 그것들을 담은 ZIP 을 한꺼번에 읽어 과제 목록으로 만듭니다. (서버로 보내기 전 단계) */
import { parseRubricBuffer, type ParsedRubric } from './rubricExcel';
import { expandZip, isJunkPath, isZipFile } from './zip';

/** 한 번에 가져올 수 있는 과제 수 (저장은 하나씩 하므로 너무 많으면 오래 걸립니다) */
export const MAX_BULK_FILES = 50;
const MAX_XLSX_BYTES = 10 * 1024 * 1024;
const XLSX = /\.xlsx$/i;

export interface BulkSource {
  /** 화면에 보일 이름 (압축 안에서 왔으면 "압축파일 › 파일명") */
  label: string;
  /** 확장자를 뺀 파일 이름 — 과제명이 비었을 때 대신 씁니다 */
  baseName: string;
  load: () => Promise<File>;
}

export interface BulkItem {
  key: string;
  label: string;
  parsed: ParsedRubric;
  /** 과제명이 비어 있어 파일 이름을 대신 쓴 경우 */
  nameFromFile: boolean;
}

export type DuplicateKind = 'existing' | 'batch' | null;

const baseOf = (name: string) => name.replace(/\.[^.]+$/, '');

/** 올린 파일들(엑셀·ZIP)을 읽을 수 있는 엑셀 목록으로 모읍니다. 가져오지 않은 파일은 이유와 함께 돌려줍니다. */
export async function collectSources(files: File[]): Promise<{ sources: BulkSource[]; skipped: string[] }> {
  const sources: BulkSource[] = [];
  const skipped: string[] = [];
  for (const file of files) {
    if (isJunkPath(file.name)) continue; // 엑셀이 열려 있을 때 생기는 ~$임시파일 등
    if (isZipFile(file)) {
      const { entries, skipped: s } = await expandZip(file, XLSX);
      skipped.push(...s);
      for (const e of entries) sources.push({ label: `${file.name} › ${e.path}`, baseName: baseOf(e.name), load: e.load });
    } else if (XLSX.test(file.name)) {
      sources.push({ label: file.name, baseName: baseOf(file.name), load: async () => file });
    } else if (/\.xls$/i.test(file.name)) {
      skipped.push(`${file.name} (예전 형식 .xls 는 읽을 수 없습니다. 엑셀에서 .xlsx 로 다시 저장해주세요)`);
    } else {
      skipped.push(`${file.name} (루브릭 엑셀(.xlsx) 또는 그것을 담은 ZIP 만 가져올 수 있습니다)`);
    }
  }
  return { sources, skipped };
}

/** 엑셀들을 읽어 미리보기 목록을 만듭니다. 파일 하나가 잘못되어도 나머지는 계속 읽고, 그 파일에만 오류를 답니다. */
export async function parseBulk(files: File[]): Promise<{ items: BulkItem[]; skipped: string[]; overLimit: number }> {
  const { sources, skipped } = await collectSources(files);
  const items: BulkItem[] = [];
  let overLimit = 0;
  for (const src of sources) {
    if (items.length >= MAX_BULK_FILES) { overLimit++; continue; }
    let parsed: ParsedRubric;
    try {
      const f = await src.load();
      if (f.size > MAX_XLSX_BYTES) {
        parsed = { name: '', description: '', specialInstruction: '', criteria: [], warnings: [], errors: ['파일이 너무 큽니다. (10MB 이하)'] };
      } else {
        parsed = await parseRubricBuffer(await f.arrayBuffer());
      }
    } catch {
      parsed = { name: '', description: '', specialInstruction: '', criteria: [], warnings: [], errors: ['파일을 읽지 못했습니다.'] };
    }
    const nameFromFile = !parsed.name.trim();
    if (nameFromFile) {
      parsed.name = src.baseName;
      // parseRubricBuffer 가 붙인 "과제명이 비어 있습니다" 경고는 파일 이름을 쓰는 것으로 대체됩니다.
      parsed.warnings = parsed.warnings.filter((w) => !w.startsWith('과제명이 비어'));
      parsed.warnings.unshift(`과제명이 비어 있어 파일 이름("${src.baseName}")을 과제명으로 썼습니다.`);
    }
    items.push({ key: `${items.length}|${src.label}`, label: src.label, parsed, nameFromFile });
  }
  return { items, skipped, overLimit };
}

const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * 같은 이름의 과제가 이미 있는지('existing'), 같은 묶음 안에서 앞에 같은 이름이 있는지('batch') 알려 줍니다.
 * 같은 이름으로 또 만들면 시트 탭 이름에 번호가 붙고 학생 화면에 같은 이름이 두 개 보이므로 기본으로는 가져오지 않게 합니다.
 */
export function findDuplicates(items: Pick<BulkItem, 'key' | 'parsed'>[], existingNames: string[]): Record<string, DuplicateKind> {
  const existing = new Set(existingNames.map(norm));
  const seen = new Set<string>();
  const out: Record<string, DuplicateKind> = {};
  for (const it of items) {
    const n = norm(it.parsed.name);
    if (existing.has(n)) out[it.key] = 'existing';
    else if (seen.has(n)) out[it.key] = 'batch';
    else out[it.key] = null;
    seen.add(n);
  }
  return out;
}
