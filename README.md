# Gen Z Lab. 27Q1 워크샵 플랫폼

워크샵 하루를 한 사이트로 진행하는 웹앱입니다. 참여자는 Knox ID로 출석하고, 진행자가 관리 화면에서 프로그램을 바꾸면 모든 휴대폰과 발표 화면이 함께 넘어갑니다. 2027년 1월 8일(금), 100명 기준입니다.

## 접속 주소

저장소: <https://github.com/genzlab-mx/27Q1_workshop_platform> (아래 주소는 GitHub Pages를 켜면 열립니다)

| 화면 | 누가 | 주소 |
|---|---|---|
| 참여 | 참여자 · 스마트폰 | `https://genzlab-mx.github.io/27Q1_workshop_platform/` |
| 발표 | 프로젝터 · 전체화면(F11) | 위 주소 + `screen.html` |
| 관리 | 진행자 · 노트북, 휴대폰 | 위 주소 + `admin.html` |

- 석식 투표만 따로 돌릴 때는 참여 주소 뒤에 `?p=dinner`를 붙입니다. 이 링크로 들어와도 **출석으로 잡히므로**, 당일 시작 전에 출석 초기화를 누릅니다.
- `admin.html?tab=roster`처럼 열면 그 탭부터 보입니다(`control`, `roster`, `dinner`, `teamvote`, `theme`).

**서버 없이 미리보기**: `admin.html?demo=1`, `index.html?demo=1&p=dinner`, `screen.html?demo=1&p=teamvote&reveal=top`. 저장되지 않습니다.

## 처음 설정하기

[supabase/SETUP.md](supabase/SETUP.md)를 위에서부터 따라 합니다.

## 진행 흐름

1. **명단 · 조**에서 `Knox ID, 이름, 조 번호`를 붙여 넣어 명단을 올립니다. 엑셀에서 세 칸을 복사해도 됩니다.
2. **조 설정**에서 담당 CC를 적고, 운영진 조 이름을 `Chief Crew`로 바꿉니다. 자동으로 출석 집계와 우수팀 후보에서 빠집니다.
3. 참여자가 QR이나 링크로 들어와 Knox ID를 적고 **출석하기**를 누릅니다. 명단에 없으면 이름을 받아 "미배정"으로 들어옵니다.
4. **메인 관제**에서 프로그램을 누르면 모든 화면이 넘어갑니다.

| 프로그램 | 휴대폰 | 발표 화면 |
|---|---|---|
| 대기 | 우리 조와 조원 | QR, 참석 인원 |
| 석식 투표 | 참석 / 미참석 | QR, 응답 인원 |
| 우수팀 투표 | 본인 조를 뺀 조 중 하나 | QR, 투표 인원 → 공개하면 결과 |
| 마무리 | 끝인사 | 끝인사 |

**우수팀 결과**: **우수팀 투표** 탭에서 **1위만 공개** 또는 **전체 순위 공개**를 누릅니다. 누르는 순간 투표가 마감되고, 메인 관제가 "우수팀 투표"일 때 발표 화면에 나옵니다. **공개 취소**를 누르면 투표가 다시 열립니다.

**화면 꾸미기**: 배경을 이미지, 단색, 그라데이션으로 바꾸고 첫 화면과 마무리 문구를 고칩니다. 저장하면 모든 화면에 바로 적용됩니다.

## 구성

```
index.html · screen.html · admin.html    참여 · 발표 · 관리 화면
config.js            Supabase 주소, 공개 키, 세션 코드
js/defaults.js       이번 워크샵의 기본 문구와 배경 (분기마다 수정)
js/programs.js       프로그램 목록
js/modules/<id>.js   프로그램마다의 휴대폰 · 발표 · 관리 화면
js/common.js         연결, 알림, 확인창, CSV, 모듈 교체        js/theme.js   배경과 글자색
js/app.js · screen.js · admin.js    세 화면의 뼈대
js/admin-roster.js · admin-theme.js  명단 · 조 탭, 화면 꾸미기 탭
js/demo.js           ?demo=1 에서 쓰는 가짜 서버
supabase/            core.sql(DB), functions/admin(관리 서버), SETUP.md(설정 순서)
scripts/             fake-people.mjs(가짜 참여자 시험)
```

아이스브레이킹 게임이나 다른 프로그램을 넣고 빼는 방법은 [WORKSHOP_PLATFORM_PROMPT.md](WORKSHOP_PLATFORM_PROMPT.md) 3부에 있습니다.

## 배포

```bash
git add -A
git commit -m "변경 내용"
git push origin main
git push origin main:gh-pages
```

- 스크립트나 스타일을 고쳤으면 세 HTML의 `?v=` 값을 모두 새 값으로 바꿉니다. 바꾸지 않으면 최대 10분 동안 예전 파일이 보일 수 있습니다.
- `supabase/` 안의 파일은 GitHub에 올려도 서버에 반영되지 않습니다. Supabase 대시보드에서 다시 실행하거나 배포합니다.

## 가짜 참여자 시험

`config.js`의 **실제 DB**에 100명이 들어가 투표합니다. 조가 있어야 우수팀 투표까지 하므로 명단을 먼저 올립니다.

```bash
node scripts/fake-people.mjs --yes
```

지울 때는 관리자 비밀번호를 환경 변수로 넣고 실행합니다(PowerShell).

```powershell
$env:ADMIN_PASSWORD = "관리자 비밀번호"; node scripts/fake-people.mjs --yes --clean
```

## 당일 점검

**전날**

- [ ] Supabase 프로젝트가 일시정지되지 않았는지 확인
- [ ] 명단, 조 이름, 담당 CC, 운영진 조 확인
- [ ] 배경과 문구를 실제 휴대폰과 프로젝터에서 확인
- [ ] 메인 관제에서 프로그램을 하나씩 눌러 보고 "대기"로 되돌리기
- [ ] 테스트 참가자와 테스트 투표 지우기

**시작 전**

- [ ] 행사장 네트워크에서 `supabase.co`, `github.io`, `cdn.jsdelivr.net`이 열리는지 확인
- [ ] 발표 화면은 프로젝터에(F11), 관리 화면은 진행자 노트북에만
- [ ] **출석 초기화** 후 "대기"인지, 우수팀 결과가 공개 상태가 아닌지 확인
- [ ] Knox 메신저에 참여 링크 공유

**끝난 뒤**

- [ ] 석식 CSV 받기, 참가자 개인정보 정리(필요 없으면 Supabase 프로젝트 삭제)

## 문제가 생기면

| 증상 | 확인할 것 |
|---|---|
| 휴대폰이 프로그램을 안 따라옴 | 30초 안에 저절로 맞춰집니다. 급하면 새로고침 |
| "워크샵에 연결하지 못했어요" | Supabase 일시정지, `config.js`, 행사장 네트워크 |
| "투표할 조가 아직 없어요" | 우수팀 투표 탭에서 후보 조 확인 |
| 투표가 안 됨 | 결과가 공개 상태인지 확인. **공개 취소**를 누르면 다시 열립니다 |
| 그 밖의 설정 문제 | [SETUP.md의 "잘 안 될 때"](supabase/SETUP.md#잘-안-될-때) |

## 알아 둘 점

- Knox ID는 비밀번호 없이 적기만 하면 입장됩니다. 다른 사람의 ID를 알면 그 사람의 이름과 조를 보고 대신 투표할 수 있습니다.
- 이름, Knox ID, 투표 내용은 공개 키로 직접 읽을 수 없습니다. 관리자 비밀번호나 Supabase 대시보드 권한이 있는 사람만 봅니다.
- 문구, 공지, 배경은 누구나 읽을 수 있는 값입니다. 비밀을 적지 마세요.
- 관리자 비밀번호를 바꾸려면 Supabase secret `ADMIN_PASSWORD`를 바꿉니다.
