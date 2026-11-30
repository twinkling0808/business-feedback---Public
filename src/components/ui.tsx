import type { ReactNode } from 'react';

export const NAVY = '#1a3a6b';

/*
 * 색상 규칙
 * - 주 버튼(btnPrimary): 진한 남색 바탕 + 흰 글씨. 화면에서 가장 중요한 동작 하나에만 씁니다.
 * - 보조 버튼(btnGhost): 흰 바탕 + 진한 테두리·글씨. 마우스를 올리면 남색으로 바뀝니다.
 * - 강조 보조(btnAccent): 연한 파랑 바탕 + 남색 테두리. 항목 추가·파일 첨부처럼 "더하는" 동작.
 * - 위험(btnDanger): 빨간 테두리. 삭제 같은 되돌리기 어려운 동작.
 * - 아이콘 버튼(btnIcon): 테두리가 있는 작은 정사각 버튼. 맨 아이콘만 두지 않습니다.
 */

/** 너비를 직접 정할 때 쓰는 기본 입력 스타일 (w-full 없음) */
export const inputBase =
  'px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#1a3a6b]/40 focus:border-[#1a3a6b] disabled:bg-slate-50 disabled:text-slate-400';

export const inputCls = `w-full ${inputBase}`;

const btnBase =
  'inline-flex items-center justify-center gap-2 rounded-xl text-sm transition active:scale-[0.98] disabled:cursor-not-allowed';

export const btnPrimary =
  `${btnBase} px-4 py-2.5 bg-[#1a3a6b] text-white font-bold shadow-sm hover:bg-[#12294f] disabled:bg-slate-200 disabled:text-slate-500 disabled:shadow-none`;

export const btnGhost =
  `${btnBase} px-3 py-2 border border-slate-400 bg-white text-slate-800 font-semibold shadow-sm hover:bg-blue-50 hover:border-[#1a3a6b] hover:text-[#1a3a6b] disabled:opacity-50`;

export const btnAccent =
  `${btnBase} px-3 py-2 border border-[#1a3a6b] bg-blue-50 text-[#1a3a6b] font-bold hover:bg-blue-100 disabled:opacity-50`;

export const btnDangerSolid =
  `${btnBase} px-4 py-2.5 bg-red-700 text-white font-bold shadow-sm hover:bg-red-800 disabled:bg-slate-200 disabled:text-slate-500 disabled:shadow-none`;

export const btnDanger =
  `${btnBase} px-3 py-2 border border-red-400 bg-white text-red-700 font-semibold hover:bg-red-50 disabled:opacity-50`;

const btnSmBase =
  'inline-flex items-center gap-1 rounded-lg text-xs transition active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed';

export const btnAccentSm = `${btnSmBase} px-2.5 py-1.5 border border-[#1a3a6b] bg-blue-50 text-[#1a3a6b] font-bold hover:bg-blue-100`;

export const btnGhostSm = `${btnSmBase} px-2.5 py-1.5 border border-slate-400 bg-white text-slate-700 font-semibold hover:bg-blue-50 hover:border-[#1a3a6b]`;

const btnIconBase =
  'inline-flex items-center justify-center rounded-lg border bg-white shadow-sm transition active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed';

export const btnIcon = `${btnIconBase} p-2 border-slate-300 text-slate-700 hover:bg-blue-50 hover:border-[#1a3a6b] hover:text-[#1a3a6b]`;

export const btnIconSm = `${btnIconBase} p-1.5 border-slate-300 text-slate-700 hover:bg-blue-50 hover:border-[#1a3a6b] hover:text-[#1a3a6b]`;

export const btnIconDanger = `${btnIconBase} p-2 border-slate-300 text-slate-600 hover:bg-red-50 hover:border-red-400 hover:text-red-700`;

export const btnIconDangerSm = `${btnIconBase} p-1.5 border-slate-300 text-slate-600 hover:bg-red-50 hover:border-red-400 hover:text-red-700`;

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="block text-sm font-bold text-gray-700 mb-1.5">{label}</span>
      {children}
      {hint && <span className="block text-xs text-slate-500 mt-1.5 leading-relaxed">{hint}</span>}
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
