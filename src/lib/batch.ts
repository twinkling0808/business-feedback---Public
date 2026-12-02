/** 일괄 채점에서 쓰는 순수 함수들 (화면과 분리해서 테스트합니다). */

export const MAX_BATCH_FILES = 300;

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
export function parseStudentFromFilename(filename: string, extraStopWords: Iterable<string> = []): ParsedName {
  const extra = new Set([...extraStopWords].map((w) => w.toLowerCase()));
  const base = filename.replace(/\.[^./\\]+$/, '').normalize('NFC');
  // 숫자 덩어리가 여럿이면(예: "[2024] 20241234") 가장 긴 것을 학번으로 봅니다.
  const idMatch = (base.match(/\d{3,20}/g) ?? []).reduce<string | null>((best, cur) => (best === null || cur.length > best.length ? cur : best), null);
  const studentId = idMatch ?? '';
  const rest = idMatch ? base.replace(idMatch, ' ') : base;
  const tokens = rest.split(/[\s_\-.,()[\]{}·]+/).filter((t) => t && !/^\d+$/.test(t) && !STOP_WORDS.has(t.toLowerCase()) && !extra.has(t.toLowerCase()));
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


/* ───────────── 과제 자동 인식 ───────────── */

export interface AssignmentLite {
  id: string;
  name: string;
}

const SPLIT = /[\s_\-.,()[\]{}·/:]+/;

function normalizeName(s: string): string {
  return s.normalize('NFC').toLowerCase();
}

function tokensOf(name: string): string[] {
  return normalizeName(name).split(SPLIT).filter((t) => t.length >= 2);
}

/** 과제 이름에서 나온 모든 단어. 학생 이름으로 잘못 읽지 않도록 제외할 때 씁니다. */
export function assignmentWords(assignments: AssignmentLite[]): string[] {
  return [...new Set(assignments.flatMap((a) => tokensOf(a.name)))];
}

/** 단어가 들어 있는지 확인합니다. "1주차"가 "11주차" 안에서 잘못 찾아지지 않게 숫자 경계를 봅니다. */
function containsToken(haystack: string, token: string): boolean {
  let from = 0;
  for (;;) {
    const i = haystack.indexOf(token, from);
    if (i < 0) return false;
    const before = haystack[i - 1];
    const after = haystack[i + token.length];
    const badStart = /^\d/.test(token) && before !== undefined && /\d/.test(before);
    const badEnd = /\d$/.test(token) && after !== undefined && /\d/.test(after);
    if (!badStart && !badEnd) return true;
    from = i + 1;
  }
}

/**
 * 파일명에 들어 있는 과제 이름(또는 그 단어)으로 과제를 알아냅니다.
 * - 과제 이름 전체가 들어 있으면 가장 확실한 것으로 봅니다.
 * - 아니면 과제 이름의 단어가 몇 개 들어 있는지 세되, 여러 과제 이름에 공통으로 나오는 단어("보고서" 등)는 무시합니다.
 * - 가장 높은 후보가 하나뿐일 때만 정하고, 애매하면 null (교수자가 직접 고르게 함).
 */
export function detectAssignment(filename: string, assignments: AssignmentLite[]): string | null {
  const base = normalizeName(filename.replace(/\.[^./\\]+$/, ''));
  if (!base || assignments.length === 0) return null;
  const squashed = base.replace(SPLIT, '');
  const owners = new Map<string, number>();
  for (const a of assignments) for (const t of new Set(tokensOf(a.name))) owners.set(t, (owners.get(t) ?? 0) + 1);

  const scored = assignments.map((a) => {
    const full = normalizeName(a.name).replace(SPLIT, '');
    if (full.length >= 2 && squashed.includes(full)) return { id: a.id, score: 1000 + full.length };
    const hits = [...new Set(tokensOf(a.name))].filter((t) => owners.get(t) === 1 && containsToken(base, t));
    return { id: a.id, score: hits.reduce((n, t) => n + t.length, 0) };
  });
  const best = Math.max(...scored.map((x) => x.score));
  if (best <= 0) return null;
  const top = scored.filter((x) => x.score === best);
  return top.length === 1 ? top[0].id : null;
}

/* ───────────── 같은 학생·같은 과제의 여러 파일 ───────────── */

/** 파일명으로 짐작하는 "더 나중(최종) 버전" 점수. 클수록 최신으로 봅니다. */
export function versionScore(filename: string): number {
  const base = normalizeName(filename.replace(/\.[^./\\]+$/, ''));
  let score = 0;
  if (/최종|final/.test(base)) score += 3;
  if (/수정|재제출|보완|revised|\brev\b/.test(base)) score += 2;
  if (/초안|draft|\bold\b|이전|복사본|\bcopy\b/.test(base)) score -= 2;
  const v = base.match(/(?:^|[^a-z0-9])v(\d{1,2})(?!\d)/);
  if (v) score += Number(v[1]);
  const dup = base.match(/\((\d{1,2})\)\s*$/); // "파일 (2).pdf" 처럼 중복 다운로드된 파일
  if (dup) score += Number(dup[1]);
  return score;
}

/** 같은 내용이면 글자를 직접 읽을 수 있는 형식이 더 정확합니다. (txt > pdf > 이미지) */
export function formatRank(filename: string): number {
  const ext = (filename.split('.').pop() ?? '').toLowerCase();
  if (ext === 'txt') return 3;
  if (ext === 'pdf') return 2;
  if (['png', 'jpg', 'jpeg', 'webp'].includes(ext)) return 1;
  return 0;
}

export interface PlanInput {
  key: string;
  name: string;
  lastModified: number;
  studentId: string;
  studentName: string;
  assignmentId: string;
  /** 교수자가 직접 정한 채점 여부. 없으면 자동 규칙을 따릅니다. */
  forceInclude?: boolean;
}

export interface PlanRow {
  /** 학번·이름이 올바른가 */
  valid: boolean;
  /** 과제가 정해졌는가 */
  assigned: boolean;
  /** 같은 학생·같은 과제의 파일 수 */
  groupSize: number;
  /** 같은 학생·같은 과제 파일 중 가장 최신으로 보이는 것 */
  primary: boolean;
  /** 최종적으로 채점할지 */
  include: boolean;
}

/**
 * 같은 학생이 같은 과제에 여러 파일(수정본, 다른 형식)을 냈을 때 하나만 채점하도록 정합니다.
 * 우선순위: 파일명의 버전 표시(최종·수정·v2) → 수정 시각 → 형식(txt>pdf>이미지) → 파일명.
 * 다른 과제의 파일은 같은 학생이어도 각각 채점합니다. 교수자가 줄마다 바꿀 수 있습니다.
 */
export function planRows(inputs: PlanInput[]): Map<string, PlanRow> {
  const out = new Map<string, PlanRow>();
  const groups = new Map<string, PlanInput[]>();
  for (const r of inputs) {
    const valid = isValidStudent(r.studentId, r.studentName);
    const assigned = !!r.assignmentId;
    out.set(r.key, { valid, assigned, groupSize: 1, primary: true, include: false });
    if (valid && assigned) {
      const k = `${r.studentId}|${r.assignmentId}`;
      groups.set(k, [...(groups.get(k) ?? []), r]);
    }
  }
  for (const list of groups.values()) {
    const ranked = [...list].sort(
      (a, b) =>
        versionScore(b.name) - versionScore(a.name) ||
        b.lastModified - a.lastModified ||
        formatRank(b.name) - formatRank(a.name) ||
        b.name.localeCompare(a.name, 'ko'),
    );
    ranked.forEach((r, i) => {
      const row = out.get(r.key)!;
      row.groupSize = list.length;
      row.primary = i === 0;
    });
  }
  for (const r of inputs) {
    const row = out.get(r.key)!;
    row.include = row.valid && row.assigned && (r.forceInclude ?? row.primary);
  }
  return out;
}
