import { describe, expect, it } from 'vitest';
import { detectInAppBrowser, externalOpenUrl, isAndroid, isIOS, isLikelyUnsupported } from './env';

const UA = {
  kakaoAndroid: 'Mozilla/5.0 (Linux; Android 13; SM-S918N Build/TP1A.220624.014; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.6099.144 Mobile Safari/537.36 KAKAOTALK 10.4.3',
  kakaoIOS: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 KAKAOTALK 10.4.3',
  naverAndroid: 'Mozilla/5.0 (Linux; Android 12; SM-G991N Build/SP1A.210812.016; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/119.0.0.0 Mobile Safari/537.36 NAVER(inapp; search; 1000; 12.0.1)',
  instaIOS: 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 300.0.0.29.110 (iPhone14,5; iOS 16_5)',
  safariIOS: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1 Mobile/15E148 Safari/604.1',
  chromeAndroid: 'Mozilla/5.0 (Linux; Android 13; SM-S918N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36',
  ipadOS: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1 Safari/605.1.15',
  chromeWin: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  samsungBrowser: 'Mozilla/5.0 (Linux; Android 13; SAMSUNG SM-S918N) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/23.0 Chrome/115.0.0.0 Mobile Safari/537.36',
};
const HREF = 'https://twinkling0808.github.io/docsfeedback/?x=1#top';

describe('인앱 브라우저 감지', () => {
  it('카카오톡·네이버·인스타그램을 알아낸다', () => {
    expect(detectInAppBrowser(UA.kakaoAndroid)).toEqual({ name: '카카오톡', kakao: true });
    expect(detectInAppBrowser(UA.kakaoIOS)).toEqual({ name: '카카오톡', kakao: true });
    expect(detectInAppBrowser(UA.naverAndroid)).toEqual({ name: '네이버 앱', kakao: false });
    expect(detectInAppBrowser(UA.instaIOS)).toEqual({ name: '인스타그램', kakao: false });
  });
  it('일반 브라우저(Safari·Chrome·삼성 인터넷)는 인앱으로 보지 않는다', () => {
    for (const k of ['safariIOS', 'chromeAndroid', 'ipadOS', 'chromeWin', 'samsungBrowser'] as const) {
      expect(detectInAppBrowser(UA[k])).toBeNull();
    }
  });
});

describe('기기 판별', () => {
  it('아이폰·아이패드(데스크톱 사이트 모드 포함)를 iOS로 본다', () => {
    expect(isIOS(UA.safariIOS)).toBe(true);
    expect(isIOS(UA.ipadOS, 5)).toBe(true); // iPadOS 는 Mac 으로 위장 → 터치 지점 수로 구분
    expect(isIOS(UA.ipadOS, 0)).toBe(false); // 실제 Mac
    expect(isIOS(UA.chromeAndroid)).toBe(false);
    expect(isAndroid(UA.chromeAndroid)).toBe(true);
  });
});

describe('기본 브라우저로 여는 주소', () => {
  it('카카오톡은 openExternal 주소(주소 인코딩 포함)', () => {
    for (const ua of [UA.kakaoAndroid, UA.kakaoIOS]) {
      expect(externalOpenUrl(ua, HREF)).toBe(`kakaotalk://web/openExternal?url=${encodeURIComponent(HREF)}`);
    }
  });
  it('안드로이드의 다른 앱은 Chrome intent 주소', () => {
    expect(externalOpenUrl(UA.naverAndroid, HREF)).toBe('intent://twinkling0808.github.io/docsfeedback/?x=1#top#Intent;scheme=https;package=com.android.chrome;end');
  });
  it('iOS의 다른 앱은 자동 전환이 없어 null, 일반 브라우저도 null', () => {
    expect(externalOpenUrl(UA.instaIOS, HREF)).toBeNull();
    expect(externalOpenUrl(UA.safariIOS, HREF)).toBeNull();
    expect(externalOpenUrl(UA.chromeWin, HREF)).toBeNull();
  });
});

describe('구형 브라우저 판별', () => {
  it('registerProperty 가 없으면(Safari 16.3 이하 등) 지원 밖으로 본다', () => {
    expect(isLikelyUnsupported({})).toBe(true);
    expect(isLikelyUnsupported({ CSS: {} })).toBe(true);
    expect(isLikelyUnsupported({ CSS: { registerProperty: () => {} } })).toBe(false);
  });
});
