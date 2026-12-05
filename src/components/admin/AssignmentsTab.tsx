import { useState } from 'react';
import { Archive, CheckCircle, ChevronDown, ChevronUp, ChevronsDown, ChevronsUp, Edit2, FolderUp, Loader2, Plus, Trash2 } from 'lucide-react';
import type { Assignment } from '../../types';
import { errorMessage } from '../../lib/api';
import { newAssignment, totalScore } from '../../lib/rubric';
import { Notice, btnDangerSolid, btnGhost, btnIcon, btnIconDanger, btnIconSm, btnPrimary } from '../ui';
import type { AdminCall } from './AdminView';
import AssignmentEditor from './AssignmentEditor';
import BulkRubricImport from './BulkRubricImport';

interface Props {
  call: AdminCall;
  assignments: Assignment[];
  onChange: (a: Assignment[]) => void;
}

/** 과제 삭제 확인 창. 피드백 기록(시트 탭)을 함께 지울지 직접 고르게 합니다. */
function DeleteDialog({ a, busy, error, onCancel, onConfirm }: {
  a: Assignment;
  busy: boolean;
  error: string;
  onCancel: () => void;
  onConfirm: (withSheets: boolean) => void;
}) {
  const records = a.recordCount ?? 0;
  // 기록이 있으면 실수로 지우지 않도록 기본은 "탭은 남기기"
  const [withSheets, setWithSheets] = useState(records === 0);
  const tabs = a.sheets.map((s) => s.name);
  return (
    <div role="dialog" aria-modal="true" aria-label="과제 삭제" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
      <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
        <h3 className="text-lg font-bold text-red-700">과제 삭제</h3>
        <p className="text-sm text-gray-700 leading-relaxed">
          <b>"{a.name}"</b> 과제를 삭제합니다. 학생 화면에서 사라지고 평가 항목(루브릭)이 지워집니다. 이 작업은 되돌릴 수 없습니다.
        </p>
        <label className="flex gap-2 text-sm text-gray-800 items-start rounded-xl border border-slate-300 p-3">
          <input type="checkbox" className="mt-1" checked={withSheets} onChange={(e) => setWithSheets(e.target.checked)} />
          <span>
            <b>시트의 기록 탭도 함께 삭제</b>
            <span className="block text-xs text-slate-500 mt-0.5">
              탭 {tabs.length}개 ({tabs.join(', ') || '없음'}) · 피드백 기록 {records}건
            </span>
          </span>
        </label>
        {withSheets && records > 0 && <Notice tone="error">피드백 기록 {records}건이 시트에서 영구히 삭제됩니다. 필요하면 먼저 CSV로 내려받아 두세요.</Notice>}
        {!withSheets && <p className="text-xs text-slate-500">기록 탭은 시트에 그대로 남습니다. 나중에 같은 이름으로 과제를 만들면 새 탭에는 번호가 붙습니다.</p>}
        {error && <Notice tone="error">{error}</Notice>}
        <div className="flex justify-end gap-2 pt-1">
          <button onClick={onCancel} disabled={busy} className={btnGhost}>취소</button>
          <button onClick={() => onConfirm(withSheets)} disabled={busy} className={btnDangerSolid}>
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />} 삭제
          </button>
        </div>
      </div>
    </div>
  );
}

export default function AssignmentsTab({ call, assignments, onChange }: Props) {
  const [editing, setEditing] = useState<Assignment | null>(null);
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');
  const [deleting, setDeleting] = useState<Assignment | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [done, setDone] = useState('');
  const [bulkOpen, setBulkOpen] = useState(false);
  const [moving, setMoving] = useState(false);

  const remove = async (withSheets: boolean) => {
    if (!deleting) return;
    setDeleteBusy(true);
    setDeleteError('');
    try {
      const res = await call<{ assignments: Assignment[]; removedTabs: string[] }>({
        action: 'adminDeleteAssignment',
        assignmentId: deleting.id,
        deleteSheets: withSheets,
      });
      onChange(res.assignments);
      setDone(`"${deleting.name}" 과제를 삭제했습니다.${res.removedTabs.length ? ` 함께 삭제한 시트 탭: ${res.removedTabs.join(', ')}` : ' 시트의 기록 탭은 남겨 두었습니다.'}`);
      setDeleting(null);
    } catch (e) {
      setDeleteError(errorMessage(e));
    } finally {
      setDeleteBusy(false);
    }
  };

  /** 순서 바꾸기: 시트의 행 순서가 바뀌고, 학생 화면에도 같은 순서로 나옵니다. (연달아 눌러 두 번 움직이지 않게 요청 중에는 막음) */
  const move = async (a: Assignment, direction: 'up' | 'down' | 'top' | 'bottom') => {
    if (moving) return;
    setMoving(true);
    setError('');
    setDone('');
    try {
      const res = await call<{ assignments: Assignment[] }>({ action: 'adminMoveAssignment', assignmentId: a.id, direction });
      onChange(res.assignments);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setMoving(false);
    }
  };

  const toggle = async (a: Assignment) => {
    setBusyId(a.id);
    setError('');
    try {
      const res = await call<{ assignments: Assignment[] }>({ action: 'adminSaveAssignment', assignment: { ...a, active: !a.active } });
      onChange(res.assignments);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusyId('');
    }
  };

  if (editing) {
    return (
      <AssignmentEditor
        call={call}
        initial={editing}
        onCancel={() => setEditing(null)}
        onSaved={(list) => { onChange(list); setEditing(null); }}
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-bold text-lg text-[#1a3a6b]">과제와 루브릭</h2>
          <p className="text-xs text-gray-400 mt-0.5">과제를 만들면 구글 시트에 그 과제 전용 탭이 자동으로 생깁니다. 비활성 과제는 학생 화면에서 숨겨집니다.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => { setDone(''); setBulkOpen(true); }} className={btnGhost}><FolderUp className="w-4 h-4" /> 엑셀·ZIP 한꺼번에 가져오기</button>
          <button onClick={() => setEditing(newAssignment())} className={btnPrimary}><Plus className="w-4 h-4" /> 새 과제</button>
        </div>
      </div>

      {error && <Notice tone="error">{error}</Notice>}
      {done && <Notice tone="ok">{done}</Notice>}

      {assignments.length === 0 ? (
        <div className="bg-white rounded-2xl border border-dashed border-gray-300 py-16 px-6 text-center text-gray-400">
          <p className="font-medium text-gray-500">등록된 과제가 없습니다.</p>
          <p className="text-sm mt-1">[새 과제]를 눌러 직접 입력하거나, 루브릭 엑셀 양식을 내려받아 작성한 뒤 가져오세요. 엑셀이 여러 개면 [엑셀·ZIP 한꺼번에 가져오기]로 한 번에 올릴 수 있습니다.</p>
        </div>
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 max-w-3xl">
          {assignments.map((a, idx) => (
            <div key={a.id} className={`bg-white p-5 rounded-2xl border shadow-sm ${a.active ? 'border-slate-200' : 'border-dashed border-gray-300 opacity-70'}`}>
              <div className="flex items-start justify-between gap-2 mb-3">
                <div className="flex items-center gap-2 min-w-0">
                  <span className={`w-2 h-2 rounded-full shrink-0 ${a.active ? 'bg-green-500' : 'bg-gray-400'}`} />
                  <h3 className="font-bold text-lg truncate">{a.name}</h3>
                </div>
                <div className="flex shrink-0 gap-1.5">
                  <button onClick={() => setEditing(a)} className={btnIcon} title="편집"><Edit2 className="w-4 h-4" /></button>
                  <button onClick={() => toggle(a)} disabled={busyId === a.id} className={btnIcon} title={a.active ? '비활성화 (학생 화면에서 숨김)' : '활성화 (학생 화면에 공개)'}>
                    {busyId === a.id ? <Loader2 className="w-4 h-4 animate-spin" /> : a.active ? <Archive className="w-4 h-4" /> : <CheckCircle className="w-4 h-4" />}
                  </button>
                  <button onClick={() => { setDeleteError(''); setDone(''); setDeleting(a); }} className={btnIconDanger} title="과제 삭제"><Trash2 className="w-4 h-4" /></button>
                </div>
              </div>
              <ul className="space-y-1 mb-3">
                {a.criteria.map((c) => (
                  <li key={c.id} className="flex justify-between text-xs text-gray-500"><span>{c.name}</span><span className="font-medium text-gray-700">{c.maxScore}점</span></li>
                ))}
              </ul>
              <div className="flex flex-wrap justify-between gap-x-3 gap-y-1 text-xs border-t border-gray-50 pt-2 text-gray-500">
                <span>시트 탭: {a.sheetName || '-'}{a.rubricVersion > 1 ? ` (루브릭 v${a.rubricVersion})` : ''} · 기록 {a.recordCount ?? 0}건</span>
                <span className="font-bold text-[#1a3a6b]">만점 {totalScore(a.criteria)}점</span>
              </div>
              {assignments.length > 1 && (
                <div className="flex items-center justify-between gap-2 border-t border-gray-50 mt-2 pt-2">
                  <span className="text-xs text-gray-500">학생 화면 순서 <b className="text-gray-700">{idx + 1}</b> / {assignments.length}</span>
                  <div className="flex gap-1.5">
                    <button onClick={() => move(a, 'top')} disabled={moving || idx === 0} className={btnIconSm} title="맨 위로" aria-label={`${a.name} 맨 위로`}><ChevronsUp className="w-4 h-4" /></button>
                    <button onClick={() => move(a, 'up')} disabled={moving || idx === 0} className={btnIconSm} title="한 칸 위로" aria-label={`${a.name} 한 칸 위로`}><ChevronUp className="w-4 h-4" /></button>
                    <button onClick={() => move(a, 'down')} disabled={moving || idx === assignments.length - 1} className={btnIconSm} title="한 칸 아래로" aria-label={`${a.name} 한 칸 아래로`}><ChevronDown className="w-4 h-4" /></button>
                    <button onClick={() => move(a, 'bottom')} disabled={moving || idx === assignments.length - 1} className={btnIconSm} title="맨 아래로" aria-label={`${a.name} 맨 아래로`}><ChevronsDown className="w-4 h-4" /></button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {bulkOpen && (
        <BulkRubricImport
          call={call}
          existingNames={assignments.map((a) => a.name)}
          onClose={() => setBulkOpen(false)}
          onApply={(list, message) => { onChange(list); setDone(message); }}
        />
      )}

      {deleting && (
        <DeleteDialog a={deleting} busy={deleteBusy} error={deleteError} onCancel={() => setDeleting(null)} onConfirm={remove} />
      )}
    </div>
  );
}
