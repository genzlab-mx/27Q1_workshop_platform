# Supabase 설정 순서

위에서 아래로 한 번만 따라 하면 됩니다. 워크샵마다 **새 프로젝트**로 시작합니다.

> **누구에게도(채팅 포함) 보내면 안 되는 것**: DB 비밀번호, secret / service_role 키, 관리자 비밀번호.
> 코드에 넣어도 되는 것은 **Project URL**과 **publishable 키** 두 개뿐입니다.

## 0. 시작하기 전에

- 무료 요금제는 켜 둘 수 있는 프로젝트가 **2개**입니다. 이미 2개라면 지난 분기 자료를 CSV로 받은 뒤 그 프로젝트를 일시정지하거나 지웁니다. 일시정지한 프로젝트는 세지 않습니다. ([공식 문서](https://supabase.com/docs/guides/platform/billing-on-supabase))
- 무료 프로젝트는 **일주일 동안 거의 쓰지 않으면 자동으로 일시정지**됩니다. 워크샵 전날 대시보드에서 꼭 확인하세요. ([공식 문서](https://supabase.com/kb/faqs/platform/free-project-pausing))
- 실시간 동시 접속은 무료 요금제에서 200개까지입니다. 100명이 휴대폰 한 대씩 쓰면 충분합니다. ([공식 문서](https://supabase.com/docs/guides/realtime/limits))

## 1. 프로젝트 만들기

<https://supabase.com/dashboard> → **New project**

| 항목 | 값 |
|---|---|
| Project name | `genz-27q1` (아무 이름이나 가능) |
| Database password | "Generate a password"로 만들고 비밀번호 관리자에 저장 |
| Region | **Northeast Asia (Seoul)** — 꼭 확인하세요. 만든 뒤에는 바꿀 수 없고, 유럽이나 미국이면 버튼마다 1초 이상 걸립니다 |
| Enable Data API | 체크 |
| Automatically expose new tables | **체크 해제** |
| Enable automatic RLS | 체크 |

## 2. DB 만들기

1. 왼쪽 메뉴 **SQL Editor** → **New query**
2. [`core.sql`](core.sql)을 전부 복사해 붙여 넣고 **Run**
3. 위험한 작업이라는 경고가 뜨면 그대로 실행합니다. `drop trigger`, `revoke` 때문이고 기존 자료는 지우지 않습니다.
4. "Success. No rows returned"가 나오면 새 쿼리를 열어 [`modules/starcrew.sql`](modules/starcrew.sql)(별자리 원정대)도 같은 방법으로 실행합니다. **반드시 `core.sql` 다음에** 실행합니다.

확인: **Table Editor**에 기본 표 5개(`sessions`, `teams`, `participants`, `dinner_rsvp`, `team_votes`)와 `starcrew_`으로 시작하는 표 5개가 있고, `sessions`에 코드가 `27q1`인 줄이 하나 있습니다. **Storage**에는 `branding`이 있습니다.

## 3. 관리자 비밀번호 정하기

**Edge Functions → Secrets**에서 추가합니다.

| 이름 | 값 |
|---|---|
| `ADMIN_PASSWORD` | 관리 화면에 들어갈 비밀번호 (12자 이상 권장) |

이름이 `SUPABASE_`로 시작하는 값은 자동으로 들어 있으니 추가하지 않습니다.

## 4. 관리 서버 올리기

1. **Edge Functions → Deploy a new function → Via Editor**
2. 함수 이름을 **`admin`** 으로 입력
3. 기본 코드를 지우고 [`functions/admin/index.ts`](functions/admin/index.ts)를 전부 붙여 넣기
4. **Deploy function**
5. 배포된 `admin`의 **Details**에서 **Verify JWT**를 **끄고** 저장 (비밀번호로 직접 확인하는 함수입니다)

## 5. 화면과 연결하기

1. **Project Settings → API Keys**(또는 위쪽 **Connect**)에서 **Project URL**과 **publishable 키**(`sb_publishable_...`)를 복사합니다.
2. [`config.js`](../config.js)에 넣습니다.

```js
supabaseUrl: "https://프로젝트ID.supabase.co",
supabaseKey: "sb_publishable_...",
sessionCode: "27q1",
```

예전 방식의 `anon`, `service_role` 키는 2027년 초에 폐기될 예정이니 새 키를 씁니다. ([공식 안내](https://supabase.com/docs/guides/getting-started/migrating-to-new-api-keys))

## 6. 인터넷에 올리기 (GitHub Pages)

1. `config.js`까지 저장소에 올립니다.
2. 저장소 **Settings → Pages** → Source "Deploy from a branch" → 브랜치 `gh-pages`, 폴더 `/ (root)` → **Save**
3. 1~2분 뒤 접속 주소가 나옵니다.

## 7. 확인하기

1. `admin.html`을 열고 비밀번호로 들어갑니다.
2. **명단 · 조** 탭에서 `test.me, 나, 1`을 올립니다.
3. 휴대폰으로 참여 주소를 열어 `test.me`로 출석합니다. 관리 화면에서 초록으로 바뀝니다(몇 초 안).
4. **메인 관제**에서 "석식 투표"를 누르면 휴대폰이 바로 넘어갑니다.
5. **화면 꾸미기**에서 배경을 바꿔 저장하면 휴대폰 배경도 바뀝니다.
6. `test.me`를 지웁니다.

## 잘 안 될 때

| 증상 | 확인할 것 |
|---|---|
| "Supabase Secrets에 ADMIN_PASSWORD를 넣어 주세요" | 3단계 |
| 로그인할 때 "서버에 연결하지 못했어요" | 4단계의 함수 이름이 `admin`인지, 프로젝트가 일시정지되지 않았는지 |
| `Invalid JWT` 또는 `Missing authorization header` | 4-5의 Verify JWT가 켜져 있음 |
| "세션을 찾을 수 없어요" | `config.js`의 `sessionCode`와 `core.sql` 맨 아래 코드가 같은지 |
| "서버가 모르는 동작이에요" | `functions/admin/index.ts`를 최신 코드로 다시 배포 |
| 버튼을 누를 때마다 1~2초씩 늦음 | 프로젝트 리전이 서울인지 확인합니다. 대시보드 **Project Settings → General**에 나옵니다. 서울이 아니면 서울에 새 프로젝트를 만들어 1단계부터 다시 합니다 |
| 화면이 30초쯤 늦게 바뀜 | 네트워크가 실시간 연결을 막는 경우입니다. 느리지만 계속 쓸 수 있습니다. **Database → Publications → supabase_realtime**에 `sessions`가 켜져 있는지도 확인 |
| 별자리 원정대 탭에 "게임 DB가 아직 없어요" | `modules/starcrew.sql`을 실행했는지 |
| 배경 이미지를 올리지 못함 | Storage에 `branding`이 있는지. 없으면 `core.sql`을 다시 실행 |

## 코드를 고친 뒤

GitHub에 올리는 것만으로는 서버가 바뀌지 않습니다.

- `core.sql`을 고쳤으면 SQL Editor에서 다시 실행합니다. 여러 번 실행해도 명단과 투표는 남습니다.
- `modules/starcrew.sql`도 다시 실행할 수 있습니다. 별자리와 진행 상태는 남습니다.
- `js/modules/starcrew-engine.js`(게임 규칙)를 고쳤으면 `node scripts/sync-starcrew.mjs`를 실행한 뒤 아래처럼 다시 배포합니다.
- `functions/admin/index.ts`를 고쳤으면 **Edge Functions → admin → Code**에 다시 붙여 넣고 Deploy합니다.
