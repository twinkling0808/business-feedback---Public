import type { ReactNode } from 'react';

export const NAVY = '#1a3a6b';

/** 너비를 직접 정할 때 쓰는 기본 입력 스타일 (w-full 없음) */
export const inputBase =
  'px-3 py-2.5 rounded-xl border border-gray-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#1a3a6b]/30 focus:border-[#1a3a6b] disabled:bg-gray-50 disabled:text-gray-400';

export const inputCls = `w-full ${inputBase}`;

export const btnPrimary =
  'inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#1a3a6b] text-white text-sm font-bold hover:bg-[#132c54] active:scale-[0.98] transition disabled:bg-gray-200 disabled:text-gray-400 disabled:cursor-not-allowed';

export const btnGhost =
  'inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl border border-gray-200 bg-white text-sm font-medium text-gray-600 hover:bg-gray-50 transition disabled:opacity-50 disabled:cursor-not-allowed';

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="block text-sm font-bold text-gray-700 mb-1.5">{label}</span>
      {children}
      {hint && <span className="block text-xs text-gray-400 mt-1.5 leading-relaxed">{hint}</span>}
    </label>
  );
}

export function Notice({ tone, children }: { tone: 'error' | 'warn' | 'info' | 'ok'; children: ReactNode }) {
  const styles = {
    error: 'bg-red-50 border-red-200 text-red-700',
    warn: 'bg-amber-50 border-amber-200 text-amber-800',
    info: 'bg-blue-50 border-blue-100 text-blue-800',
    ok: 'bg-green-50 border-green-200 text-green-800',
  }[tone];
  return <div className={`rounded-xl border px-4 py-3 text-sm leading-relaxed whitespace-pre-line ${styles}`}>{children}</div>;
}

export function scoreTone(ratio: number) {
  if (ratio >= 0.7) return { text: 'text-green-700', bar: 'bg-green-500', box: 'border-green-100 bg-green-50/40' };
  if (ratio >= 0.5) return { text: 'text-orange-700', bar: 'bg-orange-400', box: 'border-orange-100 bg-orange-50/40' };
  return { text: 'text-red-700', bar: 'bg-red-400', box: 'border-red-100 bg-red-50/40' };
}
