import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { buildTemplate, parseRubricBuffer } from './rubricExcel';
import { totalScore, validateAssignment, newAssignment } from './rubric';
import { csvCell, toCsv } from './csv';

async function filled(edit: (info: ExcelJS.Worksheet, rub: ExcelJS.Worksheet) => void): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await buildTemplate());
  edit(wb.getWorksheet('과제정보')!, wb.getWorksheet('루브릭')!);
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}

describe('루브릭 엑셀', () => {
  it('내려받은 빈 양식은 예시 줄만 있어 가져올 항목이 없다고 알려준다', async () => {
    const parsed = await parseRubricBuffer(await buildTemplate());
    expect(parsed.criteria).toEqual([]);
    expect(parsed.errors).toEqual(['가져올 평가 항목이 없습니다. (예시 줄은 무시됩니다)']);
  });

  it('작성한 양식을 과제 정보·항목 수 제한 없이 읽는다', async () => {
    const buf = await filled((info, rub) => {
      info.getCell('B1').value = '2주차 발표';
      info.getCell('B2').value = '발표 자료를 제출하세요';
      info.getCell('B3').value = '시각 자료를 특히 보세요';
      for (let i = 0; i < 8; i++) {
        const row = rub.getRow(3 + i);
        row.getCell(1).value = `항목 ${i + 1}`;
        row.getCell(2).value = 5 + i;
        row.getCell(3).value = `관점 ${i + 1}`;
        row.getCell(4).value = `우수 기준 ${i + 1}`;
        row.getCell(7).value = `미흡 기준 ${i + 1}`;
        row.getCell(8).value = '감점 규칙';
        row.getCell(9).value = i === 1 ? 'Y' : i === 2 ? 'N' : i === 3 ? '네?' : '';
      }
    });
    const parsed = await parseRubricBuffer(buf);
    expect(parsed.errors).toEqual([]);
    expect(parsed).toMatchObject({ name: '2주차 발표', description: '발표 자료를 제출하세요', specialInstruction: '시각 자료를 특히 보세요' });
    expect(parsed.criteria).toHaveLength(8);
    expect(totalScore(parsed.criteria)).toBe(5 + 6 + 7 + 8 + 9 + 10 + 11 + 12);
    const first = parsed.criteria[0];
    expect(first).toMatchObject({ name: '항목 1', maxScore: 5, description: '관점 1', penalty: '감점 규칙', visibleToStudent: false }); // 칸이 비어 있으면 비공개
    expect(first.levels).toEqual([
      { label: '우수', description: '우수 기준 1' },
      { label: '미흡', description: '미흡 기준 1' },
    ]);
    expect(parsed.criteria.slice(1, 4).map((c) => c.visibleToStudent)).toEqual([true, false, false]); // Y 만 공개, N·알 수 없는 값은 비공개
    expect(new Set(parsed.criteria.map((c) => c.id)).size).toBe(8);
  });

  it('배점이 잘못되었거나 이름이 없는 줄은 행 번호와 함께 오류로 알려준다', async () => {
    const buf = await filled((info, rub) => {
      info.getCell('B1').value = '테스트';
      rub.getRow(3).getCell(1).value = '정상';
      rub.getRow(3).getCell(2).value = 10;
      rub.getRow(4).getCell(1).value = '영점 배점';
      rub.getRow(4).getCell(2).value = 0;
      rub.getRow(5).getCell(2).value = 10;
      rub.getRow(6).getCell(1).value = '배점 없음';
    });
    const parsed = await parseRubricBuffer(buf);
    expect(parsed.errors).toHaveLength(3);
    expect(parsed.errors[0]).toContain('4행 "영점 배점"');
    expect(parsed.errors[0]).toContain('0보다 크고');
    expect(parsed.errors[1]).toContain('5행');
    expect(parsed.errors[2]).toContain('6행 "배점 없음"');
  });

  it('소수 배점(2.5, 0.5, 쉼표로 쓴 "1,5")을 그대로 읽는다', async () => {
    const buf = await filled((info, rub) => {
      info.getCell('B1').value = '소수 배점 과제';
      [['A', 2.5], ['B', 0.5], ['C', '1,5'], ['D', 10]].forEach(([n, v], i) => {
        rub.getRow(3 + i).getCell(1).value = n as string;
        rub.getRow(3 + i).getCell(2).value = v as string | number;
      });
    });
    const parsed = await parseRubricBuffer(buf);
    expect(parsed.errors).toEqual([]);
    expect(parsed.criteria.map((c) => c.maxScore)).toEqual([2.5, 0.5, 1.5, 10]);
    expect(totalScore(parsed.criteria)).toBe(14.5);
  });

  it('엑셀이 아닌 파일은 친절한 오류를 낸다', async () => {
    const parsed = await parseRubricBuffer(new TextEncoder().encode('이건 엑셀이 아님').buffer as ArrayBuffer);
    expect(parsed.errors[0]).toContain('엑셀(.xlsx) 파일을 열 수 없습니다');
  });
});

describe('루브릭 검증', () => {
  it('빈 과제는 이름·항목 오류를 낸다', () => {
    const a = newAssignment();
    expect(validateAssignment(a)).toEqual(['과제 이름을 입력해주세요.', '1번째 항목의 이름을 입력해주세요.']);
    a.name = '과제';
    a.criteria[0].name = '항목';
    a.criteria[0].maxScore = 0;
    expect(validateAssignment(a)[0]).toContain('배점은 0보다 크고');
    a.criteria[0].maxScore = 2.5;
    expect(validateAssignment(a)).toEqual([]);
    a.criteria[0].maxScore = -1;
    expect(validateAssignment(a)).toHaveLength(1);
    a.criteria[0].maxScore = 10;
    expect(validateAssignment(a)).toEqual([]);
  });
});

describe('점수 합계', () => {
  it('소수 배점을 더할 때 부동소수점 오차가 생기지 않는다', () => {
    expect(totalScore([{ maxScore: 0.1 }, { maxScore: 0.2 }])).toBe(0.3);
    expect(totalScore([{ maxScore: 2.5 }, { maxScore: 7.5 }, { maxScore: 0.05 }])).toBe(10.05);
  });
});

describe('CSV', () => {
  it('수식으로 해석될 수 있는 값에 작은따옴표를 붙이고 따옴표를 이스케이프한다', () => {
    expect(csvCell('=1+1')).toBe(`"'=1+1"`);
    expect(csvCell('@cmd')).toBe(`"'@cmd"`);
    expect(csvCell('말 "인용"')).toBe('"말 ""인용"""');
    expect(csvCell(null)).toBe('""');
    expect(toCsv(['a', 'b'], [[1, '-3']])).toBe('"a","b"\r\n"1","\'-3"');
  });
});
