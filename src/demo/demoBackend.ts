/**
 * 체험판 백엔드: 실제 gas/Code.gs 를 브라우저 안에서 그대로 실행하고,
 * 구글 시트·속성·캐시와 AI 호출만 가짜로 대신합니다.
 * (규칙·검증·시트 탭 생성은 진짜 코드가 처리하고, AI 응답만 미리 만든 샘플입니다.)
 */
import code from '../../gas/Code.gs?raw';
import { createFakeServices, type FetchOptions } from '../../gas/fakeServices';

export const DEMO = {
  adminPassword: 'demo1234',
  accessCode: 'demo',
};

type Json = Record<string, any>;

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}

/** 시스템 프롬프트의 루브릭을 읽어, 글 길이에 따라 점수가 달라지는 샘플 피드백을 만듭니다. */
function sampleFeedback(payload: Json): Json {
  const system: string = payload.messages[0].content;
  const userParts = payload.messages[1].content as { type: string; text?: string }[];
  const text = userParts.find((p) => p.type === 'text')?.text ?? '';
  const body = text.split('\n').slice(3).join('\n').trim();
  const length = body.length;
  const hasImage = userParts.some((p) => p.type === 'image_url');
  const asksQuestions = system.includes('질문 형태');

  const criteria = [...system.matchAll(/\d+\) \[id=([\w-]+)\] (.+?) \((\d+)점\)/g)].map((m) => ({
    id: m[1], name: m[2], max: Number(m[3]),
  }));

  const readable = length >= 10 || hasImage;
  const base = Math.min(0.92, 0.5 + length / 900);
  return {
    unreadable: !readable,
    overall: '[체험판 샘플 응답 — 실제 AI가 아닙니다] 전체적인 흐름은 이해하기 쉽습니다. 아래 항목별 근거와 개선 요청을 확인해 보세요.',
    strengths: ['처음부터 끝까지 한 가지 주제를 유지하고 있습니다.', '문장 길이가 대체로 읽기 편합니다.'],
    improvements: asksQuestions
      ? ['첫 문단에서 이 글의 목적이 한눈에 드러나는지 다시 읽어 보셨나요?', '두 번째 문단의 표현이 읽는 사람에게 적절한 어조인지 생각해 보셨나요?']
      : ['첫 문단에 목적을 한 문장으로 먼저 밝혀 보세요.', '두 번째 문단의 어조를 수신자에 맞게 가다듬어 보세요.'],
    criteria: criteria.map((c) => {
      const jitter = ((hash(c.id + length) % 21) - 10) / 100;
      const score = Math.max(0, Math.min(c.max, Math.round(c.max * Math.max(0.2, Math.min(1, base + jitter)) * 2) / 2)); // 0.5점 단위(소수 예시)
      return {
        id: c.id,
        score,
        comment: `[샘플] "${c.name}" 항목은 ${score}/${c.max}점으로 평가했습니다. 글이 길고 구체적일수록 점수가 올라가도록 만든 체험판 규칙입니다.`,
      };
    }),
  };
}

function fakeGateway(url: string, opts: FetchOptions) {
  const ok = (body: unknown) => ({ getResponseCode: () => 200, getContentText: () => JSON.stringify(body) });
  if (url.endsWith('/models/')) return ok({ data: [{ id: 'demo-model-fast', type: 'llm' }, { id: 'demo-model-pro', type: 'llm' }] });
  if (url.endsWith('/credits/')) return ok({
    object: 'credit_balance',
    monthly_allocated: { quota: 14000, used: 198.76, remaining: 13801.24, renewal_date: '2027-01-01T00:00:00+09:00' },
    purchased: { quota: 0, used: 0, remaining: 0 },
    org_granted: { quota: 0, used: 0, remaining: 0 },
    total: { quota: 14000, used: 198.76, remaining: 13801.24 }, // 체험판 예시 값 (실제 크레딧 아님)
  });
  const payload = JSON.parse(opts.payload ?? '{}');
  return ok({ choices: [{ message: { content: JSON.stringify(sampleFeedback(payload)) } }] });
}

type DoPost = (e: { postData: { contents: string } }) => { getContent(): string };

let doPost: DoPost | null = null;

function boot(): DoPost {
  if (doPost) return doPost;
  const { services } = createFakeServices(
    { ADMIN_PASSWORD: DEMO.adminPassword, ACCESS_CODE: DEMO.accessCode, MINDLOGIC_API_KEY: 'demo-professor-key-0000' },
    fakeGateway,
  );
  const names = Object.keys(services);
  // 우리 저장소의 Code.gs 소스를 실행합니다 (외부 입력 아님).
  const factory = new Function(...names, `${code}\nreturn doPost;`);
  doPost = factory(...names.map((n) => services[n])) as DoPost;
  seed(doPost);
  return doPost;
}

function post(fn: DoPost, body: Json): Json {
  return JSON.parse(fn({ postData: { contents: JSON.stringify(body) } }).getContent());
}

function mustOk(res: Json): void {
  if (!res.ok) throw new Error(`체험판 초기화 실패: ${res.message}`);
}

/** 학생 화면을 바로 체험할 수 있도록 예시 과제 2개를 넣어 둡니다. (실제 사이트는 과제 0개로 시작) */
function seed(fn: DoPost) {
  const admin = { password: DEMO.adminPassword };
  mustOk(post(fn, {
    action: 'adminSaveAssignment', ...admin,
    assignment: {
      name: '(체험) 업무 이메일 작성',
      description: '거래처에 견적서를 보내는 이메일을 작성하세요.',
      active: true,
      specialInstruction: '',
      criteria: [
        { id: 'c1', name: '구조 완결성', maxScore: 25, description: '제목·인사말·용건·마무리·서명이 모두 있는가', levels: [{ label: '우수', description: '다섯 요소를 모두 갖춤' }, { label: '양호', description: '한 가지 누락' }, { label: '보통', description: '두 가지 누락' }, { label: '미흡', description: '구조 없이 본문만 있음' }], penalty: '', visibleToStudent: true },
        { id: 'c2', name: '수신자 맞춤 어조', maxScore: 25, description: '격식체·존댓말이 일관되는가', levels: [{ label: '우수', description: '끝까지 일관된 존댓말' }, { label: '미흡', description: '어조가 자주 흔들림' }], penalty: '', visibleToStudent: true },
        { id: 'c3', name: '용건의 명확성', maxScore: 30, description: '첫 문단에 목적이 드러나는가', levels: [], penalty: '목적이 끝까지 없으면 최대 10점', visibleToStudent: true },
        { id: 'c4', name: '형식적 무결점', maxScore: 20, description: '오탈자·띄어쓰기·맞춤법', levels: [], penalty: '', visibleToStudent: false },
      ],
    },
  }));
  mustOk(post(fn, {
    action: 'adminSaveAssignment', ...admin,
    assignment: {
      name: '(체험) 보고서 요약',
      description: '3쪽 분량의 보고서를 한 쪽으로 요약하세요.',
      active: true,
      specialInstruction: '핵심 수치가 빠졌는지 확인하세요.',
      studentNotice: '글을 붙여넣거나, 보고서 PDF와 참고 자료 캡처를 함께 첨부해도 됩니다. (파일은 최대 5개)',
      criteria: [
        { id: 'r1', name: '핵심 포함', maxScore: 50, description: '', levels: [], penalty: '', visibleToStudent: true },
        { id: 'r2', name: '간결성', maxScore: 30, description: '', levels: [], penalty: '', visibleToStudent: true },
        { id: 'r3', name: '구성', maxScore: 20, description: '', levels: [], penalty: '', visibleToStudent: true },
      ],
    },
  }));
}

/** 실제 서버처럼 잠깐 걸리는 것처럼 보이게 합니다. */
const LATENCY: Record<string, number> = { feedback: 1600, adminCheckKey: 500 };

export async function demoCall(body: Json): Promise<Json> {
  const fn = boot();
  await new Promise((r) => setTimeout(r, LATENCY[body.action as string] ?? 150));
  return post(fn, body);
}
