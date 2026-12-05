import type { FeedbackResult } from '../types';

/**
 * 학생이 복사·저장해 갈 피드백 텍스트.
 * 학번·이름은 넣지 않고, 학생에게 이미 보이는 내용(점수·코멘트·잘한 점·개선 요청)만 담습니다.
 */
export function resultToText(result: FeedbackResult, attempt?: number, maxAttempts?: number): string {
  const L: string[] = [];
  L.push(`[AI 과제 피드백] ${result.assignmentName}`);
  if (attempt) L.push(maxAttempts && maxAttempts > 0 ? `피드백 ${attempt}/${maxAttempts}회` : `${attempt}번째 피드백`);
  L.push('');
  if (result.overall.trim()) L.push(result.overall.trim(), '');
  L.push(`■ 총점: ${result.totalScore} / ${result.maxScore}점`);
  if (result.scoreIncomplete) L.push('(일부 항목의 점수를 받지 못해 총점이 실제보다 낮을 수 있습니다.)');
  L.push('');
  if (result.criteria.length > 0) {
    L.push('■ 항목별 점수');
    result.criteria.forEach((c) => {
      L.push(`- ${c.name}: ${c.score === null ? '채점 누락' : c.score} / ${c.maxScore}점`);
      if (c.comment.trim()) L.push(`  ${c.comment.trim().replace(/\n/g, '\n  ')}`);
    });
    L.push('');
  }
  if (result.strengths.length > 0) {
    L.push('■ 잘한 점');
    result.strengths.forEach((s) => L.push(`- ${s}`));
    L.push('');
  }
  if (result.improvements.length > 0) {
    L.push('■ 개선 요청');
    result.improvements.forEach((s, i) => L.push(`${i + 1}. ${s.trim().replace(/\n/g, '\n   ')}`));
    L.push('');
  }
  L.push('※ AI가 작성한 참고용 피드백입니다. 완벽하지 않으며 매번 조금씩 다를 수 있고, 최종 평가는 교수자의 기준에 따릅니다.');
  return L.join('\n');
}

/** 저장 파일 이름: 과제명과 회차. 파일 이름에 쓸 수 없는 글자는 뺍니다. */
export function resultFileName(result: FeedbackResult, attempt?: number): string {
  const base = result.assignmentName.replace(/[\\/:*?"<>|\r\n\s]+/g, ' ').trim().slice(0, 40) || '과제';
  return `${base}_AI피드백${attempt ? `_${attempt}회` : ''}.txt`;
}
