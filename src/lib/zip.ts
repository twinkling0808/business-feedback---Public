/** ZIP 파일을 브라우저 안에서 풀어 일괄 채점 목록에 넣습니다. (서버로 전송하지 않습니다) */

export const MAX_ZIP_BYTES = 300 * 1024 * 1024;
export const MAX_ZIP_ENTRIES = 1000;
const MAX_ENTRY_BYTES = 15 * 1024 * 1024;
const SUPPORTED = /\.(pdf|png|jpe?g|webp|txt)$/i;

const MIME: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  txt: 'text/plain',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

export interface ZipSource {
  /** 화면에 보일 파일 이름 (폴더 경로 제외) */
  name: string;
  /** 압축 안에서의 전체 경로 */
  path: string;
  size: number;
  lastModified: number;
  /** 채점할 때 그 파일만 풀어서 돌려줍니다. */
  load: () => Promise<File>;
}

export interface ZipResult {
  entries: ZipSource[];
  /** 가져오지 않은 항목과 이유 */
  skipped: string[];
}

/**
 * 압축 안의 파일 이름을 읽습니다. 윈도우에서 만든 옛 ZIP 은 이름이 UTF-8 이 아니라
 * 한글 완성형(CP949)이라서, UTF-8 로 읽다 실패하면 CP949(euc-kr)로 다시 읽습니다.
 */
export function decodeZipName(bytes: ArrayLike<number>): string {
  const u8 = Uint8Array.from(bytes as ArrayLike<number>);
  let name: string;
  try {
    name = new TextDecoder('utf-8', { fatal: true }).decode(u8);
  } catch {
    name = new TextDecoder('euc-kr').decode(u8);
  }
  return name.normalize('NFC');
}

/** 맥이 만든 부스러기(__MACOSX, ._파일), 임시 파일, 썸네일 등 */
export function isJunkPath(path: string): boolean {
  return (
    /(^|\/)(__MACOSX|\.DS_Store|Thumbs\.db|desktop\.ini)(\/|$)/i.test(path) ||
    /(^|\/)\._/.test(path) ||
    /(^|\/)~\$/.test(path)
  );
}

export function isZipFile(file: { name: string; type: string }): boolean {
  return /\.zip$/i.test(file.name) || file.type === 'application/zip' || file.type === 'application/x-zip-compressed';
}

/** `supported` 로 가져올 파일 형식을 바꿀 수 있습니다. (기본: 학생 제출물 형식, 루브릭 가져오기는 .xlsx) */
export async function expandZip(file: File, supported: RegExp = SUPPORTED): Promise<ZipResult> {
  if (file.size > MAX_ZIP_BYTES) {
    return { entries: [], skipped: [`${file.name} (압축파일이 너무 큽니다. ${Math.round(MAX_ZIP_BYTES / 1024 / 1024)}MB 이하로 나누어 올려주세요)`] };
  }
  const { default: JSZip } = await import('jszip');
  let zip: Awaited<ReturnType<typeof JSZip.loadAsync>>;
  try {
    zip = await JSZip.loadAsync(await file.arrayBuffer(), { decodeFileName: (bytes) => decodeZipName(bytes as ArrayLike<number>) });
  } catch {
    return { entries: [], skipped: [`${file.name} (압축파일을 열 수 없습니다. 손상되었거나 암호가 걸린 파일일 수 있습니다)`] };
  }

  const all = Object.values(zip.files).filter((e) => !e.dir);
  if (all.length > MAX_ZIP_ENTRIES) {
    return { entries: [], skipped: [`${file.name} (파일이 ${all.length}개로 너무 많습니다. ${MAX_ZIP_ENTRIES}개 이하로 나누어 올려주세요)`] };
  }

  const entries: ZipSource[] = [];
  const skipped: string[] = [];
  let declaredTotal = 0;
  for (const e of all) {
    const path = e.name.normalize('NFC');
    if (isJunkPath(path)) continue;
    const name = path.split('/').pop() ?? path;
    if (/\.zip$/i.test(name)) { skipped.push(`${name} (압축파일 안의 압축파일은 풀지 않습니다)`); continue; }
    if (!supported.test(name)) { skipped.push(`${name} (지원하지 않는 형식)`); continue; }
    const declared = (e as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 0;
    if (declared > MAX_ENTRY_BYTES) { skipped.push(`${name} (파일이 너무 큽니다)`); continue; }
    declaredTotal += declared;
    if (declaredTotal > MAX_ZIP_BYTES) { skipped.push(`${name} (압축을 푼 전체 크기가 너무 큽니다)`); continue; }
    const ext = (name.split('.').pop() ?? '').toLowerCase();
    const lastModified = e.date instanceof Date ? e.date.getTime() : 0;
    entries.push({
      name,
      path,
      size: declared,
      lastModified,
      load: async () => new File([await e.async('uint8array')], name, { type: MIME[ext] ?? '', lastModified }),
    });
  }
  return { entries, skipped };
}
