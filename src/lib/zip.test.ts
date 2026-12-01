import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { decodeZipName, expandZip, isJunkPath, isZipFile } from './zip';

async function makeZip(files: Record<string, string | Uint8Array>, dates: Record<string, Date> = {}): Promise<File> {
  const zip = new JSZip();
  for (const [name, data] of Object.entries(files)) zip.file(name, data, { date: dates[name] ?? new Date('2026-11-01T12:00:00') });
  const buf = await zip.generateAsync({ type: 'uint8array' });
  return new File([buf], '과제모음.zip', { type: 'application/zip' });
}

describe('압축 파일명 읽기', () => {
  it('UTF-8 이름은 그대로 읽는다', () => {
    expect(decodeZipName(new TextEncoder().encode('20241234_홍길동.pdf'))).toBe('20241234_홍길동.pdf');
  });
  it('윈도우 옛 ZIP 의 한글 완성형(CP949) 이름도 읽는다', () => {
    // "홍길동" 을 CP949 로 인코딩한 바이트 + ".pdf"
    const bytes = [0xc8, 0xab, 0xb1, 0xe6, 0xb5, 0xbf, 0x2e, 0x70, 0x64, 0x66];
    expect(decodeZipName(bytes)).toBe('홍길동.pdf');
  });
  it('맥의 분리형(NFD) 한글 이름을 정규화한다', () => {
    expect(decodeZipName(new TextEncoder().encode('홍길동.pdf'.normalize('NFD')))).toBe('홍길동.pdf');
  });
});

describe('쓰레기 파일·압축 판별', () => {
  it('맥·윈도우 부스러기를 걸러낸다', () => {
    for (const p of ['__MACOSX/a.pdf', 'dir/__MACOSX/x', '.DS_Store', 'a/.DS_Store', '._a.pdf', 'a/._b.pdf', 'Thumbs.db', '~$임시.txt']) expect(isJunkPath(p)).toBe(true);
    for (const p of ['20241234_홍길동.pdf', 'a/b/과제.txt', 'my.dsstore.pdf']) expect(isJunkPath(p)).toBe(false);
  });
  it('ZIP 파일을 알아본다 (종류가 비어 있어도 확장자로)', () => {
    expect(isZipFile({ name: 'a.ZIP', type: '' })).toBe(true);
    expect(isZipFile({ name: 'a', type: 'application/x-zip-compressed' })).toBe(true);
    expect(isZipFile({ name: 'a.pdf', type: 'application/pdf' })).toBe(false);
  });
});

describe('ZIP 풀기', () => {
  it('지원 파일만 목록에 넣고, 부스러기는 조용히 버리고, 지원하지 않는 형식은 이유와 함께 알린다', async () => {
    const zip = await makeZip({
      '20241234_홍길동_1주차.pdf': '%PDF-1.4 fake',
      '20241234_홍길동_2주차.txt': '본문입니다 본문입니다',
      '20250002_이영희.png': 'png',
      '20250003_박민수.hwp': '한글',
      '__MACOSX/._20241234_홍길동_1주차.pdf': 'junk',
      '.DS_Store': 'junk',
    });
    const { entries, skipped } = await expandZip(zip);
    expect(entries.map((e) => e.name).sort()).toEqual(['20241234_홍길동_1주차.pdf', '20241234_홍길동_2주차.txt', '20250002_이영희.png']);
    expect(skipped).toEqual(['20250003_박민수.hwp (지원하지 않는 형식)']);
  });

  it('폴더 안의 파일은 파일 이름만 쓰고 전체 경로도 보관한다', async () => {
    const { entries } = await expandZip(await makeZip({ '제출/1반/20241234_홍길동.txt': '내용입니다 내용입니다' }));
    expect(entries[0]).toMatchObject({ name: '20241234_홍길동.txt', path: '제출/1반/20241234_홍길동.txt' });
  });

  it('채점할 때 그 파일만 풀어서 원래 내용·종류·수정 시각으로 돌려준다', async () => {
    const when = new Date('2026-11-20T09:30:00');
    const { entries } = await expandZip(await makeZip({ '20241234_홍길동.txt': '안녕하세요 반갑습니다' }, { '20241234_홍길동.txt': when }));
    expect(entries[0].lastModified).toBe(when.getTime());
    const file = await entries[0].load();
    expect(file.type).toBe('text/plain');
    expect(file.name).toBe('20241234_홍길동.txt');
    expect(await file.text()).toBe('안녕하세요 반갑습니다');
  });

  it('압축 안의 압축파일은 풀지 않고 알린다', async () => {
    const { entries, skipped } = await expandZip(await makeZip({ '묶음.zip': 'x', '20241234_홍길동.txt': '내용입니다 내용입니다' }));
    expect(entries).toHaveLength(1);
    expect(skipped[0]).toContain('압축파일 안의 압축파일');
  });

  it('깨진 압축 파일은 오류 대신 안내를 돌려준다', async () => {
    const bad = new File([new Uint8Array([1, 2, 3, 4, 5])], '깨짐.zip');
    const r = await expandZip(bad);
    expect(r.entries).toEqual([]);
    expect(r.skipped[0]).toContain('압축파일을 열 수 없습니다');
  });

  it('너무 큰 압축파일은 풀지 않는다', async () => {
    const big = { name: '큼.zip', size: 301 * 1024 * 1024, arrayBuffer: async () => new ArrayBuffer(0) } as unknown as File;
    expect((await expandZip(big)).skipped[0]).toContain('너무 큽니다');
  });
});
