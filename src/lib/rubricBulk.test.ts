import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { buildTemplate } from './rubricExcel';
import { collectSources, findDuplicates, MAX_BULK_FILES, parseBulk } from './rubricBulk';

async function rubricXlsx(name: string, items: [string, number][] = [['논리', 20], ['표현', 30]]): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await buildTemplate());
  wb.getWorksheet('과제정보')!.getCell('B1').value = name;
  const rub = wb.getWorksheet('루브릭')!;
  items.forEach(([n, score], i) => {
    rub.getRow(3 + i).getCell(1).value = n;
    rub.getRow(3 + i).getCell(2).value = score;
  });
  return new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer);
}

const xlsxFile = (name: string, data: Uint8Array) => new File([data], name);
async function zipOf(files: Record<string, Uint8Array | string>, name = '루브릭모음.zip'): Promise<File> {
  const z = new JSZip();
  for (const [n, d] of Object.entries(files)) z.file(n, d);
  return new File([await z.generateAsync({ type: 'uint8array' })], name, { type: 'application/zip' });
}

describe('루브릭 엑셀 여러 개·ZIP 일괄 가져오기', () => {
  it('엑셀 여러 개를 동시에 읽는다', async () => {
    const { items, skipped } = await parseBulk([xlsxFile('a.xlsx', await rubricXlsx('1주차 보고서')), xlsxFile('b.xlsx', await rubricXlsx('2주차 발표', [['내용', 40]]))]);
    expect(skipped).toEqual([]);
    expect(items.map((i) => i.parsed.name)).toEqual(['1주차 보고서', '2주차 발표']);
    expect(items[0].parsed.criteria).toHaveLength(2);
    expect(items[1].parsed.errors).toEqual([]);
  });

  it('ZIP 안의 엑셀을 읽고, 부스러기·다른 형식은 걸러서 알린다', async () => {
    const zip = await zipOf({
      '1주차.xlsx': await rubricXlsx('1주차'),
      '폴더/2주차.xlsx': await rubricXlsx('2주차'),
      '__MACOSX/._1주차.xlsx': 'junk',
      '~$3주차.xlsx': 'lock',
      '메모.txt': 'hello',
    });
    const { items, skipped } = await parseBulk([zip]);
    expect(items.map((i) => i.parsed.name)).toEqual(['1주차', '2주차']);
    expect(items[1].label).toBe('루브릭모음.zip › 폴더/2주차.xlsx');
    expect(skipped).toHaveLength(1);
    expect(skipped[0]).toContain('메모.txt');
  });

  it('엑셀 직접 + ZIP 을 섞어 올릴 수 있고, 예전 .xls·다른 파일은 이유와 함께 건너뛴다', async () => {
    const zip = await zipOf({ 'z.xlsx': await rubricXlsx('ZIP 안 과제') });
    const { sources, skipped } = await collectSources([xlsxFile('a.xlsx', await rubricXlsx('직접')), zip, new File(['x'], '옛날.xls'), new File(['x'], '보고서.pdf'), new File(['x'], '~$a.xlsx')]);
    expect(sources.map((s) => s.baseName)).toEqual(['a', 'z']);
    expect(skipped).toHaveLength(2);
    expect(skipped[0]).toContain('.xlsx 로 다시 저장');
    expect(skipped[1]).toContain('보고서.pdf');
  });

  it('파일 하나가 깨져도 나머지는 읽고 그 파일에만 오류를 단다', async () => {
    const { items } = await parseBulk([xlsxFile('깨짐.xlsx', new Uint8Array([1, 2, 3])), xlsxFile('정상.xlsx', await rubricXlsx('정상 과제'))]);
    expect(items[0].parsed.errors.length).toBeGreaterThan(0);
    expect(items[1].parsed.errors).toEqual([]);
  });

  it('과제명이 비어 있으면 파일 이름을 대신 쓰고 알린다', async () => {
    const { items } = await parseBulk([xlsxFile('3주차 과제.xlsx', await rubricXlsx(''))]);
    expect(items[0]).toMatchObject({ nameFromFile: true });
    expect(items[0].parsed.name).toBe('3주차 과제');
    expect(items[0].parsed.warnings[0]).toContain('파일 이름');
    expect(items[0].parsed.warnings.filter((w) => w.startsWith('과제명이 비어'))).toHaveLength(1);
  });

  it(`한 번에 ${MAX_BULK_FILES}개까지만 읽고 나머지 개수를 알린다`, async () => {
    const one = await rubricXlsx('x');
    const files = Array.from({ length: MAX_BULK_FILES + 3 }, (_, i) => xlsxFile(`f${i}.xlsx`, one));
    const { items, overLimit } = await parseBulk(files);
    expect(items).toHaveLength(MAX_BULK_FILES);
    expect(overLimit).toBe(3);
  }, 60000);

  it('같은 이름의 기존 과제·앞선 파일을 중복으로 표시한다 (공백·대소문자 무시)', () => {
    const mk = (key: string, name: string) => ({ key, parsed: { name, description: '', specialInstruction: '', criteria: [], warnings: [], errors: [] } });
    const dup = findDuplicates([mk('1', '1주차  보고서'), mk('2', '새 과제'), mk('3', 'NEW 과제'), mk('4', '새  과제')], ['1주차 보고서']);
    expect(dup).toEqual({ '1': 'existing', '2': null, '3': null, '4': 'batch' });
  });
});
