import { describe, expect, it } from 'vitest';
import { formatClose, isoToLocalInput, localInputToIso, siteState } from './closing';

describe('사이트 닫기 도우미', () => {
  it('입력칸 값과 ISO 시각을 서로 바꾸고, 빈 값·잘못된 값은 빈 문자열', () => {
    const iso = localInputToIso('2026-12-20T18:00');
    expect(iso).toMatch(/^2026-12-2\dT\d\d:\d\d:00\.000Z$/);
    expect(isoToLocalInput(iso)).toBe('2026-12-20T18:00');
    expect(localInputToIso('')).toBe('');
    expect(localInputToIso('abc')).toBe('');
    expect(isoToLocalInput('')).toBe('');
    expect(formatClose('')).toBe('');
  });
  it('마감 시각을 "n월 d일 hh:mm" 형식으로 보여 준다', () => {
    expect(formatClose(localInputToIso('2026-12-05T09:07'))).toBe('2026년 12월 5일 09:07');
  });
  it('상태: 스위치 > 마감 지남 > 마감 예정 > 열림', () => {
    const now = new Date('2026-12-10T00:00:00Z').getTime();
    expect(siteState({ closed: true, closeAt: '' }, now)).toBe('manual');
    expect(siteState({ closed: true, closeAt: '2999-01-01T00:00:00Z' }, now)).toBe('manual');
    expect(siteState({ closed: false, closeAt: '2026-12-09T00:00:00Z' }, now)).toBe('deadline');
    expect(siteState({ closed: false, closeAt: '2026-12-11T00:00:00Z' }, now)).toBe('scheduled');
    expect(siteState({ closed: false, closeAt: '' }, now)).toBe('open');
  });
});
