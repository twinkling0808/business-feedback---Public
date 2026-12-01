import { useCallback, useState } from 'react';
import { motion } from 'motion/react';
import { AlertCircle, ChevronLeft, ClipboardList, Files, KeyRound, LayoutList, Loader2, Lock, UserCog } from 'lucide-react';
import type { Assignment, SecretsInfo, Settings } from '../../types';
import { callGas, errorMessage } from '../../lib/api';
import { btnGhost, btnIcon, btnPrimary, inputCls } from '../ui';
import SubmissionsTab from './SubmissionsTab';
import AssignmentsTab from './AssignmentsTab';
import BatchTab from './BatchTab';
import SettingsTab from './SettingsTab';
import AccessTab from './AccessTab';

type Tab = 'submissions' | 'assignments' | 'batch' | 'persona' | 'access';

export type AdminCall = <T = Record<string, unknown>>(body: Record<string, unknown>) => Promise<T>;

interface LoginResponse {
  settings: Settings;
  assignments: Assignment[];
  secrets: SecretsInfo;
}

export default function AdminView({ onBack }: { onBack: () => void }) {
  const [password, setPassword] = useState('');
  const [authed, setAuthed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<Tab>('assignments');
  const [settings, setSettings] = useState<Settings | null>(null);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [secrets, setSecrets] = useState<SecretsInfo | null>(null);

  // 비밀번호는 이 화면이 열려 있는 동안 메모리에만 두고, 요청마다 서버가 다시 검사합니다.
  const call: AdminCall = useCallback((body) => callGas({ ...body, password }), [password]);

  const login = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password || loading) return;
    setLoading(true);
    setError('');
    try {
      const data = await callGas<LoginResponse>({ action: 'adminLogin', password });
      setSettings(data.settings);
      setAssignments(data.assignments);
      setSecrets(data.secrets);
      setAuthed(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  if (!authed || !settings || !secrets) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <motion.div initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="bg-white p-8 rounded-2xl shadow-xl max-w-sm w-full border border-slate-200">
          <div className="flex justify-center mb-6">
            <div className="p-3 bg-red-50 rounded-full"><Lock className="w-8 h-8 text-red-500" /></div>
          </div>
          <h2 className="text-xl font-bold text-center mb-6">교수자 관리 화면</h2>
          <form onSubmit={login} className="space-y-4">
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="관리자 비밀번호" className={inputCls} autoFocus />
            {error && (
              <div className="flex items-start gap-2 text-red-500 text-sm"><AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />{error}</div>
            )}
            <button type="submit" disabled={!password || loading} className={`${btnPrimary} w-full py-3`}>
              {loading && <Loader2 className="w-4 h-4 animate-spin" />} 확인
            </button>
            <button type="button" onClick={onBack} className={`${btnGhost} w-full`}>뒤로 가기</button>
          </form>
        </motion.div>
      </div>
    );
  }

  const tabs: { id: Tab; label: string; icon: typeof LayoutList }[] = [
    { id: 'assignments', label: '과제·루브릭', icon: LayoutList },
    { id: 'batch', label: '일괄 채점', icon: Files },
    { id: 'submissions', label: '피드백 기록', icon: ClipboardList },
    { id: 'persona', label: '페르소나·AI 설정', icon: UserCog },
    { id: 'access', label: '키·접속 설정', icon: KeyRound },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-[#eef2f8]">
      <header className="px-4 sm:px-6 py-3 border-b border-slate-200 bg-white flex items-center gap-3 sticky top-0 z-20 overflow-x-auto">
        <button onClick={onBack} className={`${btnIcon} shrink-0`} title="나가기"><ChevronLeft className="w-5 h-5" /></button>
        <nav className="flex bg-slate-200 p-1 rounded-xl shrink-0">
          {tabs.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`px-3 sm:px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-2 transition ${tab === t.id ? 'bg-white text-[#1a3a6b] shadow ring-1 ring-[#1a3a6b]/25' : 'text-slate-600 hover:text-[#1a3a6b] hover:bg-white/70'}`}
            >
              <t.icon className="w-4 h-4" /> {t.label}
            </button>
          ))}
        </nav>
      </header>

      <div className="flex-1 p-4 sm:p-6 max-w-6xl w-full mx-auto">
        {tab === 'assignments' && <AssignmentsTab call={call} assignments={assignments} onChange={setAssignments} />}
        {tab === 'batch' && <BatchTab call={call} assignments={assignments} />}
        {tab === 'submissions' && <SubmissionsTab call={call} assignments={assignments} />}
        {tab === 'persona' && <SettingsTab call={call} settings={settings} onSaved={setSettings} />}
        {tab === 'access' && (
          <AccessTab
            call={call}
            settings={settings}
            secrets={secrets}
            onSettingsSaved={setSettings}
            onSecretsChanged={setSecrets}
            onPasswordChanged={setPassword}
          />
        )}
      </div>
    </div>
  );
}
