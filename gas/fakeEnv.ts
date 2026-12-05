import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createFakeServices } from './fakeServices';

/** Code.gs 를 구글 없이 실행해 볼 수 있게 해 주는 테스트 환경 (AI 응답은 테스트가 미리 지정) */
export interface GatewayCall { url: string; payload?: Record<string, unknown>; auth?: string }
export type GatewayReply = { code: number; body: unknown };
type Scripted = GatewayReply | ((payload: Record<string, any> | undefined) => GatewayReply);

export function createEnv() {
  const calls: GatewayCall[] = [];
  const replies: Scripted[] = [];
  const reply = (code: number, body: unknown) => replies.push({ code, body });
  const replyWith = (fn: (payload: Record<string, any> | undefined) => GatewayReply) => replies.push(fn);

  const { services, props, cache, ss } = createFakeServices(
    { ADMIN_PASSWORD: 'admin-pass-1', ACCESS_CODE: 'class2025', MINDLOGIC_API_KEY: 'prof-key-1234567890' },
    (url, opts) => {
      const payload = opts.payload ? JSON.parse(opts.payload) : undefined;
      calls.push({ url, payload, auth: opts.headers?.Authorization });
      const next = replies.shift();
      const r = typeof next === 'function' ? next(payload) : (next ?? { code: 500, body: 'no scripted reply' });
      return { getResponseCode: () => r.code, getContentText: () => (typeof r.body === 'string' ? r.body : JSON.stringify(r.body)) };
    },
  );
  // 크레딧 잔여량 조회를 기본으로 건너뜁니다(기억된 값 'x' = 읽을 수 없음). 잔여량 기능을 시험하는 테스트만 이 값을 지우거나 바꿉니다.
  cache.credit_remaining = 'x';
  // 테스트에서는 시각이 고정되어야 비교하기 쉽습니다.
  (services.Utilities as Record<string, unknown>).formatDate = () => '2026-03-02 10:00:00';

  const ctx: Record<string, unknown> = { console, ...services };
  vm.createContext(ctx);
  vm.runInContext(readFileSync(new URL('./Code.gs', import.meta.url), 'utf8'), ctx);

  const post = (body: Record<string, unknown>) => {
    const out = (ctx.doPost as (e: unknown) => { getContent(): string })({ postData: { contents: JSON.stringify(body) } });
    return JSON.parse(out.getContent()) as Record<string, any>;
  };
  return { ctx, props, cache, ss, calls, reply, replyWith, post };
}

export const llm = (content: unknown) => ({ choices: [{ message: { content: typeof content === 'string' ? content : JSON.stringify(content) } }] });
