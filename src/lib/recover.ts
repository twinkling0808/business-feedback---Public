import { ApiError } from './api';

/** 연결이 끊기거나 서버가 오류 페이지를 준 경우. 서버는 이미 채점을 끝냈을 수 있습니다. */
const LOST = new Set(['NETWORK', 'BAD_RESPONSE']);

export interface RecoverDeps<T> {
  /** 채점 요청을 보냅니다. */
  send: () => Promise<T>;
  /** 서버에 이미 저장된 이번 요청의 결과를 가져옵니다. 없으면 null. */
  recover: () => Promise<T | null>;
  sleep: (ms: number) => Promise<void>;
  onStatus?: (message: string) => void;
}

/**
 * 모바일에서는 앱을 바꾸거나 화면이 꺼지거나 통신이 바뀌면 응답만 사라지는 일이 잦습니다.
 * 이때 서버는 이미 채점해서 학생의 횟수를 썼을 수 있으므로,
 *  1) 먼저 저장된 결과가 있는지 확인하고 (있으면 그대로 보여 줌)
 *  2) 없을 때만 한 번 더 요청합니다. (서버가 같은 학생·과제의 동시 처리를 막아 이중 채점은 없음)
 * 서버가 아직 처리 중(IN_PROGRESS)이면 결과가 저장될 때까지 기다립니다.
 */
export async function sendWithRecovery<T>(deps: RecoverDeps<T>): Promise<T> {
  const { send, recover, sleep, onStatus } = deps;
  let resends = 0;
  for (;;) {
    try {
      return await send();
    } catch (e) {
      if (!(e instanceof ApiError)) throw e;
      const inProgress = e.code === 'IN_PROGRESS';
      if (!inProgress && !LOST.has(e.code)) throw e;

      onStatus?.(inProgress ? '이전 요청의 결과를 기다리는 중입니다…' : '연결이 끊겨 결과를 확인하는 중입니다…');
      const checks = inProgress ? 12 : resends >= 1 ? 1 : 3;
      for (let i = 0; i < checks; i++) {
        await sleep(inProgress ? 5000 : i === 0 ? 2500 : 5000);
        const found = await recover().catch(() => null);
        if (found) return found;
      }
      if (inProgress || resends >= 1) throw e;
      resends++;
      onStatus?.('연결이 불안정해 한 번 더 요청합니다…');
    }
  }
}
