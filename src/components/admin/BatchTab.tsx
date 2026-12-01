import { Fragment, useCallback, useMemo, useRef, useState } from 'react';
import { useDropzone } from 'react-dropzone';
import { CheckCircle2, ChevronDown, Clock, Download, FileUp, Loader2, Play, RotateCcw, Square, Trash2, X, XCircle } from 'lucide-react';
import type { Assignment, FeedbackResult } from '../../types';
import { ApiError, errorMessage } from '../../lib/api';
import { FATAL_CODES, MAX_BATCH_FILES, duplicateIds, isValidStudent, parseStudentFromFilename, runPool } from '../../lib/batch';
import { downloadCsv } from '../../lib/csv';
import { BATCH_ACCEPT, prepareFile } from '../../lib/files';
import { totalScore } from '../../lib/rubric';
import { Notice, btnAccent, btnDangerSolid, btnGhost, btnIconDangerSm, btnPrimary, inputBase, inputCls } from '../ui';
import ResultCard from '../ResultCard';
import type { AdminCall } from './AdminView';

type Status = 'ready' | 'running' | 'done' | 'error';

interface Row {
  key: string;
  file: File;
  studentId: string;
  studentName: string;
  status: Status;
  error?: string;
  result?: FeedbackResult;
  saved?: boolean;
}

interface GradeResponse {
  saved: boolean;
  result: FeedbackResult;
}

const CONCURRENCY = 3;
const ALLOWED = /\.(pdf|png|jpe?g|webp|txt)$/i;

function StatusBadge({ row, valid }: { row: Row; valid: boolean }) {
  if (row.status === 'running') return <span className="inline-flex items-center gap-1 text-blue-700 font-semibold"><Loader2 className="w-4 h-4 animate-spin" /> 채점 중</span>;
  if (row.status === 'done') return <span className="inline-flex items-center gap-1 text-green-700 font-semibold"><CheckCircle2 className="w-4 h-4" /> 완료</span>;
  if (row.status === 'error') return <span className="inline-flex items-center gap-1 text-red-700 font-semibold"><XCircle className="w-4 h-4" /> 실패</span>;
  if (!valid) return <span className="inline-flex items-center gap-1 text-amber-700 font-semibold"><Clock className="w-4 h-4" /> 학번·이름 입력 필요</span>;
  return <span className="inline-flex items-center gap-1 text-slate-600"><Clock className="w-4 h-4" /> 대기</span>;
}

export default function BatchTab({ call, assignments }: { call: AdminCall; assignments: Assignment[] }) {
  const [assignmentId, setAssignmentId] = useState(assignments[0]?.id ?? '');
  const [rows, setRows] = useState<Row[]>([]);
  const [save, setSave] = useState(true);
  const [running, setRunning] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'error' | 'warn' | 'ok' | 'info'; text: string } | null>(null);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const stopRef = useRef(false);
  const rowsRef = useRef<Row[]>(rows);
  rowsRef.current = rows;

  const assignment = assignments.find((a) => a.id === assignmentId);
  const dups = useMemo(() => duplicateIds(rows.map((r) => r.studentId)), [rows]);
  const locked = running || rows.some((r) => r.status === 'done');

  const patch = useCallback((key: string, change: Partial<Row>) => {
    setRows((cur) => cur.map((r) => (r.key === key ? { ...r, ...change } : r)));
  }, []);

  const addFiles = useCallback((files: File[]) => {
    const skipped: string[] = [];
    const incoming: Row[] = [];
    const have = new Set(rowsRef.current.map((r) => r.key));
    for (const file of files) {
      const key = `${file.name}|${file.size}|${file.lastModified}`;
      if (!ALLOWED.test(file.name)) { skipped.push(`${file.name} (지원하지 않는 형식)`); continue; }
      if (have.has(key)) { skipped.push(`${file.name} (이미 추가됨)`); continue; }
      if (rowsRef.current.length + incoming.length >= MAX_BATCH_FILES) { skipped.push(`${file.name} (한 번에 ${MAX_BATCH_FILES}개까지)`); continue; }
      have.add(key);
      incoming.push({ key, file, status: 'ready', ...parseStudentFromFilename(file.name) });
    }
    if (incoming.length) setRows((cur) => [...cur, ...incoming]);
    setNotice(skipped.length ? { tone: 'warn', text: `${skipped.length}개 파일은 추가하지 않았습니다.\n- ${skipped.slice(0, 8).join('\n- ')}${skipped.length > 8 ? '\n- …' : ''}` } : null);
  }, []);

  const { getRootProps, getInputProps, isDragActive, open } = useDropzone({
    onDrop: (accepted, rejected) => addFiles([...accepted, ...rejected.map((r) => r.file)]),
    accept: BATCH_ACCEPT,
    multiple: true,
    noClick: true,
    noKeyboard: true,
    useFsAccessApi: false, // 브라우저 기본 파일 선택창을 사용 (더 많은 환경에서 동일하게 동작)
    disabled: running,
  });

  const pending = rows.filter((r) => r.status === 'ready');
  const startable = pending.filter((r) => isValidStudent(r.studentId, r.studentName));
  const failed = rows.filter((r) => r.status === 'error' && isValidStudent(r.studentId, r.studentName));
  const doneCount = rows.filter((r) => r.status === 'done').length;
  const errorCount = rows.filter((r) => r.status === 'error').length;

  const run = async (targets: Row[]) => {
    if (!assignment || targets.length === 0 || running) return;
    stopRef.current = false;
    setRunning(true);
    setNotice(null);
    let fatal = '';
    await runPool(
      targets,
      CONCURRENCY,
      async (row) => {
        patch(row.key, { status: 'running', error: undefined });
        try {
          const prepared = await prepareFile(row.file);
          const res = await call<GradeResponse>({
            action: 'adminGrade',
            assignmentId: assignment.id,
            studentId: row.studentId.trim(),
            studentName: row.studentName.trim(),
            text: prepared.text,
            images: prepared.images,
            save,
          });
          patch(row.key, { status: 'done', result: res.result, saved: res.saved });
        } catch (e) {
          patch(row.key, { status: 'error', error: errorMessage(e) });
          if (e instanceof ApiError && FATAL_CODES.has(e.code) && !fatal) {
            fatal = errorMessage(e);
            stopRef.current = true; // 나머지도 모두 실패할 오류라 더 진행하지 않음
          }
        }
      },
      () => stopRef.current,
    );
    setRunning(false);
    if (fatal) setNotice({ tone: 'error', text: `일괄 채점을 멈췄습니다.\n${fatal}` });
    else if (stopRef.current) setNotice({ tone: 'info', text: '일괄 채점을 중지했습니다. 처리하지 않은 파일은 대기 상태로 남아 있습니다.' });
  };

  const exportCsv = () => {
    if (!assignment) return;
    const done = rows.filter((r) => r.status === 'done' && r.result);
    const criteria = assignment.criteria;
    downloadCsv(
      `일괄채점_${assignment.name}_${new Date().toISOString().slice(0, 10)}.csv`,
      ['파일명', '학번', '이름', '총점', '만점', ...criteria.map((c) => `${c.name} (${c.maxScore})`), '종합 피드백', '개선 요청'],
      done.map((r) => [
        r.file.name, r.studentId, r.studentName, r.result!.totalScore, r.result!.maxScore,
        ...criteria.map((_, i) => r.result!.criteria[i]?.score ?? ''),
        r.result!.overall, r.result!.improvements.join('\n'),
      ]),
    );
  };

  const clearAll = () => {
    setRows([]);
    setOpenKey(null);
    setNotice(null);
  };

  if (assignments.length === 0) {
    return <Notice tone="info">아직 등록된 과제가 없습니다. 먼저 [과제·루브릭] 탭에서 과제를 만들어주세요.</Notice>;
  }

  const invalidPending = pending.length - startable.length;

  return (
    <div className="space-y-4">
      <div>
        <h2 className="font-bold text-lg text-[#1a3a6b]">일괄 채점</h2>
        <p className="text-xs text-slate-500 mt-0.5">학생들의 파일을 한꺼번에 올리면 선택한 과제의 루브릭으로 한 건씩 채점합니다. 학생 피드백 횟수에는 포함되지 않습니다.</p>
      </div>

      <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
        <div className="grid sm:grid-cols-[1fr_auto] gap-4 items-end">
          <label className="block">
            <span className="block text-sm font-bold text-gray-700 mb-1.5">채점할 과제</span>
            <select className={inputCls} value={assignmentId} disabled={locked} onChange={(e) => setAssignmentId(e.target.value)}>
              {assignments.map((a) => <option key={a.id} value={a.id}>{a.name}{a.active ? '' : ' (비활성)'} · 만점 {totalScore(a.criteria)}점</option>)}
            </select>
            {locked && <span className="block text-xs text-slate-500 mt-1.5">채점 결과가 있어서 과제를 바꿀 수 없습니다. 다른 과제를 채점하려면 [목록 비우기]를 누르세요.</span>}
          </label>
          <label className="flex items-center gap-2 text-sm text-gray-800 pb-2.5">
            <input type="checkbox" checked={save} disabled={running} onChange={(e) => setSave(e.target.checked)} />
            구글 시트에 기록 저장
          </label>
        </div>
        <p className="text-xs text-slate-500 leading-relaxed">
          {save
            ? '기록은 이 과제의 시트 탭에 저장되며, 회차 칸에 "교수자"로 표시됩니다. 저장 범위(전체/점수만)는 [페르소나·AI 설정]의 설정을 따릅니다.'
            : '시트에는 저장하지 않고 이 화면에서만 결과를 확인합니다. 화면을 닫으면 결과가 사라지니 필요하면 CSV로 내려받으세요.'}
        </p>
      </section>

      <div
        {...getRootProps()}
        className={`rounded-2xl border-2 border-dashed p-8 text-center transition ${isDragActive ? 'border-[#1a3a6b] bg-blue-50' : 'border-slate-400 bg-white'}`}
      >
        <input {...getInputProps()} />
        <FileUp className="w-9 h-9 mx-auto text-[#1a3a6b]" />
        <p className="mt-2 font-bold text-slate-800">여기에 학생 파일을 끌어다 놓으세요</p>
        <p className="text-xs text-slate-500 mt-1">PDF · 이미지(PNG·JPG·WEBP) · 텍스트(TXT) / 한 번에 {MAX_BATCH_FILES}개까지 / 파일 하나가 학생 한 명입니다</p>
        <button type="button" onClick={open} disabled={running} className={`${btnAccent} mt-4`}>파일 선택</button>
        <p className="text-xs text-slate-500 mt-3">파일명이 <b>학번_이름.pdf</b> (예: 20241234_홍길동.pdf) 형태이면 학번과 이름을 자동으로 채웁니다. 아래 표에서 고칠 수 있습니다.</p>
      </div>

      {notice && <Notice tone={notice.tone}>{notice.text}</Notice>}

      {rows.length > 0 && (
        <section className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center gap-3">
            <p className="text-sm font-bold text-slate-800">
              파일 {rows.length}개
              <span className="font-medium text-slate-500"> · 완료 {doneCount} · 실패 {errorCount} · 대기 {pending.length}</span>
            </p>
            <div className="flex flex-wrap gap-2 ml-auto">
              {running ? (
                <button onClick={() => { stopRef.current = true; }} className={btnDangerSolid}><Square className="w-4 h-4" /> 중지</button>
              ) : (
                <button onClick={() => run(startable)} disabled={startable.length === 0} className={btnPrimary}><Play className="w-4 h-4" /> {startable.length}건 채점 시작</button>
              )}
              <button onClick={() => run(failed)} disabled={running || failed.length === 0} className={btnGhost}><RotateCcw className="w-4 h-4" /> 실패 {failed.length}건 다시 채점</button>
              <button onClick={exportCsv} disabled={doneCount === 0} className={btnGhost}><Download className="w-4 h-4" /> 결과 CSV</button>
              <button onClick={clearAll} disabled={running} className={btnGhost}><Trash2 className="w-4 h-4" /> 목록 비우기</button>
            </div>
          </div>

          {(running || doneCount + errorCount > 0) && (
            <div className="h-1.5 bg-slate-200" aria-label="진행률">
              <div className="h-full bg-[#1a3a6b] transition-all" style={{ width: `${Math.round(((doneCount + errorCount) / rows.length) * 100)}%` }} />
            </div>
          )}

          {invalidPending > 0 && <div className="px-4 pt-3"><Notice tone="warn">학번(숫자 3자리 이상)이나 이름이 비어 있는 {invalidPending}건은 채점에서 제외됩니다. 표에서 채워주세요.</Notice></div>}
          {dups.size > 0 && <div className="px-4 pt-3"><Notice tone="info">같은 학번이 여러 번 나옵니다: {[...dups].join(', ')}. 학생이 파일을 여러 개 낸 경우라면 그대로 진행해도 됩니다.</Notice></div>}
          <div className="px-4 pt-3"><p className="text-xs text-slate-500">파일 1개당 AI 호출 1회가 교수자 API 키의 크레딧에서 사용됩니다. 동시에 {CONCURRENCY}건씩 처리합니다.</p></div>

          <div className="overflow-x-auto p-4">
            <table className="w-full text-sm text-left border-collapse min-w-[760px]">
              <thead>
                <tr className="text-slate-600">
                  <th className="px-2 py-2 border-b font-semibold">파일</th>
                  <th className="px-2 py-2 border-b font-semibold w-36">학번</th>
                  <th className="px-2 py-2 border-b font-semibold w-32">이름</th>
                  <th className="px-2 py-2 border-b font-semibold w-40">상태</th>
                  <th className="px-2 py-2 border-b font-semibold w-28 text-right">점수</th>
                  <th className="px-2 py-2 border-b w-10" />
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const valid = isValidStudent(r.studentId, r.studentName);
                  const editable = r.status === 'ready' || r.status === 'error';
                  const expanded = openKey === r.key;
                  return (
                    <Fragment key={r.key}>
                      <tr className="border-b border-slate-100 align-top">
                        <td className="px-2 py-2 max-w-[220px]"><span className="block truncate" title={r.file.name}>{r.file.name}</span></td>
                        <td className="px-2 py-2">
                          <input className={`${inputBase} w-full py-1.5`} value={r.studentId} disabled={!editable} inputMode="numeric" aria-label={`${r.file.name} 학번`}
                            onChange={(e) => patch(r.key, { studentId: e.target.value.replace(/[^0-9]/g, '') })} />
                        </td>
                        <td className="px-2 py-2">
                          <input className={`${inputBase} w-full py-1.5`} value={r.studentName} disabled={!editable} maxLength={30} aria-label={`${r.file.name} 이름`}
                            onChange={(e) => patch(r.key, { studentName: e.target.value })} />
                        </td>
                        <td className="px-2 py-2 whitespace-nowrap"><StatusBadge row={r} valid={valid} /></td>
                        <td className="px-2 py-2 text-right whitespace-nowrap">
                          {r.status === 'done' && r.result ? (
                            <button onClick={() => setOpenKey(expanded ? null : r.key)} className="inline-flex items-center gap-1 font-bold text-[#1a3a6b] hover:underline">
                              {r.result.totalScore} / {r.result.maxScore}
                              <ChevronDown className={`w-4 h-4 transition ${expanded ? 'rotate-180' : ''}`} />
                            </button>
                          ) : '-'}
                        </td>
                        <td className="px-2 py-2 text-right">
                          <button onClick={() => setRows((cur) => cur.filter((x) => x.key !== r.key))} disabled={r.status === 'running'} className={btnIconDangerSm} title="이 파일 빼기"><X className="w-4 h-4" /></button>
                        </td>
                      </tr>
                      {r.status === 'error' && r.error && (
                        <tr className="border-b border-slate-100"><td colSpan={6} className="px-2 pb-2 text-xs text-red-700 whitespace-pre-line">{r.error}</td></tr>
                      )}
                      {expanded && r.result && (
                        <tr className="bg-slate-50 border-b border-slate-200">
                          <td colSpan={6} className="px-4 py-4">
                            <p className="text-xs text-slate-500 mb-3">{r.studentId} {r.studentName} · {r.saved ? '시트에 저장됨' : '시트에 저장하지 않음'}</p>
                            <ResultCard result={r.result} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
