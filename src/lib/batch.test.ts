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

import { assignmentWords, detectAssignment, formatRank, planRows, versionScore } from './batch';

describe('과제 자동 인식', () => {
  const A = [
    { id: 'w1', name: '1주차 보고서' },
    { id: 'w2', name: '2주차 보고서' },
    { id: 'w11', name: '11주차 보고서' },
    { id: 'mail', name: '업무 이메일 작성' },
  ];
  it('파일명의 과제 이름(단어)으로 과제를 정한다', () => {
    expect(detectAssignment('20241234_홍길동_1주차.pdf', A)).toBe('w1');
    expect(detectAssignment('20241234_홍길동_2주차_보고서.pdf', A)).toBe('w2');
    expect(detectAssignment('20241234_홍길동_이메일.pdf', A)).toBe('mail');
    expect(detectAssignment('홍길동(20241234)_업무이메일작성.txt', A)).toBe('mail');
  });
  it('"1주차"가 "11주차" 안에서 잘못 찾아지지 않는다', () => {
    expect(detectAssignment('20241234_홍길동_11주차.pdf', A)).toBe('w11');
    expect(detectAssignment('20241234_홍길동_1주차.pdf', A)).toBe('w1');
  });
  it('여러 과제에 공통인 단어("보고서")만 있거나 아무 단서가 없으면 정하지 않는다', () => {
    expect(detectAssignment('20241234_홍길동_보고서.pdf', A)).toBeNull();
    expect(detectAssignment('20241234_홍길동.pdf', A)).toBeNull();
    expect(detectAssignment('x.pdf', [])).toBeNull();
  });
  it('공통 단어("보고서")는 무시하고 구별되는 단어로 정한다', () => {
    expect(detectAssignment('20241234_홍길동_보고서_이메일.pdf', A)).toBe('mail');
    expect(detectAssignment('20241234_홍길동_보고서_2주차.pdf', A)).toBe('w2');
  });
  it('두 과제의 단서가 똑같이 들어 있으면 정하지 않는다 (직접 선택)', () => {
    expect(detectAssignment('20241234_홍길동_1주차_2주차.pdf', A)).toBeNull();
  });
  it('과제 이름 전체가 들어 있으면 가장 확실한 것으로 본다', () => {
    expect(detectAssignment('20241234_홍길동_2주차 보고서.pdf', A)).toBe('w2');
  });
  it('과제 이름의 단어는 학생 이름으로 잘못 읽지 않는다', () => {
    const stop = assignmentWords([{ id: 'p', name: '프로젝트 발표' }]);
    expect(parseStudentFromFilename('20241234_프로젝트_홍길동.pdf').studentName).toBe('프로젝트');
    expect(parseStudentFromFilename('20241234_프로젝트_홍길동.pdf', stop).studentName).toBe('홍길동');
  });
});

describe('수정본·형식이 다른 파일 중 무엇을 채점할까', () => {
  it('파일명의 버전 표시로 최신을 짐작한다', () => {
    expect(versionScore('홍길동_최종.pdf')).toBeGreaterThan(versionScore('홍길동.pdf'));
    expect(versionScore('홍길동_수정.pdf')).toBeGreaterThan(versionScore('홍길동_초안.pdf'));
    expect(versionScore('홍길동_v3.pdf')).toBeGreaterThan(versionScore('홍길동_v2.pdf'));
    expect(versionScore('홍길동 (2).pdf')).toBeGreaterThan(versionScore('홍길동.pdf'));
    expect(versionScore('20241234_홍길동.pdf')).toBe(0);
  });
  it('형식은 txt > pdf > 이미지 순서', () => {
    expect([formatRank('a.txt'), formatRank('a.pdf'), formatRank('a.jpg'), formatRank('a.hwp')]).toEqual([3, 2, 1, 0]);
  });

  const row = (key: string, name: string, lm: number, extra: Partial<Parameters<typeof planRows>[0][number]> = {}) =>
    ({ key, name, lastModified: lm, studentId: '20241234', studentName: '홍길동', assignmentId: 'w1', ...extra });

  it('같은 학생·같은 과제의 수정본은 최신 하나만 채점 대상이 된다', () => {
    const plan = planRows([row('a', '홍길동_1주차.pdf', 100), row('b', '홍길동_1주차_수정.pdf', 90), row('c', '홍길동_1주차_초안.pdf', 200)]);
    expect(plan.get('b')).toMatchObject({ include: true, primary: true, groupSize: 3 });
    expect(plan.get('a')).toMatchObject({ include: false, primary: false });
    expect(plan.get('c')).toMatchObject({ include: false });
  });
  it('버전 표시가 없으면 수정 시각이 늦은 것, 그것도 같으면 형식(pdf > 이미지)', () => {
    expect(planRows([row('old', 'a.pdf', 100), row('new', 'b.pdf', 200)]).get('new')!.include).toBe(true);
    const same = planRows([row('img', '홍길동.jpg', 100), row('pdf', '홍길동.pdf', 100)]);
    expect(same.get('pdf')!.include).toBe(true);
    expect(same.get('img')!.include).toBe(false);
  });
  it('같은 학생의 다른 과제 파일은 각각 채점한다', () => {
    const plan = planRows([row('a', '1주차.pdf', 1), row('b', '2주차.pdf', 1, { assignmentId: 'w2' })]);
    expect(plan.get('a')!.include).toBe(true);
    expect(plan.get('b')!.include).toBe(true);
  });
  it('다른 학생은 서로 영향이 없다', () => {
    const plan = planRows([row('a', 'a.pdf', 1), row('b', 'b.pdf', 1, { studentId: '20250002', studentName: '이영희' })]);
    expect([plan.get('a')!.include, plan.get('b')!.include]).toEqual([true, true]);
  });
  it('교수자가 직접 정한 값이 자동 규칙보다 우선한다 (둘 다 채점, 또는 최신도 제외)', () => {
    const plan = planRows([row('a', '홍길동_수정.pdf', 100), row('b', '홍길동.pdf', 90, { forceInclude: true })]);
    expect([plan.get('a')!.include, plan.get('b')!.include]).toEqual([true, true]);
    expect(planRows([row('a', 'a.pdf', 1, { forceInclude: false })]).get('a')!.include).toBe(false);
  });
  it('학번·이름이 없거나 과제가 정해지지 않은 줄은 채점 대상이 아니다 (직접 채우면 포함)', () => {
    const plan = planRows([row('x', 'x.pdf', 1, { studentId: '' }), row('y', 'y.pdf', 1, { assignmentId: '' }), row('z', 'z.pdf', 1, { studentName: ' ' })]);
    expect(plan.get('x')).toMatchObject({ valid: false, include: false });
    expect(plan.get('y')).toMatchObject({ valid: true, assigned: false, include: false });
    expect(plan.get('z')!.include).toBe(false);
    // 강제로 포함해도 필수 정보가 없으면 채점하지 않는다
    expect(planRows([row('x', 'x.pdf', 1, { studentId: '', forceInclude: true })]).get('x')!.include).toBe(false);
  });
});
