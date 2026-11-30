import { useState } from 'react';
import { Loader2, Save } from 'lucide-react';
import type { FeedbackStyle, Persona, Settings } from '../../types';
import { errorMessage } from '../../lib/api';
import { PERSONA_PRESETS, STRICTNESS_LABELS, STYLE_LABELS } from '../../lib/personaPresets';
import { Field, Notice, btnPrimary, inputCls } from '../ui';
import type { AdminCall } from './AdminView';

interface Props {
  call: AdminCall;
  settings: Settings;
  onSaved: (s: Settings) => void;
}

export default function SettingsTab({ call, settings, onSaved }: Props) {
  const [s, setS] = useState<Settings>(settings);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  const persona = s.persona;
  const setPersona = (patch: Partial<Persona>) => setS((cur) => ({ ...cur, persona: { ...cur.persona, preset: 'custom', ...patch } }));

  const applyPreset = (id: string) => {
    const preset = PERSONA_PRESETS.find((p) => p.id === id);
    if (!preset) return;
    if (id === 'custom') {
      setS((cur) => ({ ...cur, persona: { ...cur.persona, preset: 'custom' } }));
      return;
    }
    setS((cur) => ({ ...cur, persona: { ...preset.persona, preset: id, custom: cur.persona.custom } }));
  };

  const save = async () => {
    if (!persona.role.trim()) {
      setMsg({ tone: 'error', text: '역할 설명을 입력해주세요.' });
      return;
    }
    setSaving(true);
    setMsg(null);
    try {
      const res = await call<{ settings: Settings }>({ action: 'adminSaveSettings', settings: s });
      onSaved(res.settings);
      setS(res.settings);
      setMsg({ tone: 'ok', text: '저장했습니다. 바로 다음 피드백부터 적용됩니다.' });
    } catch (e) {
      setMsg({ tone: 'error', text: errorMessage(e) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5 pb-20 max-w-3xl">
      <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
        <div>
          <h3 className="font-bold text-[#1a3a6b]">페르소나 (AI의 역할과 말투)</h3>
          <p className="text-xs text-gray-400 mt-0.5">전공과 수업 성격에 맞게 바꿔 쓰세요. 아래 프리셋을 고른 뒤 자유롭게 고칠 수 있습니다.</p>
        </div>

        <div className="grid sm:grid-cols-2 gap-2">
          {PERSONA_PRESETS.map((p) => (
            <button
              key={p.id}
              onClick={() => applyPreset(p.id)}
              className={`text-left p-3 rounded-xl border transition ${persona.preset === p.id ? 'border-[#1a3a6b] bg-blue-50 ring-1 ring-[#1a3a6b]/30' : 'border-slate-300 bg-white hover:border-[#1a3a6b] hover:bg-blue-50/40'}`}
            >
              <p className="text-sm font-bold text-gray-800">{p.label}</p>
              <p className="text-xs text-gray-500 mt-0.5 leading-snug">{p.summary}</p>
            </button>
          ))}
        </div>

        <Field label="역할 설명 (필수)" hint="예: 당신은 간호학과 임상실습 보고서를 지도하는 선배 간호사입니다 …">
          <textarea className={`${inputCls} h-28 resize-none`} value={persona.role} onChange={(e) => setPersona({ role: e.target.value })} />
        </Field>

        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="어조">
            <input className={inputCls} value={persona.tone} onChange={(e) => setPersona({ tone: e.target.value })} placeholder="예: 정중한 존댓말" />
          </Field>
          <Field label="출력 언어">
            <input className={inputCls} value={persona.language} onChange={(e) => setPersona({ language: e.target.value })} />
          </Field>
          <Field label="엄격도">
            <select className={inputCls} value={persona.strictness} onChange={(e) => setPersona({ strictness: Number(e.target.value) })}>
              {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{STRICTNESS_LABELS[n]}</option>)}
            </select>
          </Field>
          <Field label="한 번에 지적하는 개수 (최대)">
            <input className={inputCls} type="number" min={1} max={10} value={persona.maxIssues} onChange={(e) => setPersona({ maxIssues: Number(e.target.value) })} />
          </Field>
        </div>

        <Field label="피드백 방식">
          <div className="space-y-2">
            {(Object.keys(STYLE_LABELS) as FeedbackStyle[]).map((k) => (
              <label key={k} className="flex items-center gap-2 text-sm text-gray-700">
                <input type="radio" name="style" checked={persona.feedbackStyle === k} onChange={() => setPersona({ feedbackStyle: k })} /> {STYLE_LABELS[k]}
              </label>
            ))}
          </div>
        </Field>

        <label className="flex items-center gap-2 text-sm text-gray-700">
          <input type="checkbox" checked={persona.allowModelAnswer} onChange={(e) => setPersona({ allowModelAnswer: e.target.checked })} />
          모범 답안·완성된 대체 문장 제시 허용
        </label>

        <Field label="추가 페르소나 지시 (선택)">
          <textarea className={`${inputCls} h-20 resize-none`} value={persona.custom} onChange={(e) => setPersona({ custom: e.target.value })} />
        </Field>
      </section>

      <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
        <h3 className="font-bold text-[#1a3a6b]">모든 과제에 공통으로 적용할 지시사항</h3>
        <textarea
          className={`${inputCls} h-24 resize-none`}
          value={s.commonInstruction}
          onChange={(e) => setS({ ...s, commonInstruction: e.target.value })}
          placeholder="예: 이번 학기에는 전문 용어의 정확한 사용을 특히 엄격하게 평가하세요."
        />
      </section>

      <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
        <h3 className="font-bold text-[#1a3a6b]">AI 호출 설정</h3>
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="사이트 제목 (학생 화면)">
            <input className={inputCls} value={s.siteTitle} maxLength={60} onChange={(e) => setS({ ...s, siteTitle: e.target.value })} />
          </Field>
          <Field label="모델" hint="[키·접속 설정]에서 키를 확인하면 사용 가능한 모델 목록을 볼 수 있습니다.">
            <input className={inputCls} value={s.model} onChange={(e) => setS({ ...s, model: e.target.value })} />
          </Field>
          <Field label="온도 (비우면 모델 기본값)" hint="0에 가까울수록 같은 문서에 같은 점수가 나옵니다. 모델이 지원하지 않으면 자동으로 생략됩니다.">
            <input
              className={inputCls}
              type="number"
              step="0.1"
              min={0}
              max={2}
              value={s.temperature ?? ''}
              onChange={(e) => setS({ ...s, temperature: e.target.value === '' ? null : Number(e.target.value) })}
            />
          </Field>
          <Field label="최대 출력 토큰" hint="추론형 모델은 16000 이상을 권장합니다.">
            <input className={inputCls} type="number" min={1000} max={64000} value={s.maxTokens} onChange={(e) => setS({ ...s, maxTokens: Number(e.target.value) })} />
          </Field>
          <Field label="과제당 학생별 피드백 횟수 (0 = 제한 없음)" hint="같은 학생이 같은 과제에서 피드백을 받을 수 있는 총 횟수입니다. 오류로 실패한 요청은 횟수에 포함되지 않습니다.">
            <input className={inputCls} type="number" min={0} max={100} value={s.maxAttempts} onChange={(e) => setS({ ...s, maxAttempts: Number(e.target.value) })} />
          </Field>
        </div>
        <Field label="시트에 저장하는 범위">
          <div className="space-y-2">
            <label className="flex gap-2 text-sm text-gray-700">
              <input type="radio" className="mt-1" name="store" checked={s.storeMode === 'full'} onChange={() => setS({ ...s, storeMode: 'full' })} />
              <span><b>전체 저장</b> — 학번·이름·점수와 학생이 올린 내용, 피드백 전문</span>
            </label>
            <label className="flex gap-2 text-sm text-gray-700">
              <input type="radio" className="mt-1" name="store" checked={s.storeMode === 'scores'} onChange={() => setS({ ...s, storeMode: 'scores' })} />
              <span><b>점수·이용 기록만 저장</b> — 올린 내용과 피드백 문장은 시트에 남기지 않음 (개인정보 부담이 적음)</span>
            </label>
          </div>
        </Field>
      </section>

      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}

      <div className="fixed bottom-0 inset-x-0 bg-white/95 backdrop-blur border-t border-slate-200 px-6 py-3 flex justify-end z-30">
        <button onClick={save} disabled={saving} className={btnPrimary}>
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} 설정 저장
        </button>
      </div>
    </div>
  );
}
