// end: 마무리
(function () {
  const { h, mascot, register, texts } = window.WS;
  let ui = null;
  const update = (ctx) => {
    const t = texts(ctx.session);
    ui.title.textContent = t.endTitle;
    ui.body.textContent = t.endBody;
  };
  register("end", {
    phone: {
      mount(el) {
        ui = { title: h("h1.lines"), body: h("p.desc.lines") };
        el.append(ui.title, h("div.glass.card.closed", mascot(), ui.body));
      },
      update,
    },
    screen: {
      mount(el) {
        ui = { title: h("div.s-title.lines"), body: h("div.s-body.lines") };
        el.append(h("div.s-center.glass", mascot(), ui.title, ui.body));
      },
      update,
    },
  });
})();
