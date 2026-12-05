import { afterEach, describe, expect, it, vi } from 'vitest';
import { combineSubmission, joinPdfItems, kindOf, MAX_TEXT_CHARS, unsupportedMessage, type AttachedFile } from './files';

describe('파일 종류 판별 (종류를 비워 보내는 기기 포함)', () => {
  const cases: [string, string, string | null][] = [
    ['과제.pdf', 'application/pdf', 'pdf'],
    ['과제.PDF', '', 'pdf'], // 종류 정보 없음 + 대문자 확장자
    ['scan.jpg', 'image/jpeg', 'image'],
    ['IMG_0001.JPG', '', 'image'],
    ['캡처.png', '', 'image'],
    ['사진.webp', 'image/webp', 'image'],
    ['사진.jpeg', '', 'image'],
    ['IMG_1234.HEIC', 'image/heic', 'heic'],
    ['IMG_1234.heif', '', 'heic'],
    ['메모.txt', 'text/plain', 'text'],
    ['메모.TXT', '', 'text'],
    ['보고서.hwp', 'application/x-hwp', null],
    ['보고서.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', null],
    ['발표.pptx', '', null],
    ['이름없음', '', null],
  ];
  it.each(cases)('%s (%s) → %s', (name, type, kind) => {
    expect(kindOf({ name, type })).toBe(kind);
  });
});

describe('올릴 수 없는 파일 안내', () => {
  it('한글(HWP·HWPX) 파일은 붙여넣기 또는 PDF/텍스트 저장 방법을 알려 준다', () => {
    for (const name of ['과제.hwp', '과제.HWPX']) {
      const m = unsupportedMessage(name);
      expect(m).toContain('한글(HWP) 파일은 읽을 수 없습니다');
      expect(m).toContain('붙여넣');
      expect(m).toContain('PDF');
      expect(m).toContain('텍스트(TXT)');
      expect(m).toContain('PDF로 저장하기');
    }
  });
  it('워드·프레젠테이션·엑셀·그 밖의 형식도 각각 안내한다', () => {
    expect(unsupportedMessage('a.docx')).toContain('워드 파일은 읽을 수 없습니다');
    expect(unsupportedMessage('a.pptx')).toContain('프레젠테이션 파일은 읽을 수 없습니다');
    expect(unsupportedMessage('a.xlsx')).toContain('엑셀(표) 파일은 읽을 수 없습니다');
    expect(unsupportedMessage('a.zip')).toContain('이 형식은 읽을 수 없습니다');
    expect(unsupportedMessage('')).toContain('이 형식은 읽을 수 없습니다');
  });
});

describe('구형 브라우저용 보충 기능', () => {
  afterEach(() => { vi.resetModules(); });

  it('Promise.withResolvers 가 없는 환경(iOS 17.3 이하)에서 채워 넣는다', async () => {
    const P = Promise as unknown as { withResolvers?: unknown };
    const saved = P.withResolvers;
    delete P.withResolvers;
    try {
      vi.resetModules();
      await import('./polyfills');
      const { promise, resolve } = (Promise as unknown as { withResolvers: <T>() => { promise: Promise<T>; resolve: (v: T) => void } }).withResolvers<number>();
      resolve(7);
      await expect(promise).resolves.toBe(7);
    } finally {
      P.withResolvers = saved;
    }
  });

  it('Array.prototype.at / Object.hasOwn 이 없는 환경(iOS 15.3 이하)에서도 동작한다', async () => {
    const at = Array.prototype.at;
    const hasOwn = Object.hasOwn;
    // @ts-expect-error 구형 환경 흉내
    delete Array.prototype.at;
    // @ts-expect-error 구형 환경 흉내
    delete Object.hasOwn;
    try {
      vi.resetModules();
      await import('./polyfills');
      expect([1, 2, 3].at(-1)).toBe(3);
      expect([1, 2, 3].at(0)).toBe(1);
      expect([1, 2, 3].at(5)).toBeUndefined();
      expect(Object.hasOwn({ a: 1 }, 'a')).toBe(true);
      expect(Object.hasOwn({ a: 1 }, 'b')).toBe(false);
    } finally {
      Object.defineProperty(Array.prototype, 'at', { value: at, configurable: true, writable: true });
      Object.defineProperty(Object, 'hasOwn', { value: hasOwn, configurable: true, writable: true });
    }
  });
});

describe('직접 입력과 여러 첨부 파일 합치기', () => {
  const file = (id: string, name: string, text: string, imgs = 0): AttachedFile => ({
    id,
    name,
    prepared: { text, images: Array.from({ length: imgs }, (_, i) => ({ mimeType: 'image/jpeg', data: `${id}-${i}` })), note: '' },
  });

  it('파일이 없거나 하나면 예전처럼 이름표 없이 이어 붙인다', () => {
    expect(combineSubmission('  직접 쓴 글  ', [])).toMatchObject({ text: '직접 쓴 글', images: [], hasContent: true });
    const one = combineSubmission('직접 쓴 글', [file('a', '보고서.pdf', 'PDF 본문')]);
    expect(one.text).toBe('직접 쓴 글\n\nPDF 본문');
    expect(one.text).not.toContain('[첨부');
  });

  it('파일이 둘 이상이면 파일마다 이름표를 붙이고, 이미지는 순서대로 이어 붙인다', () => {
    const r = combineSubmission('', [file('a', '초청장.pdf', '초청 문구'), file('b', '구글폼 캡처.png', '', 2), file('c', '스캔.pdf', '', 1)]);
    expect(r.text).toBe('[첨부 1: 초청장.pdf]\n초청 문구\n\n[첨부 2: 구글폼 캡처.png — 이미지 2장]\n\n[첨부 3: 스캔.pdf — 이미지 1장]');
    expect(r.images.map((i) => i.data)).toEqual(['b-0', 'b-1', 'c-0']);
    expect(r.hasContent).toBe(true);
  });

  it('직접 입력한 글도 파일이 2개 이상이면 이름표로 구분한다', () => {
    const r = combineSubmission('설명입니다', [file('a', 'a.txt', 'A'), file('b', 'b.txt', 'B')]);
    expect(r.text.startsWith('[직접 입력한 내용]\n설명입니다\n\n[첨부 1: a.txt]')).toBe(true);
  });

  it('이름표만 있고 내용이 없으면 내용 없음으로 본다', () => {
    expect(combineSubmission('', [file('a', 'a.txt', ' '), file('b', 'b.txt', '')]).hasContent).toBe(false);
  });

  it('파일 이름의 줄바꿈과 긴 이름을 정리한다', () => {
    const r = combineSubmission('', [file('a', '가\n나'.padEnd(200, '다'), 'X'), file('b', 'b.txt', 'Y')]);
    expect(r.text.split('\n')[0].length).toBeLessThanOrEqual('[첨부 1: ]'.length + 80);
    expect(r.text.split('\n')[0]).not.toContain('\r');
  });

  it('글자 수 상한을 넘으면 자르고 알린다', () => {
    const r = combineSubmission('가'.repeat(MAX_TEXT_CHARS), [file('a', 'a.txt', '나'.repeat(100)), file('b', 'b.txt', '다')]);
    expect(r.text).toHaveLength(MAX_TEXT_CHARS);
    expect(r.truncated).toBe(true);
    expect(combineSubmission('짧은 글', []).truncated).toBe(false);
  });
});

describe('PDF 글자 조각 이어 붙이기 (없던 띄어쓰기를 만들지 않음)', () => {
  const it_ = (str: string, x: number, y = 700, width = str.length * 10, hasEOL = false) => ({ str, transform: [10, 0, 0, 10, x, y], width, hasEOL });
  it('붙어 있는 조각(글자 모양만 바뀐 경우)은 공백 없이 잇는다', () => {
    expect(joinPdfItems([it_('안녕', 0), it_('하세요', 20)])).toBe('안녕하세요');
  });
  it('실제로 떨어진 조각은 한 칸 띄운다', () => {
    expect(joinPdfItems([it_('저는', 0), it_('학교에', 40)])).toBe('저는 학교에');
  });
  it('줄이 바뀌면 공백이 아니라 줄바꿈으로 남긴다', () => {
    expect(joinPdfItems([it_('학교', 0, 700, 20, true), it_('에 갑니다', 0, 686)])).toBe('학교\n에 갑니다');
    expect(joinPdfItems([it_('학교', 0, 700), it_('에', 0, 686)])).toBe('학교\n에');
  });
  it('이미 공백이 있으면 또 넣지 않고, 빈 조각은 무시한다', () => {
    expect(joinPdfItems([it_('저는 ', 0), it_('', 30), it_('학교', 60)])).toBe('저는 학교');
  });
});
