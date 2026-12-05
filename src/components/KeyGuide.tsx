import { ChevronDown, TriangleAlert } from 'lucide-react';

/*
 * 학생이 API 키를 입력해야 할 때 키 입력칸 아래에 보여 주는 발급 방법 안내입니다.
 * 플랫폼 이름·주소·단계가 바뀌면 이 파일만 고치면 됩니다. (학생에게 "마인드로직"이라는 이름은 보이지 않게 합니다.)
 * 학생용 문서(docs/STUDENT_GUIDE.md)와 서버 메시지(gas/Code.gs 의 KEY_REQUIRED·CREDIT_LOW_MESSAGE)도 같은 이름을 씁니다.
 */
export const PLATFORM_NAME = '학교 AI 플랫폼';
export const PLATFORM_HOST = 'hywoman.factchat.bot';
export const PLATFORM_URL = `https://${PLATFORM_HOST}`;

export default function KeyGuide() {
  return (
    <details className="group mt-3 rounded-xl border border-slate-200 bg-slate-50/70">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-2.5 text-sm font-bold text-[#1a3a6b] [&::-webkit-details-marker]:hidden">
        API 키 발급 방법 보기
        <ChevronDown className="h-4 w-4 transition group-open:rotate-180" />
      </summary>
      <div className="space-y-3 px-4 pb-4">
        <ol className="list-decimal space-y-1.5 pl-5 text-sm leading-relaxed text-gray-700">
          <li>
            {PLATFORM_NAME}(
            <a href={PLATFORM_URL} target="_blank" rel="noopener noreferrer" className="font-medium text-[#1a3a6b] underline">
              {PLATFORM_HOST}
            </a>
            )에 로그인합니다.
          </li>
          <li>왼쪽 맨 아래 <b>API Gateway</b>를 누릅니다.</li>
          <li><b>API 키</b> 탭에서 <b>API 키 생성</b>을 누릅니다.</li>
          <li>이름(예: 과제챗봇)을 입력하고 만료일을 고른 뒤 <b>생성하기</b>를 누릅니다.</li>
          <li>나타난 키를 <b>바로 복사해 안전한 곳에 저장</b>합니다.</li>
        </ol>
        <p className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-900">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <span>키는 생성할 때 한 번만 보입니다. 다른 사람에게 알려주거나 인터넷에 올리지 마세요.</span>
        </p>
      </div>
    </details>
  );
}
