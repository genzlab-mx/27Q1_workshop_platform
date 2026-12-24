// screen: 발표 화면의 뼈대. 1920×1080 으로 만들고 창 크기에 맞춰 통째로 확대·축소합니다.
(function () {
  const WS = window.WS;
  const { h, mascot, rpc, getSession, subscribe } = WS;
  const $ = (id) => document.getElementById(id);
  const stage = $("stage");
  function fit() {
    const k = Math.min(innerWidth / 1920, innerHeight / 1080);
    stage.style.transform = "translate(" + (innerWidth - 1920 * k) / 2 + "px," + (innerHeight - 1080 * k) / 2 + "px) scale(" + k + ")";
  }
  addEventListener("resize", fit);
  fit();

  let session = null, progress = null;

  // 큰 QR 카드. 대부분의 프로그램이 이 카드 하나로 충분합니다.
  function qrCard({ eyebrow, title, sub }) {
    const url = WS.joinUrl();
    const tile = h("div.qr-tile");
    try { tile.innerHTML = WS.qrSvg(url); } catch (e) { tile.textContent = "QR을 만들지 못했어요"; }
    const done = h("b"), total = h("b"), word = h("span");
    const stat = h("div.s-stat", { hidden: true }, total, "명 중 ", done, "명 ", word);
    return {
      el: h("div.s-card.glass", mascot(), tile, h("div.txt",
        h("div.eyebrow", eyebrow), h("div.big.lines", title), sub ? h("div.sub", sub) : null,
        h("div.addr", url.replace(/^https?:\/\//, "").replace(/\/$/, "")), stat)),
      setStat(all, n, label) {
        stat.hidden = all == null || !all;
        total.textContent = all;
        done.textContent = n;
        word.textContent = label;
      },
    };
  }

  const ctx = {
    get session() { return session; },
    get progress() { return progress; },
    db: WS.db, rpc, toast: WS.toast, ask: WS.ask, askText: WS.askText, joinUrl: WS.joinUrl, qrSvg: WS.qrSvg, qrCard,
    rerender: () => render(),
  };
  // 발표 화면이 따로 없는 프로그램은 이름과 QR을 보여 줍니다.
  const host = WS.createHost("screen", $("host"), ctx, (p) => ({
    mount(el) { el.append(qrCard({ eyebrow: "지금 진행 중", title: p.label, sub: p.desc }).el); },
  }));

  function render() {
    if (!session) return;
    $("msg").hidden = true;
    window.WSTheme.apply(session.settings && session.settings.theme);
    host.show(session.program);
  }
  function follow(next) {
    if (!next) return;
    const moved = !session || session.program !== next.program;
    session = next;
    render();
    if (moved) count();
  }
  const pull = () => getSession().then(follow, () => {});
  const count = () => rpc("wc_progress").then((p) => { progress = p; render(); }, () => {});

  async function start() {
    const message = (t) => { $("msg").textContent = t; $("msg").hidden = false; };
    if (WS.demo) window.WSDemo.start(WS.params.get("p"));
    else if (!WS.configured) return message("config.js에 Supabase 주소와 공개 키를 넣어 주세요.");
    let first = null;
    try { first = await getSession(); } catch (e) { /* 아래에서 안내 */ }
    if (!first) {
      message("워크샵에 연결하지 못했어요. 자동으로 다시 시도하고 있어요.");
      return setTimeout(start, 5000);
    }
    if (WS.demo && WS.params.get("reveal")) first.teamvote_reveal = (await window.WSDemo.api("teamvote_reveal", { mode: WS.params.get("reveal") })).session.teamvote_reveal;
    follow(first);
    subscribe(first.id, follow, pull);
    setInterval(count, 5000);
    setInterval(pull, 20000);
  }
  start();
})();
