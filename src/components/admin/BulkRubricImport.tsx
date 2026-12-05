import { useMemo, useRef, useState } from 'react';
import { useDropzone } from 'react-dropzone';
import { CheckCircle2, FileSpreadsheet, FolderUp, Loader2, X, XCircle } from 'lucide-react';
import type { Assignment } from '../../types';
import { ApiError, errorMessage } from '../../lib/api';
import { MAX_BULK_FILES, findDuplicates, parseBulk, type BulkItem } from '../../lib/rubricBulk';
import { downloadTemplate } from '../../lib/rubricExcel';
import { newAssignment, totalScore, validateAssignment } from '../../lib/rubric';
import { Notice, btnGhost, btnGhostSm, btnPrimary, btnAccent } from '../ui';
import type { AdminCall } from './AdminView';

interface Props {
  call: AdminCall;
  existingNames: string[];
  onClose: () => void;
  /** 하나 이상 저장했을 때 최신 과제 목록을 알려 줍니다. */
  onApply: (list: Assignment[], message: string) => void;
}

type Phase = 'pick' | 'reading' | 'preview' | 'saving' | 'done';
interface Result { key: string; name: string; ok: boolean; message: string }

/** 이 오류가 나면 나머지도 모두 실패하므로 멈춥니다. */
const FATAL = new Set(['BAD_PASSWORD', 'LOCKED', 'NO_BACKEND', 'NETWORK', 'BAD_RESPONSE']);

export default function BulkRubricImport({ call, existingNames, onClose, onApply }: Props) {
  const [phase, setPhase] = useState<Phase>('pick');
  const [items, setItems] = useState<BulkItem[]>([]);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [overLimit, setOverLimit] = useState(0);
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [publish, setPublish] = useState(false);
  const [progress, setProgress] = useState(0);
  const [results, setResults] = useState<Result[]>([]);
  const [stopped, setStopped] = useState('');
  const [readError, setReadError] = useState('');
  const cancelRef = useRef(false);
  const lastList = useRef<Assignment[] | null>(null);

  /** 파일을 읽은 결과 + 화면에서 한 번 더 확인하는 문제(예: 평가 항목 30개 초과) */
  const rows = useMemo(() => {
    const dup = findDuplicates(items, existingNames);
    return items.map((it) => {
      const extra = it.parsed.errors.length ? [] : validateAssignment({ ...newAssignment(), name: it.parsed.name, criteria: it.parsed.criteria });
      const errors = [...it.parsed.errors, ...extra];
      return { it, errors, dup: dup[it.key] };
    });
  }, [items, existingNames]);

  const onDrop = async (files: File[]) => {
    if (files.length === 0 || phase === 'reading' || phase === 'saving') return;
    setPhase('reading');
    setReadError('');
    try {
      const res = await parseBulk(files);
      setItems(res.items);
      setSkipped(res.skipped);
      setOverLimit(res.overLimit);
      const dup = findDuplicates(res.items, existingNames);
      const init: Record<string, boolean> = {};
      res.items.forEach((it) => {
        const bad = it.parsed.errors.length > 0 || validateAssignment({ ...newAssignment(), name: it.parsed.name, criteria: it.parsed.criteria }).length > 0;
        init[it.key] = !bad && !dup[it.key]; // 오류가 있거나 이름이 겹치는 것은 기본으로 가져오지 않음
      });
      setPicked(init);
      setPhase(res.items.length > 0 ? 'preview' : 'pick');
      if (res.items.length === 0) setReadError('가져올 수 있는 루브릭 엑셀이 없습니다.');
    } catch (e) {
      setReadError(errorMessage(e));
      setPhase('pick');
    }
  };

  const { getRootProps, getInputProps, isDragActive, open } = useDropzone({
    onDrop: (accepted, rejected) => { void onDrop([...accepted, ...rejected.map((r) => r.file)]); },
    multiple: true,
    noClick: true,
    useFsAccessApi: false,
  });

  const chosen = rows.filter((r) => picked[r.it.key] && r.errors.length === 0);

  const save = async () => {
    cancelRef.current = false;
    setPhase('saving');
    setProgress(0);
    setStopped('');
    const out: Result[] = [];
    setResults(out);
    for (const r of chosen) {
      if (cancelRef.current) { setStopped('중지했습니다. 아직 저장하지 않은 과제는 만들어지지 않았습니다.'); break; }
      const p = r.it.parsed;
      try {
        const res = await call<{ assignments: Assignment[] }>({
          action: 'adminSaveAssignment',
          assignment: { ...newAssignment(), name: p.name, description: p.description, specialInstruction: p.specialInstruction, criteria: p.criteria, active: publish },
        });
        lastList.current = res.assignments;
        out.push({ key: r.it.key, name: p.name, ok: true, message: '저장했습니다.' });
      } catch (e) {
        out.push({ key: r.it.key, name: p.name, ok: false, message: errorMessage(e) });
        if (e instanceof ApiError && FATAL.has(e.code)) {
          setStopped(
            e.code === 'NETWORK' || e.code === 'BAD_RESPONSE'
              ? '연결이 끊겨 중단했습니다. 방금 저장하던 과제가 이미 만들어졌을 수 있으니, 관리자 화면을 새로 열어 과제 목록을 확인한 뒤 빠진 것만 다시 가져오세요.'
              : '오류로 중단했습니다.',
          );
          break;
        }
      }
      setResults([...out]);
      setProgress(out.length);
    }
    setResults([...out]);
    setPhase('done');
  };

  const finish = () => {
    const saved = results.filter((r) => r.ok).length;
    if (saved > 0 && lastList.current) {
      onApply(lastList.current, `루브릭 ${saved}개를 과제로 만들었습니다.${publish ? '' : ' 학생에게는 아직 비공개 상태이니, 내용을 확인한 뒤 공개해주세요.'}`);
    }
    onClose();
  };

  const busy = phase === 'reading' || phase === 'saving';

  return (
    <div role="dialog" aria-modal="true" aria-label="루브릭 한꺼번에 가져오기" className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-black/50">
      <div className="bg-white rounded-2xl max-w-3xl w-full max-h-[92vh] flex flex-col shadow-2xl">
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-200 shrink-0">
          <h3 className="text-lg font-bold text-[#1a3a6b]">루브릭 한꺼번에 가져오기</h3>
          <button onClick={phase === 'done' ? finish : onClose} disabled={phase === 'saving'} className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-40" aria-label="닫기">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {(phase === 'pick' || phase === 'reading') && (
            <div className="space-y-3">
              <div
                {...getRootProps()}
                className={`rounded-2xl border-2 border-dashed px-5 py-10 text-center transition ${isDragActive ? 'border-[#1a3a6b] bg-blue-50' : 'border-slate-300 bg-slate-50'}`}
              >
                <input {...getInputProps()} accept=".xlsx,.zip" />
                {phase === 'reading' ? (
                  <p className="flex items-center justify-center gap-2 text-sm text-slate-600"><Loader2 className="w-4 h-4 animate-spin" /> 파일을 읽는 중...</p>
                ) : (
                  <>
                    <FolderUp className="w-10 h-10 mx-auto text-slate-400" />
                    <p className="mt-2 text-sm font-medium text-slate-700">루브릭 엑셀(.xlsx) 여러 개, 또는 그것을 담은 ZIP 을 끌어다 놓으세요.</p>
                    <p className="text-xs text-slate-500 mt-1">한 번에 최대 {MAX_BULK_FILES}개. 엑셀과 ZIP 을 섞어서 올려도 됩니다.</p>
                    <button type="button" onClick={open} className={`${btnAccent} mt-4`}><FileSpreadsheet className="w-4 h-4" /> 파일 선택</button>
                  </>
                )}
              </div>
              <p className="text-xs text-slate-500 leading-relaxed">
                과제마다 [엑셀 양식]을 작성해 두었다면 한 번에 과제 여러 개를 만들 수 있습니다. 양식이 필요하면{' '}
                <button type="button" onClick={() => downloadTemplate()} className="underline text-[#1a3a6b] font-medium">엑셀 양식 내려받기</button>. 엑셀 하나가 과제 하나입니다.
              </p>
              {readError && <Notice tone="error">{readError}</Notice>}
              {skipped.length > 0 && <Notice tone="warn">{`가져오지 않은 파일 ${skipped.length}개\n- ${skipped.slice(0, 8).join('\n- ')}${skipped.length > 8 ? '\n- …' : ''}`}</Notice>}
            </div>
          )}

          {phase === 'preview' && (
            <>
              <p className="text-sm text-slate-700">
                {items.length}개의 루브릭을 읽었습니다. 가져올 과제를 확인하고 [가져오기]를 누르세요. <b>가져오기 전에는 아무것도 저장되지 않습니다.</b>
              </p>
              {overLimit > 0 && <Notice tone="warn">한 번에 {MAX_BULK_FILES}개까지만 가져올 수 있어 나머지 {overLimit}개는 읽지 않았습니다. 이 묶음을 가져온 뒤 다시 올려주세요.</Notice>}
              {skipped.length > 0 && <Notice tone="warn">{`가져오지 않은 파일 ${skipped.length}개\n- ${skipped.slice(0, 6).join('\n- ')}${skipped.length > 6 ? '\n- …' : ''}`}</Notice>}
              <ul className="space-y-2">
                {rows.map(({ it, errors, dup }) => {
                  const bad = errors.length > 0;
                  return (
                    <li key={it.key} className={`rounded-xl border p-3 ${bad ? 'border-red-200 bg-red-50/50' : 'border-slate-200 bg-white'}`}>
                      <label className="flex items-start gap-3">
                        <input
                          type="checkbox"
                          className="mt-1"
                          disabled={bad}
                          checked={!!picked[it.key] && !bad}
                          onChange={(e) => setPicked((cur) => ({ ...cur, [it.key]: e.target.checked }))}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                            <b className="text-sm text-gray-800 break-words">{it.parsed.name || '(이름 없음)'}</b>
                            {!bad && <span className="text-xs text-slate-500 shrink-0">평가 항목 {it.parsed.criteria.length}개 · 만점 {totalScore(it.parsed.criteria)}점</span>}
                          </span>
                          <span className="block text-[11px] text-slate-400 break-all">{it.label}</span>
                          {dup === 'existing' && <span className="block text-xs text-amber-700 mt-1">같은 이름의 과제가 이미 있습니다. 가져오면 같은 이름이 두 개가 되고 시트 탭 이름에 번호가 붙습니다.</span>}
                          {dup === 'batch' && <span className="block text-xs text-amber-700 mt-1">이 묶음의 앞쪽 파일과 과제명이 같습니다.</span>}
                          {errors.length > 0 && <span className="block text-xs text-red-700 mt-1 whitespace-pre-line">{`가져올 수 없음:\n- ${errors.slice(0, 4).join('\n- ')}${errors.length > 4 ? '\n- …' : ''}`}</span>}
                          {it.parsed.warnings.length > 0 && !bad && <span className="block text-xs text-amber-700 mt-1 whitespace-pre-line">{`확인 필요:\n- ${it.parsed.warnings.slice(0, 3).join('\n- ')}`}</span>}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
              <label className="flex items-start gap-2 text-sm text-gray-700 rounded-xl border border-slate-300 p-3">
                <input type="checkbox" className="mt-1" checked={publish} onChange={(e) => setPublish(e.target.checked)} />
                <span>
                  가져오는 즉시 학생에게 공개
                  <span className="block text-xs text-slate-500 mt-0.5">체크하지 않으면 비공개로 만들어지고, 내용을 확인한 뒤 과제 카드의 공개 버튼으로 열 수 있습니다. (권장)</span>
                </span>
              </label>
            </>
          )}

          {(phase === 'saving' || phase === 'done') && (
            <div className="space-y-3">
              {phase === 'saving' ? (
                <p className="flex items-center gap-2 text-sm text-slate-700"><Loader2 className="w-4 h-4 animate-spin" /> 저장하는 중... {progress} / {chosen.length} (과제마다 시트 탭을 만들어 시간이 걸립니다)</p>
              ) : (
                <p className="text-sm font-medium text-slate-800">
                  {results.filter((r) => r.ok).length}개 저장{results.some((r) => !r.ok) ? `, ${results.filter((r) => !r.ok).length}개 실패` : ''}
                </p>
              )}
              {stopped && <Notice tone="warn">{stopped}</Notice>}
              <ul className="space-y-1.5">
                {results.map((r) => (
                  <li key={r.key} className="flex items-start gap-2 text-sm">
                    {r.ok ? <CheckCircle2 className="w-4 h-4 mt-0.5 text-green-600 shrink-0" /> : <XCircle className="w-4 h-4 mt-0.5 text-red-600 shrink-0" />}
                    <span className="min-w-0 break-words"><b>{r.name}</b>{r.ok ? '' : ` — ${r.message}`}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="flex flex-wrap justify-end gap-2 px-5 py-3 border-t border-slate-200 shrink-0">
          {phase === 'preview' && (
            <>
              <button onClick={() => { setItems([]); setSkipped([]); setPhase('pick'); }} className={btnGhost}>다시 고르기</button>
              <button onClick={save} disabled={chosen.length === 0} className={btnPrimary}>{chosen.length}개 가져오기</button>
            </>
          )}
          {phase === 'saving' && <button onClick={() => { cancelRef.current = true; }} className={btnGhostSm}>중지</button>}
          {phase === 'done' && <button onClick={finish} className={btnPrimary}>닫기</button>}
          {phase === 'pick' && <button onClick={onClose} disabled={busy} className={btnGhost}>취소</button>}
        </div>
      </div>
    </div>
  );
}
