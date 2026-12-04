import { afterEach, describe, expect, it, vi } from 'vitest';
import { kindOf, unsupportedMessage } from './files';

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
