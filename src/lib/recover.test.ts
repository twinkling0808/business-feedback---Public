import { describe, expect, it } from 'vitest';
import { ApiError } from './api';
import { sendWithRecovery } from './recover';

const sleep = async () => {};
const lost = () => new ApiError('NETWORK', '연결 끊김');

function deps(sends: Array<() => Promise<string>>, recovers: Array<string | null | Error> = []) {
  const log: string[] = [];
  let s = 0;
  let r = 0;
  return {
    log,
    d: {
      send: async () => { log.push('send'); return sends[Math.min(s++, sends.length - 1)](); },
      recover: async () => { log.push('recover'); const v = recovers[Math.min(r++, recovers.length - 1)] ?? null; if (v instanceof Error) throw v; return v; },
      sleep,
      onStatus: (m: string) => log.push(`status:${m.slice(0, 6)}`),
    },
  };
}

describe('끊긴 응답 복구', () => {
  it('정상이면 그대로 돌려주고 복구를 시도하지 않는다', async () => {
    const { d, log } = deps([async () => 'ok']);
    expect(await sendWithRecovery(d)).toBe('ok');
    expect(log).toEqual(['send']);
  });

  it('연결이 끊겼는데 서버에 결과가 있으면 다시 요청하지 않고 그 결과를 쓴다 (횟수 이중 차감 방지)', async () => {
    const { d, log } = deps([async () => { throw lost(); }], [null, '저장된 결과']);
    expect(await sendWithRecovery(d)).toBe('저장된 결과');
    expect(log.filter((x) => x === 'send')).toHaveLength(1);
  });

  it('저장된 결과가 없으면 한 번만 다시 요청한다', async () => {
    const { d, log } = deps([async () => { throw lost(); }, async () => '재요청 성공'], [null]);
    expect(await sendWithRecovery(d)).toBe('재요청 성공');
    expect(log.filter((x) => x === 'send')).toHaveLength(2);
  });

  it('두 번 다 끊기면 포기하고 오류를 그대로 던진다 (무한 재시도 없음)', async () => {
    const { d, log } = deps([async () => { throw lost(); }], [null]);
    await expect(sendWithRecovery(d)).rejects.toMatchObject({ code: 'NETWORK' });
    expect(log.filter((x) => x === 'send')).toHaveLength(2);
    expect(log.filter((x) => x === 'recover')).toHaveLength(4); // 첫 실패 뒤 3번 + 재요청 실패 뒤 1번 (오프라인에서 오래 기다리지 않음)
  });

  it('서버가 오류 페이지(BAD_RESPONSE)를 준 경우도 같은 방식으로 복구한다', async () => {
    const { d } = deps([async () => { throw new ApiError('BAD_RESPONSE', 'html'); }], ['결과']);
    expect(await sendWithRecovery(d)).toBe('결과');
  });

  it('서버가 아직 처리 중(IN_PROGRESS)이면 다시 보내지 않고 결과가 저장될 때까지 기다린다', async () => {
    const { d, log } = deps([async () => { throw new ApiError('IN_PROGRESS', '처리 중'); }], [null, null, null, '늦게 도착한 결과']);
    expect(await sendWithRecovery(d)).toBe('늦게 도착한 결과');
    expect(log.filter((x) => x === 'send')).toHaveLength(1);
  });

  it('처리 중이 계속되면 결과 없이 오류로 끝낸다 (최대 12번 확인)', async () => {
    const { d, log } = deps([async () => { throw new ApiError('IN_PROGRESS', '처리 중'); }], [null]);
    await expect(sendWithRecovery(d)).rejects.toMatchObject({ code: 'IN_PROGRESS' });
    expect(log.filter((x) => x === 'recover')).toHaveLength(12);
  });

  it('이미 끝난 결정(횟수 초과·키 오류 등)은 복구하지 않고 바로 알린다', async () => {
    for (const code of ['LIMIT', 'KEY_INVALID', 'NO_CREDIT', 'BAD_CODE', 'AI_ERROR']) {
      const { d, log } = deps([async () => { throw new ApiError(code, 'x'); }]);
      await expect(sendWithRecovery(d)).rejects.toMatchObject({ code });
      expect(log).toEqual(['send']);
    }
  });

  it('복구 조회 자체가 실패해도(통신 불안) 다음 단계로 넘어간다', async () => {
    const { d } = deps([async () => { throw lost(); }, async () => '재요청 성공'], [new Error('offline')]);
    expect(await sendWithRecovery(d)).toBe('재요청 성공');
  });
});
