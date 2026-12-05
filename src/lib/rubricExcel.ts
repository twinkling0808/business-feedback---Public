import type { Criterion, Level } from '../types';
import { DEFAULT_LEVEL_LABELS, newId, roundScore } from './rubric';

export interface ParsedRubric {
  name: string;
  description: string;
  specialInstruction: string;
  criteria: Criterion[];
  /** 가져오기를 막지는 않지만 확인이 필요한 사항 */
  warnings: string[];
  /** 있으면 가져올 수 없음 */
  errors: string[];
}

const SHEET_INFO = '과제정보';
const SHEET_RUBRIC = '루브릭';
const SHEET_GUIDE = '작성안내';
const EXAMPLE_PREFIX = '(예시)';

const LEVEL_HEADERS = ['우수 (상위 수준)', '양호', '보통', '미흡'];
const RUBRIC_HEADERS = ['평가항목', '배점', '평가 관점', ...LEVEL_HEADERS, '감점·유의사항', '학생에게 공개 (Y/N)'];

type ExcelJSLib = typeof import('exceljs');

/** 엑셀 처리 라이브러리는 용량이 커서 필요할 때만 불러옵니다. */
async function loadExcelJS(): Promise<ExcelJSLib> {
  const mod = (await import('exceljs')) as unknown as ExcelJSLib & { default?: ExcelJSLib };
  return mod.default ?? mod;
}

/** 빈 루브릭 엑셀 양식을 만듭니다. */
export async function buildTemplate(): Promise<ArrayBuffer> {
  const ExcelJS = await loadExcelJS();
  const wb = new ExcelJS.Workbook();

  const guide = wb.addWorksheet(SHEET_GUIDE);
  guide.getColumn(1).width = 100;
  [
    '■ 루브릭 엑셀 작성 방법',
    '1. [과제정보] 시트에 과제 이름·설명·이 과제 전용 지시사항을 적습니다. (과제 이름은 필수)',
    '2. [루브릭] 시트에 평가 항목을 한 줄에 하나씩 적습니다. (평가항목·배점은 필수, 나머지는 선택)',
    '3. 우수/양호/보통/미흡 칸에는 그 수준이 되려면 어떤 모습이어야 하는지 구체적으로 적을수록 채점이 일관됩니다.',
    '4. 항목 수에는 제한이 없습니다. 줄을 추가해서 쓰세요. 배점은 소수도 가능하며(예: 2.5), 항목 배점의 합이 만점이 됩니다.',
    '5. 세부 기준은 기본이 비공개입니다. "학생에게 공개" 칸이 비어 있거나 N이면 학생에게는 항목 이름·배점만 보이고 세부 기준은 AI만 참고합니다. 학생에게도 보여 주려면 Y라고 적으세요.',
    `6. "${EXAMPLE_PREFIX}"로 시작하는 줄은 예시이므로 가져올 때 자동으로 무시됩니다. 지우고 쓰셔도 됩니다.`,
  ].forEach((line, i) => {
    const row = guide.getRow(i + 1);
    row.getCell(1).value = line;
    row.getCell(1).alignment = { wrapText: true, vertical: 'top' };
    if (i === 0) row.font = { bold: true, size: 13 };
  });

  const info = wb.addWorksheet(SHEET_INFO);
  info.columns = [{ width: 26 }, { width: 90 }];
  const infoRows: [string, string][] = [
    ['과제명 (필수)', ''],
    ['과제 설명', ''],
    ['이 과제 전용 지시사항', ''],
  ];
  infoRows.forEach(([k, v], i) => {
    const row = info.getRow(i + 1);
    row.getCell(1).value = k;
    row.getCell(1).font = { bold: true };
    row.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8EEF7' } };
    row.getCell(2).value = v;
    row.getCell(2).alignment = { wrapText: true, vertical: 'top' };
  });

  const rub = wb.addWorksheet(SHEET_RUBRIC);
  rub.columns = [
    { width: 22 }, { width: 8 }, { width: 36 }, { width: 34 }, { width: 34 }, { width: 34 }, { width: 34 }, { width: 30 }, { width: 18 },
  ];
  const header = rub.getRow(1);
  RUBRIC_HEADERS.forEach((h, i) => {
    const cell = header.getCell(i + 1);
    cell.value = h;
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1A3A6B' } };
    cell.alignment = { vertical: 'middle', wrapText: true };
  });
  header.height = 28;
  const example = rub.getRow(2);
  [
    `${EXAMPLE_PREFIX} 논리적 구성`, 20, '주장과 근거가 일관되게 이어지는가',
    '주장·근거·결론이 분명하고 단락 간 연결이 매끄럽다.', '대체로 논리적이나 일부 연결이 약하다.',
    '주장은 있으나 근거가 부족하다.', '주장과 근거를 구분하기 어렵다.', '근거 없이 결론만 쓴 경우 최대 8점', 'N',
  ].forEach((v, i) => {
    const cell = example.getCell(i + 1);
    cell.value = v as string | number;
    cell.alignment = { wrapText: true, vertical: 'top' };
    cell.font = { italic: true, color: { argb: 'FF808080' } };
  });
  rub.views = [{ state: 'frozen', ySplit: 1 }];

  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}

function cellText(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if (Array.isArray(o.richText)) return (o.richText as { text: string }[]).map((r) => r.text).join('');
    if (typeof o.text === 'string') return o.text;
    if ('result' in o) return cellText(o.result);
    return '';
  }
  return String(v).trim();
}

function levelLabel(header: string, idx: number): string {
  const base = header.replace(/\(.*?\)|（.*?）/g, '').trim();
  return base || DEFAULT_LEVEL_LABELS[idx] || `수준${idx + 1}`;
}

/** 작성된 루브릭 엑셀을 읽어 과제 정보로 변환합니다. */
export async function parseRubricBuffer(buffer: ArrayBuffer): Promise<ParsedRubric> {
  const ExcelJS = await loadExcelJS();
  const wb = new ExcelJS.Workbook();
  const result: ParsedRubric = { name: '', description: '', specialInstruction: '', criteria: [], warnings: [], errors: [] };
  try {
    await wb.xlsx.load(buffer);
  } catch {
    result.errors.push('엑셀(.xlsx) 파일을 열 수 없습니다. 내려받은 양식을 사용했는지 확인해주세요.');
    return result;
  }

  const info = wb.getWorksheet(SHEET_INFO);
  if (info) {
    info.eachRow((row) => {
      const key = cellText(row.getCell(1).value);
      const val = cellText(row.getCell(2).value);
      if (key.startsWith('과제명')) result.name = val;
      else if (key.startsWith('과제 설명')) result.description = val;
      else if (key.includes('전용 지시')) result.specialInstruction = val;
    });
  } else {
    result.warnings.push(`[${SHEET_INFO}] 시트가 없어 과제 이름·설명은 비워 두었습니다.`);
  }

  const rub = wb.getWorksheet(SHEET_RUBRIC) ?? wb.worksheets.find((w) => w.name !== SHEET_GUIDE && w.name !== SHEET_INFO);
  if (!rub) {
    result.errors.push(`[${SHEET_RUBRIC}] 시트를 찾을 수 없습니다.`);
    return result;
  }

  // 머리글 행 찾기 (앞 5줄 안에서 "항목"과 "배점"이 있는 줄)
  let headerRow = 0;
  const headers: Record<number, string> = {};
  for (let r = 1; r <= Math.min(5, rub.rowCount) && !headerRow; r++) {
    const texts: Record<number, string> = {};
    rub.getRow(r).eachCell({ includeEmpty: false }, (cell, col) => { texts[col] = cellText(cell.value); });
    const vals = Object.values(texts);
    if (vals.some((t) => t.includes('항목')) && vals.some((t) => t.includes('배점'))) {
      headerRow = r;
      Object.assign(headers, texts);
    }
  }
  if (!headerRow) {
    result.errors.push('[루브릭] 시트에서 "평가항목"과 "배점" 머리글을 찾을 수 없습니다. 양식의 첫 줄을 바꾸지 말아주세요.');
    return result;
  }

  const cols = Object.keys(headers).map(Number).sort((a, b) => a - b);
  const find = (re: RegExp) => cols.find((c) => re.test(headers[c]));
  const nameCol = find(/항목/);
  const scoreCol = find(/배점/);
  const descCol = find(/관점|설명|내용/);
  const penaltyCol = find(/감점|유의/);
  const visibleCol = find(/공개/);
  const levelCols = cols.filter((c) => ![nameCol, scoreCol, descCol, penaltyCol, visibleCol].includes(c) && headers[c]);

  if (nameCol === undefined || scoreCol === undefined) {
    result.errors.push('[루브릭] 시트의 "평가항목"/"배점" 열을 찾을 수 없습니다.');
    return result;
  }

  const seen = new Set<string>();
  for (let r = headerRow + 1; r <= rub.rowCount; r++) {
    const row = rub.getRow(r);
    const name = cellText(row.getCell(nameCol).value);
    const scoreRaw = cellText(row.getCell(scoreCol).value);
    const hasAny = name || scoreRaw || levelCols.some((c) => cellText(row.getCell(c).value));
    if (!hasAny) continue;
    if (name.startsWith(EXAMPLE_PREFIX)) continue;
    if (!name) {
      result.errors.push(`${r}행: 평가항목 이름이 비어 있습니다.`);
      continue;
    }
    // "2,5"처럼 쉼표로 쓴 소수도 허용
    const score = roundScore(Number(scoreRaw.replace(',', '.')));
    if (scoreRaw === '' || !Number.isFinite(score) || score <= 0 || score > 1000) {
      result.errors.push(`${r}행 "${name}": 배점은 0보다 크고 1000 이하인 숫자여야 합니다. (입력값: ${scoreRaw || '비어 있음'})`);
      continue;
    }
    if (seen.has(name)) result.warnings.push(`${r}행: "${name}" 항목 이름이 중복됩니다. 시트 열 이름이 겹쳐 보일 수 있습니다.`);
    seen.add(name);

    const levels: Level[] = levelCols
      .map((c, i) => ({ label: levelLabel(headers[c], i), description: cellText(row.getCell(c).value) }))
      .filter((lv) => lv.description);
    const visibleRaw = visibleCol ? cellText(row.getCell(visibleCol).value).toUpperCase() : '';
    result.criteria.push({
      id: newId(),
      name,
      maxScore: score,
      description: descCol ? cellText(row.getCell(descCol).value) : '',
      levels: levels.length ? levels : DEFAULT_LEVEL_LABELS.map((label) => ({ label, description: '' })),
      penalty: penaltyCol ? cellText(row.getCell(penaltyCol).value) : '',
      // 비워 두거나 알아볼 수 없는 값이면 비공개 (실수로 세부 기준이 학생에게 보이지 않게)
      visibleToStudent: ['Y', 'YES', '예', '공개', 'O'].includes(visibleRaw),
    });
  }

  if (result.criteria.length === 0 && result.errors.length === 0) {
    result.errors.push('가져올 평가 항목이 없습니다. (예시 줄은 무시됩니다)');
  }
  if (!result.name) result.warnings.push('과제명이 비어 있습니다. 가져온 뒤 직접 입력해주세요.');
  return result;
}

export async function downloadTemplate(): Promise<void> {
  const buffer = await buildTemplate();
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = '루브릭_양식.xlsx';
  a.click();
  URL.revokeObjectURL(url);
}
