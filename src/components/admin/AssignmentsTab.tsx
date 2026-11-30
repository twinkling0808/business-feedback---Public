import { useState } from 'react';
import { Archive, CheckCircle, Edit2, Loader2, Plus } from 'lucide-react';
import type { Assignment } from '../../types';
import { errorMessage } from '../../lib/api';
import { newAssignment, totalScore } from '../../lib/rubric';
import { Notice, btnPrimary } from '../ui';
import type { AdminCall } from './AdminView';
import AssignmentEditor from './AssignmentEditor';

interface Props {
  call: AdminCall;
  assignments: Assignment[];
  onChange: (a: Assignment[]) => void;
}

export default function AssignmentsTab({ call, assignments, onChange }: Props) {
  const [editing, setEditing] = useState<Assignment | null>(null);
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');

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
      <div className="flex items-center justify-between">
        <div>
          <h2 className="font-bold text-lg text-[#1a3a6b]">과제와 루브릭</h2>
          <p className="text-xs text-gray-400 mt-0.5">과제를 만들면 구글 시트에 그 과제 전용 탭이 자동으로 생깁니다. 비활성 과제는 학생 화면에서 숨겨집니다.</p>
        </div>
        <button onClick={() => setEditing(newAssignment())} className={btnPrimary}><Plus className="w-4 h-4" /> 새 과제</button>
      </div>

      {error && <Notice tone="error">{error}</Notice>}

      {assignments.length === 0 ? (
        <div className="bg-white rounded-2xl border border-dashed border-gray-300 py-16 px-6 text-center text-gray-400">
          <p className="font-medium text-gray-500">등록된 과제가 없습니다.</p>
          <p className="text-sm mt-1">[새 과제]를 눌러 직접 입력하거나, 루브릭 엑셀 양식을 내려받아 작성한 뒤 가져오세요.</p>
        </div>
      ) : (
        <div className="grid md:grid-cols-2 gap-4">
          {assignments.map((a) => (
            <div key={a.id} className={`bg-white p-5 rounded-2xl border shadow-sm ${a.active ? 'border-gray-100' : 'border-dashed border-gray-300 opacity-70'}`}>
              <div className="flex items-start justify-between gap-2 mb-3">
                <div className="flex items-center gap-2 min-w-0">
                  <span className={`w-2 h-2 rounded-full shrink-0 ${a.active ? 'bg-green-500' : 'bg-gray-400'}`} />
                  <h3 className="font-bold text-lg truncate">{a.name}</h3>
                </div>
                <div className="flex shrink-0">
                  <button onClick={() => setEditing(a)} className="p-2 rounded-lg text-gray-400 hover:text-blue-600 hover:bg-gray-100" title="편집"><Edit2 className="w-4 h-4" /></button>
                  <button onClick={() => toggle(a)} disabled={busyId === a.id} className="p-2 rounded-lg text-gray-400 hover:text-orange-600 hover:bg-gray-100" title={a.active ? '비활성화' : '활성화'}>
                    {busyId === a.id ? <Loader2 className="w-4 h-4 animate-spin" /> : a.active ? <Archive className="w-4 h-4" /> : <CheckCircle className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              <ul className="space-y-1 mb-3">
                {a.criteria.map((c) => (
                  <li key={c.id} className="flex justify-between text-xs text-gray-500"><span>{c.name}</span><span className="font-medium text-gray-700">{c.maxScore}점</span></li>
                ))}
              </ul>
              <div className="flex justify-between text-xs border-t border-gray-50 pt-2 text-gray-400">
                <span>시트 탭: {a.sheetName || '-'}{a.rubricVersion > 1 ? ` (루브릭 v${a.rubricVersion})` : ''}</span>
                <span className="font-bold text-[#1a3a6b]">만점 {totalScore(a.criteria)}점</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
