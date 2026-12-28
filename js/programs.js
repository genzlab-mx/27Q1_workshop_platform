// 프로그램 목록. 메인 관제 버튼과 관리 탭이 이 목록으로 만들어집니다.
// 추가하기: 여기에 한 줄 + js/modules/<id>.js + 세 HTML 에 스크립트 한 줄
//   id   영문 소문자로 시작, 소문자·숫자·_ 만
//   tab  true 이면 관리 화면에 탭이 생깁니다
//   core 항상 들어가는 프로그램 (빼지 않습니다)
window.WS_PROGRAMS = [
  { id: "lobby", label: "대기", desc: "입장하고 우리 조를 확인", core: true },
  // 아이스브레이킹 게임은 여기에 (매번 바뀝니다)
  { id: "starcrew", label: "별자리 원정대", desc: "아이스브레이킹 · 별자리 캐릭터 팀전", tab: true },
  { id: "dinner", label: "석식 투표", desc: "참석 / 미참석", core: true, tab: true },
  { id: "teamvote", label: "우수팀 투표", desc: "발표가 좋았던 조 고르기", core: true, tab: true },
  // 그 밖의 추가 프로그램은 여기에
  { id: "end", label: "마무리", desc: "끝인사 화면", core: true },
];
