import { Fragment, useCallback, useMemo, useRef, useState } from 'react';
import { useDropzone } from 'react-dropzone';
import { CheckCircle2, ChevronDown, Clock, Download, FileUp, Loader2, MinusCircle, Play, RotateCcw, Square, Trash2, X, XCircle } from 'lucide-react';
import type { Assignment, FeedbackResult } from '../../types';
import { ApiError, errorMessage } from '../../lib/api';
import {
  FATAL_CODES, MAX_BATCH_FILES, assignmentWords, detectAssignment, duplicateIds, parseStudentFromFilename, planRows, runPool,
} from '../../lib/batch';
import { downloadCsv } from '../../lib/csv';
import { BATCH_ACCEPT, prepareFile } from '../../lib/files';
import { totalScore } from '../../lib/rubric';
import { expandZip, isZipFile } from '../../lib/zip';
import { Notice, btnAccent, btnDangerSolid, btnGhost, btnIconDangerSm, btnPrimary, inputBase } from '../ui';
import ResultCard from '../ResultCard';
import type { AdminCall } from './AdminView';

type Status = 'ready' | 'running' | 'done' | 'error';
type AssignSource = 'auto' | 'default' | 'manual' | 'none';

/** 채점할 파일 하나. ZIP 안의 파일은 채점할 때 그 파일만 풀어서 읽습니다. */
interface Source {
  name: string;
  lastModified: number;
  load: () => Promise<File>;
}

interface Row {
  key: string;
  source: Source;
  studentId: string;
  studentName: string;
  assignmentId: string;
  assignSource: AssignSource;
  /** 교수자가 직접 정한 채점 여부 (없으면 자동 규칙) */
  forceInclude?: boolean;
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

export default function BatchTab({ call, assignments }: { call: AdminCall; assignments: Assignment[] }) {
  const [defaultId, setDefaultId] = useState(''); // '' = 파일명으로 자동 인식
  const [rows, setRows] = useState<Row[]>([]);
  const [save, setSave] = useState(true);
  const [running, setRunning] = useState(false);
  const [busyZip, setBusyZip] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'error' | 'warn' | 'ok' | 'info'; text: string } | null>(null);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const stopRef = useRef(false);
  const rowsRef = useRef<Row[]>(rows);
  rowsRef.current = rows;

  const byId = useMemo(() => new Map(assignments.map((a) => [a.id, a])), [assignments]);
  const stopWords = useMemo(() => assignmentWords(assignments), [assignments]);
  const dups = useMemo(() => duplicateIds(rows.map((r) => r.studentId)), [rows]);

  const plan = useMemo(
    () => planRows(rows.map((r) => ({ key: r.key, name: r.source.name, lastModified: r.source.lastModified, studentId: r.studentId, studentName: r.studentName, assignmentId: r.assignmentId, forceInclude: r.forceInclude }))),
    [rows],
  );

  const patch = useCallback((key: string, change: Partial<Row>) => {
    setRows((cur) => cur.map((r) => (r.key === key ? { ...r, ...change } : r)));
  }, []);

  const makeRow = useCallback((key: string, source: Source): Row => {
    const found = detectAssignment(source.name, assignments);
    return {
      key,
      source,
      ...parseStudentFromFilename(source.name, stopWords),
      assignmentId: found ?? defaultId,
      assignSource: found ? 'auto' : defaultId ? 'default' : 'none',
      status: 'ready',
    };
  }, [assignments, stopWords, defaultId]);

  const addFiles = useCallback(async (files: File[]) => {
    const skipped: string[] = [];
    const incoming: Row[] = [];
    const have = new Set(rowsRef.current.map((r) => r.key));
    const push = (key: string, label: string, source: Source) => {
      if (have.has(key)) { skipped.push(`${label} (이미 추가됨)`); return; }
      if (rowsRef.current.length + incoming.length >= MAX_BATCH_FILES) { skipped.push(`${label} (한 번에 ${MAX_BATCH_FILES}개까지)`); return; }
      have.add(key);
      incoming.push(makeRow(key, source));
    };

    let zips = 0;
    for (const file of files) {
      if (isZipFile(file)) {
        zips++;
        setBusyZip(true);
        try {
          const { entries, skipped: s } = await expandZip(file);
          skipped.push(...s);
          for (const e of entries) push(`${file.name}|${e.path}|${e.size}|${e.lastModified}`, e.name, { name: e.name, lastModified: e.lastModified, load: e.load });
        } finally {
          setBusyZip(false);
        }
      } else if (!ALLOWED.test(file.name)) {
        skipped.push(`${file.name} (지원하지 않는 형식)`);
      } else {
        push(`${file.name}|${file.size}|${file.lastModified}`, file.name, { name: file.name, lastModified: file.lastModified, load: async () => file });
      }
    }
    if (incoming.length) setRows((cur) => [...cur, ...incoming]);
    if (skipped.length) setNotice({ tone: 'warn', text: `${skipped.length}개는 추가하지 않았습니다.\n- ${skipped.slice(0, 8).join('\n- ')}${skipped.length > 8 ? '\n- …' : ''}` });
    else if (zips) setNotice({ tone: 'ok', text: `압축파일에서 ${incoming.length}개 파일을 가져왔습니다.` });
    else setNotice(null);
  }, [makeRow]);

  const { getRootProps, getInputProps, isDragActive, open } = useDropzone({
    onDrop: (accepted, rejected) => { void addFiles([...accepted, ...rejected.map((r) => r.file)]); },
    accept: BATCH_ACCEPT,
    multiple: true,
    noClick: true,
    noKeyboard: true,
    useFsAccessApi: false, // 브라우저 기본 파일 선택창을 사용 (더 많은 환경에서 동일하게 동작)
    disabled: running || busyZip,
  });

  const changeDefault = (id: string) => {
    setDefaultId(id);
    // 파일명으로 못 찾아서 기본값을 따르던 줄만 새 기본 과제로 바꿉니다. (자동 인식·직접 선택한 줄은 유지)
    setRows((cur) => cur.map((r) => (r.status === 'ready' && (r.assignSource === 'default' || r.assignSource === 'none') ? { ...r, assignmentId: id, assignSource: id ? 'default' : 'none' } : r)));
  };

  const ready = (r: Row) => plan.get(r.key)!;
  const startable = rows.filter((r) => r.status === 'ready' && ready(r).include);
  const failed = rows.filter((r) => r.status === 'error' && ready(r).valid && ready(r).assigned);
  const doneCount = rows.filter((r) => r.status === 'done').length;
  const errorCount = rows.filter((r) => r.status === 'error').length;
  const runningCount = rows.filter((r) => r.status === 'running').length;
  const excluded = rows.filter((r) => r.status === 'ready' && ready(r).valid && ready(r).assigned && !ready(r).include);
  const needInfo = rows.filter((r) => r.status === 'ready' && (!ready(r).valid || !ready(r).assigned));
  const dupGroups = new Set(rows.filter((r) => ready(r).groupSize > 1).map((r) => `${r.studentId}|${r.assignmentId}`)).size;

  const run = async (targets: Row[]) => {
    if (targets.length === 0 || running) return;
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
          const prepared = await prepareFile(await row.source.load());
          const res = await call<GradeResponse>({
            action: 'adminGrade',
            assignmentId: row.assignmentId,
            studentId: row.studentId.trim(),
            studentName: row.studentName.trim(),
            sourceName: row.source.name,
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
    const done = rows.filter((r) => r.status === 'done' && r.result);
    const used = [...new Set(done.map((r) => r.assignmentId))];
    const single = used.length === 1 ? byId.get(used[0]) : undefined;
    const common = (r: Row) => [r.source.name, r.studentId, r.studentName, byId.get(r.assignmentId)?.name ?? '', r.result!.totalScore, r.result!.maxScore];
    const tail = (r: Row) => [r.result!.overall, r.result!.improvements.join('\n')];
    if (single) {
      // 과제가 하나면 항목별 점수를 열로 펼칩니다.
      downloadCsv(
        `일괄채점_${single.name}_${new Date().toISOString().slice(0, 10)}.csv`,
        ['파일명', '학번', '이름', '과제', '총점', '만점', ...single.criteria.map((c) => `${c.name} (${c.maxScore})`), '종합 피드백', '개선 요청'],
        done.map((r) => [...common(r), ...single.criteria.map((_, i) => r.result!.criteria[i]?.score ?? ''), ...tail(r)]),
      );
    } else {
      // 과제마다 평가 항목이 달라 열을 맞출 수 없으므로 항목별 점수를 한 칸에 적습니다.
      downloadCsv(
        `일괄채점_${new Date().toISOString().slice(0, 10)}.csv`,
        ['파일명', '학번', '이름', '과제', '총점', '만점', '항목별 점수', '종합 피드백', '개선 요청'],
        done.map((r) => [...common(r), r.result!.criteria.map((c) => `${c.name} ${c.score ?? '-'}/${c.maxScore}`).join(' | '), ...tail(r)]),
      );
    }
  };

  const clearAll = () => {
    setRows([]);
    setOpenKey(null);
    setNotice(null);
  };

  if (assignments.length === 0) {
    return <Notice tone="info">아직 등록된 과제가 없습니다. 먼저 [과제·루브릭] 탭에서 과제를 만들어주세요.</Notice>;
  }

  const statusOf = (r: Row) => {
    const p = ready(r);
    if (r.status === 'running') return <span className="inline-flex items-center gap-1 text-blue-700 font-semibold"><Loader2 className="w-4 h-4 animate-spin" /> 채점 중</span>;
    if (r.status === 'done') return <span className="inline-flex items-center gap-1 text-green-700 font-semibold"><CheckCircle2 className="w-4 h-4" /> 완료</span>;
    if (r.status === 'error') return <span className="inline-flex items-center gap-1 text-red-700 font-semibold"><XCircle className="w-4 h-4" /> 실패</span>;
    if (!p.valid) return <span className="inline-flex items-center gap-1 text-amber-700 font-semibold"><Clock className="w-4 h-4" /> 학번·이름 필요</span>;
    if (!p.assigned) return <span className="inline-flex items-center gap-1 text-amber-700 font-semibold"><Clock className="w-4 h-4" /> 과제 선택 필요</span>;
    if (!p.include) return <span className="inline-flex items-center gap-1 text-slate-500"><MinusCircle className="w-4 h-4" /> 제외</span>;
    return <span className="inline-flex items-center gap-1 text-slate-600"><Clock className="w-4 h-4" /> 대기</span>;
  };

  return (
    <div className="space-y-4">
      <div>
        <h2 className="font-bold text-lg text-[#1a3a6b]">일괄 채점</h2>
        <p className="text-xs text-slate-500 mt-0.5">학생 파일(또는 압축파일)을 한꺼번에 올리면 파일마다 과제의 루브릭으로 채점합니다. 학생 피드백 횟수에는 포함되지 않습니다.</p>
      </div>

      <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
        <div className="grid sm:grid-cols-[1fr_auto] gap-4 items-end">
          <label className="block">
            <span className="block text-sm font-bold text-gray-700 mb-1.5">기본 과제</span>
            <select className={`${inputBase} w-full`} value={defaultId} disabled={running} onChange={(e) => changeDefault(e.target.value)}>
              <option value="">파일명으로 자동 인식 (못 찾으면 직접 선택)</option>
              {assignments.map((a) => <option key={a.id} value={a.id}>{a.name}{a.active ? '' : ' (비활성)'} · 만점 {totalScore(a.criteria)}점</option>)}
            </select>
            <span className="block text-xs text-slate-500 mt-1.5">
              파일명에 과제 이름(예: <b>1주차</b>, <b>이메일</b>)이 들어 있으면 그 과제로 자동 지정합니다. 못 찾은 파일만 위에서 고른 기본 과제를 따르고, 줄마다 직접 바꿀 수도 있습니다.
            </span>
          </label>
          <label className="flex items-center gap-2 text-sm text-gray-800 pb-2.5">
            <input type="checkbox" checked={save} disabled={running} onChange={(e) => setSave(e.target.checked)} />
            구글 시트에 기록 저장
          </label>
        </div>
        <p className="text-xs text-slate-500 leading-relaxed">
          {save
            ? '기록은 각 과제의 시트 탭에 저장되며, 회차 칸에 "교수자(파일명)"으로 표시됩니다. 저장 범위(전체/점수만)는 [페르소나·AI 설정]의 설정을 따릅니다.'
            : '시트에는 저장하지 않고 이 화면에서만 결과를 확인합니다. 화면을 닫으면 결과가 사라지니 필요하면 CSV로 내려받으세요.'}
        </p>
      </section>

      <div
        {...getRootProps()}
        className={`rounded-2xl border-2 border-dashed p-8 text-center transition ${isDragActive ? 'border-[#1a3a6b] bg-blue-50' : 'border-slate-400 bg-white'}`}
      >
        <input {...getInputProps()} />
        {busyZip ? <Loader2 className="w-9 h-9 mx-auto text-[#1a3a6b] animate-spin" /> : <FileUp className="w-9 h-9 mx-auto text-[#1a3a6b]" />}
        <p className="mt-2 font-bold text-slate-800">{busyZip ? '압축파일을 푸는 중입니다…' : '여기에 학생 파일 또는 ZIP 압축파일을 끌어다 놓으세요'}</p>
        <p className="text-xs text-slate-500 mt-1">ZIP · PDF · 이미지(PNG·JPG·WEBP) · 텍스트(TXT) / 한 번에 {MAX_BATCH_FILES}개까지</p>
        <button type="button" onClick={open} disabled={running || busyZip} className={`${btnAccent} mt-4`}>파일 선택</button>
        <p className="text-xs text-slate-500 mt-3">
          파일명이 <b>학번_이름_과제.pdf</b> (예: 20241234_홍길동_1주차.pdf) 형태이면 학번·이름·과제를 자동으로 채웁니다. 압축파일은 이 화면 안에서 풀리며 서버로 올라가지 않습니다.
        </p>
      </div>

      {notice && <Notice tone={notice.tone}>{notice.text}</Notice>}

      {rows.length > 0 && (
        <section className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center gap-3">
            <p className="text-sm font-bold text-slate-800">
              파일 {rows.length}개
              <span className="font-medium text-slate-500"> · 완료 {doneCount} · 실패 {errorCount} · 대기 {startable.length}{excluded.length ? ` · 제외 ${excluded.length}` : ''}</span>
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
              <div className="h-full bg-[#1a3a6b] transition-all" style={{ width: `${Math.round(((doneCount + errorCount) / Math.max(1, doneCount + errorCount + runningCount + startable.length)) * 100)}%` }} />
            </div>
          )}

          {needInfo.length > 0 && <div className="px-4 pt-3"><Notice tone="warn">학번·이름이나 과제가 정해지지 않은 {needInfo.length}건은 채점에서 제외됩니다. 표에서 채워주세요.</Notice></div>}
          {dupGroups > 0 && (
            <div className="px-4 pt-3">
              <Notice tone="info">
                같은 학생이 같은 과제에 파일을 여러 개 낸 경우가 {dupGroups}건 있습니다. 수정본·다른 형식으로 보고, <b>가장 최신으로 보이는 하나만</b> 채점하도록 했습니다(파일명의 최종·수정·v2 → 수정 시각 → 형식 순). 줄 앞의 체크를 바꾸면 선택을 바꿀 수 있습니다.
                {'\n'}같은 학생의 <b>다른 과제</b> 파일은 각각 채점됩니다.
              </Notice>
            </div>
          )}
          {dups.size > 0 && dupGroups === 0 && (
            <div className="px-4 pt-3"><Notice tone="info">같은 학번이 여러 번 나오지만 과제가 달라 각각 채점됩니다.</Notice></div>
          )}
          <div className="px-4 pt-3"><p className="text-xs text-slate-500">채점 1건마다 AI 호출 1회가 교수자 API 키의 크레딧에서 사용됩니다. 동시에 {CONCURRENCY}건씩 처리합니다.</p></div>

          <div className="overflow-x-auto p-4">
            <table className="w-full text-sm text-left border-collapse min-w-[980px]">
              <thead>
                <tr className="text-slate-600">
                  <th className="px-2 py-2 border-b font-semibold w-12">채점</th>
                  <th className="px-2 py-2 border-b font-semibold">파일</th>
                  <th className="px-2 py-2 border-b font-semibold w-32">학번</th>
                  <th className="px-2 py-2 border-b font-semibold w-28">이름</th>
                  <th className="px-2 py-2 border-b font-semibold w-52">과제</th>
                  <th className="px-2 py-2 border-b font-semibold w-36">상태</th>
                  <th className="px-2 py-2 border-b font-semibold w-24 text-right">점수</th>
                  <th className="px-2 py-2 border-b w-10" />
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const p = ready(r);
                  const editable = r.status === 'ready' || r.status === 'error';
                  const expanded = openKey === r.key;
                  const dimmed = r.status === 'ready' && p.valid && p.assigned && !p.include;
                  return (
                    <Fragment key={r.key}>
                      <tr className={`border-b border-slate-100 align-top ${dimmed ? 'opacity-60' : ''}`}>
                        <td className="px-2 py-2.5 text-center">
                          <input
                            type="checkbox"
                            aria-label={`${r.source.name} 채점 포함`}
                            checked={r.status === 'done' || r.status === 'running' ? true : p.include}
                            disabled={!editable || !p.valid || !p.assigned}
                            onChange={(e) => patch(r.key, { forceInclude: e.target.checked })}
                          />
                        </td>
                        <td className="px-2 py-2 max-w-[240px]">
                          <span className="block truncate" title={r.source.name}>{r.source.name}</span>
                          {p.groupSize > 1 && <span className="block text-[11px] text-slate-500">같은 학생·과제 파일 {p.groupSize}개 중 {p.primary ? '가장 최신으로 보임' : '다른 파일'}</span>}
                        </td>
                        <td className="px-2 py-2">
                          <input className={`${inputBase} w-full py-1.5`} value={r.studentId} disabled={!editable} inputMode="numeric" aria-label={`${r.source.name} 학번`}
                            onChange={(e) => patch(r.key, { studentId: e.target.value.replace(/[^0-9]/g, '') })} />
                        </td>
                        <td className="px-2 py-2">
                          <input className={`${inputBase} w-full py-1.5`} value={r.studentName} disabled={!editable} maxLength={30} aria-label={`${r.source.name} 이름`}
                            onChange={(e) => patch(r.key, { studentName: e.target.value })} />
                        </td>
                        <td className="px-2 py-2">
                          <select className={`${inputBase} w-full py-1.5`} value={r.assignmentId} disabled={!editable} aria-label={`${r.source.name} 과제`}
                            onChange={(e) => patch(r.key, { assignmentId: e.target.value, assignSource: 'manual' })}>
                            <option value="">과제 선택…</option>
                            {assignments.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                          </select>
                          {r.assignmentId && r.assignSource === 'auto' && <span className="block text-[11px] text-green-700 mt-0.5">파일명으로 인식</span>}
                        </td>
                        <td className="px-2 py-2.5 whitespace-nowrap">{statusOf(r)}</td>
                        <td className="px-2 py-2.5 text-right whitespace-nowrap">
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
                        <tr className="border-b border-slate-100"><td colSpan={8} className="px-2 pb-2 text-xs text-red-700 whitespace-pre-line">{r.error}</td></tr>
                      )}
                      {expanded && r.result && (
                        <tr className="bg-slate-50 border-b border-slate-200">
                          <td colSpan={8} className="px-4 py-4">
                            <p className="text-xs text-slate-500 mb-3">{r.studentId} {r.studentName} · {byId.get(r.assignmentId)?.name} · {r.saved ? '시트에 저장됨' : '시트에 저장하지 않음'}</p>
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
