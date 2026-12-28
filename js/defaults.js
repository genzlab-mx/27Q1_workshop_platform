// 이번 워크샵의 기본 문구, 색, 배경. 분기마다 이 파일을 고칩니다.
// 관리 화면의 '화면 꾸미기'에서 저장한 값이 있으면 그 값이 먼저입니다.
window.WS_DEFAULTS = {
  texts: {
    welcome: "2027 Gen Z Lab.\n1분기 워크샵에 오신 것을\n환영합니다!",
    endTitle: "오늘 함께해 주셔서\n고마워요!",
    endBody: "워크샵이 모두 끝났어요.\n조심히 들어가세요.",
  },
  theme: {
    main: "#000000",                     // 기본 색: 글자, 진한 버튼 (별자리 원정대의 검정)
    point: "#D4AF37",                    // 포인트 색: 주요 버튼, 강조 (별자리 원정대의 골드)
    mode: "color",                       // image | color | gradient
    image: "assets/background.jpg",      // 관리 화면에서 "이미지"를 고르면 나오는 배경
    imagePortrait: null,                 // 휴대폰에서만 쓸 이미지
    portraitFit: "rotate",               // cover(자르기) | rotate(90도 돌리기)
    color: "#000000",                    // 별자리 원정대의 검정
    color2: "#1D1705",
    text: "auto",                        // auto | dark | light
    tone: "light",                       // 실제 글자색
    tonePortrait: "light",
    overlay: 0,                          // 0~60 (%)
  },
};
