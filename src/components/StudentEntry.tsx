import { useEffect, useState } from 'react';
import { GraduationCap, KeyRound, Loader2, ShieldCheck, User } from 'lucide-react';
import type { KeyMode, LoginData, StoreMode, StudentInfo } from '../types';
import { callGas, errorMessage } from '../lib/api';
import { HAS_BACKEND } from '../config';
import { Field, Notice, btnGhost, btnPrimary, inputCls } from './ui';
import KeyGuide, { PLATFORM_NAME } from './KeyGuide';
import { formatClose } from '../lib/closing';

interface Props {
  onStart: (info: StudentInfo, data: LoginData) => void;
  onAdmin: () => void;
}

export default function StudentEntry({ onStart, onAdmin }: Props) {
  const [studentId, setStudentId] = useState('');
  const [studentName, setStudentName] = useState('');
  const [accessCode, setAccessCode] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [keyMode, setKeyMode] = useState<KeyMode>('professor');
  const [creditLow, setCreditLow] = useState(false);
  const [siteTitle, setSiteTitle] = useState('AI 과제 피드백');
  const [storeMode, setStoreMode] = useState<StoreMode>('full');
  const [maxAttempts, setMaxAttempts] = useState(2);
  const [closedNotice, setClosedNotice] = useState('');
  const [closeAt, setCloseAt] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!HAS_BACKEND) return;
    callGas<{ keyMode: KeyMode; creditLow?: boolean; siteTitle: string; storeMode: StoreMode; maxAttempts: number; closed?: boolean; closedMessage?: string; closeAt?: string }>({ action: 'publicInfo' })
      .then((d) => {
        setKeyMode(d.keyMode);
        setCreditLow(d.creditLow === true);
        setSiteTitle(d.siteTitle);
        setStoreMode(d.storeMode);
        setMaxAttempts(d.maxAttempts);
        setClosedNotice(d.closed ? d.closedMessage || '과제 피드백 기간이 끝났습니다.' : '');
        setCloseAt(d.closed ? '' : d.closeAt || '');
      })
      .catch(() => { /* 기본값 유지: 로그인 시 다시 확인됩니다 */ });
  }, []);

  const needsKey = keyMode === 'student';
  const canUseOwnKey = keyMode !== 'professor';
  const isValid =
    /^\d{3,20}$/.test(studentId) && studentName.trim() !== '' && accessCode.trim() !== '' && (!needsKey || apiKey.trim() !== '');

  const submit = async () => {
    if (!isValid || loading || closedNotice) return;
    setLoading(true);
    setError('');
    try {
      const info: StudentInfo = {
        studentId,
        studentName: studentName.trim(),
        accessCode: accessCode.trim(),
        apiKey: canUseOwnKey ? apiKey.trim() : '',
      };
      const data = await callGas<LoginData>({ action: 'login', ...info });
      onStart(info, data);
    } catch (e) {
      const code = (e as { code?: string } | null)?.code;
      if (code === 'SITE_CLOSED') setClosedNotice(errorMessage(e));
      else setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="bg-white p-8 rounded-2xl shadow-xl max-w-md w-full border border-slate-200">
      <div className="flex flex-col items-center mb-8">
        <div className="w-16 h-16 bg-[#1a3a6b] rounded-full flex items-center justify-center mb-4">
          <GraduationCap className="text-white w-8 h-8" />
        </div>
        <h1 className="text-2xl font-bold text-[#1a3a6b] text-center">{siteTitle}</h1>
        <p className="text-gray-500 text-sm mt-2 text-center leading-relaxed">
          이미 작성한 과제를 올려 AI 피드백을 받아보세요.
          {maxAttempts > 0 ? <><br />과제당 최대 {maxAttempts}회까지 받을 수 있습니다.</> : null}
        </p>
      </div>

      {closedNotice && (
        <div className="mb-6">
          <Notice tone="warn">{closedNotice}</Notice>
        </div>
      )}
      {!closedNotice && closeAt && formatClose(closeAt) && (
        <div className="mb-6">
          <Notice tone="info">이용 마감: {formatClose(closeAt)}</Notice>
        </div>
      )}

      {!HAS_BACKEND && (
        <div className="mb-6">
          <Notice tone="error">백엔드 주소(GAS_URL)가 설정되지 않았습니다. 교수자는 docs/SETUP.md 의 설정을 마쳐주세요.</Notice>
        </div>
      )}

      <form
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <Field label="학번 (숫자만 입력)">
          <div className="relative">
            <input
              className={`${inputCls} pl-10`}
              value={studentId}
              inputMode="numeric"
              onChange={(e) => setStudentId(e.target.value.replace(/[^0-9]/g, ''))}
              placeholder="예: 20241234"
              autoComplete="off"
            />
            <User className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
          </div>
        </Field>

        <Field label="이름">
          <input
            className={inputCls}
            value={studentName}
            onChange={(e) => setStudentName(e.target.value)}
            placeholder="성함을 입력하세요"
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            maxLength={30}
          />
        </Field>

        <Field label="수강 코드" hint="수업 시간에 안내받은 코드를 입력하세요.">
          <div className="relative">
            <input
              className={`${inputCls} pl-10`}
              type="password"
              value={accessCode}
              onChange={(e) => setAccessCode(e.target.value)}
              autoComplete="off"
            />
            <ShieldCheck className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
          </div>
        </Field>

        {creditLow && (
          <Notice tone="info">
            지금은 본인의 {PLATFORM_NAME} API 키를 입력해야 AI 피드백을 받을 수 있습니다. (이 사이트의 공용 이용 한도가 일시적으로 소진되었습니다.)
          </Notice>
        )}

        {canUseOwnKey && (
          <Field
            label={needsKey ? `${PLATFORM_NAME} API 키` : `${PLATFORM_NAME} API 키 (선택)`}
            hint={
              needsKey
                ? '본인의 API 키를 사용합니다. 키는 이 브라우저 탭에만 임시로 저장되며 시트에 기록되지 않습니다.'
                : '비워 두면 교수자가 제공한 키로 처리됩니다. 입력하면 본인 크레딧이 사용됩니다.'
            }
          >
            <div className="relative">
              <input
                className={`${inputCls} pl-10`}
                type="password"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                autoComplete="off"
                placeholder="API 키 붙여넣기"
              />
              <KeyRound className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
            </div>
          </Field>
        )}
        {canUseOwnKey && <KeyGuide />}

        {error && <Notice tone="error">{error}</Notice>}

        <button type="submit" disabled={!isValid || loading || !HAS_BACKEND || !!closedNotice} className={`${btnPrimary} w-full py-3.5 text-base`}>
          {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : null}
          {loading ? '확인 중...' : '시작하기'}
        </button>
      </form>

      <p className="text-[11px] text-gray-400 leading-relaxed mt-6">
        올린 내용은 AI 분석을 위해 외부 AI 서비스로 전송됩니다.{' '}
        {storeMode === 'full'
          ? '학번·이름·점수와 함께 올린 내용 및 피드백이 교수자의 시트에 저장됩니다.'
          : '학번·이름·점수와 이용 기록이 교수자의 시트에 저장되며, 올린 내용과 피드백 문장은 저장되지 않습니다.'}
      </p>
      <button onClick={onAdmin} className={`${btnGhost} mt-4 w-full`}>
        교수자 관리 화면
      </button>
    </div>
  );
}
