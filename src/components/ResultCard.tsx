import { useState } from 'react';
import { Copy, Download } from 'lucide-react';
import type { FeedbackResult } from '../types';
import { resultFileName, resultToText } from '../lib/resultText';
import { btnGhostSm, scoreTone } from './ui';

/** 클립보드 복사. 옛 브라우저·앱 안 화면(권한 없음)에서는 숨은 입력칸으로 한 번 더 시도합니다. */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
}

function downloadText(text: string, fileName: string) {
  const url = URL.createObjectURL(new Blob(['\uFEFF' + text], { type: 'text/plain;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** saveable: 학생 화면에서만 켭니다(내용 복사·TXT 저장 버튼). */
export default function ResultCard({ result, attempt, maxAttempts, saveable }: { result: FeedbackResult; attempt?: number; maxAttempts?: number; saveable?: boolean }) {
  const [msg, setMsg] = useState('');
  const copy = async () => {
    setMsg((await copyText(resultToText(result, attempt, maxAttempts))) ? '복사했습니다. 메모장·메일·카카오톡에 붙여넣으세요.' : '복사하지 못했습니다. [TXT 저장]을 이용하거나 화면의 글을 직접 선택해 복사하세요.');
  };
  const save = () => {
    try {
      downloadText(resultToText(result, attempt, maxAttempts), resultFileName(result, attempt));
      setMsg('TXT 파일로 저장했습니다. (스마트폰에서는 다운로드 폴더나 공유 메뉴를 확인하세요)');
    } catch {
      setMsg('저장하지 못했습니다. [내용 복사]를 이용해 주세요.');
    }
  };
  const ratio = result.maxScore > 0 ? result.totalScore / result.maxScore : 0;
  const tone = scoreTone(ratio);

  return (
    <div className="space-y-4">
      {result.overall && <p className="whitespace-pre-wrap text-sm leading-relaxed">{result.overall}</p>}

      <div className={`overflow-hidden rounded-xl border-2 ${tone.box}`}>
        <div className="px-4 py-2 border-b border-black/5 text-xs font-bold text-gray-600 flex justify-between">
          <span className="min-w-0">📊 {result.assignmentName} — 항목별 점수</span>
          {attempt ? <span className="font-medium text-gray-400 whitespace-nowrap shrink-0 pl-2">{maxAttempts && maxAttempts > 0 ? `피드백 ${attempt}/${maxAttempts}회` : `${attempt}번째 피드백`}</span> : null}
        </div>
        <div className="p-4 space-y-4">
          {result.criteria.map((c) => {
            const r = c.score === null || c.maxScore === 0 ? 0 : c.score / c.maxScore;
            const t = scoreTone(r);
            return (
              <div key={c.id}>
                <div className="flex justify-between items-baseline text-xs font-bold text-gray-700">
                  <span>{c.name}</span>
                  <span className={t.text}>{c.score === null ? '채점 누락' : c.score} / {c.maxScore}점</span>
                </div>
                <div className="mt-1 h-1.5 rounded-full bg-gray-200 overflow-hidden">
                  <div className={`h-full ${t.bar}`} style={{ width: `${Math.round(r * 100)}%` }} />
                </div>
                {c.comment && <p className="mt-1.5 text-[13px] leading-relaxed text-gray-600 whitespace-pre-wrap">{c.comment}</p>}
              </div>
            );
          })}
        </div>
        <div className={`px-4 py-3 border-t border-black/5 flex items-center justify-between font-black ${tone.text}`}>
          <span className="text-xs tracking-wider">총점</span>
          <span className="text-xl">{result.totalScore} / {result.maxScore}점</span>
        </div>
      </div>

      {result.scoreIncomplete && (
        <p className="text-xs text-amber-700">⚠️ 일부 항목의 점수를 받지 못해 총점이 실제보다 낮을 수 있습니다. 다시 요청해 보세요.</p>
      )}

      {result.strengths.length > 0 && (
        <div>
          <p className="text-xs font-bold text-green-700 mb-1">👍 잘한 점</p>
          <ul className="list-disc pl-5 space-y-1 text-[13px] text-gray-700">
            {result.strengths.map((s, i) => <li key={i}>{s}</li>)}
          </ul>
        </div>
      )}

      {result.improvements.length > 0 && (
        <div>
          <p className="text-xs font-bold text-[#1a3a6b] mb-1">✏️ 개선 요청</p>
          <ol className="list-decimal pl-5 space-y-1.5 text-[13px] text-gray-700">
            {result.improvements.map((s, i) => <li key={i} className="whitespace-pre-wrap">{s}</li>)}
          </ol>
        </div>
      )}

      {saveable && (
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={copy} className={btnGhostSm}><Copy className="w-3.5 h-3.5" /> 내용 복사</button>
          <button onClick={save} className={btnGhostSm}><Download className="w-3.5 h-3.5" /> TXT 저장</button>
          {msg && <span role="status" className="text-[11px] text-gray-500">{msg}</span>}
        </div>
      )}

      <p className="text-[11px] leading-snug text-gray-400">
        AI 피드백은 완벽하지 않으며 매번 조금씩 다를 수 있습니다. 최종 평가는 교수자의 기준에 따릅니다.
      </p>
    </div>
  );
}
