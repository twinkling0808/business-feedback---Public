import { describe, expect, it } from 'vitest';
import { resultFileName, resultToText } from './resultText';
import type { FeedbackResult } from '../types';

const result: FeedbackResult = {
  assignmentName: '업무 이메일/작성: 1',
  totalScore: 70,
  maxScore: 100,
  scoreIncomplete: false,
  overall: '전체적으로 좋습니다.',
  strengths: ['구조가 명확합니다.'],
  improvements: ['수신자에 맞는 어조를 점검해 보세요.\n두 번째 줄'],
  criteria: [
    { id: 'c1', name: '구조', score: 20, maxScore: 25, comment: '도입이 좋습니다.' },
    { id: 'c2', name: '어조', score: null, maxScore: 25, comment: '' },
  ],
  feedbackText: '',
};

describe('학생용 피드백 텍스트', () => {
  const t = resultToText(result, 1, 2);
  it('과제명·회차·점수·항목·잘한 점·개선 요청·참고용 안내를 담는다', () => {
    for (const s of ['업무 이메일/작성: 1', '피드백 1/2회', '총점: 70 / 100점', '- 구조: 20 / 25점', '  도입이 좋습니다.', '- 어조: 채점 누락 / 25점', '- 구조가 명확합니다.', '1. 수신자에 맞는', '참고용 피드백']) {
      expect(t).toContain(s);
    }
  });
  it('여러 줄 개선 요청은 들여써서 번호 아래에 붙는다', () => {
    expect(t).toContain('1. 수신자에 맞는 어조를 점검해 보세요.\n   두 번째 줄');
  });
  it('횟수 제한이 없으면 "n번째 피드백"으로 쓴다', () => {
    expect(resultToText(result, 3, 0)).toContain('3번째 피드백');
    expect(resultToText(result)).not.toContain('피드백 undefined');
  });
  it('파일 이름에서 쓸 수 없는 글자를 뺀다', () => {
    expect(resultFileName(result, 2)).toBe('업무 이메일 작성 1_AI피드백_2회.txt');
    expect(resultFileName({ ...result, assignmentName: '///' }, undefined)).toBe('과제_AI피드백.txt');
  });
});
