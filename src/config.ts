/**
 * Google Apps Script 웹 앱 주소(배포 URL, `/exec` 로 끝남).
 * GitHub 저장소의 Settings → Secrets and variables → Actions → Variables 에
 * `GAS_URL` 이름으로 등록하면 배포할 때 자동으로 들어갑니다.
 * (이 주소는 비밀이 아닙니다. 접근은 수강 코드·관리자 비밀번호로 막습니다.)
 */
export const GAS_URL: string = (import.meta.env.VITE_GAS_URL as string | undefined) ?? '';

/** 서버를 쓸 수 있는 상태인지 (체험판은 브라우저 안의 가짜 서버를 씁니다) */
export const HAS_BACKEND: boolean = !!import.meta.env.VITE_DEMO || GAS_URL !== '';
