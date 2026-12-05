import { describe, expect, it } from 'vitest';
import { formatCredit, formatRenewal, parseCredits } from './credits';

const sample = {
  object: 'credit_balance',
  monthly_allocated: { quota: 14000, used: 198.76403200000001, remaining: 13801.24, renewal_date: '2027-01-01T00:00:00+09:00' },
  purchased: { quota: 0, used: 0, remaining: 0 },
  org_granted: { quota: 0, used: 0, remaining: 0 },
  total: { quota: 14000, used: 198.76, remaining: 13801.24 },
};

describe('크레딧 조회 결과 정리', () => {
  it('총량·사용량·남은 양과 갱신일을 읽고, 0인 구매분·조직 지급분은 뺀다', () => {
    expect(parseCredits(sample)).toEqual({
      total: { quota: 14000, used: 198.76, remaining: 13801.24 },
      extras: [],
      renewalDate: '2027-01-01T00:00:00+09:00',
    });
  });

  it('구매분이 있으면 따로 보여 준다', () => {
    const r = parseCredits({ ...sample, purchased: { quota: 500, used: 20, remaining: 480 } });
    expect(r?.extras).toEqual([{ label: '구매분', part: { quota: 500, used: 20, remaining: 480 } }]);
  });

  it('모르는 형태이면 null (원문을 그대로 보여 주기 위해)', () => {
    expect(parseCredits(null)).toBeNull();
    expect(parseCredits({ balance: 1234 })).toBeNull();
    expect(parseCredits({ total: { quota: 1, used: '0', remaining: 1 } })).toBeNull();
  });

  it('숫자와 날짜를 읽기 좋게 바꾼다', () => {
    expect(formatCredit(13801.24)).toBe('13,801.24');
    expect(formatCredit(14000)).toBe('14,000');
    expect(formatCredit(198.76403200000001)).toBe('198.76');
    expect(formatRenewal('2027-01-01T00:00:00+09:00')).toBe('2027-01-01');
    expect(formatRenewal('곧')).toBe('곧');
  });
});
