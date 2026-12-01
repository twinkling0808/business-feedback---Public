/**
 * 구형 브라우저(주로 iOS 16 이하 Safari)에 없는 기능을 채워 넣습니다.
 * PDF 엔진(pdf.js)이 Promise.withResolvers 등을 요구하기 때문입니다.
 * (PDF 엔진의 작업 스레드는 자체 호환 코드를 포함한 레거시 빌드를 씁니다.)
 */
type Resolvers<T> = { promise: Promise<T>; resolve: (v: T | PromiseLike<T>) => void; reject: (e?: unknown) => void };

const P = Promise as unknown as { withResolvers?: <T>() => Resolvers<T> };
if (typeof P.withResolvers !== 'function') {
  P.withResolvers = <T>() => {
    let resolve!: Resolvers<T>['resolve'];
    let reject!: Resolvers<T>['reject'];
    const promise = new Promise<T>((a, b) => { resolve = a; reject = b; });
    return { promise, resolve, reject };
  };
}

const O = Object as unknown as { hasOwn?: (o: object, k: PropertyKey) => boolean };
if (typeof O.hasOwn !== 'function') {
  O.hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
}

const A = Array.prototype as unknown as { at?: (i: number) => unknown };
if (typeof A.at !== 'function') {
  Object.defineProperty(Array.prototype, 'at', {
    value(this: unknown[], i: number) {
      const n = Math.trunc(i) || 0;
      return this[n < 0 ? this.length + n : n];
    },
    configurable: true,
    writable: true,
  });
}

export {};
