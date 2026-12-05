import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Copy, FileSpreadsheet, Loader2, Plus, Save, Trash2, Upload } from 'lucide-react';
import type { Assignment, Criterion } from '../../types';
import { errorMessage } from '../../lib/api';
import { emptyLevels, newCriterion, newId, roundScore, totalScore, validateAssignment } from '../../lib/rubric';
import { downloadTemplate, parseRubricBuffer } from '../../lib/rubricExcel';
import { Field, Notice, btnAccent, btnAccentSm, btnGhost, btnGhostSm, btnIcon, btnIconDanger, btnPrimary, inputBase, inputCls } from '../ui';
import type { AdminCall } from './AdminView';

interface Props {
  call: AdminCall;
  initial: Assignment;
  onCancel: () => void;
  onSaved: (list: Assignment[]) => void;
}

/** 소수점을 입력할 수 있는 배점 입력칸. 입력 중인 글자("2.")를 그대로 보여 주려고 글자 상태를 따로 둡니다. */
function ScoreInput({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  const parse = (t: string) => (t.trim() === '' ? NaN : roundScore(Number(t.replace(',', '.'))));
  const show = (n: number) => (Number.isFinite(n) ? String(n) : '');
  const [text, setText] = useState(show(value));
  useEffect(() => {
    const parsed = parse(text);
    const same = parsed === value || (Number.isNaN(parsed) && Number.isNaN(value));
    if (!same) setText(show(value)); // 엑셀 가져오기 등 바깥에서 값이 바뀐 경우만 맞춥니다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <input
      className={`${inputBase} w-20 text-right`}
      inputMode="decimal"
      value={text}
      onChange={(e) => {
        const t = e.target.value.replace(/[^0-9.,]/g, '');
        setText(t);
        onChange(parse(t));
      }}
      aria-label="배점"
    />
  );
}

const sig = (cs: Criterion[]) => JSON.stringify(cs.map((c) => [c.id, c.name, c.maxScore]));

export default function AssignmentEditor({ call, initial, onCancel, onSaved }: Props) {
  const isNew = !initial.id;
  const [a, setA] = useState<Assignment>(initial);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [importMsg, setImportMsg] = useState<{ tone: 'error' | 'warn' | 'ok'; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const total = totalScore(a.criteria);
  const structureChanged = !isNew && sig(initial.criteria) !== sig(a.criteria);
  const hasHistory = !isNew && initial.sheets.length > 0;

  const setCriterion = (idx: number, patch: Partial<Criterion>) =>
    setA((cur) => ({ ...cur, criteria: cur.criteria.map((c, i) => (i === idx ? { ...c, ...patch } : c)) }));

  const move = (idx: number, dir: -1 | 1) =>
    setA((cur) => {
      const to = idx + dir;
      if (to < 0 || to >= cur.criteria.length) return cur;
      const next = [...cur.criteria];
      [next[idx], next[to]] = [next[to], next[idx]];
      return { ...cur, criteria: next };
    });

  const importExcel = async (file: File) => {
    setImportMsg(null);
    try {
      const parsed = await parseRubricBuffer(await file.arrayBuffer());
      if (parsed.errors.length) {
        setImportMsg({ tone: 'error', text: `가져오지 못했습니다:\n- ${parsed.errors.join('\n- ')}` });
        return;
      }
      if (a.criteria.some((c) => c.name.trim()) && !window.confirm(`현재 입력된 평가 항목 ${a.criteria.length}개를 엑셀의 ${parsed.criteria.length}개 항목으로 바꿉니다. 계속할까요?`)) return;
      // 이름이 같은 항목은 기존 id를 이어받아, 불필요하게 시트 탭이 새로 갈라지지 않게 합니다.
      const byName = new Map(initial.criteria.map((c) => [c.name, c.id]));
      const used = new Set<string>();
      const criteria = parsed.criteria.map((c) => {
        const keep = byName.get(c.name);
        if (keep && !used.has(keep)) { used.add(keep); return { ...c, id: keep }; }
        return c;
      });
      setA((cur) => ({
        ...cur,
        name: parsed.name || cur.name,
        description: parsed.description || cur.description,
        specialInstruction: parsed.specialInstruction || cur.specialInstruction,
        criteria,
      }));
      setImportMsg({
        tone: parsed.warnings.length ? 'warn' : 'ok',
        text: `평가 항목 ${criteria.length}개를 가져왔습니다. 내용을 확인하고 [저장]을 눌러주세요.${parsed.warnings.length ? `\n- ${parsed.warnings.join('\n- ')}` : ''}`,
      });
    } catch (e) {
      setImportMsg({ tone: 'error', text: errorMessage(e) });
    }
  };

  const save = async () => {
    const problems = validateAssignment(a);
    setErrors(problems);
    if (problems.length) return;
    if (structureChanged && hasHistory && !window.confirm('평가 항목의 이름·배점·개수가 바뀌었습니다. 이미 피드백 기록이 있으면 기록은 그대로 두고 새 시트 탭(v2…)에 이어서 저장합니다. 계속할까요?')) return;
    setSaving(true);
    try {
      const res = await call<{ assignments: Assignment[] }>({ action: 'adminSaveAssignment', assignment: a });
      onSaved(res.assignments);
    } catch (e) {
      setErrors([errorMessage(e)]);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5 pb-24">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-bold text-lg text-[#1a3a6b]">{isNew ? '새 과제 만들기' : '과제 편집'}</h2>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => downloadTemplate()} className={btnGhost}><FileSpreadsheet className="w-4 h-4" /> 엑셀 양식 내려받기</button>
          <button onClick={() => fileRef.current?.click()} className={btnGhost}><Upload className="w-4 h-4" /> 엑셀로 가져오기</button>
          <input
            ref={fileRef}
            type="file"
            accept=".xlsx"
            className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) importExcel(f); e.target.value = ''; }}
          />
        </div>
      </div>

      {importMsg && <Notice tone={importMsg.tone}>{importMsg.text}</Notice>}

      <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
        <Field label="과제 이름 (필수)" hint="구글 시트의 탭 이름으로도 쓰입니다.">
          <input className={inputCls} value={a.name} maxLength={60} onChange={(e) => setA({ ...a, name: e.target.value })} placeholder="예: 1주차 보고서 작성" />
        </Field>
        <Field label="과제 설명 (학생에게 보임)">
          <textarea className={`${inputCls} h-20 resize-none`} value={a.description} onChange={(e) => setA({ ...a, description: e.target.value })} />
        </Field>
        <Field label="학생에게 보여 줄 안내 (선택)" hint="학생이 이 과제를 고르면 입력칸 위에 눈에 띄게 나타납니다. 예: ‘구글폼 화면 캡처와 초청장 PDF를 함께 첨부해서 피드백을 받으세요.’ AI 프롬프트에는 들어가지 않습니다. (500자까지)">
          <textarea className={`${inputCls} h-20 resize-none`} maxLength={500} value={a.studentNotice ?? ''} onChange={(e) => setA({ ...a, studentNotice: e.target.value })} />
        </Field>
        <Field label="이 과제 전용 AI 지시사항" hint="예: 서론·본론·결론 구조를 특히 엄격히 보세요. 공통 지시사항은 [페르소나·AI 설정]에서 입력합니다.">
          <textarea className={`${inputCls} h-20 resize-none`} value={a.specialInstruction} onChange={(e) => setA({ ...a, specialInstruction: e.target.value })} />
        </Field>
        <label className="flex items-center gap-2 text-sm text-gray-700">
          <input type="checkbox" checked={a.active} onChange={(e) => setA({ ...a, active: e.target.checked })} />
          학생에게 공개 (체크 해제하면 학생 화면에서 숨김)
        </label>
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-gray-700">평가 항목 <span className="text-sm font-medium text-gray-400">· {a.criteria.length}개 · 만점 {total}점</span></h3>
          <button onClick={() => setA({ ...a, criteria: [...a.criteria, newCriterion()] })} className={btnAccent}><Plus className="w-4 h-4" /> 항목 추가</button>
        </div>

        {structureChanged && hasHistory && (
          <Notice tone="warn">평가 항목의 이름·배점·개수를 바꾸면, 이미 저장된 피드백 기록은 그대로 두고 새 시트 탭(v{initial.rubricVersion + 1})에 이어서 저장됩니다. 설명·수준별 기준만 고치면 새 탭이 생기지 않습니다.</Notice>
        )}

        {a.criteria.map((c, i) => (
          <div key={c.id} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
            <div className="flex flex-wrap items-start gap-3">
              <span className="w-7 h-7 rounded-full bg-[#1a3a6b] text-white text-xs font-bold flex items-center justify-center mt-1.5">{i + 1}</span>
              <div className="flex-1 min-w-[180px]">
                <input className={inputCls} value={c.name} maxLength={60} placeholder="항목 이름 (예: 논리적 구성)" onChange={(e) => setCriterion(i, { name: e.target.value })} />
              </div>
              <div className="flex items-center gap-1.5">
                <ScoreInput value={c.maxScore} onChange={(n) => setCriterion(i, { maxScore: n })} />
                <span className="text-sm text-gray-500">점</span>
              </div>
              <div className="flex gap-1.5">
                <button onClick={() => move(i, -1)} disabled={i === 0} className={btnIcon} title="위로"><ArrowUp className="w-4 h-4" /></button>
                <button onClick={() => move(i, 1)} disabled={i === a.criteria.length - 1} className={btnIcon} title="아래로"><ArrowDown className="w-4 h-4" /></button>
                <button
                  onClick={() => setA({ ...a, criteria: [...a.criteria.slice(0, i + 1), { ...c, id: newId(), name: `${c.name} (복사)` }, ...a.criteria.slice(i + 1)] })}
                  className={btnIcon} title="복제"
                ><Copy className="w-4 h-4" /></button>
                <button onClick={() => setA({ ...a, criteria: a.criteria.filter((_, k) => k !== i) })} className={btnIconDanger} title="삭제"><Trash2 className="w-4 h-4" /></button>
              </div>
            </div>

            <Field label="평가 관점" hint="이 항목에서 무엇을 보는지 적어 주세요.">
              <textarea className={`${inputCls} h-16 resize-none`} value={c.description} onChange={(e) => setCriterion(i, { description: e.target.value })} />
            </Field>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-sm font-bold text-gray-700">수준별 기준 <span className="font-normal text-gray-400">(구체적일수록 채점이 일관됩니다)</span></span>
                <button
                  onClick={() => setCriterion(i, { levels: [...c.levels, { label: '', description: '' }].slice(0, 6) })}
                  disabled={c.levels.length >= 6}
                  className={btnAccentSm}
                >+ 수준 추가</button>
              </div>
              <div className="space-y-2">
                {c.levels.map((lv, k) => (
                  <div key={k} className="flex gap-2 items-start">
                    <input
                      className={`${inputBase} w-24 shrink-0`}
                      value={lv.label}
                      placeholder="수준"
                      onChange={(e) => setCriterion(i, { levels: c.levels.map((x, n) => (n === k ? { ...x, label: e.target.value } : x)) })}
                    />
                    <textarea
                      className={`${inputCls} h-14 resize-none`}
                      value={lv.description}
                      placeholder="이 수준이 되려면 어떤 모습이어야 하는지"
                      onChange={(e) => setCriterion(i, { levels: c.levels.map((x, n) => (n === k ? { ...x, description: e.target.value } : x)) })}
                    />
                    <button onClick={() => setCriterion(i, { levels: c.levels.filter((_, n) => n !== k) })} className={btnIconDanger} title="수준 삭제"><Trash2 className="w-4 h-4" /></button>
                  </div>
                ))}
                {c.levels.length === 0 && (
                  <button onClick={() => setCriterion(i, { levels: emptyLevels() })} className={btnGhostSm}>수준별 기준 칸 다시 만들기</button>
                )}
              </div>
            </div>

            <Field label="감점·유의사항 (선택)">
              <input className={inputCls} value={c.penalty} onChange={(e) => setCriterion(i, { penalty: e.target.value })} placeholder="예: 출처 표기가 전혀 없으면 최대 5점" />
            </Field>
            <label className="flex items-center gap-2 text-xs text-gray-500">
              <input type="checkbox" checked={c.visibleToStudent} onChange={(e) => setCriterion(i, { visibleToStudent: e.target.checked })} />
              학생에게 세부 기준 공개 (기본은 비공개: 항목 이름·배점만 보이고, 세부 기준은 AI만 참고)
            </label>
          </div>
        ))}
      </section>

      {errors.length > 0 && <Notice tone="error">{errors.join('\n')}</Notice>}

      <div className="fixed bottom-0 inset-x-0 bg-white/95 backdrop-blur border-t border-slate-200 px-6 py-3 flex items-center justify-between z-30">
        <span className="text-sm text-gray-500">만점 <b className="text-[#1a3a6b]">{total}점</b></span>
        <div className="flex gap-2">
          <button onClick={onCancel} className={btnGhost}>취소</button>
          <button onClick={save} disabled={saving} className={btnPrimary}>
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} 저장
          </button>
        </div>
      </div>
    </div>
  );
}
