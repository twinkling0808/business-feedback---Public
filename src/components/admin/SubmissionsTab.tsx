import { Fragment, useEffect, useMemo, useState } from 'react';
import { Download, Loader2, RefreshCw, Search } from 'lucide-react';
import type { Assignment, SubmissionTable } from '../../types';
import { errorMessage } from '../../lib/api';
import { downloadCsv } from '../../lib/csv';
import { Notice, btnGhost, inputBase, inputCls } from '../ui';
import type { AdminCall } from './AdminView';

const LONG_COLS = ['종합 피드백', '항목별 피드백', '개선 요청', '요청 원문'];
/** 표에서는 숨기고 행을 펼쳤을 때만 보여 주는 보조 정보 (표가 옆으로 길어지지 않게) */
const MINOR_COLS = ['모델', '루브릭 버전'];

export default function SubmissionsTab({ call, assignments }: { call: AdminCall; assignments: Assignment[] }) {
  const [assignmentId, setAssignmentId] = useState(assignments[0]?.id ?? '');
  const [sheetName, setSheetName] = useState('');
  const [table, setTable] = useState<SubmissionTable | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [latestOnly, setLatestOnly] = useState(true);
  const [openRow, setOpenRow] = useState<number | null>(null);

  const load = async (id = assignmentId, sheet = sheetName) => {
    if (!id) return;
    setLoading(true);
    setError('');
    try {
      setTable(await call<SubmissionTable>({ action: 'adminSubmissions', assignmentId: id, sheetName: sheet }));
    } catch (e) {
      setError(errorMessage(e));
      setTable(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setSheetName('');
    setOpenRow(null);
    if (assignmentId) load(assignmentId, '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assignmentId]);

  const view = useMemo(() => {
    if (!table) return { shortIdx: [] as number[], tableIdx: [] as number[], longIdx: [] as number[], minorIdx: [] as number[], rows: [] as string[][] };
    const longIdx = table.headers.map((h, i) => (LONG_COLS.includes(h) ? i : -1)).filter((i) => i >= 0);
    const minorIdx = table.headers.map((h, i) => (MINOR_COLS.includes(h) ? i : -1)).filter((i) => i >= 0);
    const shortIdx = table.headers.map((_, i) => i).filter((i) => !longIdx.includes(i)); // 점수 CSV에 들어가는 열
    const tableIdx = shortIdx.filter((i) => !minorIdx.includes(i)); // 표에 보이는 열
    let rows = table.rows.filter((r) => r[1]);
    if (latestOnly) {
      const latest = new Map<string, string[]>();
      rows.forEach((r) => latest.set(r[1], r)); // 시트는 시간순이므로 마지막 행이 최신
      rows = [...latest.values()];
    }
    const q = search.trim().toLowerCase();
    if (q) rows = rows.filter((r) => `${r[1]} ${r[2]}`.toLowerCase().includes(q));
    return { shortIdx, tableIdx, longIdx, minorIdx, rows };
  }, [table, latestOnly, search]);

  const exportCsv = (full: boolean) => {
    if (!table) return;
    const idx = full ? table.headers.map((_, i) => i) : view.shortIdx;
    downloadCsv(
      `${table.sheetName}_${new Date().toISOString().slice(0, 10)}.csv`,
      idx.map((i) => table.headers[i]),
      view.rows.map((r) => idx.map((i) => r[i] ?? '')),
    );
  };

  if (assignments.length === 0) {
    return <Notice tone="info">아직 등록된 과제가 없습니다. 먼저 [과제·루브릭] 탭에서 과제를 만들어주세요.</Notice>;
  }

  const sheets = table?.sheets ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className="block">
          <span className="block text-xs font-bold text-gray-500 mb-1">과제</span>
          <select className={inputCls} value={assignmentId} onChange={(e) => setAssignmentId(e.target.value)}>
            {assignments.map((a) => <option key={a.id} value={a.id}>{a.name}{a.active ? '' : ' (비활성)'}</option>)}
          </select>
        </label>
        {sheets.length > 1 && (
          <label className="block">
            <span className="block text-xs font-bold text-gray-500 mb-1">루브릭 버전(시트 탭)</span>
            <select
              className={inputCls}
              value={table?.sheetName ?? ''}
              onChange={(e) => { setSheetName(e.target.value); load(assignmentId, e.target.value); }}
            >
              {sheets.map((s) => <option key={s.name} value={s.name}>{s.name} (v{s.version})</option>)}
            </select>
          </label>
        )}
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <input className={`${inputBase} pl-9 w-56`} placeholder="학번 또는 이름 검색" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <label className="flex items-center gap-2 text-sm text-gray-600 pb-2.5">
          <input type="checkbox" checked={latestOnly} onChange={(e) => setLatestOnly(e.target.checked)} /> 학생별 최신 기록만
        </label>
        <div className="flex gap-2 ml-auto">
          <button onClick={() => load()} disabled={loading} className={btnGhost}>
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /> 새로고침
          </button>
          <button onClick={() => exportCsv(false)} disabled={!table || view.rows.length === 0} className={btnGhost}><Download className="w-4 h-4" /> 점수 CSV</button>
          <button onClick={() => exportCsv(true)} disabled={!table || view.rows.length === 0} className={btnGhost}><Download className="w-4 h-4" /> 전체 CSV</button>
        </div>
      </div>

      {error && <Notice tone="error">{error}</Notice>}
      {loading && !table && <div className="flex justify-center py-16 text-gray-400"><Loader2 className="w-8 h-8 animate-spin" /></div>}

      {table && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
          <p className="px-4 py-2 text-xs text-gray-400 border-b border-gray-50">
            시트 탭 "{table.sheetName}" · {view.rows.length}명{latestOnly ? ' (학생별 최신)' : ` (피드백 ${table.rows.length}건)`}
          </p>
          <table className="w-full text-sm text-left border-collapse">
            <thead className="bg-gray-50">
              <tr>
                {view.tableIdx.map((i) => {
                  const h = table.headers[i];
                  // 평가항목 이름이 길면 폭 7~10rem 안에서 최대 두 줄로 보여 주고(넘치면 …), 전체 이름은 마우스를 올리면 나옵니다.
                  // 짧은 제목(학번·총점 등)은 한 줄로 둡니다.
                  const long = h.length > 8;
                  return (
                    <th
                      key={i}
                      className={`px-3 py-2.5 font-semibold text-gray-600 border-b align-bottom leading-snug ${long ? 'min-w-[7rem] max-w-[10rem] break-keep' : 'whitespace-nowrap'}`}
                    >
                      {long ? <span className="line-clamp-2" title={h}>{h}</span> : h}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {view.rows.map((r, n) => (
                <Fragment key={`${r[0]}-${r[1]}-${n}`}>
                  <tr className="hover:bg-gray-50 border-b border-gray-50 cursor-pointer" onClick={() => setOpenRow(openRow === n ? null : n)}>
                    {view.tableIdx.map((i) => <td key={i} className="px-3 py-2.5 whitespace-nowrap text-gray-700">{r[i]}</td>)}
                  </tr>
                  {openRow === n && (
                    <tr className="bg-blue-50/30">
                      <td colSpan={view.tableIdx.length} className="px-4 py-4">
                        {view.minorIdx.length > 0 && (
                          <p className="text-xs text-slate-500 mb-3">
                            {view.minorIdx.map((i) => `${table.headers[i]}: ${r[i] || '-'}`).join('  ·  ')}
                          </p>
                        )}
                        <div className="grid md:grid-cols-2 gap-4">
                          {view.longIdx.map((i) => (
                            <div key={i}>
                              <p className="text-xs font-bold text-gray-500 mb-1">{table.headers[i]}</p>
                              <p className="text-[13px] text-gray-700 whitespace-pre-wrap leading-relaxed max-h-64 overflow-y-auto">{r[i] || '-'}</p>
                            </div>
                          ))}
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
          {view.rows.length === 0 && !loading && <p className="text-center text-gray-400 py-12">피드백 기록이 없습니다.</p>}
        </div>
      )}
    </div>
  );
}
