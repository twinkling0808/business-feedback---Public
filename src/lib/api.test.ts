import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

async function load() {
  vi.resetModules();
  vi.stubEnv('VITE_GAS_URL', 'https://script.example/exec');
  return import('./api');
}

const jsonRes = (obj: unknown) => ({ text: async () => JSON.stringify(obj) }) as Response;
const htmlRes = () => ({ text: async () => '<!DOCTYPE html><html>Service invoked too many times</html>' }) as Response;

describe('서버 호출 안정성', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

  it('조회성 요청은 연결 오류가 나면 자동으로 다시 시도해 성공한다', async () => {
    const { callGas } = await load();
    const fetchMock = vi.fn()
      .mockRejectedValueOnce(new TypeError('Load failed'))
      .mockResolvedValueOnce(htmlRes())
      .mockResolvedValueOnce(jsonRes({ ok: true, assignments: [] }));
    vi.stubGlobal('fetch', fetchMock);
    const p = callGas({ action: 'login' });
    await vi.runAllTimersAsync();
    await expect(p).resolves.toMatchObject({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('세 번 다 실패하면 안내 문구와 함께 오류를 던진다 (무한 재시도 없음)', async () => {
    const { callGas } = await load();
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    vi.stubGlobal('fetch', fetchMock);
    const p = callGas({ action: 'assignments' });
    const assertion = expect(p).rejects.toMatchObject({ code: 'NETWORK', message: expect.stringContaining('인터넷 연결') });
    await vi.runAllTimersAsync();
    await assertion;
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('채점(feedback)처럼 한 번만 실행돼야 하는 요청은 자동 재시도하지 않는다', async () => {
    const { callGas } = await load();
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('Load failed'));
    vi.stubGlobal('fetch', fetchMock);
    await expect(callGas({ action: 'feedback' })).rejects.toMatchObject({ code: 'NETWORK' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('재시도 횟수를 0으로 지정하면 조회성 요청도 한 번만 보낸다 (복구 확인용)', async () => {
    const { callGas } = await load();
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('Load failed'));
    vi.stubGlobal('fetch', fetchMock);
    await expect(callGas({ action: 'lastResult' }, { retries: 0 })).rejects.toMatchObject({ code: 'NETWORK' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('서버의 거절(수강 코드 오류 등)은 재시도하지 않고 그대로 알린다', async () => {
    const { callGas } = await load();
    const fetchMock = vi.fn().mockResolvedValue(jsonRes({ ok: false, code: 'BAD_CODE', message: '수강 코드가 올바르지 않습니다.' }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(callGas({ action: 'login' })).rejects.toMatchObject({ code: 'BAD_CODE', message: '수강 코드가 올바르지 않습니다.' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('구글이 HTML 오류 페이지를 주면 "서버가 바쁘다"는 안내로 바꾼다', async () => {
    const { callGas } = await load();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(htmlRes()));
    await expect(callGas({ action: 'feedback' })).rejects.toMatchObject({ code: 'BAD_RESPONSE', message: expect.stringContaining('바쁩니다') });
  });

  it('응답이 150초 안에 오지 않으면 연결을 끊고 오류로 처리한다 (멈춘 화면 방지)', async () => {
    const { callGas } = await load();
    vi.stubGlobal('fetch', vi.fn((_url: string, init: RequestInit) => new Promise((_res, rej) => {
      init.signal!.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError')));
    })));
    const p = callGas({ action: 'feedback' });
    const assertion = expect(p).rejects.toMatchObject({ code: 'NETWORK', message: expect.stringContaining('너무 오래') });
    await vi.advanceTimersByTimeAsync(150_001);
    await assertion;
  });

  it('서버 주소가 없으면 설정 안내를 한다', async () => {
    vi.resetModules();
    vi.stubEnv('VITE_GAS_URL', '');
    const { callGas } = await import('./api');
    await expect(callGas({ action: 'login' })).rejects.toMatchObject({ code: 'NO_BACKEND' });
  });
});
