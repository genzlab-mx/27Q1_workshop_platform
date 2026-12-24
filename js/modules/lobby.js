// lobby: 대기
(function () {
  const { h, mascot, register } = window.WS;
  let ui = null;
  register("lobby", {
    phone: {
      mount(el) {
        ui = { hello: h("h1"), team: h("div.big"), mates: h("div.chips") };
        ui.wrap = h("div.stack", h("div.label", "함께하는 사람들"), ui.mates);
        el.append(ui.hello,
          h("div.glass.card.with-mascot", mascot(), h("div.label", "우리 조"), ui.team, ui.wrap),
          h("p.hint", "곧 프로그램이 시작돼요.", h("br"), "이 화면을 켜 두면 자동으로 넘어갑니다."));
      },
      update({ me }) {
        const mates = me.teammates || [];
        ui.hello.textContent = me.name + "님, 반가워요!";
        ui.team.textContent = me.team_name || "조 배정을 기다리는 중이에요";
        ui.mates.replaceChildren(...mates.map((n) => h("span.chip", n)));
        ui.wrap.hidden = !mates.length;
      },
    },
    screen: {
      mount(el, ctx) {
        ui = ctx.qrCard({ eyebrow: "곧 시작합니다", title: "QR을 찍거나\nKnox 메신저에 전송된\n링크를 클릭해 주세요!" });
        el.append(ui.el);
      },
      update({ progress }) { ui.setStat(progress && progress.total, progress && progress.joined, "참석"); },
    },
  });
})();
