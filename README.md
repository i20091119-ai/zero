# 조퇴확인증 (Early Leave Pass)

조퇴하는 학생에게 **조퇴확인증을 발급·인쇄**하고, 모든 기록을 **Cloudflare D1**에 저장해 **대시보드**에서 한눈에 보는 웹앱입니다.

| 화면 | 주소 | 설명 |
|---|---|---|
| 발급 | `/` | 학생 정보·사유 입력 → 실시간 미리보기 → 발급하고 인쇄 |
| 대시보드 | `/dashboard.html` | 기간별 건수, 일별 추이, 사유·학년·시간대 분포, 반복 조퇴 학생, 전체 기록 검색·CSV |
| 교문 확인 | `/v/<id>` | 확인증의 QR을 휴대폰으로 찍으면 **유효 / 만료 / 취소** 여부 표시 |

## 기능

- **확인증 인쇄**: A5, A4, 영수증(80mm 감열) 3가지 용지 지원. 발급번호(`YYYYMMDD-NNN`), 학년·반·번호·이름, 조퇴 일시, 사유, 보호자 통화 확인 여부, 귀가 방법, 확인 교사, 교문 확인용 QR이 들어갑니다.
- **기록**: 누가, 언제, 무슨 사유로, 어느 교사의 확인을 받아 조퇴했는지를 D1에 저장합니다. 재인쇄 횟수도 기록합니다.
- **취소**: 잘못 발급한 확인증은 대시보드에서 취소합니다. 취소된 확인증의 QR을 찍으면 "취소된 확인증"으로 나옵니다.
- **교문 QR 확인**: 발급 당일에만 "유효"로 표시됩니다. 확인 화면에는 조퇴 사유가 나오지 않습니다.
- **잠금**: 발급과 대시보드는 관리자 PIN이 있어야 쓸 수 있습니다. 교문 확인 페이지는 PIN 없이 열립니다.
- 다크 모드와 모바일 화면을 지원합니다.

## 구조

```
src/index.js              Cloudflare Worker (API)
migrations/0001_init.sql  D1 테이블
public/                   정적 화면 (발급, 대시보드, 교문 확인)
  assets/common.js        공용 로직 (API, PIN, 확인증 렌더링, 인쇄)
  assets/vendor/qrcode.js QR 생성 라이브러리 (MIT, Kazuhiko Arase)
```

## 배포 (처음 한 번)

Cloudflare 계정과 Node.js 18 이상이 필요합니다.

```bash
npm install
```

```bash
npx wrangler login
```

```bash
npx wrangler d1 create early-leave-db
```

위 명령이 출력한 `database_id`를 `wrangler.toml`의 `database_id`에 붙여 넣고, `SCHOOL_NAME`도 학교 이름으로 바꿉니다.

```bash
npm run db:init:remote
```

```bash
npx wrangler secret put ADMIN_PIN
```

```bash
npm run deploy
```

배포가 끝나면 `https://early-leave-pass.<계정>.workers.dev` 주소가 나옵니다. 교무실 PC에서 이 주소를 열고 PIN을 입력하면 바로 사용할 수 있습니다.

## 로컬 실행

```bash
echo "ADMIN_PIN=1234" > .dev.vars
```

```bash
npm run db:init:local
```

```bash
npm run dev
```

브라우저에서 http://localhost:8787 을 엽니다.

## 프린터 설정 팁

- 브라우저 인쇄 창에서 **여백: 없음(또는 기본값)**, **배율: 100%**, **배경 그래픽: 켬**을 선택합니다.
- 용지 선택(A5 / A4 / 영수증)은 발급 화면 미리보기 위쪽에서 바꾸고, 이 PC에 저장됩니다.
- 교무실 PC에서 **인쇄 창 없이 바로 출력**하려면 Chrome을 `--kiosk-printing` 옵션으로 실행합니다. 기본 프린터로 바로 나갑니다.
  - Windows 바로가기 대상 예: `"C:\Program Files\Google\Chrome\Application\chrome.exe" --kiosk-printing https://early-leave-pass.<계정>.workers.dev`

## 보안·개인정보

- 학생 개인정보를 다루므로 PIN은 추측하기 어려운 값으로 정하세요. 6자리 이상을 권장합니다.
- 더 강한 보호가 필요하면 Cloudflare Zero Trust의 **Access**로 `/`와 `/dashboard.html`, `/api/*`를 학교 계정에만 열어 두고, `/v/*`와 `/api/verify/*`, `/api/config`, `/assets/*`는 공개로 둡니다.
- 교문 QR 주소에는 추측할 수 없는 무작위 ID가 쓰입니다.
