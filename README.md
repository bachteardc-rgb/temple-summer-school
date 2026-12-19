# 여름불교학교 신청·관리 웹앱 (Vercel 화면 + Google Sheets 저장)

사찰 여름불교학교의 보호자 신청, 입금 확인, 대기자 명단, 통계, 계정 관리를 한 곳에서 처리하는 웹앱입니다.
화면은 **GitHub 저장소 + Vercel 정적 배포**로 열고, 자료 저장과 권한 관리는 **Google Sheets + Apps Script**가 맡습니다.

## 구조

| 부분 | 어디 | 하는 일 |
| --- | --- | --- |
| 화면 (신청) | `/` → `index.html` + `common.css` + `common.js` + `apply.js` (Vercel) | 보호자 신청서·마감/대기자 안내 전용. 관리자·직원 로그인 버튼이 없습니다. |
| 화면 (관리) | `/admin` → `admin.html` + 같은 `common.css`·`common.js` + `admin.js` + `config.js` (Vercel) | 관리자·직원 로그인, 통계, 전체 명단, 통합 검색, 입금내역서(실시간 검색·입금확인 색상 토글 버튼), 대기자, 계정 관리, 설정(모집 정원), 보고서 인쇄 |
| 서버 | `gas/Code.gs` (Apps Script 웹 앱) | 시트 6개 관리, 로그인, 권한 분리, 정원 마감, 입금 확인, 계정 관리 |

화면은 Apps Script 웹 앱 주소(`/exec`)로 아래 모양의 JSON을 POST로 보냅니다.

    { "action": "api", "args": ["bootstrap", {}] }

`gas/Code.gs` 맨 아래의 `doPost(e)`는 `PUBLIC_API_` 목록에 있는 `api` 하나만 실행하고, `api` 안에서 허용된 동작(`bootstrap`, `login`, `logout`, `submitApplication`, `submitWaitlist`, `getData`, `togglePayment`, `setWaitStatus`, `changePassword`, `listAccounts`, `createAccount`, `updateAccount`, `resetPassword`, `toggleAccount`, `updateSettings`)만 처리합니다. `setupAll`, `clearApplications` 같은 편집기 전용 함수는 `doPost` 화이트리스트에 없습니다.

## 파일 목록

| 파일 | 설명 |
| --- | --- |
| `index.html` | 보호자 신청 페이지 (`https://temple-summer-school.vercel.app/`) |
| `admin.html` | 관리자·직원 페이지 (`https://temple-summer-school.vercel.app/admin`) |
| `common.css` | 두 페이지가 함께 쓰는 연노랑 파스텔톤 스타일 (이모지 0개) |
| `common.js` | 두 페이지가 함께 쓰는 공통 도우미·서버 통신·알림 |
| `apply.js` | 신청 페이지 동작 (신청서, 대기자 등록) |
| `admin.js` | 관리자 페이지 동작 (로그인, 관리 탭 전체) |
| `config.js` | 구글 시트(Apps Script) 연동 주소를 넣는 파일 |
| `vercel.json` | Vercel 정적 배포 설정 (`cleanUrls: true`로 `/admin`을 `admin.html`에 연결) |
| `gas/Code.gs` | Apps Script 서버 코드 (`doPost` JSON 라우터 포함) |
| `gas/appsscript.json` | Apps Script 프로젝트 설정 |
| `gas/배포_안내.md` | 처음 배포하는 순서와 운영 점검표 |

## 1단계. 서버(Apps Script) 배포하기

1. 구글 드라이브에서 새 스프레드시트를 만듭니다. (예: `여름불교학교 신청관리`)
2. 그 시트에서 `확장 프로그램 > Apps Script`를 열고, 기본 코드를 지운 뒤 `gas/Code.gs` 내용을 그대로 붙여넣습니다.
3. `프로젝트 설정`에서 `appsscript.json 매니페스트 파일을 편집기에서 표시`를 켜고, `gas/appsscript.json` 내용으로 바꿉니다.
4. 편집기에서 `setupAll`을 한 번 실행합니다. 시트 6개와 예시 데이터(100가족, 아동 200명, 계정 11개)가 만들어집니다. **다시 실행하면 입력한 자료가 모두 지워지므로** 실제 접수가 시작된 뒤에는 실행하지 마세요.
5. `배포 > 새 배포 > 웹 앱`에서 실행 계정 `나`, 액세스 권한 `모든 사용자`로 배포하고, 나온 주소(`https://script.google.com/macros/s/.../exec`)를 복사합니다.

> 이 구조에서는 Apps Script 프로젝트에 `index.html`을 넣지 않습니다. `/exec` 주소는 서버(JSON API)로만 씁니다.

## 2단계. `config.js`에 연동 주소 넣기

`config.js`를 열어 따옴표 안에 1단계에서 복사한 `/exec` 주소를 붙여넣고 저장합니다.

    window.TSS_GAS_URL = 'https://script.google.com/macros/s/여기에배포ID/exec';

- 주소를 넣으면 보호자 신청, 입금 확인, 통계, 계정 관리가 실제로 동작합니다.
- 비워 두면 화면 맨 위에 `구글 시트 연동 주소(config.js)가 아직 설정되지 않았습니다. 배포 안내에 따라 Apps Script /exec 주소를 넣으면 실제 신청·관리가 동작합니다.` 안내 띠가 보이고, 신청서는 열리지 않습니다. 오류는 나지 않습니다.
- `gas/Code.gs`를 고친 뒤에는 `배포 > 배포 관리 > 수정 > 버전: 새 버전`으로 다시 배포해야 바뀐 내용이 반영됩니다. 주소는 바뀌지 않으니 `config.js`는 그대로 두면 됩니다.

## 권한 분리 (서버 응답 단계에서 차단)

| 역할 | 보이는 범위 |
| --- | --- |
| 보호자 (로그인 없음) | 신청서 작성, 정원 현황, 대기자 등록만 |
| 직원 (`직원1` ~ `직원10`) | 통계, 전체 명단, 통합 검색, 입금내역서, 대기자 명단, 보고서 인쇄. **주민등록번호는 화면에도, 서버가 보내는 응답에도 아예 없습니다.** |
| 관리자 (`admin`) | 직원 기능 모두 + 전체 명단 주민등록번호 보기(기본 가림), 계정 관리, 설정 |

- 직원 계정으로 로그인하면 서버(`getData`)가 주민등록번호(`rrn`) 값을 아예 만들지 않아, 브라우저 개발자 도구로 응답을 살펴봐도 나오지 않습니다. 주민등록번호는 관리자 계정일 때만 서버가 보내 줍니다.
- 비밀번호는 계정마다 다른 소금값을 붙여 SHA-256 해시로만 저장합니다.
- 세션은 CacheService에 6시간 보관하고, 계정을 사용 중지하면 바로 로그아웃됩니다.
- 정원 마감은 `LockService`로 한 번에 한 건씩 처리하며, 정원이 차면 신청서 대신 대기자 등록으로 안내합니다.

## 배포 전 점검표

- [ ] `gas/Code.gs`와 `gas/appsscript.json`을 스프레드시트에 연결된 Apps Script에 넣고 저장했다.
- [ ] `setupAll`을 한 번 실행해 시트 6개(`가족신청`, `아동명단`, `입금확인`, `대기자명단`, `계정관리`, `설정`)가 만들어졌다.
- [ ] 웹 앱을 실행 계정 `나`, 액세스 권한 `모든 사용자`로 배포하고 `/exec` 주소를 `config.js`에 넣었다.
- [ ] 저장소를 올려 Vercel 배포가 끝난 뒤 Vercel 주소를 휴대폰과 컴퓨터에서 열어 신청 화면이 바르게 보이는지 확인했다.
- [ ] `admin`으로 로그인해 초기 비밀번호 `temple1234`를 새 비밀번호로 바꿨다.
- [ ] `직원1` ~ `직원10` 계정을 정리했다. (쓰지 않는 계정은 사용 중지, 이름은 실제 담당자로 수정)
- [ ] 관리자 `설정` 탭에서 사찰명, 행사명, 행사 일시·장소, 은행명, 계좌번호, 예금주, 참가비, 정원, 안내 문구를 실제 값으로 저장했다.
- [ ] 직원 계정으로 로그인해 주민등록번호가 보이지 않는지 확인했다.
- [ ] 테스트 신청 1건을 넣고 입금 확인 체크, 대기자 등록, 보고서 인쇄를 확인했다.
- [ ] 실제 접수 시작 전에 `clearApplications`로 시험 신청 자료를 지웠다.
- [ ] 스프레드시트는 담당자 외에는 공유하지 않았다.

자세한 배포 순서와 운영 안내는 `gas/배포_안내.md`에 있습니다.
