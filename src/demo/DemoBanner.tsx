import { useEffect, useState } from 'react';
import { DEMO } from './demoBackend';

/** 체험판에서만 보이는 안내 배지 */
export default function DemoBanner({ compact }: { compact: boolean }) {
  const [open, setOpen] = useState(true);
  // 입장한 뒤에는 화면을 가리지 않도록 작은 알약으로 접습니다.
  useEffect(() => {
    if (compact) setOpen(false);
  }, [compact]);
  return (
    <div className={`fixed left-1/2 -translate-x-1/2 z-[60] w-max max-w-[min(320px,calc(100vw-24px))] text-xs ${open ? 'top-2' : 'bottom-2'}`}>
      {open ? (
        <div className="rounded-xl bg-amber-50 border border-amber-300 text-amber-900 shadow-lg p-3 leading-relaxed">
          <div className="flex items-start justify-between gap-2">
            <b>체험판</b>
            <button onClick={() => setOpen(false)} className="text-amber-700 hover:underline">접기</button>
          </div>
          <p className="mt-1">AI 응답은 <b>샘플</b>이고 데이터는 새로고침하면 사라집니다. 규칙(횟수 제한·루브릭·시트 탭)은 실제 서버 코드가 그대로 처리합니다.</p>
          <p className="mt-1.5">학생: 학번(숫자 3자리 이상)·이름 아무거나, 수강 코드 <code className="bg-white px-1 rounded">{DEMO.accessCode}</code></p>
          <p>교수자: 첫 화면 아래 &quot;교수자 관리 화면&quot; → 비밀번호 <code className="bg-white px-1 rounded">{DEMO.adminPassword}</code></p>
        </div>
      ) : (
        <button onClick={() => setOpen(true)} className="rounded-full bg-amber-100 border border-amber-300 text-amber-900 px-3 py-1.5 font-bold shadow">체험판 안내</button>
      )}
    </div>
  );
}
