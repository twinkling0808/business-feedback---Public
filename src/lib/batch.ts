/** 일괄 채점에서 쓰는 순수 함수들 (화면과 분리해서 테스트합니다). */

export const MAX_BATCH_FILES = 100;

/** 이름 칸에 들어가면 안 되는, 파일명에 흔한 단어 */
const STOP_WORDS = new Set([
  '과제', '과제물', '최종', '최종본', '제출', '제출본', '보고서', '수정', '수정본', '리포트', '레포트', '결과', '결과물', '초안', '완성', '파일',
  'final', 'report', 'hw', 'assignment', 'copy', 'scan', 'scanned', 'img', 'image', 'doc', 'document', 'page', 'untitled', 'new',
]);

export interface ParsedName {
  studentId: string;
  studentName: string;
}

/**
 * 파일명에서 학번(숫자 3~20자리)과 이름을 추정합니다.
 *  "20241234_홍길동.pdf", "홍길동(20241234).pdf", "20241234 홍길동 최종.pdf" 모두 지원합니다.
 * 못 찾은 값은 빈 문자열로 두고, 화면에서 교수자가 직접 고칠 수 있습니다.
 */
export function parseStudentFromFilename(filename: string): ParsedName {
  const base = filename.replace(/\.[^./\\]+$/, '').normalize('NFC');
  // 숫자 덩어리가 여럿이면(예: "[2024] 20241234") 가장 긴 것을 학번으로 봅니다.
  const idMatch = (base.match(/\d{3,20}/g) ?? []).reduce<string | null>((best, cur) => (best === null || cur.length > best.length ? cur : best), null);
  const studentId = idMatch ?? '';
  const rest = idMatch ? base.replace(idMatch, ' ') : base;
  const tokens = rest.split(/[\s_\-.,()[\]{}·]+/).filter((t) => t && !/^\d+$/.test(t) && !STOP_WORDS.has(t.toLowerCase()));
  const hangul = tokens.find((t) => /^[가-힣]{2,5}$/.test(t));
  const studentName = hangul ?? tokens.find((t) => /^[A-Za-z가-힣]{1,20}$/.test(t)) ?? '';
  return { studentId, studentName };
}

export function isValidStudent(studentId: string, studentName: string): boolean {
  return /^\d{3,20}$/.test(studentId) && studentName.trim().length > 0 && studentName.trim().length <= 30;
}

/** 같은 학번이 두 번 이상 나오는 학번 목록 */
export function duplicateIds(ids: string[]): Set<string> {
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const id of ids) {
    if (!id) continue;
    if (seen.has(id)) dup.add(id);
    seen.add(id);
  }
  return dup;
}

/**
 * 항목을 최대 `concurrency`개씩 동시에 처리합니다. `shouldStop()` 이 true 가 되면
 * 새 항목은 시작하지 않고(이미 시작한 것은 끝까지 진행) 돌아옵니다.
 * worker 가 던진 오류는 호출한 쪽이 처리해야 합니다.
 */
export async function runPool<T>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<void>,
  shouldStop: () => boolean = () => false,
): Promise<void> {
  let next = 0;
  const lane = async () => {
    while (!shouldStop()) {
      const i = next++;
      if (i >= items.length) return;
      await worker(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, items.length)) }, lane));
}

/** 이 오류 코드가 나오면 나머지 파일도 모두 실패하므로 일괄 채점을 멈춥니다. */
export const FATAL_CODES = new Set(['BAD_PASSWORD', 'LOCKED', 'NOT_CONFIGURED', 'KEY_INVALID', 'KEY_FORBIDDEN', 'NO_CREDIT', 'NO_ASSIGNMENT', 'NO_BACKEND', 'NETWORK']);
