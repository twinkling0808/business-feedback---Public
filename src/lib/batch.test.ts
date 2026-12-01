import { describe, expect, it } from 'vitest';
import { duplicateIds, isValidStudent, parseStudentFromFilename, runPool } from './batch';

describe('파일명에서 학번·이름 읽기', () => {
  const cases: [string, string, string][] = [
    ['20241234_홍길동.pdf', '20241234', '홍길동'],
    ['20241234 홍길동.pdf', '20241234', '홍길동'],
    ['홍길동_20241234.pdf', '20241234', '홍길동'],
    ['홍길동(20241234).png', '20241234', '홍길동'],
    ['20241234-홍길동-최종.pdf', '20241234', '홍길동'],
    ['20241234_과제_홍길동_수정본.pdf', '20241234', '홍길동'],
    ['[2024] 20241234 김철수 보고서.jpg', '20241234', '김철수'],
    ['20241234.pdf', '20241234', ''],
    ['홍길동.pdf', '', '홍길동'],
    ['scan001.pdf', '001', ''],
    ['제출본.txt', '', ''],
    ['20241234_Kim.pdf', '20241234', 'Kim'],
    ['20241234_홍길동.final.v2.pdf', '20241234', '홍길동'],
  ];
  it.each(cases)('%s → 학번 %s, 이름 %s', (file, id, name) => {
    expect(parseStudentFromFilename(file)).toEqual({ studentId: id, studentName: name });
  });

  it('맥(NFD)에서 올린 한글 파일명도 읽는다', () => {
    expect(parseStudentFromFilename('20241234_홍길동.pdf'.normalize('NFD'))).toEqual({ studentId: '20241234', studentName: '홍길동' });
  });
});

describe('입력 검사·중복', () => {
  it('학번은 숫자 3~20자리, 이름은 1~30자', () => {
    expect(isValidStudent('20241234', '홍길동')).toBe(true);
    expect(isValidStudent('12', '홍길동')).toBe(false);
    expect(isValidStudent('abc123', '홍길동')).toBe(false);
    expect(isValidStudent('20241234', '  ')).toBe(false);
    expect(isValidStudent('20241234', 'x'.repeat(31))).toBe(false);
  });
  it('중복 학번을 찾는다 (빈 값은 무시)', () => {
    expect([...duplicateIds(['1', '2', '1', '', '', '3', '2'])].sort()).toEqual(['1', '2']);
  });
});

describe('runPool', () => {
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

  it('모든 항목을 처리하고 동시 실행 수가 한도를 넘지 않는다', async () => {
    let running = 0;
    let peak = 0;
    const done: number[] = [];
    await runPool(Array.from({ length: 10 }, (_, i) => i), 3, async (n) => {
      running++;
      peak = Math.max(peak, running);
      await sleep(5);
      done.push(n);
      running--;
    });
    expect(done.sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(peak).toBe(3);
  });

  it('중지 신호가 오면 새 항목을 시작하지 않고, 진행 중인 것은 끝낸다', async () => {
    let stop = false;
    const started: number[] = [];
    await runPool([0, 1, 2, 3, 4, 5], 2, async (n) => {
      started.push(n);
      if (n === 1) stop = true;
      await sleep(5);
    }, () => stop);
    expect(started).toEqual([0, 1]);
  });

  it('항목이 적으면 그만큼만, 비어 있으면 아무 일도 하지 않는다', async () => {
    let calls = 0;
    await runPool([], 3, async () => { calls++; });
    await runPool([1], 3, async () => { calls++; });
    expect(calls).toBe(1);
  });
});
