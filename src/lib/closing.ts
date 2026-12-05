import type { Settings } from '../types';

/** <input type="datetime-local"> 값(예: 2026-12-20T18:00, 이 기기의 시간대) ↔ 서버에 저장하는 ISO 8601(UTC) */
export function localInputToIso(local: string): string {
  if (!local) return '';
  const t = new Date(local).getTime();
  return Number.isFinite(t) ? new Date(t).toISOString() : '';
}

export function isoToLocalInput(iso: string): string {
  const t = iso ? new Date(iso).getTime() : NaN;
  if (!Number.isFinite(t)) return '';
  const d = new Date(t);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** 학생·교수자에게 보여 줄 마감 시각 (예: 2026년 12월 20일 18:00) */
export function formatClose(iso: string): string {
  const t = iso ? new Date(iso).getTime() : NaN;
  if (!Number.isFinite(t)) return '';
  const d = new Date(t);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export type SiteState = 'open' | 'scheduled' | 'manual' | 'deadline';

/** 서버와 같은 판단: 스위치가 켜져 있거나 마감 일시가 지나면 닫힘 */
export function siteState(s: Pick<Settings, 'closed' | 'closeAt'>, now = Date.now()): SiteState {
  if (s.closed) return 'manual';
  const t = s.closeAt ? new Date(s.closeAt).getTime() : NaN;
  if (Number.isFinite(t)) return now >= t ? 'deadline' : 'scheduled';
  return 'open';
}
