import { useCallback, useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import type { HistoryItem, KeyMode, LoginData, PublicAssignment, StudentInfo } from './types';
import { callGas } from './lib/api';
import StudentEntry from './components/StudentEntry';
import FeedbackBoard from './components/FeedbackBoard';
import AdminView from './components/admin/AdminView';
import DemoBanner from './demo/DemoBanner';
import BrowserNotice from './components/BrowserNotice';

type View = 'entry' | 'main' | 'admin';

const STORAGE_KEY = 'ai_feedback_session';

interface Session {
  info: StudentInfo;
  siteTitle: string;
  keyMode: KeyMode;
}

function loadSession(): Session | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}

function saveSession(s: Session | null) {
  try {
    if (s) sessionStorage.setItem(STORAGE_KEY, JSON.stringify(s));
    else sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    /* 저장이 막힌 브라우저에서는 새로고침 시 다시 로그인하면 됩니다 */
  }
}

export default function App() {
  const [view, setView] = useState<View>('entry');
  const [session, setSession] = useState<Session | null>(null);
  const [assignments, setAssignments] = useState<PublicAssignment[]>([]);
  const [usage, setUsage] = useState<Record<string, number>>({});
  const [maxAttempts, setMaxAttempts] = useState(2);
  const [history, setHistory] = useState<HistoryItem[]>([]);

  // 화면이 뜨면 index.html 의 "불러오는 중" 안내를 지웁니다.
  useEffect(() => {
    document.getElementById('boot')?.remove();
    clearTimeout((window as unknown as { __bootTimer?: number }).__bootTimer);
  }, []);

  const refreshAssignments = useCallback(async (s: Session) => {
    const data = await callGas<Pick<LoginData, 'assignments' | 'usage' | 'maxAttempts'>>({
      action: 'assignments',
      accessCode: s.info.accessCode,
      studentId: s.info.studentId,
    });
    setAssignments(data.assignments);
    setUsage(data.usage ?? {});
    setMaxAttempts(data.maxAttempts);
  }, []);

  // 새로고침해도 로그인 상태 유지 (탭을 닫으면 사라지는 sessionStorage)
  useEffect(() => {
    const saved = loadSession();
    if (!saved) return;
    refreshAssignments(saved)
      .then(() => {
        setSession(saved);
        setView('main');
      })
      .catch(() => saveSession(null));
  }, [refreshAssignments]);

  const handleStart = (info: StudentInfo, data: LoginData) => {
    const s: Session = { info, siteTitle: data.siteTitle, keyMode: data.keyMode };
    setSession(s);
    setAssignments(data.assignments);
    setUsage(data.usage ?? {});
    setMaxAttempts(data.maxAttempts);
    saveSession(s);
    setView('main');
  };

  const handleLogout = () => {
    saveSession(null);
    setSession(null);
    setAssignments([]);
    setUsage({});
    setHistory([]);
    setView('entry');
  };

  return (
    <div className="min-h-screen bg-[#eef2f8] flex flex-col font-sans">
      {import.meta.env.VITE_DEMO ? <DemoBanner compact={view !== 'entry'} /> : null}
      <BrowserNotice />
      <AnimatePresence mode="wait">
        {view === 'entry' && (
          <motion.div key="entry" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -20 }} className="flex-1 flex items-center justify-center p-4">
            <StudentEntry onStart={handleStart} onAdmin={() => setView('admin')} />
          </motion.div>
        )}

        {view === 'main' && session && (
          <motion.div key="main" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="flex-1">
            <FeedbackBoard
              student={session.info}
              siteTitle={session.siteTitle}
              assignments={assignments}
              usage={usage}
              maxAttempts={maxAttempts}
              onAttempt={(id, n) => setUsage((u) => ({ ...u, [id]: n }))}
              history={history}
              onHistoryChange={setHistory}
              onRefreshAssignments={() => refreshAssignments(session)}
              onLogout={handleLogout}
            />
          </motion.div>
        )}

        {view === 'admin' && (
          <motion.div key="admin" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="flex-1">
            <AdminView onBack={() => setView(session ? 'main' : 'entry')} />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
