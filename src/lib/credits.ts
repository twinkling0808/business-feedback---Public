/** 마인드로직 /credits/ 응답을 화면에 보여 주기 좋게 정리합니다. 모르는 형태이면 null (그때는 원문을 그대로 보여 줍니다). */
export interface CreditPart {
  quota: number;
  used: number;
  remaining: number;
}

export interface CreditSummary {
  total: CreditPart;
  /** 구매·조직 지급분 중 0이 아닌 것만 */
  extras: { label: string; part: CreditPart }[];
  /** 월 배정 갱신 시각 (ISO 문자열 그대로) */
  renewalDate: string | null;
}

function toPart(v: unknown): CreditPart | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  if (typeof o.quota !== 'number' || typeof o.used !== 'number' || typeof o.remaining !== 'number') return null;
  return { quota: o.quota, used: o.used, remaining: o.remaining };
}

export function parseCredits(raw: unknown): CreditSummary | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const total = toPart(o.total);
  if (!total) return null;
  const extras: CreditSummary['extras'] = [];
  for (const [key, label] of [['purchased', '구매분'], ['org_granted', '조직 지급분']] as const) {
    const part = toPart(o[key]);
    if (part && (part.quota > 0 || part.remaining > 0)) extras.push({ label, part });
  }
  const monthly = o.monthly_allocated as Record<string, unknown> | undefined;
  const renewalDate = monthly && typeof monthly.renewal_date === 'string' ? monthly.renewal_date : null;
  return { total, extras, renewalDate };
}

/** 소수 둘째 자리까지, 천 단위 쉼표 (13801.24 → "13,801.24", 14000 → "14,000") */
export function formatCredit(n: number): string {
  return n.toLocaleString('ko-KR', { maximumFractionDigits: 2 });
}

/** "2027-01-01T00:00:00+09:00" → "2027-01-01" (시각 표기 없이 날짜만. 형식이 다르면 원문) */
export function formatRenewal(iso: string): string {
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(iso);
  return m ? m[1] : iso;
}
