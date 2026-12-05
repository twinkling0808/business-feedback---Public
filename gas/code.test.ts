import { beforeEach, describe, expect, it } from 'vitest';
import { createEnv, llm } from './fakeEnv';

const rubric = () => ({
  name: '1주차 보고서',
  description: '보고서를 작성하세요',
  active: true,
  specialInstruction: '서론을 특히 보세요',
  criteria: [
    { id: 'c1', name: '논리적 구성', maxScore: 20, description: '주장과 근거', levels: [{ label: '우수', description: '일관됨' }], penalty: '근거 없으면 최대 8점', visibleToStudent: true },
    { id: 'c2', name: '문장 표현', maxScore: 30, description: '', levels: [], penalty: '', visibleToStudent: false },
  ],
});

const admin = { password: 'admin-pass-1' };
const student = { accessCode: 'class2025', studentId: '20241234', studentName: '홍길동' };

describe('GAS 백엔드', () => {
  let env: ReturnType<typeof createEnv>;
  beforeEach(() => { env = createEnv(); });

  async function saveRubric(extra: Record<string, unknown> = {}) {
    const res = env.post({ action: 'adminSaveAssignment', ...admin, assignment: { ...rubric(), ...extra } });
    expect(res.ok).toBe(true);
    return res.assignment as Record<string, any>;
  }

  describe('인증', () => {
    it('관리자 비밀번호가 틀리면 거부하고, 10번 틀리면 잠근다', () => {
      expect(env.post({ action: 'adminLogin', password: 'x' })).toMatchObject({ ok: false, code: 'BAD_PASSWORD' });
      for (let i = 0; i < 9; i++) env.post({ action: 'adminLogin', password: 'x' });
      expect(env.post({ action: 'adminLogin', ...admin })).toMatchObject({ ok: false, code: 'LOCKED' });
    });

    it('올바른 비밀번호면 설정·과제·키 상태를 돌려주되 키 값은 노출하지 않는다', () => {
      const res = env.post({ action: 'adminLogin', ...admin });
      expect(res.ok).toBe(true);
      expect(res.secrets).toEqual({ hasApiKey: true, apiKeyTail: '7890', accessCode: 'class2025' });
      expect(JSON.stringify(res)).not.toContain('prof-key-1234567890');
      expect(res.settings.persona.role).toContain('AI 학습 조교');
    });

    it('비밀번호가 설정되지 않았으면 모두 거부한다', () => {
      delete env.props.ADMIN_PASSWORD;
      expect(env.post({ action: 'adminLogin', password: '' })).toMatchObject({ ok: false, code: 'NOT_CONFIGURED' });
    });

    it('수강 코드가 틀리면 학생 요청을 거부한다', () => {
      expect(env.post({ action: 'login', ...student, accessCode: 'nope' })).toMatchObject({ ok: false, code: 'BAD_CODE' });
      expect(env.post({ action: 'feedback', ...student, accessCode: '', assignmentId: 'x', text: 'a'.repeat(20) })).toMatchObject({ ok: false, code: 'BAD_CODE' });
    });

    it('알 수 없는 action은 거부한다', () => {
      expect(env.post({ action: 'dropEverything' })).toMatchObject({ ok: false, code: 'BAD_ACTION' });
    });
  });

  describe('과제·루브릭·시트 탭', () => {
    it('과제를 저장하면 과제 전용 탭과 항목별 점수 열이 생긴다', async () => {
      const a = await saveRubric();
      expect(a.sheetName).toBe('1주차 보고서');
      const sh = env.ss.getSheetByName('1주차 보고서')!;
      expect(sh.data[0]).toEqual(['요청시각', '학번', '이름', '회차', '총점', '만점', '논리적 구성 (20)', '문장 표현 (30)', '종합 피드백', '항목별 피드백', '개선 요청', '요청 원문', '모델', '루브릭 버전']);
    });

    it('기본 과제·루브릭이 하나도 없는 상태로 시작한다', () => {
      const res = env.post({ action: 'adminLogin', ...admin });
      expect(res.assignments).toEqual([]);
      expect(env.post({ action: 'login', ...student }).assignments).toEqual([]);
    });

    it('항목 수 제한 없이 저장되고 열이 항목 수만큼 만들어진다', async () => {
      const criteria = Array.from({ length: 9 }, (_, i) => ({ name: `항목${i + 1}`, maxScore: 10 }));
      const a = await saveRubric({ name: '긴 루브릭', criteria });
      expect(a.criteria).toHaveLength(9);
      expect(env.ss.getSheetByName('긴 루브릭')!.data[0].slice(6, 15)).toEqual(criteria.map((c) => `${c.name} (10)`));
    });

    it('소수 배점도 저장되고 만점 합계·시트 머리글에 그대로 반영된다', async () => {
      const a = await saveRubric({ name: '소수 과제', criteria: [{ name: 'A', maxScore: 2.5 }, { name: 'B', maxScore: 0.5 }, { name: 'C', maxScore: 7 }] });
      expect(a.criteria.map((c: any) => c.maxScore)).toEqual([2.5, 0.5, 7]);
      expect(env.ss.getSheetByName('소수 과제')!.data[0].slice(6, 9)).toEqual(['A (2.5)', 'B (0.5)', 'C (7)']);
    });

    it('배점이 0 이하이거나 숫자가 아니면 거부한다 (소수는 둘째 자리까지)', async () => {
      const bad = (maxScore: unknown) => env.post({ action: 'adminSaveAssignment', ...admin, assignment: { ...rubric(), criteria: [{ name: 'x', maxScore }] } });
      for (const v of [0, -1, 0.004, 'abc', 1001, null]) expect(bad(v)).toMatchObject({ ok: false, code: 'BAD_INPUT' });
      const ok = bad(0.126);
      expect(ok.ok).toBe(true);
      expect(ok.assignment.criteria[0].maxScore).toBe(0.13);
    });

    it('항목 id가 없거나 겹치면 서버가 새로 만든다', async () => {
      const a = await saveRubric({ criteria: [{ name: 'A', maxScore: 5 }, { name: 'B', maxScore: 5 }, { id: 'same', name: 'C', maxScore: 5 }, { id: 'same', name: 'D', maxScore: 5 }] });
      const ids = a.criteria.map((c: { id: string }) => c.id);
      expect(new Set(ids).size).toBe(4);
    });

    it('잘못된 입력은 저장하지 않는다', () => {
      const bad = (assignment: unknown) => env.post({ action: 'adminSaveAssignment', ...admin, assignment });
      expect(bad({ ...rubric(), name: ' ' })).toMatchObject({ ok: false, code: 'BAD_INPUT' });
      expect(bad({ ...rubric(), criteria: [] })).toMatchObject({ ok: false, code: 'BAD_INPUT' });
      expect(bad({ ...rubric(), criteria: [{ name: 'x', maxScore: 0 }] })).toMatchObject({ ok: false, code: 'BAD_INPUT' });
      expect(bad({ ...rubric(), criteria: [{ name: '', maxScore: 5 }] })).toMatchObject({ ok: false, code: 'BAD_INPUT' });
    });

    it('시트 탭 이름의 금지 문자를 치환하고, 이름이 겹치면 번호를 붙인다', async () => {
      const a = await saveRubric({ name: '1/2주차: 보고서?' });
      expect(a.sheetName).toBe('1 2주차 보고서');
      const b = await saveRubric({ name: '1/2주차: 보고서?' });
      expect(b.sheetName).toBe('1 2주차 보고서 (2)');
    });

    it('설정용 시트(_로 시작) 이름과 겹치지 않는다', async () => {
      const a = await saveRubric({ name: '_설정' });
      expect(a.sheetName).not.toBe('_설정');
    });

    it('이름만 바꾸면 같은 탭 이름이 바뀌고 새 탭은 생기지 않는다', async () => {
      const a = await saveRubric();
      const before = env.ss.sheets.length;
      const b = env.post({ action: 'adminSaveAssignment', ...admin, assignment: { ...a, name: '1주차 최종 보고서' } }).assignment;
      expect(b.sheetName).toBe('1주차 최종 보고서');
      expect(env.ss.sheets.length).toBe(before);
    });

    it('제출 기록이 없을 때 항목을 바꾸면 같은 탭의 머리글만 바뀐다', async () => {
      const a = await saveRubric();
      const before = env.ss.sheets.length;
      const next = env.post({ action: 'adminSaveAssignment', ...admin, assignment: { ...a, criteria: [...a.criteria, { name: '새 항목', maxScore: 10 }] } }).assignment;
      expect(next.rubricVersion).toBe(1);
      expect(next.sheetName).toBe(a.sheetName);
      expect(env.ss.sheets.length).toBe(before);
      expect(env.ss.getSheetByName(a.sheetName)!.data[0]).toContain('새 항목 (10)');
    });

    it('제출 기록이 있을 때 항목을 바꾸면 기록을 보존하고 새 버전 탭을 만든다', async () => {
      const a = await saveRubric();
      env.reply(200, llm({ unreadable: false, overall: 'ok', strengths: [], improvements: [], criteria: [{ id: 'c1', score: 10, comment: '' }, { id: 'c2', score: 10, comment: '' }] }));
      expect(env.post({ action: 'feedback', ...student, assignmentId: a.id, text: '충분히 긴 제출 문서입니다.' }).ok).toBe(true);

      const next = env.post({ action: 'adminSaveAssignment', ...admin, assignment: { ...a, criteria: [{ ...a.criteria[0], maxScore: 40 }, a.criteria[1]] } }).assignment;
      expect(next.rubricVersion).toBe(2);
      expect(next.sheetName).toBe('1주차 보고서 v2');
      expect(next.sheets.map((s: { name: string }) => s.name)).toEqual(['1주차 보고서', '1주차 보고서 v2']);
      expect(env.ss.getSheetByName('1주차 보고서')!.data).toHaveLength(2); // 기존 제출 보존
      expect(env.ss.getSheetByName('1주차 보고서 v2')!.data[0]).toContain('논리적 구성 (40)');
    });

    it('설명만 고치면 새 탭이 생기지 않는다', async () => {
      const a = await saveRubric();
      const before = env.ss.sheets.length;
      const next = env.post({ action: 'adminSaveAssignment', ...admin, assignment: { ...a, description: '바뀐 설명', criteria: a.criteria.map((c: any) => ({ ...c, description: '바뀜' })) } }).assignment;
      expect(next.rubricVersion).toBe(1);
      expect(env.ss.sheets.length).toBe(before);
    });

    it('학생에게는 활성 과제만, 비공개 항목은 세부 기준 없이 내려준다', async () => {
      await saveRubric();
      await saveRubric({ name: '숨김 과제', active: false });
      const res = env.post({ action: 'login', ...student });
      expect(res.assignments).toHaveLength(1);
      const [c1, c2] = res.assignments[0].criteria;
      expect(c1.description).toBe('주장과 근거');
      expect(c2).toMatchObject({ name: '문장 표현', maxScore: 30, description: '', levels: [] });
      expect(JSON.stringify(res)).not.toContain('근거 없으면 최대 8점'); // 감점 규칙은 학생에게 안 보임
    });

    describe('학생용 안내(studentNotice)', () => {
      it('저장한 안내가 학생 화면용 과제 정보와 관리자 목록에 나오고, AI 프롬프트에는 들어가지 않는다', async () => {
        const a = await saveRubric({ studentNotice: '  구글폼 화면 캡처와 초청장 PDF를 함께 올리세요.\n(파일은 여러 개 가능)  ' });
        expect(a.studentNotice).toBe('구글폼 화면 캡처와 초청장 PDF를 함께 올리세요.\n(파일은 여러 개 가능)');
        expect(env.post({ action: 'login', ...student }).assignments[0].studentNotice).toContain('초청장 PDF');
        expect(env.post({ action: 'assignments', ...student }).assignments[0].studentNotice).toContain('구글폼');
        expect(env.post({ action: 'adminLogin', ...admin }).assignments[0].studentNotice).toContain('구글폼');
        env.reply(200, llm({ unreadable: false, overall: '', strengths: [], improvements: [], criteria: [{ id: 'c1', score: 1, comment: '' }, { id: 'c2', score: 1, comment: '' }] }));
        env.post({ action: 'feedback', ...student, assignmentId: a.id, text: '충분히 긴 제출 문서입니다.' });
        expect(JSON.stringify(env.calls[0].payload)).not.toContain('초청장');
      });

      it('500자까지만 저장하고, 안내를 지우면 비운다', async () => {
        const a = await saveRubric({ studentNotice: '가'.repeat(900) });
        expect(a.studentNotice).toHaveLength(500);
        const res = env.post({ action: 'adminSaveAssignment', ...admin, assignment: { ...rubric(), id: a.id, studentNotice: '' } });
        expect(res.assignment.studentNotice).toBe('');
        expect(env.post({ action: 'login', ...student }).assignments[0].studentNotice).toBe('');
      });

      it('안내 칸이 생기기 전에 만든 과제(10칸 행)도 안내 없이 정상으로 읽고, 머리글 칸을 채운다', async () => {
        const a = await saveRubric();
        const sh = env.ss.getSheetByName('_과제')!;
        (sh.data as unknown[][]).forEach((row) => { row.length = 10; }); // 예전 시트 모양으로 되돌림
        expect(env.post({ action: 'login', ...student }).assignments[0]).toMatchObject({ id: a.id, studentNotice: '' });
        env.post({ action: 'adminSaveAssignment', ...admin, assignment: { ...rubric(), id: a.id, studentNotice: '새 안내' } });
        expect(sh.data[0][10]).toBe('studentNotice');
        expect(env.post({ action: 'login', ...student }).assignments[0].studentNotice).toBe('새 안내');
      });
    });
  });

  describe('사이트 닫기 (스위치·마감 일시)', () => {
    const save = (settings: Record<string, unknown>) => env.post({ action: 'adminSaveSettings', ...admin, settings });
    const submit = (a: string) => env.post({ action: 'feedback', ...student, assignmentId: a, text: '충분히 긴 제출 문서입니다.' });
    const goodReply = () => llm({ unreadable: false, overall: '좋음', strengths: [], improvements: [], criteria: [{ id: 'c1', score: 10, comment: '' }, { id: 'c2', score: 10, comment: '' }] });

    it('기본은 열려 있고, 스위치를 켜면 입장·과제 목록·피드백 요청이 모두 막히며 안내 문구가 나온다', async () => {
      const a = await saveRubric();
      expect(env.post({ action: 'publicInfo' })).toMatchObject({ closed: false, closedMessage: '' });
      save({ closed: true });
      expect(env.post({ action: 'publicInfo' })).toMatchObject({ closed: true, closedMessage: '과제 피드백 기간이 끝났습니다.' });
      for (const res of [env.post({ action: 'login', ...student }), env.post({ action: 'assignments', ...student }), submit(a.id)]) {
        expect(res).toMatchObject({ ok: false, code: 'SITE_CLOSED', message: '과제 피드백 기간이 끝났습니다.' });
      }
      expect(env.calls).toHaveLength(0); // AI 호출 없음
    });

    it('교수자가 정한 안내 문구를 보여 주고, 다시 열면 원래대로 동작한다', async () => {
      const a = await saveRubric();
      save({ closed: true, closedMessage: '  학기가 끝나 닫았습니다.  ' });
      expect(env.post({ action: 'login', ...student })).toMatchObject({ code: 'SITE_CLOSED', message: '학기가 끝나 닫았습니다.' });
      save({ closed: false });
      expect(env.post({ action: 'login', ...student })).toMatchObject({ ok: true });
      env.reply(200, goodReply());
      expect(submit(a.id).ok).toBe(true);
    });

    it('수강 코드가 틀린 요청은 닫혀 있어도 코드 오류로 먼저 거부한다 (닫힘 여부를 알려 주지 않음)', () => {
      save({ closed: true });
      expect(env.post({ action: 'login', ...student, accessCode: 'wrong' })).toMatchObject({ code: 'BAD_CODE' });
    });

    it('마감 일시가 지나면 자동으로 닫히고, 아직 오지 않았으면 열려 있으며 마감 시각을 알려 준다', () => {
      save({ closeAt: '2000-01-01T00:00:00Z' });
      expect(env.post({ action: 'login', ...student })).toMatchObject({ code: 'SITE_CLOSED' });
      expect(env.post({ action: 'publicInfo' })).toMatchObject({ closed: true });
      save({ closeAt: '2999-01-01T00:00:00Z' });
      expect(env.post({ action: 'login', ...student }).ok).toBe(true);
      expect(env.post({ action: 'publicInfo' })).toMatchObject({ closed: false, closeAt: '2999-01-01T00:00:00.000Z' });
    });

    it('읽을 수 없는 마감 일시는 사용하지 않는 것으로 저장하고, 마감 일시를 지울 수 있다', () => {
      expect(save({ closeAt: '아무 날짜' }).settings.closeAt).toBe('');
      expect(save({ closeAt: '2999-01-01T00:00:00Z' }).settings.closeAt).toBe('2999-01-01T00:00:00.000Z');
      expect(save({ closeAt: '' }).settings.closeAt).toBe('');
    });

    it('닫혀 있어도 교수자 화면·일괄 채점·저장된 결과 불러오기는 동작한다', async () => {
      const a = await saveRubric();
      save({ closed: true });
      expect(env.post({ action: 'adminLogin', ...admin }).ok).toBe(true);
      expect(env.post({ action: 'lastResult', ...student, assignmentId: a.id, requestId: 'req-12345678' })).toMatchObject({ ok: true, found: false });
      env.reply(200, goodReply());
      expect(env.post({ action: 'adminGrade', ...admin, assignmentId: a.id, studentId: '20240001', studentName: '김가나', text: '충분히 긴 제출 문서입니다.', label: 'a.txt' }).ok).toBe(true);
    });
  });

  describe('과제 순서 바꾸기 (adminMoveAssignment)', () => {
    async function three() {
      const a = await saveRubric({ name: '가 과제' });
      const b = await saveRubric({ name: '나 과제' });
      const c = await saveRubric({ name: '다 과제' });
      return [a.id, b.id, c.id] as string[];
    }
    const order = () => (env.post({ action: 'adminLogin', ...admin }).assignments as Record<string, any>[]).map((a) => a.name);
    const studentOrder = () => (env.post({ action: 'login', ...student }).assignments as Record<string, any>[]).map((a) => a.name);
    const move = (assignmentId: string, direction: string) => env.post({ action: 'adminMoveAssignment', ...admin, assignmentId, direction });

    it('위·아래로 한 칸씩, 맨 위·맨 아래로 옮기고, 학생 화면 순서도 따라 바뀐다', async () => {
      const [a, b, c] = await three();
      expect(order()).toEqual(['가 과제', '나 과제', '다 과제']);
      expect(move(c, 'up').assignments.map((x: any) => x.name)).toEqual(['가 과제', '다 과제', '나 과제']);
      expect(studentOrder()).toEqual(['가 과제', '다 과제', '나 과제']);
      move(a, 'down');
      expect(order()).toEqual(['다 과제', '가 과제', '나 과제']);
      move(b, 'top');
      expect(order()).toEqual(['나 과제', '다 과제', '가 과제']);
      move(b, 'bottom');
      expect(order()).toEqual(['다 과제', '가 과제', '나 과제']);
      expect(studentOrder()).toEqual(['다 과제', '가 과제', '나 과제']);
    });

    it('이미 끝에 있으면 그대로 두고, 순서를 바꿔도 내용·시트 탭은 그대로다', async () => {
      const [a, , c] = await three();
      const before = JSON.stringify(env.post({ action: 'adminLogin', ...admin }).assignments);
      expect(move(a, 'up').ok).toBe(true);
      expect(move(a, 'top').ok).toBe(true);
      expect(move(c, 'down').ok).toBe(true);
      expect(move(c, 'bottom').ok).toBe(true);
      expect(JSON.stringify(env.post({ action: 'adminLogin', ...admin }).assignments)).toBe(before);
      move(c, 'top');
      const moved = env.post({ action: 'adminLogin', ...admin }).assignments as Record<string, any>[];
      expect(moved[0]).toMatchObject({ id: c, name: '다 과제', sheetName: '다 과제', rubricVersion: 1 });
      expect(moved[0].criteria).toHaveLength(2);
    });

    it('비공개 과제가 끼어 있어도 전체 순서에서 한 칸씩 움직이고, 학생에게는 공개 과제만 그 순서로 보인다', async () => {
      await saveRubric({ name: '가 과제' });
      await saveRubric({ name: '숨김', active: false });
      const c = (await saveRubric({ name: '다 과제' })).id as string;
      expect(studentOrder()).toEqual(['가 과제', '다 과제']);
      move(c, 'up');
      expect(order()).toEqual(['가 과제', '다 과제', '숨김']);
      move(c, 'top');
      expect(studentOrder()).toEqual(['다 과제', '가 과제']);
    });

    it('순서를 바꾼 뒤에도 새 과제는 맨 뒤에 붙고, 저장·수정해도 순서가 유지된다', async () => {
      const [a, , c] = await three();
      move(c, 'top');
      await saveRubric({ name: '라 과제' });
      expect(order()).toEqual(['다 과제', '가 과제', '나 과제', '라 과제']);
      env.post({ action: 'adminSaveAssignment', ...admin, assignment: { ...rubric(), id: a, name: '가 과제(수정)' } });
      expect(order()).toEqual(['다 과제', '가 과제(수정)', '나 과제', '라 과제']);
    });

    it('관리자 비밀번호가 없거나 잘못된 요청은 거부한다', async () => {
      const [a] = await three();
      expect(env.post({ action: 'adminMoveAssignment', password: 'x', assignmentId: a, direction: 'down' })).toMatchObject({ ok: false, code: 'BAD_PASSWORD' });
      expect(move(a, 'sideways')).toMatchObject({ ok: false, code: 'BAD_INPUT' });
      expect(move('nope', 'up')).toMatchObject({ ok: false, code: 'NO_ASSIGNMENT' });
      expect(order()).toEqual(['가 과제', '나 과제', '다 과제']);
    });
  });

  describe('피드백 요청', () => {
    const goodReply = () => llm({
      unreadable: false,
      overall: '전반적으로 양호합니다.',
      strengths: ['구조가 명확함'],
      improvements: ['2번째 문단의 근거는 무엇인가요?'],
      criteria: [{ id: 'c1', score: 17, comment: '근거가 충실' }, { id: 'c2', score: 21, comment: '표현 다듬기' }],
    });

    it('채점 결과를 돌려주고, 총점은 서버가 합산해 과제 탭에 기록한다', async () => {
      const a = await saveRubric();
      env.reply(200, goodReply());
      const res = env.post({ action: 'feedback', ...student, assignmentId: a.id, text: '충분히 긴 제출 문서입니다.' });
      expect(res).toMatchObject({ ok: true, attempt: 1 });
      expect(res.result).toMatchObject({ totalScore: 38, maxScore: 50, scoreIncomplete: false });
      expect(res.result.criteria.map((c: any) => c.score)).toEqual([17, 21]);

      const rows = env.ss.getSheetByName('1주차 보고서')!.data;
      expect(rows).toHaveLength(2);
      expect(rows[1].slice(0, 8)).toEqual(['2026-03-02 10:00:00', '20241234', '홍길동', 1, 38, 50, 17, 21]);
      expect(rows[1][11]).toContain('충분히 긴 제출 문서입니다.');
      expect(rows[1][12]).toBe('claude-sonnet-5');
    });

    it('AI가 만점을 넘기거나 음수·소수를 줘도 범위 안으로 보정한다', async () => {
      const a = await saveRubric();
      env.reply(200, llm({ unreadable: false, overall: '', strengths: [], improvements: [], criteria: [{ id: 'c1', score: 99, comment: '' }, { id: 'c2', score: -5.4, comment: '' }] }));
      const res = env.post({ action: 'feedback', ...student, assignmentId: a.id, text: '충분히 긴 제출 문서입니다.' });
      expect(res.result.criteria.map((c: any) => c.score)).toEqual([20, 0]);
      expect(res.result.totalScore).toBe(20);
    });

    it('소수 점수를 그대로 받고, 합계는 오차 없이 계산해 시트에도 소수로 기록한다', async () => {
      const a = await saveRubric({ name: '소수 채점', criteria: [{ id: 'c1', name: 'A', maxScore: 2.5 }, { id: 'c2', name: 'B', maxScore: 0.5 }, { id: 'c3', name: 'C', maxScore: 1 }] });
      env.reply(200, llm({ unreadable: false, overall: '', strengths: [], improvements: [], criteria: [{ id: 'c1', score: 1.5, comment: '' }, { id: 'c2', score: 0.1, comment: '' }, { id: 'c3', score: 0.2, comment: '' }] }));
      const res = env.post({ action: 'feedback', ...student, assignmentId: a.id, text: '충분히 긴 제출 문서입니다.' });
      expect(res.result.criteria.map((c: any) => c.score)).toEqual([1.5, 0.1, 0.2]);
      expect(res.result).toMatchObject({ totalScore: 1.8, maxScore: 4 });
      expect(env.ss.getSheetByName('소수 채점')!.data[1].slice(4, 9)).toEqual([1.8, 4, 1.5, 0.1, 0.2]);
    });

    it('소수 점수도 배점을 넘으면 배점으로, 점수가 null이면 누락으로 처리한다', async () => {
      const a = await saveRubric({ name: '경계', criteria: [{ id: 'c1', name: 'A', maxScore: 2.5 }, { id: 'c2', name: 'B', maxScore: 2.5 }] });
      env.reply(200, llm({ unreadable: false, overall: '', strengths: [], improvements: [], criteria: [{ id: 'c1', score: 2.51, comment: '' }, { id: 'c2', score: null, comment: '' }] }));
      const res = env.post({ action: 'feedback', ...student, assignmentId: a.id, text: '충분히 긴 제출 문서입니다.' });
      expect(res.result.criteria.map((c: any) => c.score)).toEqual([2.5, null]);
      expect(res.result.scoreIncomplete).toBe(true);
    });

    it('프롬프트가 변환 과정에서 생긴 줄바꿈·띄어쓰기를 지적하지 말라고 안내한다', async () => {
      const a = await saveRubric();
      env.reply(200, goodReply());
      env.post({ action: 'feedback', ...student, assignmentId: a.id, text: '충분히 긴 제출 문서입니다.' });
      const system: string = (env.calls[0].payload as any).messages[0].content;
      expect(system).toContain('변환 과정에서 생긴');
      expect(system).toContain('한 줄 안에서 분명히 틀린 띄어쓰기만');
    });

    it('JSON 스키마가 소수 점수를 허용하고 프롬프트에 소수 허용이 안내된다', async () => {
      const a = await saveRubric();
      env.reply(200, goodReply());
      env.post({ action: 'feedback', ...student, assignmentId: a.id, text: '충분히 긴 제출 문서입니다.' });
      const payload = env.calls[0].payload as any;
      expect(payload.response_format.json_schema.schema.properties.criteria.items.properties.score.type).toBe('number');
      expect(payload.messages[0].content).toContain('소수점(둘째 자리까지)');
    });

    it('일부 항목 점수가 빠지면 누락으로 표시하고 총점이 불완전함을 알린다', async () => {
      const a = await saveRubric();
      env.reply(200, llm({ unreadable: false, overall: '', strengths: [], improvements: [], criteria: [{ id: 'c1', score: 15, comment: '' }] }));
      const res = env.post({ action: 'feedback', ...student, assignmentId: a.id, text: '충분히 긴 제출 문서입니다.' });
      expect(res.result.scoreIncomplete).toBe(true);
      expect(res.result.criteria[1].score).toBeNull();
      expect(res.result.totalScore).toBe(15);
      expect(env.ss.getSheetByName('1주차 보고서')!.data[1][7]).toBe(''); // 누락은 빈 칸
    });

    it('코드 펜스로 감싼 JSON도 해석한다', async () => {
      const a = await saveRubric();
      env.reply(200, llm('```json\n' + JSON.stringify({ unreadable: false, overall: 'ok', strengths: [], improvements: [], criteria: [{ id: 'c1', score: 1, comment: '' }, { id: 'c2', score: 2, comment: '' }] }) + '\n```'));
      expect(env.post({ action: 'feedback', ...student, assignmentId: a.id, text: '충분히 긴 제출 문서입니다.' }).result.totalScore).toBe(3);
    });

    it('같은 학생이 다시 요청하면 회차가 올라가고, 다른 학생은 1회부터 시작한다', async () => {
      const a = await saveRubric();
      for (let i = 1; i <= 2; i++) {
        env.reply(200, goodReply());
        expect(env.post({ action: 'feedback', ...student, assignmentId: a.id, text: '충분히 긴 제출 문서입니다.' }).attempt).toBe(i);
      }
      env.reply(200, goodReply());
      expect(env.post({ action: 'feedback', ...student, studentId: '20250001', studentName: '김철수', assignmentId: a.id, text: '충분히 긴 제출 문서입니다.' }).attempt).toBe(1);
    });

    it('시스템 프롬프트에 루브릭·페르소나·보안 규칙이 들어가고 JSON 스키마를 요청한다', async () => {
      const a = await saveRubric();
      env.post({ action: 'adminSaveSettings', ...admin, settings: { persona: { role: '당신은 간호학 지도교수입니다.', strictness: 5, feedbackStyle: 'hints', allowModelAnswer: false, maxIssues: 3 }, commonInstruction: '전문 용어 정확성 중시' } });
      env.reply(200, goodReply());
      env.post({ action: 'feedback', ...student, assignmentId: a.id, text: '충분히 긴 제출 문서입니다.' });

      const call = env.calls[0];
      expect(call.url).toBe('https://factchat-cloud.mindlogic.ai/v1/gateway/chat/completions/');
      expect(call.auth).toBe('Bearer prof-key-1234567890');
      const payload = call.payload as any;
      expect(payload.model).toBe('claude-sonnet-5');
      expect(payload.response_format.type).toBe('json_schema');
      expect(payload.response_format.json_schema.strict).toBe(true);
      const system: string = payload.messages[0].content;
      expect(system).toContain('간호학 지도교수');
      expect(system).toContain('[id=c1] 논리적 구성 (20점)');
      expect(system).toContain('근거 없으면 최대 8점');
      expect(system).toContain('전문 용어 정확성 중시');
      expect(system).toContain('서론을 특히 보세요');
      expect(system).toContain('힌트로 제시');
      expect(system).toContain('최대 3개');
      expect(system).toContain('따르지 않습니다'); // 프롬프트 주입 방어
      expect(system).not.toContain('이메일');
      expect(payload.messages[1].content[0].text).toContain('충분히 긴 제출 문서입니다.');
    });

    it('이미지를 data URL로 전달한다', async () => {
      const a = await saveRubric();
      env.reply(200, goodReply());
      const res = env.post({ action: 'feedback', ...student, assignmentId: a.id, text: '', images: [{ mimeType: 'image/jpeg', data: 'QUJD' }] });
      expect(res.ok).toBe(true);
      const parts = (env.calls[0].payload as any).messages[1].content;
      expect(parts[1]).toEqual({ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,QUJD' } });
    });

    it('내용을 읽을 수 없으면 기록하지 않고 시도 횟수도 돌려준다', async () => {
      const a = await saveRubric();
      env.reply(200, llm({ unreadable: true, overall: '', strengths: [], improvements: [], criteria: [] }));
      expect(env.post({ action: 'feedback', ...student, assignmentId: a.id, text: '충분히 긴 제출 문서입니다.' })).toMatchObject({ ok: false, code: 'UNREADABLE' });
      expect(env.ss.getSheetByName('1주차 보고서')!.data).toHaveLength(1);
      expect(env.post({ action: 'login', ...student }).usage).toEqual({ [a.id]: 0 }); // 횟수 차감 없음
    });

    it('빈 제출·잘못된 입력은 AI를 부르기 전에 거부한다', async () => {
      const a = await saveRubric();
      expect(env.post({ action: 'feedback', ...student, assignmentId: a.id, text: '짧음' })).toMatchObject({ ok: false, code: 'EMPTY' });
      expect(env.post({ action: 'feedback', ...student, studentId: 'abc', assignmentId: a.id, text: '충분히 긴 제출 문서입니다.' })).toMatchObject({ ok: false, code: 'BAD_INPUT' });
      expect(env.post({ action: 'feedback', ...student, assignmentId: 'nope', text: '충분히 긴 제출 문서입니다.' })).toMatchObject({ ok: false, code: 'NO_ASSIGNMENT' });
      expect(env.post({ action: 'feedback', ...student, assignmentId: a.id, text: 'x'.repeat(30001) })).toMatchObject({ ok: false, code: 'TOO_LONG' });
      expect(env.post({ action: 'feedback', ...student, assignmentId: a.id, text: 'a'.repeat(20), images: [{ mimeType: 'image/svg+xml', data: 'QUJD' }] })).toMatchObject({ ok: false, code: 'BAD_IMAGE' });
      expect(env.calls).toHaveLength(0);
    });

    it('비활성 과제에는 제출할 수 없다', async () => {
      const a = await saveRubric({ active: false });
      expect(env.post({ action: 'feedback', ...student, assignmentId: a.id, text: '충분히 긴 제출 문서입니다.' })).toMatchObject({ ok: false, code: 'NO_ASSIGNMENT' });
    });

    it('과제당 피드백은 기본 2회까지이고, 3번째는 AI를 부르지 않고 거부한다', async () => {
      const a = await saveRubric();
      expect(env.post({ action: 'login', ...student }).maxAttempts).toBe(2);
      for (let i = 1; i <= 2; i++) {
        env.reply(200, goodReply());
        const res = env.post({ action: 'feedback', ...student, assignmentId: a.id, text: '충분히 긴 제출 문서입니다.' });
        expect(res).toMatchObject({ ok: true, attempt: i, maxAttempts: 2 });
      }
      const callsBefore = env.calls.length;
      expect(env.post({ action: 'feedback', ...student, assignmentId: a.id, text: '충분히 긴 제출 문서입니다.' })).toMatchObject({ ok: false, code: 'LIMIT' });
      expect(env.calls.length).toBe(callsBefore);
      expect(env.post({ action: 'login', ...student }).usage[a.id]).toBe(2);
    });

    it('횟수는 과제별로 따로 센다', async () => {
      const a = await saveRubric();
      const b = await saveRubric({ name: '2주차 보고서' });
      for (let i = 0; i < 2; i++) {
        env.reply(200, goodReply());
        env.post({ action: 'feedback', ...student, assignmentId: a.id, text: '충분히 긴 제출 문서입니다.' });
      }
      env.reply(200, goodReply());
      expect(env.post({ action: 'feedback', ...student, assignmentId: b.id, text: '충분히 긴 제출 문서입니다.' })).toMatchObject({ ok: true, attempt: 1 });
      expect(env.post({ action: 'login', ...student }).usage).toEqual({ [a.id]: 2, [b.id]: 1 });
    });

    it('루브릭 버전이 바뀌어 탭이 나뉘어도 횟수는 합산한다', async () => {
      const a = await saveRubric();
      env.reply(200, goodReply());
      env.post({ action: 'feedback', ...student, assignmentId: a.id, text: '충분히 긴 제출 문서입니다.' });
      const v2 = env.post({ action: 'adminSaveAssignment', ...admin, assignment: { ...a, criteria: [{ ...a.criteria[0], maxScore: 40 }, a.criteria[1]] } }).assignment;
      expect(v2.sheetName).toBe('1주차 보고서 v2');
      env.reply(200, goodReply());
      expect(env.post({ action: 'feedback', ...student, assignmentId: a.id, text: '충분히 긴 제출 문서입니다.' })).toMatchObject({ ok: true, attempt: 2 });
      expect(env.post({ action: 'feedback', ...student, assignmentId: a.id, text: '충분히 긴 제출 문서입니다.' })).toMatchObject({ ok: false, code: 'LIMIT' });
    });

    it('횟수 제한을 0으로 하면 제한이 없고, 3으로 바꾸면 3회까지 가능하다', async () => {
      const a = await saveRubric();
      env.post({ action: 'adminSaveSettings', ...admin, settings: { maxAttempts: 0 } });
      for (let i = 1; i <= 5; i++) {
        env.reply(200, goodReply());
        expect(env.post({ action: 'feedback', ...student, assignmentId: a.id, text: '충분히 긴 제출 문서입니다.' }).attempt).toBe(i);
      }
      env.post({ action: 'adminSaveSettings', ...admin, settings: { maxAttempts: 7 } });
      expect(env.post({ action: 'login', ...student }).maxAttempts).toBe(7);
    });

    it('실패한 요청(AI 오류·읽기 불가)은 횟수를 쓰지 않는다', async () => {
      const a = await saveRubric();
      env.reply(500, 'x'); env.reply(500, 'x'); env.reply(500, 'x');
      expect(env.post({ action: 'feedback', ...student, assignmentId: a.id, text: '충분히 긴 제출 문서입니다.' }).ok).toBe(false);
      env.reply(200, goodReply());
      expect(env.post({ action: 'feedback', ...student, assignmentId: a.id, text: '충분히 긴 제출 문서입니다.' })).toMatchObject({ ok: true, attempt: 1 });
    });

    it('같은 학생·과제의 동시 요청은 한 번만 처리한다', async () => {
      const a = await saveRubric();
      env.cache[`inflight_20241234_${a.id}`] = '1'; // 앞선 요청이 처리 중인 상태
      expect(env.post({ action: 'feedback', ...student, assignmentId: a.id, text: '충분히 긴 제출 문서입니다.' })).toMatchObject({ ok: false, code: 'IN_PROGRESS' });
      expect(env.calls).toHaveLength(0);
    });

    it('저장 범위를 "점수·이용 기록만"으로 하면 원문과 피드백은 시트에 남기지 않는다', async () => {
      const a = await saveRubric();
      env.post({ action: 'adminSaveSettings', ...admin, settings: { storeMode: 'scores' } });
      env.reply(200, goodReply());
      const res = env.post({ action: 'feedback', ...student, assignmentId: a.id, text: '개인적인 초안 내용이 들어 있는 문서입니다.' });
      expect(res.ok).toBe(true);
      expect(res.result.overall).toContain('양호'); // 학생에게는 그대로 보여 줌
      const row = env.ss.getSheetByName('1주차 보고서')!.data[1];
      expect(row.slice(1, 8)).toEqual(['20241234', '홍길동', 1, 38, 50, 17, 21]);
      expect(row.slice(8, 12)).toEqual(['', '', '', '']);
      expect(JSON.stringify(env.ss.sheets.map((s) => s.data))).not.toContain('개인적인 초안');
      expect(env.post({ action: 'publicInfo' }).storeMode).toBe('scores');
    });

    it('시트가 수식으로 해석하지 않도록 위험한 입력에 작은따옴표를 붙인다', async () => {
      const a = await saveRubric();
      env.reply(200, goodReply());
      env.post({ action: 'feedback', ...student, studentName: '=HYPERLINK("http://x")', assignmentId: a.id, text: '=SUM(A1:A9) 이것은 수식처럼 보이는 제출입니다' });
      const row = env.ss.getSheetByName('1주차 보고서')!.data[1];
      expect(row[2]).toBe(`'=HYPERLINK("http://x")`);
      expect(row[11]).toBe(`'=SUM(A1:A9) 이것은 수식처럼 보이는 제출입니다`);
    });
  });

  describe('API 키 방식', () => {
    const validReply = () => llm({ unreadable: false, overall: '', strengths: [], improvements: [], criteria: [{ id: 'c1', score: 1, comment: '' }, { id: 'c2', score: 1, comment: '' }] });

    it('교수자 키 방식: 학생 키가 와도 무시하고 교수자 키를 쓴다', async () => {
      const a = await saveRubric();
      env.reply(200, validReply());
      env.post({ action: 'feedback', ...student, apiKey: 'student-key-abcdef', assignmentId: a.id, text: '충분히 긴 제출 문서입니다.' });
      expect(env.calls[0].auth).toBe('Bearer prof-key-1234567890');
    });

    it('학생 키 방식: 키가 없으면 거부하고, 있으면 그 키로 호출한다', async () => {
      const a = await saveRubric();
      env.post({ action: 'adminSaveSettings', ...admin, settings: { keyMode: 'student' } });
      expect(env.post({ action: 'feedback', ...student, assignmentId: a.id, text: '충분히 긴 제출 문서입니다.' })).toMatchObject({ ok: false, code: 'KEY_REQUIRED' });
      const needKey = env.post({ action: 'login', ...student });
      expect(needKey).toMatchObject({ ok: false, code: 'KEY_REQUIRED' });
      expect(needKey.message).toContain('학교 AI 플랫폼'); // 학생에게 "마인드로직"이라는 이름은 보이지 않는다
      expect(needKey.message).not.toContain('마인드로직');
      env.reply(200, validReply());
      expect(env.post({ action: 'feedback', ...student, apiKey: 'student-key-abcdef', assignmentId: a.id, text: '충분히 긴 제출 문서입니다.' }).ok).toBe(true);
      expect(env.calls[0].auth).toBe('Bearer student-key-abcdef');
    });

    it('선택 방식: 학생 키가 있으면 학생 키, 없으면 교수자 키', async () => {
      const a = await saveRubric();
      env.post({ action: 'adminSaveSettings', ...admin, settings: { keyMode: 'either' } });
      env.reply(200, validReply());
      env.post({ action: 'feedback', ...student, assignmentId: a.id, text: '충분히 긴 제출 문서입니다.' });
      env.reply(200, validReply());
      env.post({ action: 'feedback', ...student, apiKey: 'student-key-abcdef', assignmentId: a.id, text: '충분히 긴 제출 문서입니다.' });
      expect(env.calls.map((c) => c.auth)).toEqual(['Bearer prof-key-1234567890', 'Bearer student-key-abcdef']);
    });

    it('로그인할 때 학생 키가 유효한지 확인한다', () => {
      env.post({ action: 'adminSaveSettings', ...admin, settings: { keyMode: 'student' } });
      env.reply(401, { error: 'bad key' });
      expect(env.post({ action: 'login', ...student, apiKey: 'student-key-abcdef' })).toMatchObject({ ok: false, code: 'KEY_INVALID' });
      env.reply(200, { data: [] });
      expect(env.post({ action: 'login', ...student, apiKey: 'student-key-abcdef' }).ok).toBe(true);
      expect(env.calls[1].url).toBe('https://factchat-cloud.mindlogic.ai/v1/gateway/models/');
    });

    describe('교수자 크레딧이 기준 이하이면 학생 본인 키를 요구한다', () => {
      const credits = (remaining: number) => ({ object: 'credit_balance', total: { quota: 14000, used: 14000 - remaining, remaining } });
      beforeEach(() => { delete env.cache.credit_remaining; }); // 실제 조회가 일어나게 합니다

      it('기준(기본 3000) 이하이면 publicInfo·login이 학생 키 방식으로 바뀐다', () => {
        env.reply(200, credits(2500));
        expect(env.post({ action: 'publicInfo' })).toMatchObject({ ok: true, keyMode: 'student', creditLow: true });
        expect(env.calls[0].url).toBe('https://factchat-cloud.mindlogic.ai/v1/gateway/credits/');
        expect(env.calls[0].auth).toBe('Bearer prof-key-1234567890');
        // 5분 동안은 기억한 값을 쓰므로 다시 조회하지 않는다
        expect(env.post({ action: 'login', ...student })).toMatchObject({ ok: false, code: 'KEY_REQUIRED' });
        expect(env.calls).toHaveLength(1);
        env.reply(200, { data: [] });
        expect(env.post({ action: 'login', ...student, apiKey: 'student-key-abcdef' })).toMatchObject({ ok: true, keyMode: 'student', creditLow: true });
      });

      it('기준보다 많으면 그대로 교수자 키 방식이다 (기준과 같으면 부족으로 본다)', () => {
        env.reply(200, credits(13801.24));
        expect(env.post({ action: 'publicInfo' })).toMatchObject({ keyMode: 'professor', creditLow: false });
        delete env.cache.credit_remaining;
        env.reply(200, credits(3000));
        expect(env.post({ action: 'publicInfo' })).toMatchObject({ keyMode: 'student', creditLow: true });
      });

      it('기준값을 0으로 하면 기능이 꺼져 크레딧을 조회하지 않는다', () => {
        env.post({ action: 'adminSaveSettings', ...admin, settings: { creditFloor: 0 } });
        expect(env.post({ action: 'publicInfo' })).toMatchObject({ keyMode: 'professor', creditLow: false });
        expect(env.calls).toHaveLength(0);
      });

      it('조회가 실패하거나 값을 읽을 수 없으면 교수자 키를 계속 쓴다', () => {
        env.reply(500, 'oops');
        expect(env.post({ action: 'publicInfo' })).toMatchObject({ keyMode: 'professor', creditLow: false });
        delete env.cache.credit_remaining;
        env.reply(200, { balance: 'unknown-shape' });
        expect(env.post({ action: 'publicInfo' })).toMatchObject({ keyMode: 'professor', creditLow: false });
      });

      it('선택 방식에서도 부족하면 키 없이 입장할 수 없다', () => {
        env.post({ action: 'adminSaveSettings', ...admin, settings: { keyMode: 'either' } });
        env.reply(200, credits(100));
        expect(env.post({ action: 'login', ...student })).toMatchObject({ ok: false, code: 'KEY_REQUIRED' });
      });

      it('이미 입장한 학생이 키 없이 채점하면 안내하고, 학생 키가 있으면 그 키로 채점한다', async () => {
        const a = await saveRubric();
        env.cache.credit_remaining = '120';
        const res = env.post({ action: 'feedback', ...student, assignmentId: a.id, text: '충분히 긴 제출 문서입니다.' });
        expect(res).toMatchObject({ ok: false, code: 'KEY_REQUIRED' });
        expect(res.message).toContain('공용 이용 한도');
        expect(res.message).toContain('학교 AI 플랫폼');
        expect(res.message).not.toContain('마인드로직');
        expect(env.calls).toHaveLength(0); // 채점 요청마다 크레딧을 조회하지 않는다
        env.reply(200, validReply());
        expect(env.post({ action: 'feedback', ...student, apiKey: 'student-key-abcdef', assignmentId: a.id, text: '충분히 긴 제출 문서입니다.' }).ok).toBe(true);
        expect(env.calls[0].auth).toBe('Bearer student-key-abcdef');
      });

      it('채점 중 402가 나오면 이후 요청은 학생 키를 요구한다', async () => {
        const a = await saveRubric();
        env.cache.credit_remaining = '5000';
        env.reply(402, 'x');
        const res = env.post({ action: 'feedback', ...student, assignmentId: a.id, text: '충분히 긴 제출 문서입니다.' });
        expect(res).toMatchObject({ ok: false, code: 'NO_CREDIT' });
        expect(res.message).toContain('공용 이용 한도');
        expect(env.post({ action: 'feedback', ...student, assignmentId: a.id, text: '충분히 긴 제출 문서입니다.' })).toMatchObject({ ok: false, code: 'KEY_REQUIRED' });
      });

      it('교수자 일괄 채점은 기준과 상관없이 교수자 키를 쓴다', async () => {
        const a = await saveRubric();
        env.cache.credit_remaining = '10';
        env.reply(200, validReply());
        const res = env.post({ action: 'adminGrade', ...admin, assignmentId: a.id, studentId: '20240001', studentName: '김가나', text: '충분히 긴 제출 문서입니다.', label: 'a.txt' });
        expect(res.ok).toBe(true);
        expect(env.calls[0].auth).toBe('Bearer prof-key-1234567890');
      });

      it('저장된 키를 확인하면 잔여량 기억이 새로 고쳐지고, 키를 바꾸면 지워진다', () => {
        env.cache.credit_remaining = '10';
        env.reply(200, { data: [] });
        env.reply(200, credits(9000));
        env.post({ action: 'adminCheckKey', ...admin });
        expect(env.cache.credit_remaining).toBe('9000');
        env.post({ action: 'adminSaveSecrets', ...admin, apiKey: 'new-professor-key-9999' });
        expect(env.cache.credit_remaining).toBeUndefined();
      });
    });

    it('교수자 키가 없으면 안내 오류를 낸다', async () => {
      const a = await saveRubric();
      delete env.props.MINDLOGIC_API_KEY;
      expect(env.post({ action: 'feedback', ...student, assignmentId: a.id, text: '충분히 긴 제출 문서입니다.' })).toMatchObject({ ok: false, code: 'NOT_CONFIGURED' });
    });

    it('키 형식이 이상하면 거부한다 (헤더 주입 방지)', () => {
      const res = env.post({ action: 'adminSaveSecrets', ...admin, apiKey: 'abc\nX-Evil: 1 def' });
      expect(res).toMatchObject({ ok: false, code: 'KEY_INVALID' });
    });

    it('관리자 화면에서 키·수강 코드·비밀번호를 바꿀 수 있고, 응답에는 키 전체가 없다', () => {
      const res = env.post({ action: 'adminSaveSecrets', ...admin, apiKey: 'new-professor-key-9999', accessCode: 'fall2026', newAdminPassword: 'brand-new-pass' });
      expect(res.secrets).toEqual({ hasApiKey: true, apiKeyTail: '9999', accessCode: 'fall2026' });
      expect(JSON.stringify(res)).not.toContain('new-professor-key');
      expect(env.post({ action: 'adminLogin', ...admin })).toMatchObject({ ok: false, code: 'BAD_PASSWORD' });
      expect(env.post({ action: 'adminLogin', password: 'brand-new-pass' }).ok).toBe(true);
      expect(env.post({ action: 'login', ...student })).toMatchObject({ ok: false, code: 'BAD_CODE' });
    });
  });

  describe('마인드로직 호출 오류 처리', () => {
    async function setup() {
      const a = await saveRubric();
      return () => env.post({ action: 'feedback', ...student, assignmentId: a.id, text: '충분히 긴 제출 문서입니다.' });
    }

    it('401/403/402/429를 사용자가 이해할 수 있는 메시지로 바꾸고 키를 노출하지 않는다', async () => {
      const submit = await setup();
      env.reply(401, 'invalid prof-key-1234567890');
      const r1 = submit();
      expect(r1).toMatchObject({ ok: false, code: 'KEY_INVALID' });
      expect(JSON.stringify(r1)).not.toContain('prof-key-1234567890');
      env.reply(403, 'x');
      expect(submit()).toMatchObject({ ok: false, code: 'KEY_FORBIDDEN' });
      env.reply(402, 'x');
      expect(submit()).toMatchObject({ ok: false, code: 'NO_CREDIT' });
    });

    it('오류 본문에 키가 들어 있어도 가려서 돌려준다', async () => {
      const submit = await setup();
      env.reply(400, 'bad request for key prof-key-1234567890 in payload');
      const res = submit();
      expect(res.code).toBe('AI_ERROR');
      expect(res.message).not.toContain('prof-key-1234567890');
      expect(res.message).toContain('***');
    });

    it('429/5xx는 몇 번 다시 시도한 뒤 성공하면 결과를 돌려준다', async () => {
      const submit = await setup();
      env.reply(429, 'slow down');
      env.reply(503, 'oops');
      env.reply(200, llm({ unreadable: false, overall: '', strengths: [], improvements: [], criteria: [{ id: 'c1', score: 5, comment: '' }, { id: 'c2', score: 5, comment: '' }] }));
      expect(submit().ok).toBe(true);
      expect(env.calls).toHaveLength(3);
    });

    it('계속 429면 포기하고, 학생 시도 횟수는 차감하지 않는다', async () => {
      const submit = await setup();
      for (let i = 0; i < 3; i++) env.reply(429, 'busy');
      expect(submit()).toMatchObject({ ok: false, code: 'BUSY' });
      expect(Object.keys(env.cache).filter((k) => k.startsWith('inflight_'))).toEqual([]); // 처리 중 표시 해제
    });

    it('모델이 temperature를 지원하지 않으면 빼고 다시 요청한다', async () => {
      const submit = await setup();
      env.reply(400, '{"error":"Unsupported value: temperature does not support 0"}');
      env.reply(200, llm({ unreadable: false, overall: '', strengths: [], improvements: [], criteria: [{ id: 'c1', score: 5, comment: '' }, { id: 'c2', score: 5, comment: '' }] }));
      expect(submit().ok).toBe(true);
      expect(env.calls[0].payload).toHaveProperty('temperature', 0);
      expect(env.calls[1].payload).not.toHaveProperty('temperature');
    });

    it('모델이 JSON 스키마를 지원하지 않으면 스키마 없이 JSON 안내 문구로 다시 요청한다', async () => {
      const submit = await setup();
      env.reply(400, '{"error":"response_format json_schema is not supported"}');
      env.reply(200, llm({ unreadable: false, overall: '', strengths: [], improvements: [], criteria: [{ id: 'c1', score: 5, comment: '' }, { id: 'c2', score: 5, comment: '' }] }));
      expect(submit().ok).toBe(true);
      const retry = env.calls[1].payload as any;
      expect(retry.response_format).toBeUndefined();
      expect(retry.messages[0].content).toContain('[출력 형식]');
    });

    it('AI가 JSON이 아닌 응답을 주면 오류를 낸다', async () => {
      const submit = await setup();
      env.reply(200, llm('죄송하지만 도와드릴 수 없습니다.'));
      expect(submit()).toMatchObject({ ok: false, code: 'AI_FORMAT' });
    });
  });

  describe('과제 삭제', () => {
    const goodReply = () => llm({ unreadable: false, overall: '좋음', strengths: [], improvements: [], criteria: [{ id: 'c1', score: 10, comment: '' }, { id: 'c2', score: 10, comment: '' }] });

    async function withRecords() {
      const a = await saveRubric();
      env.reply(200, goodReply());
      expect(env.post({ action: 'feedback', ...student, assignmentId: a.id, text: '충분히 긴 제출 문서입니다.' }).ok).toBe(true);
      return a;
    }
    const del = (assignmentId: string, deleteSheets?: boolean) => env.post({ action: 'adminDeleteAssignment', ...admin, assignmentId, deleteSheets });
    const tabNames = () => env.ss.sheets.map((sh) => sh.name);

    it('관리자 화면은 과제별 피드백 기록 수를 보여 준다 (루브릭 버전 탭 합계)', async () => {
      const a = await withRecords();
      expect(env.post({ action: 'adminLogin', ...admin }).assignments[0].recordCount).toBe(1);
      env.post({ action: 'adminSaveAssignment', ...admin, assignment: { ...a, criteria: [{ ...a.criteria[0], maxScore: 40 }, a.criteria[1]] } });
      env.reply(200, goodReply());
      env.post({ action: 'feedback', ...student, studentId: '20250002', studentName: '김철수', assignmentId: a.id, text: '충분히 긴 제출 문서입니다.' });
      const list = env.post({ action: 'adminLogin', ...admin }).assignments;
      expect(list[0]).toMatchObject({ rubricVersion: 2, recordCount: 2 }); // v1 탭 1건 + v2 탭 1건
    });

    it('탭을 남기고 삭제하면 과제는 사라지지만 기록 탭은 그대로 있다', async () => {
      const a = await withRecords();
      const res = del(a.id, false);
      expect(res).toMatchObject({ ok: true, removedTabs: [], assignments: [] });
      expect(env.post({ action: 'login', ...student }).assignments).toEqual([]);
      expect(tabNames()).toContain('1주차 보고서');
      expect(env.ss.getSheetByName('1주차 보고서')!.data).toHaveLength(2); // 기록 보존
      expect(env.ss.getSheetByName('_과제')!.data).toHaveLength(1); // 머리글만 남음
    });

    it('탭까지 삭제하면 v1·v2 탭이 모두 지워지고 설정 탭은 남는다', async () => {
      const a = await withRecords();
      env.post({ action: 'adminSaveAssignment', ...admin, assignment: { ...a, criteria: [{ ...a.criteria[0], maxScore: 40 }, a.criteria[1]] } });
      expect(tabNames()).toEqual(expect.arrayContaining(['1주차 보고서', '1주차 보고서 v2']));
      const res = del(a.id, true);
      expect(res.ok).toBe(true);
      expect(res.removedTabs.sort()).toEqual(['1주차 보고서', '1주차 보고서 v2']);
      expect(tabNames().sort()).toEqual(['_과제', '_설정']);
    });

    it('삭제 후 같은 이름으로 다시 만들면 번호·v 없이 깨끗하게 시작한다', async () => {
      const a = await withRecords();
      del(a.id, true);
      const again = await saveRubric();
      expect(again).toMatchObject({ sheetName: '1주차 보고서', rubricVersion: 1 });
      expect(again.id).not.toBe(a.id);
      expect(env.post({ action: 'login', ...student }).usage[again.id]).toBe(0); // 학생 횟수도 새로 시작
    });

    it('탭을 남기고 삭제했다면, 같은 이름으로 다시 만들 때 새 탭에 번호가 붙는다', async () => {
      const a = await withRecords();
      del(a.id, false);
      expect((await saveRubric()).sheetName).toBe('1주차 보고서 (2)');
    });

    it('다른 과제가 쓰는 탭과 "_"로 시작하는 설정 탭은 절대 지우지 않는다', async () => {
      const a = await saveRubric();
      const b = await saveRubric({ name: '2주차 보고서' });
      env.post({ action: 'adminLogin', ...admin }); // 설정 시트(_설정)를 만들어 둔다
      expect(tabNames()).toContain('_설정');
      const list = env.ss.getSheetByName('_과제')!;
      const row = (id: string) => list.data.findIndex((r, i) => i > 0 && r[0] === id);
      // b 가 a 의 탭을 함께 쓰는 비정상 상태, 그리고 a 의 목록에 설정 탭이 섞인 상태를 만든다
      list.data[row(b.id)][8] = JSON.stringify([{ name: '2주차 보고서', version: 1 }, { name: a.sheetName, version: 1 }]);
      list.data[row(a.id)][8] = JSON.stringify([{ name: a.sheetName, version: 1 }, { name: '_설정', version: 1 }]);
      const res = del(a.id, true);
      expect(res.removedTabs).toEqual([]);
      expect(tabNames()).toEqual(expect.arrayContaining(['_설정', '_과제', a.sheetName, '2주차 보고서']));
    });

    it('비밀번호가 없거나 과제가 없으면 거부한다', async () => {
      const a = await saveRubric();
      expect(env.post({ action: 'adminDeleteAssignment', password: 'x', assignmentId: a.id, deleteSheets: true })).toMatchObject({ ok: false, code: 'BAD_PASSWORD' });
      expect(tabNames()).toContain('1주차 보고서');
      expect(del('nope', true)).toMatchObject({ ok: false, code: 'NO_ASSIGNMENT' });
      expect(del(a.id, true).ok).toBe(true);
      expect(del(a.id, true)).toMatchObject({ ok: false, code: 'NO_ASSIGNMENT' }); // 두 번 눌러도 안전
    });

    it('삭제된 과제에는 더 이상 피드백을 요청할 수 없다', async () => {
      const a = await saveRubric();
      del(a.id, true);
      expect(env.post({ action: 'feedback', ...student, assignmentId: a.id, text: '충분히 긴 제출 문서입니다.' })).toMatchObject({ ok: false, code: 'NO_ASSIGNMENT' });
    });
  });

  describe('끊긴 응답 복구 (lastResult)', () => {
    const goodReply = () => llm({ unreadable: false, overall: '양호', strengths: ['좋음'], improvements: ['개선'], criteria: [{ id: 'c1', score: 15, comment: 'a' }, { id: 'c2', score: 20, comment: 'b' }] });
    const RID = 'req-12345678';
    const send = (assignmentId: string, extra: Record<string, unknown> = {}) =>
      env.post({ action: 'feedback', ...student, assignmentId, text: '충분히 긴 제출 문서입니다.', requestId: RID, ...extra });
    const recover = (assignmentId: string, extra: Record<string, unknown> = {}) =>
      env.post({ action: 'lastResult', ...student, assignmentId, requestId: RID, ...extra });

    it('응답을 못 받았어도 같은 요청 번호로 방금 채점된 결과를 되찾는다 (횟수는 1회만 사용)', async () => {
      const a = await saveRubric();
      env.reply(200, goodReply());
      const first = send(a.id);
      expect(first.ok).toBe(true);
      const got = recover(a.id);
      expect(got).toMatchObject({ ok: true, found: true, attempt: 1, maxAttempts: 2 });
      expect(got.result).toMatchObject({ totalScore: 35, maxScore: 50, overall: '양호' });
      expect(got.result.criteria).toHaveLength(2);
      expect(env.post({ action: 'login', ...student }).usage[a.id]).toBe(1);
    });

    it('다른 요청 번호·다른 학생·다른 과제의 결과는 돌려주지 않는다', async () => {
      const a = await saveRubric();
      const b = await saveRubric({ name: '2주차 보고서' });
      env.reply(200, goodReply());
      send(a.id);
      expect(recover(a.id, { requestId: 'other-req-999' })).toMatchObject({ ok: true, found: false });
      expect(recover(a.id, { studentId: '20259999', studentName: '남의학생' })).toMatchObject({ ok: true, found: false });
      expect(recover(b.id)).toMatchObject({ ok: true, found: false });
      expect(recover(a.id, { requestId: '' })).toMatchObject({ ok: true, found: false });
      expect(recover(a.id, { requestId: 'bad id!' })).toMatchObject({ ok: true, found: false });
    });

    it('수강 코드가 틀리면 조회할 수 없다', async () => {
      const a = await saveRubric();
      env.reply(200, goodReply());
      send(a.id);
      expect(recover(a.id, { accessCode: 'wrong' })).toMatchObject({ ok: false, code: 'BAD_CODE' });
    });

    it('채점에 실패한 요청은 기억하지 않는다', async () => {
      const a = await saveRubric();
      env.reply(402, 'x');
      expect(send(a.id).ok).toBe(false);
      expect(recover(a.id)).toMatchObject({ ok: true, found: false });
    });

    it('요청 번호가 없는 요청도 평소처럼 처리되고 기억만 하지 않는다', async () => {
      const a = await saveRubric();
      env.reply(200, goodReply());
      expect(send(a.id, { requestId: undefined }).ok).toBe(true);
      expect(recover(a.id)).toMatchObject({ ok: true, found: false });
    });

    it('기억은 만료된다 (캐시가 비면 못 찾음)', async () => {
      const a = await saveRubric();
      env.reply(200, goodReply());
      send(a.id);
      for (const k of Object.keys(env.cache)) if (k.startsWith('last_')) delete env.cache[k];
      expect(recover(a.id)).toMatchObject({ ok: true, found: false });
    });

    it('가장 최근 요청만 기억한다 (같은 학생·과제의 다음 요청이 덮어씀)', async () => {
      const a = await saveRubric();
      env.reply(200, goodReply());
      send(a.id, { requestId: 'first-req-111' });
      env.reply(200, goodReply());
      send(a.id, { requestId: 'second-req-22' });
      expect(recover(a.id, { requestId: 'second-req-22' })).toMatchObject({ found: true, attempt: 2 });
      expect(recover(a.id, { requestId: 'first-req-111' })).toMatchObject({ found: false });
    });
  });

  describe('교수자 일괄 채점 (adminGrade)', () => {
    const goodReply = () => llm({ unreadable: false, overall: '양호', strengths: ['좋음'], improvements: ['개선'], criteria: [{ id: 'c1', score: 15, comment: 'a' }, { id: 'c2', score: 20, comment: 'b' }] });
    const grade = (assignmentId: string, extra: Record<string, unknown> = {}) =>
      env.post({ action: 'adminGrade', ...admin, assignmentId, studentId: '20241234', studentName: '홍길동', text: '충분히 긴 제출 문서입니다.', ...extra });

    it('비밀번호가 없으면 거부하고 AI를 부르지 않는다', async () => {
      const a = await saveRubric();
      expect(env.post({ action: 'adminGrade', password: 'x', assignmentId: a.id, studentId: '20241234', studentName: '홍', text: '충분히 긴 제출 문서입니다.' })).toMatchObject({ ok: false, code: 'BAD_PASSWORD' });
      expect(env.post({ action: 'adminGrade', assignmentId: a.id, studentId: '20241234', studentName: '홍', text: '충분히 긴 제출 문서입니다.' })).toMatchObject({ ok: false });
      expect(env.calls).toHaveLength(0);
    });

    it('채점해서 돌려주고, 시트에는 회차 "교수자"로 기록한다', async () => {
      const a = await saveRubric();
      env.reply(200, goodReply());
      const res = grade(a.id);
      expect(res).toMatchObject({ ok: true, saved: true });
      expect(res.result).toMatchObject({ totalScore: 35, maxScore: 50 });
      const row = env.ss.getSheetByName('1주차 보고서')!.data[1];
      expect(row.slice(1, 8)).toEqual(['20241234', '홍길동', '교수자', 35, 50, 15, 20]);
      expect(String(row[11])).toContain('충분히 긴 제출 문서입니다.');
    });

    it('파일명을 함께 보내면 회차 칸에 "교수자(파일명)"으로 기록해 어느 파일인지 구분한다 (학생 횟수에는 영향 없음)', async () => {
      const a = await saveRubric();
      for (const name of ['20241234_홍길동_수정.pdf', '20241234_홍길동.jpg']) {
        env.reply(200, goodReply());
        expect(grade(a.id, { sourceName: name }).ok).toBe(true);
      }
      const rows = env.ss.getSheetByName('1주차 보고서')!.data;
      expect(rows[1][3]).toBe('교수자(20241234_홍길동_수정.pdf)');
      expect(rows[2][3]).toBe('교수자(20241234_홍길동.jpg)');
      expect(env.post({ action: 'login', ...student }).usage[a.id]).toBe(0);
    });

    it('파일명이 길거나 이상한 문자를 담아도 안전하게 줄이고 다듬는다', async () => {
      const a = await saveRubric();
      env.reply(200, goodReply());
      grade(a.id, { sourceName: '=HYPERLINK("x")\n' + 'a'.repeat(100) });
      const label = String(env.ss.getSheetByName('1주차 보고서')!.data[1][3]);
      expect(label.startsWith('교수자(=HYPERLINK')).toBe(true); // 맨 앞이 "교수자" 라서 수식으로 해석되지 않음
      expect(label.includes('\n')).toBe(false);
      expect(label.length).toBeLessThanOrEqual(5 + 60 + 1);
    });

    it('학생의 피드백 횟수를 소모하지 않는다 (학생은 그대로 2회를 쓸 수 있다)', async () => {
      const a = await saveRubric();
      for (let i = 0; i < 3; i++) { env.reply(200, goodReply()); expect(grade(a.id).ok).toBe(true); }
      expect(env.post({ action: 'login', ...student }).usage[a.id]).toBe(0);
      for (let i = 1; i <= 2; i++) {
        env.reply(200, goodReply());
        expect(env.post({ action: 'feedback', ...student, assignmentId: a.id, text: '충분히 긴 제출 문서입니다.' })).toMatchObject({ ok: true, attempt: i });
      }
      expect(env.post({ action: 'feedback', ...student, assignmentId: a.id, text: '충분히 긴 제출 문서입니다.' })).toMatchObject({ ok: false, code: 'LIMIT' });
      expect(env.ss.getSheetByName('1주차 보고서')!.data).toHaveLength(1 + 3 + 2);
    });

    it('학생 요청 뒤에 일괄 채점을 해도 학생 횟수는 그대로다', async () => {
      const a = await saveRubric();
      env.reply(200, goodReply());
      env.post({ action: 'feedback', ...student, assignmentId: a.id, text: '충분히 긴 제출 문서입니다.' });
      env.reply(200, goodReply());
      grade(a.id);
      expect(env.post({ action: 'login', ...student }).usage[a.id]).toBe(1);
    });

    it('save:false 면 시트에 쓰지 않고 결과만 돌려준다', async () => {
      const a = await saveRubric();
      env.reply(200, goodReply());
      const res = grade(a.id, { save: false });
      expect(res).toMatchObject({ ok: true, saved: false });
      expect(res.result.totalScore).toBe(35);
      expect(env.ss.getSheetByName('1주차 보고서')!.data).toHaveLength(1);
    });

    it('비활성 과제도 채점할 수 있다 (마감 후 채점)', async () => {
      const a = await saveRubric({ active: false });
      env.reply(200, goodReply());
      expect(grade(a.id).ok).toBe(true);
    });

    it('학생 키 방식이어도 교수자 키를 쓰고, 키가 없으면 안내한다', async () => {
      const a = await saveRubric();
      env.post({ action: 'adminSaveSettings', ...admin, settings: { keyMode: 'student' } });
      env.reply(200, goodReply());
      grade(a.id);
      expect(env.calls[0].auth).toBe('Bearer prof-key-1234567890');
      delete env.props.MINDLOGIC_API_KEY;
      expect(grade(a.id)).toMatchObject({ ok: false, code: 'NOT_CONFIGURED' });
    });

    it('이미지 문서를 채점한다. 읽을 수 없으면(unreadable) 기록하지 않는다', async () => {
      const a = await saveRubric();
      env.reply(200, goodReply());
      expect(grade(a.id, { text: '', images: [{ mimeType: 'image/jpeg', data: 'QUJD' }] }).ok).toBe(true);
      env.reply(200, llm({ unreadable: true, overall: '', strengths: [], improvements: [], criteria: [] }));
      expect(grade(a.id)).toMatchObject({ ok: false, code: 'UNREADABLE' });
      expect(env.ss.getSheetByName('1주차 보고서')!.data).toHaveLength(2);
    });

    it('잘못된 입력은 AI를 부르기 전에 거부한다 (학번·이름·내용·과제)', async () => {
      const a = await saveRubric();
      expect(grade(a.id, { studentId: 'abc' })).toMatchObject({ ok: false, code: 'BAD_INPUT' });
      expect(grade(a.id, { studentName: '' })).toMatchObject({ ok: false, code: 'BAD_INPUT' });
      expect(grade(a.id, { text: '짧음' })).toMatchObject({ ok: false, code: 'EMPTY' });
      expect(grade('nope')).toMatchObject({ ok: false, code: 'NO_ASSIGNMENT' });
      expect(env.calls).toHaveLength(0);
    });

    it('아주 긴 문서는 오류 없이 앞부분만 채점한다', async () => {
      const a = await saveRubric();
      env.reply(200, goodReply());
      expect(grade(a.id, { text: '가'.repeat(40000) }).ok).toBe(true);
      expect(String((env.calls[0].payload as any).messages[1].content[0].text).length).toBeLessThan(31000);
    });

    it('저장 범위가 "점수만"이면 일괄 채점도 원문과 피드백을 시트에 남기지 않는다', async () => {
      const a = await saveRubric();
      env.post({ action: 'adminSaveSettings', ...admin, settings: { storeMode: 'scores' } });
      env.reply(200, goodReply());
      grade(a.id, { text: '개인적인 초안이 들어 있는 문서입니다.' });
      const row = env.ss.getSheetByName('1주차 보고서')!.data[1];
      expect(row.slice(8, 12)).toEqual(['', '', '', '']);
      expect(JSON.stringify(env.ss.sheets.map((sh) => sh.data))).not.toContain('개인적인 초안');
    });

    it('AI 오류는 그대로 알려 주고 기록하지 않는다', async () => {
      const a = await saveRubric();
      env.reply(402, 'x');
      expect(grade(a.id)).toMatchObject({ ok: false, code: 'NO_CREDIT' });
      expect(env.ss.getSheetByName('1주차 보고서')!.data).toHaveLength(1);
    });
  });

  describe('관리자 조회·설정', () => {
    it('과제별 제출 기록을 표로 돌려준다 (루브릭 버전별 탭 선택 가능)', async () => {
      const a = await saveRubric();
      env.reply(200, llm({ unreadable: false, overall: '좋음', strengths: [], improvements: [], criteria: [{ id: 'c1', score: 7, comment: '' }, { id: 'c2', score: 9, comment: '' }] }));
      env.post({ action: 'feedback', ...student, assignmentId: a.id, text: '충분히 긴 제출 문서입니다.' });
      const res = env.post({ action: 'adminSubmissions', ...admin, assignmentId: a.id });
      expect(res.ok).toBe(true);
      expect(res.headers[4]).toBe('총점');
      expect(res.rows).toHaveLength(1);
      expect(res.rows[0][1]).toBe('20241234');
      expect(env.post({ action: 'adminSubmissions', ...admin, assignmentId: a.id, sheetName: '존재하지 않는 탭' }).sheetName).toBe(a.sheetName);
    });

    it('설정을 저장하면 범위를 보정하고 새 값이 다음 호출에 쓰인다', () => {
      const res = env.post({ action: 'adminSaveSettings', ...admin, settings: { model: 'gemini-3.7-flash', temperature: 9, maxTokens: 5, maxAttempts: 9999, storeMode: 'weird', keyMode: 'weird', persona: { strictness: 99, feedbackStyle: 'x', maxIssues: 0 } } });
      expect(res.settings).toMatchObject({ model: 'gemini-3.7-flash', temperature: 0, maxTokens: 16000, maxAttempts: 2, storeMode: 'full', keyMode: 'professor' });
      expect(res.settings.persona).toMatchObject({ strictness: 4, feedbackStyle: 'questions', maxIssues: 5 });
      expect(env.post({ action: 'adminLogin', ...admin }).settings.model).toBe('gemini-3.7-flash');
    });

    it('모델 이름에 이상한 문자가 있으면 거부한다', () => {
      expect(env.post({ action: 'adminSaveSettings', ...admin, settings: { model: 'a b; drop' } })).toMatchObject({ ok: false, code: 'BAD_INPUT' });
    });

    it('온도를 비우면 요청에 temperature를 넣지 않는다', async () => {
      const a = await saveRubric();
      env.post({ action: 'adminSaveSettings', ...admin, settings: { temperature: null } });
      env.reply(200, llm({ unreadable: false, overall: '', strengths: [], improvements: [], criteria: [{ id: 'c1', score: 1, comment: '' }, { id: 'c2', score: 1, comment: '' }] }));
      env.post({ action: 'feedback', ...student, assignmentId: a.id, text: '충분히 긴 제출 문서입니다.' });
      expect(env.calls[0].payload).not.toHaveProperty('temperature');
    });

    it('키 확인은 모델 목록과 크레딧 조회 결과를 돌려준다', () => {
      env.reply(200, { data: [{ id: 'claude-sonnet-5', type: 'llm' }, { id: 'img-model', type: 'image' }] });
      env.reply(200, { balance: 1234 });
      const res = env.post({ action: 'adminCheckKey', ...admin });
      expect(res).toMatchObject({ ok: true, models: ['claude-sonnet-5'], credits: { balance: 1234 } });
    });
  });
});
