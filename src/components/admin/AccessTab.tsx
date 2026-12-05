import { useState } from 'react';
import { Loader2, Save, SearchCheck } from 'lucide-react';
import type { KeyMode, SecretsInfo, Settings } from '../../types';
import { errorMessage } from '../../lib/api';
import { formatCredit, formatRenewal, parseCredits } from '../../lib/credits';
import { formatClose, isoToLocalInput, localInputToIso, siteState } from '../../lib/closing';
import { Field, Notice, btnDanger, btnGhost, btnPrimary, inputCls } from '../ui';
import type { AdminCall } from './AdminView';

interface Props {
  call: AdminCall;
  settings: Settings;
  secrets: SecretsInfo;
  onSettingsSaved: (s: Settings) => void;
  onSecretsChanged: (s: SecretsInfo) => void;
  onPasswordChanged: (pw: string) => void;
}

const KEY_MODES: { id: KeyMode; label: string; desc: string }[] = [
  { id: 'professor', label: '교수자 키만 사용', desc: '모든 학생이 교수자의 API 키(크레딧)로 처리됩니다. 학생은 키를 입력하지 않습니다.' },
  { id: 'student', label: '학생 본인 키만 사용', desc: '학생이 입장할 때 본인의 마인드로직 API 키를 입력해야 하고, 본인 크레딧이 사용됩니다.' },
  { id: 'either', label: '학생이 선택', desc: '학생이 키를 입력하면 본인 크레딧을, 비워 두면 교수자 키를 사용합니다.' },
];

export default function AccessTab({ call, settings, secrets, onSettingsSaved, onSecretsChanged, onPasswordChanged }: Props) {
  const [keyMode, setKeyMode] = useState<KeyMode>(settings.keyMode);
  const [apiKey, setApiKey] = useState('');
  const [creditFloor, setCreditFloor] = useState(String(settings.creditFloor));
  const [closed, setClosed] = useState(settings.closed);
  const [closeLocal, setCloseLocal] = useState(isoToLocalInput(settings.closeAt));
  const [closedMessage, setClosedMessage] = useState(settings.closedMessage);
  const [accessCode, setAccessCode] = useState(secrets.accessCode);
  const [newPw, setNewPw] = useState('');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error' | 'info'; text: string } | null>(null);
  const [check, setCheck] = useState<{ models: string[]; credits: unknown } | null>(null);

  const run = async (name: string, fn: () => Promise<string>) => {
    setBusy(name);
    setMsg(null);
    try {
      setMsg({ tone: 'ok', text: await fn() });
    } catch (e) {
      setMsg({ tone: 'error', text: errorMessage(e) });
    } finally {
      setBusy('');
    }
  };

  const saveMode = () =>
    run('mode', async () => {
      const res = await call<{ settings: Settings }>({ action: 'adminSaveSettings', settings: { ...settings, keyMode } });
      onSettingsSaved(res.settings);
      return '키 사용 방식을 저장했습니다.';
    });

  const floorNum = Number(creditFloor);
  const floorValid = creditFloor.trim() !== '' && Number.isInteger(floorNum) && floorNum >= 0 && floorNum <= 1_000_000;
  const saveFloor = () =>
    run('floor', async () => {
      const res = await call<{ settings: Settings }>({ action: 'adminSaveSettings', settings: { ...settings, creditFloor: floorNum } });
      onSettingsSaved(res.settings);
      return floorNum > 0 ? `교수자 크레딧이 ${formatCredit(floorNum)} 이하이면 학생 본인 키를 요구하도록 저장했습니다.` : '크레딧 기준 전환을 껐습니다.';
    });

  const closeAtIso = localInputToIso(closeLocal);
  const closeDirty = closed !== settings.closed || closeAtIso !== settings.closeAt || closedMessage.trim() !== settings.closedMessage;
  const state = siteState(settings);
  const saveClose = () =>
    run('close', async () => {
      const res = await call<{ settings: Settings }>({ action: 'adminSaveSettings', settings: { ...settings, closed, closeAt: closeAtIso, closedMessage: closedMessage.trim() } });
      onSettingsSaved(res.settings);
      const next = siteState(res.settings);
      return next === 'manual' ? '사이트를 닫았습니다. 학생은 입장할 수 없습니다.' : next === 'deadline' ? '마감 일시가 이미 지나 닫혀 있습니다. 열려면 마감 일시를 지우거나 미래로 바꾸세요.' : next === 'scheduled' ? `저장했습니다. ${formatClose(res.settings.closeAt)}에 자동으로 닫힙니다.` : '사이트를 열었습니다.';
    });

  const saveSecrets = (payload: Record<string, unknown>, done: string, name: string) =>
    run(name, async () => {
      const res = await call<{ secrets: SecretsInfo }>({ action: 'adminSaveSecrets', ...payload });
      onSecretsChanged(res.secrets);
      setAccessCode(res.secrets.accessCode);
      return done;
    });

  const changePassword = () =>
    run('pw', async () => {
      const res = await call<{ secrets: SecretsInfo }>({ action: 'adminSaveSecrets', newAdminPassword: newPw });
      onSecretsChanged(res.secrets);
      onPasswordChanged(newPw);
      setNewPw('');
      return '비밀번호를 바꿨습니다.';
    });

  const checkKey = () =>
    run('check', async () => {
      const res = await call<{ models: string[]; credits: unknown }>({ action: 'adminCheckKey', apiKey });
      setCheck({ models: res.models, credits: res.credits });
      return `키가 정상입니다. 사용 가능한 모델 ${res.models.length}개를 확인했습니다.`;
    });

  return (
    <div className="space-y-5 max-w-3xl">
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}

      <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
        <h3 className="font-bold text-[#1a3a6b]">사이트 열기·닫기</h3>
        <Notice tone={state === 'open' || state === 'scheduled' ? 'ok' : 'warn'}>
          {state === 'open' && '지금 열려 있습니다. 학생이 입장해서 피드백을 받을 수 있습니다.'}
          {state === 'scheduled' && `지금 열려 있습니다. ${formatClose(settings.closeAt)}에 자동으로 닫힙니다.`}
          {state === 'manual' && '지금 닫혀 있습니다. 학생은 입장도 피드백 요청도 할 수 없습니다.'}
          {state === 'deadline' && `마감 일시(${formatClose(settings.closeAt)})가 지나 자동으로 닫혀 있습니다. 다시 열려면 마감 일시를 지우거나 이후 시각으로 바꿔 저장하세요.`}
        </Notice>
        <p className="text-sm text-gray-600 leading-relaxed">
          닫혀 있어도 교수자 화면·일괄 채점은 그대로 쓸 수 있고, 과제·순서·기록은 바뀌지 않습니다. 이미 채점이 시작된 요청은 끝까지 처리됩니다.
        </p>
        <label className={`flex gap-3 p-3 rounded-xl border cursor-pointer ${closed ? 'border-[#1a3a6b] bg-blue-50 ring-1 ring-[#1a3a6b]/30' : 'border-slate-300 bg-white hover:border-[#1a3a6b]'}`}>
          <input type="checkbox" className="mt-1" checked={closed} onChange={(e) => setClosed(e.target.checked)} />
          <span>
            <span className="block text-sm font-bold text-gray-800">지금 닫기</span>
            <span className="block text-xs text-gray-500 mt-0.5">체크하고 저장하면 바로 닫힙니다. 체크를 풀고 저장하면 다시 열립니다.</span>
          </span>
        </label>
        <Field label="마감 일시 (선택)" hint="이 시각이 지나면 자동으로 닫힙니다. 이 기기의 시간대 기준입니다. 비워 두면 사용하지 않습니다.">
          <div className="flex flex-wrap items-center gap-2">
            <input className={`${inputCls} max-w-xs`} type="datetime-local" value={closeLocal} onChange={(e) => setCloseLocal(e.target.value)} />
            {closeLocal && <button type="button" onClick={() => setCloseLocal('')} className={btnGhost}>지우기</button>}
          </div>
        </Field>
        <Field label="닫혔을 때 학생에게 보일 안내 (선택)" hint="비워 두면 “과제 피드백 기간이 끝났습니다.”가 보입니다.">
          <textarea className={`${inputCls} min-h-[72px]`} value={closedMessage} onChange={(e) => setClosedMessage(e.target.value)} maxLength={300} placeholder="예: 이번 학기 과제 피드백이 종료되었습니다. 수고하셨습니다." />
        </Field>
        <button onClick={saveClose} disabled={!closeDirty || busy === 'close'} className={btnPrimary}>
          {busy === 'close' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} 저장
        </button>
      </section>

      <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
        <h3 className="font-bold text-[#1a3a6b]">마인드로직 API 키 사용 방식</h3>
        <div className="space-y-2">
          {KEY_MODES.map((m) => (
            <label key={m.id} className={`flex gap-3 p-3 rounded-xl border cursor-pointer ${keyMode === m.id ? 'border-[#1a3a6b] bg-blue-50 ring-1 ring-[#1a3a6b]/30' : 'border-slate-300 bg-white hover:border-[#1a3a6b]'}`}>
              <input type="radio" name="keymode" className="mt-1" checked={keyMode === m.id} onChange={() => setKeyMode(m.id)} />
              <span>
                <span className="block text-sm font-bold text-gray-800">{m.label}</span>
                <span className="block text-xs text-gray-500 mt-0.5">{m.desc}</span>
              </span>
            </label>
          ))}
        </div>
        <button onClick={saveMode} disabled={busy === 'mode' || keyMode === settings.keyMode} className={btnPrimary}>
          {busy === 'mode' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} 방식 저장
        </button>
      </section>

      <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
        <h3 className="font-bold text-[#1a3a6b]">교수자 API 키</h3>
        <p className="text-sm text-gray-600">
          상태: {secrets.hasApiKey ? <b className="text-green-700">등록됨 (끝 4자리 …{secrets.apiKeyTail})</b> : <b className="text-red-600">등록되지 않음</b>}
        </p>
        <Field label="새 키 입력" hint="저장하면 서버(Apps Script 스크립트 속성)에만 보관되며, 화면에는 다시 표시되지 않습니다. 이 사이트 전용 키를 새로 만들고, 학기 말에 만료일을 설정하거나 비활성화하세요.">
          <input className={inputCls} type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} autoComplete="off" placeholder="마인드로직 API 키 붙여넣기" />
        </Field>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => saveSecrets({ apiKey }, '키를 저장했습니다.', 'key')} disabled={!apiKey.trim() || busy === 'key'} className={btnPrimary}>
            {busy === 'key' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} 키 저장
          </button>
          <button onClick={checkKey} disabled={(!apiKey.trim() && !secrets.hasApiKey) || busy === 'check'} className={btnGhost}>
            {busy === 'check' ? <Loader2 className="w-4 h-4 animate-spin" /> : <SearchCheck className="w-4 h-4" />}
            {apiKey.trim() ? '입력한 키 확인' : '저장된 키 확인'}
          </button>
          {secrets.hasApiKey && (
            <button
              onClick={() => window.confirm('저장된 교수자 키를 삭제할까요?') && saveSecrets({ clearApiKey: true }, '키를 삭제했습니다.', 'clear')}
              disabled={busy === 'clear'}
              className={btnDanger}
            >키 삭제</button>
          )}
        </div>
        {check && (
          <div className="rounded-xl bg-gray-50 border border-slate-200 p-3 text-xs text-gray-600 space-y-2">
            <p className="font-bold text-gray-700">사용 가능한 모델</p>
            <p className="leading-relaxed break-words">{check.models.join(', ') || '(없음)'}</p>
            {check.credits !== null && <CreditView credits={check.credits} />}
          </div>
        )}
      </section>

      <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
        <h3 className="font-bold text-[#1a3a6b]">크레딧이 부족하면 학생 본인 키로 전환</h3>
        <p className="text-sm text-gray-600 leading-relaxed">
          교수자 키의 남은 크레딧이 기준 이하이면, 학생이 입장할 때 본인의 API 키를 입력해야 하도록 자동으로 바뀝니다.
          크레딧이 다시 기준보다 많아지면(충전·월 갱신) 원래 방식으로 돌아갑니다. 남은 양은 5분마다 확인합니다.
          일괄 채점은 기준과 상관없이 교수자 키를 씁니다.
        </p>
        <Field label="기준 크레딧 (이 값 이하이면 전환, 0이면 사용 안 함)" hint="채점 1건에 보통 1~3크레딧이 듭니다. 여러 건을 한꺼번에 채점해도 기준 아래로 넘어가지 않을 만큼 여유를 두세요. 학생 키 방식(‘학생 본인 키만 사용’)일 때는 적용되지 않습니다.">
          <input className={inputCls} type="number" min={0} max={1000000} step={100} value={creditFloor} onChange={(e) => setCreditFloor(e.target.value)} />
        </Field>
        <button onClick={saveFloor} disabled={!floorValid || floorNum === settings.creditFloor || busy === 'floor'} className={btnPrimary}>
          {busy === 'floor' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} 기준 저장
        </button>
      </section>

      <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
        <h3 className="font-bold text-[#1a3a6b]">수강 코드</h3>
        <Field label="학생이 입장할 때 입력하는 코드" hint="학기마다 바꾸고, 수업 시간에만 알려 주세요. 바꾸면 기존 코드로는 입장할 수 없습니다.">
          <input className={inputCls} value={accessCode} onChange={(e) => setAccessCode(e.target.value)} maxLength={40} />
        </Field>
        <button onClick={() => saveSecrets({ accessCode }, '수강 코드를 저장했습니다.', 'code')} disabled={accessCode.trim().length < 4 || accessCode === secrets.accessCode || busy === 'code'} className={btnPrimary}>
          {busy === 'code' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} 코드 저장
        </button>
      </section>

      <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
        <h3 className="font-bold text-[#1a3a6b]">관리자 비밀번호 변경</h3>
        <Field label="새 비밀번호 (8자 이상)">
          <input className={inputCls} type="password" value={newPw} onChange={(e) => setNewPw(e.target.value)} autoComplete="new-password" />
        </Field>
        <button onClick={changePassword} disabled={newPw.length < 8 || busy === 'pw'} className={btnPrimary}>
          {busy === 'pw' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} 비밀번호 변경
        </button>
      </section>
    </div>
  );
}

function CreditView({ credits }: { credits: unknown }) {
  const sum = parseCredits(credits);
  if (!sum) {
    // 알 수 없는 형태: 원문 그대로
    return (
      <>
        <p className="font-bold text-gray-700">크레딧 조회 결과</p>
        <pre className="whitespace-pre-wrap break-all">{JSON.stringify(credits, null, 2)}</pre>
      </>
    );
  }
  return (
    <div className="space-y-1.5">
      <p className="font-bold text-gray-700">크레딧</p>
      <p className="text-sm text-gray-700">
        남은 크레딧 <b className="text-xl text-[#1a3a6b] align-middle">{formatCredit(sum.total.remaining)}</b>
        <span className="text-gray-500"> / 총 {formatCredit(sum.total.quota)}</span>
      </p>
      <p>사용 {formatCredit(sum.total.used)}{sum.renewalDate ? ` · 월 배정 갱신일 ${formatRenewal(sum.renewalDate)}` : ''}</p>
      {sum.extras.map((e) => (
        <p key={e.label}>{e.label}: 남은 {formatCredit(e.part.remaining)} / 총 {formatCredit(e.part.quota)}</p>
      ))}
    </div>
  );
}
