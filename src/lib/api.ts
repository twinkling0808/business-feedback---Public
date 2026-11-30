import { GAS_URL } from '../config';

export class ApiError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

/**
 * GAS 웹 앱 호출. `text/plain` POST 는 CORS 사전 요청(preflight)이 없고 응답도 읽을 수 있어서
 * 저장·채점 성공 여부를 화면에서 그대로 확인할 수 있습니다.
 */
export async function callGas<T = Record<string, unknown>>(body: Record<string, unknown>): Promise<T> {
  // 체험판 빌드: 서버 대신 브라우저 안의 가짜 백엔드를 씁니다. (일반 빌드에서는 이 분기가 통째로 제거됩니다)
  if (import.meta.env.VITE_DEMO) {
    const { demoCall } = await import('../demo/demoBackend');
    return checkResponse(await demoCall(body)) as T;
  }
  if (!GAS_URL) {
    throw new ApiError('NO_BACKEND', '백엔드 주소(GAS_URL)가 설정되지 않았습니다. docs/SETUP.md 를 확인하세요.');
  }
  let res: Response;
  try {
    res = await fetch(GAS_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body),
      redirect: 'follow',
    });
  } catch {
    throw new ApiError('NETWORK', '서버에 연결하지 못했습니다. 인터넷 연결을 확인하고 다시 시도해주세요.');
  }
  const raw = await res.text();
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new ApiError('BAD_RESPONSE', '서버가 올바르지 않은 응답을 보냈습니다. 잠시 후 다시 시도해주세요.');
  }
  return checkResponse(data) as T;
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
