import type { Assignment, Criterion, Level } from '../types';

export const DEFAULT_LEVEL_LABELS = ['우수', '양호', '보통', '미흡'];

export function newId(prefix = 'c'): string {
  return `${prefix}${Math.random().toString(36).slice(2, 8)}`;
}

export function emptyLevels(): Level[] {
  return DEFAULT_LEVEL_LABELS.map((label) => ({ label, description: '' }));
}

export function newCriterion(): Criterion {
  return {
    id: newId(),
    name: '',
    maxScore: 10,
    description: '',
    levels: emptyLevels(),
    penalty: '',
    visibleToStudent: false, // 세부 기준은 기본 비공개 (학생에게는 항목 이름·배점만 보임)
  };
}

export function newAssignment(): Assignment {
  return {
    id: '',
    name: '',
    description: '',
    active: true,
    specialInstruction: '',
    studentNotice: '',
    criteria: [newCriterion()],
    rubricVersion: 1,
    sheetName: '',
    sheets: [],
    updatedAt: '',
  };
}

/** 소수점 둘째 자리까지 반올림 (0.1 + 0.2 같은 부동소수점 오차 방지) */
export function roundScore(n: number): number {
  return Math.round(n * 100) / 100;
}

export function totalScore(criteria: Pick<Criterion, 'maxScore'>[]): number {
  return roundScore(criteria.reduce((sum, c) => sum + (Number.isFinite(c.maxScore) ? c.maxScore : 0), 0));
}

/** 저장 전에 화면에서 미리 점검합니다 (서버도 같은 검사를 다시 합니다). */
export function validateAssignment(a: Assignment): string[] {
  const errors: string[] = [];
  if (!a.name.trim()) errors.push('과제 이름을 입력해주세요.');
  if (a.criteria.length === 0) errors.push('평가 항목을 1개 이상 추가해주세요.');
  if (a.criteria.length > 30) errors.push('평가 항목은 최대 30개입니다.');
  a.criteria.forEach((c, i) => {
    const label = c.name.trim() ? `"${c.name.trim()}"` : `${i + 1}번째 항목`;
    if (!c.name.trim()) errors.push(`${label}의 이름을 입력해주세요.`);
    if (!Number.isFinite(c.maxScore) || c.maxScore <= 0 || c.maxScore > 1000) {
      errors.push(`${label}의 배점은 0보다 크고 1000 이하인 숫자여야 합니다. (소수 가능)`);
    }
  });
  return errors;
}
