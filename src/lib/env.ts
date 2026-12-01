/** 접속 환경(인앱 브라우저·구형 브라우저) 판별. 화면과 분리해서 테스트합니다. */

export interface InAppInfo {
  /** 학생에게 보여 줄 앱 이름 */
  name: string;
  kakao: boolean;
}

const IN_APP: [RegExp, string][] = [
  [/KAKAOTALK/i, '카카오톡'],
  [/NAVER\(inapp/i, '네이버 앱'],
  [/Instagram/i, '인스타그램'],
  [/FBAN|FBAV|FB_IAB/i, '페이스북'],
  [/\bLine\//i, '라인'],
  [/DaumApps/i, '다음 앱'],
  [/\bBAND\//i, '밴드'],
  [/Snapchat/i, '스냅챗'],
  [/musical_ly|BytedanceWebview|TikTok/i, '틱톡'],
  [/everytimeApp/i, '에브리타임'],
];

/** 앱 안에서 열린 화면(인앱 브라우저)이면 앱 이름을, 일반 브라우저면 null 을 돌려줍니다. */
export function detectInAppBrowser(ua: string): InAppInfo | null {
  for (const [re, name] of IN_APP) {
    if (re.test(ua)) return { name, kakao: name === '카카오톡' };
  }
  return null;
}

export function isIOS(ua: string, maxTouchPoints = 0): boolean {
  // iPadOS 13+ Safari 는 "Macintosh" 로 위장하므로 터치 지원 여부로 구분합니다.
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && maxTouchPoints > 1);
}

export function isAndroid(ua: string): boolean {
  return /Android/i.test(ua);
}

/**
 * 인앱 브라우저에서 기본 브라우저(Safari/Chrome)로 넘기는 주소.
 * - 카카오톡: 전용 주소(iOS·안드로이드 공통)
 * - 안드로이드의 그 밖의 앱: Chrome 으로 여는 intent 주소
 * - iOS 의 그 밖의 앱: 자동 전환 방법이 없어 null (안내 문구 + 주소 복사로 대신함)
 */
export function externalOpenUrl(ua: string, href: string): string | null {
  const app = detectInAppBrowser(ua);
  if (!app) return null;
  if (app.kakao) return `kakaotalk://web/openExternal?url=${encodeURIComponent(href)}`;
  if (isAndroid(ua)) {
    try {
      const u = new URL(href);
      return `intent://${u.host}${u.pathname}${u.search}${u.hash}#Intent;scheme=${u.protocol.replace(':', '')};package=com.android.chrome;end`;
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * 화면(Tailwind 4)이 제대로 그려지는 최소 환경: Safari/iOS 16.4+, Chrome 111+, Firefox 128+.
 * 이 기준에 못 미치면 일부 화면이 깨질 수 있어 경고를 보여 줍니다.
 */
export function isLikelyUnsupported(win: { CSS?: { registerProperty?: unknown } }): boolean {
  return !(win.CSS && typeof win.CSS.registerProperty === 'function');
}
