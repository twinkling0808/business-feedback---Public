import { GAS_URL } from '../config';

export class ApiError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

/** 응답이 이 시간 안에 오지 않으면 연결 문제로 봅니다. (멈춘 모바일 연결이 화면을 영원히 붙잡지 않게) */
const TIMEOUT_MS = 150_000;

/** 여러 번 보내도 결과가 같은 조회성 요청. 이 요청만 연결 오류 때 자동으로 다시 시도합니다. */
const IDEMPOTENT = new Set(['publicInfo', 'login', 'assignments', 'lastResult', 'adminLogin', 'adminSubmissions', 'adminCheckKey']);
const RETRYABLE = new Set(['NETWORK', 'BAD_RESPONSE']);
const RETRY_DELAYS = [1500, 4000];

async function post(body: Record<string, unknown>): Promise<unknown> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  let raw: string;
  try {
    const res = await fetch(GAS_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body),
      redirect: 'follow',
      signal: ctrl.signal,
    });
    raw = await res.text();
  } catch {
    throw new ApiError(
      'NETWORK',
      ctrl.signal.aborted
        ? '서버 응답이 너무 오래 걸려 연결을 끊었습니다. 잠시 뒤 다시 시도해주세요.'
        : '서버에 연결하지 못했습니다. 인터넷 연결(와이파이·데이터)을 확인하고 다시 시도해주세요.',
    );
  } finally {
    clearTimeout(timer);
  }
  try {
    return JSON.parse(raw);
  } catch {
    // 구글이 오류 안내 페이지(HTML)를 준 경우: 동시 접속이 몰렸거나 일시 장애일 수 있습니다.
    throw new ApiError('BAD_RESPONSE', '서버가 일시적으로 바쁩니다. 잠시 뒤 다시 시도해주세요.');
  }
}

/**
 * GAS 웹 앱 호출. `text/plain` POST 는 CORS 사전 요청(preflight)이 없고 응답도 읽을 수 있어서
 * 저장·채점 성공 여부를 화면에서 그대로 확인할 수 있습니다.
 */
export async function callGas<T = Record<string, unknown>>(body: Record<string, unknown>, opts: { retries?: number } = {}): Promise<T> {
  // 체험판 빌드: 서버 대신 브라우저 안의 가짜 백엔드를 씁니다. (일반 빌드에서는 이 분기가 통째로 제거됩니다)
  if (import.meta.env.VITE_DEMO) {
    const { demoCall } = await import('../demo/demoBackend');
    return checkResponse(await demoCall(body)) as T;
  }
  if (!GAS_URL) {
    throw new ApiError('NO_BACKEND', '백엔드 주소(GAS_URL)가 설정되지 않았습니다. docs/SETUP.md 를 확인하세요.');
  }
  const retries = opts.retries ?? (IDEMPOTENT.has(String(body.action)) ? RETRY_DELAYS.length : 0);
  for (let attempt = 0; ; attempt++) {
    try {
      return checkResponse(await post(body)) as T;
    } catch (e) {
      if (attempt >= retries || !(e instanceof ApiError) || !RETRYABLE.has(e.code)) throw e;
      await new Promise((r) => setTimeout(r, RETRY_DELAYS[attempt]));
    }
  }
}

function checkResponse(data: unknown): Record<string, unknown> {
  const d = data as { ok?: boolean; code?: string; message?: string } & Record<string, unknown>;
  if (!d.ok) {
    throw new ApiError(d.code ?? 'ERROR', d.message ?? '요청을 처리하지 못했습니다.');
  }
  return d;
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : '알 수 없는 오류가 발생했습니다.';
}
