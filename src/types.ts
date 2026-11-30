export type KeyMode = 'professor' | 'student' | 'either';
export type FeedbackStyle = 'questions' | 'hints' | 'direct';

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
  criteria: Criterion[];
  rubricVersion: number;
  sheetName: string;
  sheets: SheetRef[];
  updatedAt: string;
}

/** 학생에게 내려주는 과제 정보 (비공개 항목의 세부 기준은 비어 있음) */
export interface PublicAssignment {
  id: string;
  name: string;
  description: string;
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
  hourlyLimit: number;
  temperature: number | null;
  maxTokens: number;
}

export interface SecretsInfo {
  hasApiKey: boolean;
  apiKeyTail: string;
  accessCode: string;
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
