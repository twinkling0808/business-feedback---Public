export type KeyMode = 'professor' | 'student' | 'either';
export type FeedbackStyle = 'questions' | 'hints' | 'direct';
export type StoreMode = 'full' | 'scores';

export interface Level {
  label: string;
  description: string;
}

export interface Criterion {
  id: string;
  name: string;
  maxScore: number;
  /** 평가 관점 */
  description: string;
  /** 수준별(우수/양호/…) 서술 기준 */
  levels: Level[];
  /** 감점·유의사항 */
  penalty: string;
  visibleToStudent: boolean;
}

export interface SheetRef {
  name: string;
  version: number;
}

export interface Assignment {
  id: string;
  name: string;
  description: string;
  active: boolean;
  specialInstruction: string;
  /** 학생이 이 과제를 고르면 보이는 짧은 안내 (AI 프롬프트에는 들어가지 않음) */
  studentNotice: string;
  criteria: Criterion[];
  rubricVersion: number;
  sheetName: string;
  sheets: SheetRef[];
  updatedAt: string;
  /** 관리자 화면에서만: 지금까지 쌓인 피드백 기록 수 */
  recordCount?: number;
}

/** 학생에게 내려주는 과제 정보 (비공개 항목의 세부 기준은 비어 있음) */
export interface PublicAssignment {
  id: string;
  name: string;
  description: string;
  studentNotice?: string;
  criteria: Pick<Criterion, 'id' | 'name' | 'maxScore' | 'description' | 'levels'>[];
}

export interface Persona {
  preset: string;
  role: string;
  tone: string;
  strictness: number;
  feedbackStyle: FeedbackStyle;
  allowModelAnswer: boolean;
  maxIssues: number;
  language: string;
  custom: string;
}

export interface Settings {
  siteTitle: string;
  persona: Persona;
  commonInstruction: string;
  keyMode: KeyMode;
  model: string;
  /** 과제당 학생별 피드백 횟수 (0 = 제한 없음) */
  maxAttempts: number;
  storeMode: StoreMode;
  temperature: number | null;
  maxTokens: number;
  /** 교수자 키의 남은 크레딧이 이 값 이하이면 학생 본인 키를 요구 (0 = 사용 안 함) */
  creditFloor: number;
  /** true 이면 학생의 입장·피드백 요청을 막음 (교수자 화면·일괄 채점은 그대로) */
  closed: boolean;
  /** 이 시각(ISO 8601) 이후에는 자동으로 닫힘 ('' = 사용 안 함) */
  closeAt: string;
  /** 닫혔을 때 학생에게 보일 안내 ('' = 기본 문구) */
  closedMessage: string;
}

export interface SecretsInfo {
  hasApiKey: boolean;
  apiKeyTail: string;
  accessCode: string;
}

export interface LoginData {
  keyMode: KeyMode;
  /** 교수자 크레딧이 기준 이하라서 학생 본인 키를 요구 중인지 */
  creditLow?: boolean;
  siteTitle: string;
  maxAttempts: number;
  storeMode: StoreMode;
  assignments: PublicAssignment[];
  /** 과제 id → 이 학생이 이미 받은 피드백 횟수 */
  usage: Record<string, number>;
}

export interface StudentInfo {
  studentId: string;
  studentName: string;
  accessCode: string;
  apiKey: string;
}

export interface CriterionResult {
  id: string;
  name: string;
  maxScore: number;
  score: number | null;
  comment: string;
}

export interface FeedbackResult {
  assignmentName: string;
  totalScore: number;
  maxScore: number;
  scoreIncomplete: boolean;
  overall: string;
  strengths: string[];
  improvements: string[];
  criteria: CriterionResult[];
  feedbackText: string;
}

export interface HistoryItem {
  id: string;
  type: 'user' | 'ai' | 'error';
  text: string;
  result?: FeedbackResult;
  attempt?: number;
  timestamp: string;
  /** 연결이 끊긴 오류일 때: 서버에 저장된 결과를 다시 불러오기 위한 정보 */
  recoverFor?: { assignmentId: string; requestId: string };
}

export interface SubmissionTable {
  sheetName: string;
  sheets: SheetRef[];
  headers: string[];
  rows: string[][];
}

export interface PreparedImage {
  mimeType: string;
  data: string;
}
