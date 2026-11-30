# AI 과제 피드백

학생이 과제(텍스트·PDF·이미지)를 제출하면, 교수자가 정한 **루브릭**과 **페르소나**에 따라 AI(마인드로직 API)가 항목별로 채점하고 피드백하는 웹 앱입니다. 결과는 과제별 구글 시트 탭에 쌓입니다.

- 화면: React + Vite → **GitHub Pages** 로 배포 (Netlify 불필요)
- 서버: **Google Apps Script** (API 키·비밀번호·루브릭·프롬프트 보관, AI 호출, 시트 기록)
- AI: [마인드로직 API Gateway](https://docs.mindlogic.ai/docs/general/api-gateway/getting-started/overview) (OpenAI 호환)

## 기능

**교수자**
- 과제·평가 항목을 **개수 제한 없이** 만들기 (항목별 배점, 평가 관점, 수준별 기준, 감점 규칙, 학생 공개 여부)
- **엑셀 양식**으로 루브릭 일괄 작성·가져오기
- **페르소나** 설정: 역할, 어조, 엄격도, 피드백 방식(질문/힌트/직접 수정), 모범 답안 허용 여부 — 전공에 맞게 변경
- 과제별로 **별도의 시트 탭**에 제출 기록 저장, 화면에서 조회·CSV 다운로드
- API 키 방식 선택: 교수자 키 / 학생 본인 키 / 학생 선택
- 수강 코드, 시간당 요청 한도, 관리자 비밀번호 관리

**학생**
- 학번·이름·수강 코드로 입장 → 과제 선택 → 평가 기준 확인 → 텍스트 입력 또는 PDF·이미지 첨부 → 항목별 점수와 피드백
- 스캔본 PDF는 자동으로 이미지로 변환해 전달

## 설정하기

[docs/SETUP.md](docs/SETUP.md) 를 따라 하세요.

## 개발

```bash
npm install
npm test          # 백엔드(Code.gs)·루브릭 엑셀·CSV 테스트
npm run lint      # 타입 검사
VITE_GAS_URL=https://script.google.com/macros/s/.../exec npm run dev
```

| 경로 | 내용 |
|---|---|
| `gas/Code.gs` | Apps Script 백엔드 (시트에 붙여넣어 사용) |
| `gas/fakeEnv.ts`, `gas/code.test.ts` | 구글 서비스를 흉내 낸 환경에서 `Code.gs` 를 실행하는 테스트 |
| `src/components/` | 학생 화면, 관리자 화면 |
| `src/lib/` | API 호출, 파일 처리(PDF·이미지), 루브릭 엑셀, 페르소나 프리셋 |
| `.github/workflows/deploy.yml` | GitHub Pages 자동 배포 |

## 보안 설계

- API 키·관리자 비밀번호·수강 코드는 Apps Script 스크립트 속성에만 있고, 브라우저와 저장소에는 없습니다.
- 루브릭·페르소나·프롬프트는 서버에서 조립합니다. 학생이 요청을 조작해 기준이나 점수를 바꿀 수 없습니다.
- 점수는 서버가 범위를 보정하고 합산합니다. 학생 문서 속의 지시문은 따르지 않도록 프롬프트에 명시했습니다.
- 시트·CSV에서 수식으로 실행될 수 있는 입력은 무력화합니다.
- 관리자 비밀번호는 10회 실패 시 10분간 잠깁니다.
