// zodiac-admin: 별자리 탐정의 관리 탭 (진행 · 문제 · 참가자 · 설정)
(function () {
  const WS = window.WS, E = window.ZodiacEngine;
  const { h } = WS;
  const card = (id) => E.CARDS.find((c) => c.id === id);
  const chipName = (c) => (c === 4 ? "올인" : c + "배");
  const clock = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };
  let ctx = null, Z = null, ui = {}, offset = 0, view = "play", edit = null, filter = "", asking = false, failed = false;

  const active = () => ctx.session.program === "zodiac";
  function take(out) { if (out && out.zodiac) { Z = out.zodiac; offset = Z.now - Date.now(); } return out; }
  async function act(name, extra, button, done) {
    const out = take(await ctx.api("zodiac_" + name, extra || {}, button));
    paint();
    if (out && done) ctx.toast(done);
    return out;
  }
  // 조용히 다시 읽기. 리허설에서는 가짜 참가자들도 함께 움직입니다.
  async function refresh() {
    if (asking) return;
    asking = true;
    const bots = Z && Z.run === "rehearsal" && ["LOBBY", "QUESTION", "FINAL_GUESS"].includes(Z.state.phase);
    try { take(await ctx.request(bots ? "zodiac_bots" : "zodiac_view", {})); failed = false; paint(); }
    catch (e) { failed = e.message; paint(); }
    asking = false;
  }

  const btn = (cls, label, fn, props) => h("button.btn" + cls, Object.assign({ type: "button", onclick: (e) => fn(e.currentTarget) }, props), label);
  const sel = (label, options, value, fn) => h("select.sel", { "aria-label": label, onchange: (e) => fn(e.target.value, e.target) }, ...options.map(([v, t, off]) => h("option", { value: v, selected: String(v) === String(value), disabled: !!off }, t)));
  // 내용이 같거나, 그 안에서 고르거나 적는 중이면 다시 그리지 않습니다.
  function fill(node, data, make) {
    const sig = JSON.stringify(data);
    if (node._sig === sig) return;
    const a = document.activeElement;
    if (node._sig && a && node.contains(a) && /^(SELECT|INPUT|TEXTAREA)$/.test(a.tagName) && a.type !== "checkbox" && node._form) return;
    node._sig = sig;
    node.replaceChildren(...[].concat(make()).filter(Boolean));
  }
  const forced = (node) => { node._sig = null; };

  function mount(el, c) {
    ctx = c;
    ui.err = h("section.glass.err", { hidden: true });
    ui.head = h("section.glass");
    ui.seg = h("div.seg", ...[["play", "진행"], ["bank", "문제"], ["people", "참가자"], ["set", "설정 · 마무리"]].map(([id, t]) => {
      const b = h("button", { type: "button", onclick: () => { view = id; paint(); } }, t);
      b.dataset.view = id;
      return b;
    }));
    ["play", "bank", "people", "set"].forEach((k) => { ui[k] = h("div.za"); });
    ui.board = h("section.glass"); ui.rank = h("section.glass"); ui.rank._form = true; ui.board._form = true;
    ui.play.append(h("div.cols", ui.board, ui.rank));
    ui.picks = h("section.glass"); ui.list = h("section.glass"); ui.form = h("section.glass"); ui.picks._form = true;
    ui.bank.append(h("div.cols", h("div.left", ui.picks, ui.form), ui.list));
    ui.list.classList.add("right"); ui.board.classList.add("right"); ui.rank.classList.add("left");
    ui.who = h("section.glass"); ui.whoList = h("div.za-people"); ui.whoList._form = true;
    ui.who.append(h("div.between", h("div", h("h2", "참가자"), h("div.sub", "생일은 진행자에게도 보이지 않아요. 잘못 입력했다면 새로 넣어 주세요.")),
      h("input.sel.za-find", { type: "search", placeholder: "이름이나 조 찾기", "aria-label": "이름이나 조 찾기", oninput: (e) => { filter = e.target.value.trim(); paint(); } })), ui.whoList);
    ui.people.append(ui.who);
    ui.conf = h("section.glass"); ui.test = h("section.glass"); ui.end = h("section.glass"); ui.conf._form = true;
    ui.set.append(h("div.cols", h("div.left", ui.conf), h("div.left", ui.test, ui.end)));
    el.append(ui.err, ui.head, ui.seg, ui.play, ui.bank, ui.people, ui.set);
    refresh();
    let n = 0;
    setInterval(() => { // 게임 중에는 2초마다, 아니면 가끔
      const t = ui.head.querySelector("[data-timer]");
      if (t && Z) { const ms = left(); t.textContent = clock(ms); t.classList.toggle("soon", ms <= 10000); }
      if (++n % 8 === 0 && !document.hidden && Z && active() && el.offsetParent) refresh();
    }, 250);
  }
  const left = () => { const t = Z.state.timer; return t.left != null ? t.left : t.ends != null ? t.ends - Date.now() - offset : 0; };

  function update(c) {
    ctx = c;
    const pub = (c.session.module_state || {}).zodiac;
    if (Z && pub && (pub.tick !== Z.state.tick || pub.run !== Z.run)) refresh(); // 다른 진행자가 조작함
    paint();
  }

  function nextLabel(st) {
    const R = st.r[st.round] || {};
    switch (st.phase) {
      case "LOBBY": return "규칙 안내로";
      case "RULES": return "1라운드 시작";
      case "CARD": return "문제 공개 · 타이머 시작";
      case "QUESTION": return "제출 마감";
      case "LOCKED": return "정답 공개";
      case "ANSWER": return st.round < st.settings.rounds ? st.round + 1 + "라운드 시작" : "최종 추리 시작";
      case "FINAL_GUESS": return "럭키 별자리로";
      case "LUCKY": return "별자리 공개로";
      case "SIGN_REVEAL": return st.revealed < 12 ? E.SIGNS[st.revealed].name + " 공개" : "시상으로";
      case "RESULTS": return st.award < 4 ? E.AWARDS[st.award] + " 공개" : "끝";
    }
    return R && "다음";
  }

  function paint() {
    ui.err.hidden = !failed && !!Z;
    ui.err.textContent = failed ? (/admin_zodiac|zodiac_/.test(failed) && !/다른 진행자/.test(failed) ? "게임 DB가 아직 없어요. Supabase SQL Editor에서 supabase/modules/zodiac.sql을 실행해 주세요.\n(" + failed + ")" : failed) : "게임 정보를 불러오는 중…";
    [ui.head, ui.seg].forEach((x) => { x.hidden = !Z; });
    ["play", "bank", "people", "set"].forEach((k) => { ui[k].hidden = !Z || view !== k; });
    if (!Z) return;
    ui.seg.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.view === view)));
    const st = Z.state, R = st.r[st.round] || {};
    drawHead(st, R);
    if (view === "play") { drawBoard(st, R); drawRank(st); }
    if (view === "bank") drawBank(st);
    if (view === "people") drawPeople();
    if (view === "set") drawSettings(st);
  }

  // ── 진행 ──
  function drawHead(st, R) {
    const used = Object.keys(st.r).filter((r) => Number(r) !== st.round).map((r) => st.r[r].card).filter(Boolean);
    const q = st.bank.find((x) => x.id === st.picks[st.round - 1]);
    fill(ui.head, [Z.run, st.phase, st.round, st.settings, st.timer, R.card, R.forced, R.q, q, st.lucky, st.revealed, st.award, active(), used], () => {
      const timer = st.phase === "QUESTION" || st.phase === "FINAL_GUESS";
      const paused = st.timer.left != null;
      return [
        Z.run === "rehearsal" ? h("div.sub.warn", h("b", "리허설 중"), " · 가짜 참가자 100명이에요. 실제 참가자의 생일과 점수에는 영향이 없습니다. 끝나면 '설정 · 마무리'에서 리허설을 끝내 주세요.") : null,
        active() ? null : h("div.between.sub.warn", h("span", "지금 다른 프로그램이 진행 중이라 참가자에게 게임이 보이지 않아요."), btn(".coral", "모든 화면에 게임 띄우기", (b) => ctx.api("set_program", { program: "zodiac" }, b))),
        h("div.between", h("div", h("div.za-phase", (st.round && ["CARD", "QUESTION", "LOCKED", "ANSWER"].includes(st.phase) ? st.round + "/" + st.settings.rounds + " 라운드 · " : "") + E.PHASES[st.phase]
          + (st.phase === "SIGN_REVEAL" ? " " + st.revealed + "/12" : st.phase === "RESULTS" ? " " + st.award + "/4" : "")),
          h("div.sub", R.q && ["QUESTION", "LOCKED", "ANSWER"].includes(st.phase) ? R.q.text : st.phase === "CARD" && q ? "다음 문제: " + q.text : "")),
        timer ? h("div.za-timer", { "data-timer": "1" }, clock(left())) : null),
        timer ? h("div.row-btns", btn(".ghost", paused ? "▶ 이어서" : "⏸ 일시정지", (b) => act("timer", { do: paused ? "resume" : "pause" }, b)), btn(".ghost", "+30초", (b) => act("timer", { do: "add" }, b)), btn(".ghost", "즉시 종료", (b) => act("timer", { do: "end" }, b))) : null,
        st.phase === "CARD" ? h("div.za-cardbox", h("div", h("b", R.card ? card(R.card).icon + " " + card(R.card).name : "카드를 뽑아 주세요"), R.card ? h("div.sub", card(R.card).text.replace("\n", " ") + (R.forced ? " · 지정해서 뽑음(발표 화면에는 표시되지 않아요)" : "")) : h("div.sub", "남은 카드 " + (8 - used.length) + "장")),
          h("div.row-btns", btn(R.card ? ".ghost" : ".coral", R.card ? "다시 뽑기" : "랜덤 뽑기", (b) => act("draw", {}, b)),
            sel("카드 지정", [["", "카드 지정해서 뽑기…"], ...E.CARDS.map((c) => [c.id, c.icon + " " + c.name + (used.includes(c.id) ? " (나옴)" : ""), used.includes(c.id)])], "", async (v, s) => { if (v) { s.blur(); await act("draw", { card: v }); forced(ui.head); paint(); } })),
          R.card === "comeback" && st.round === 1 ? h("div.sub", "1라운드는 모든 조가 0점 동점이라, 이 카드가 나오면 모든 조의 득점이 3배가 돼요.") : null) : null,
        st.phase === "LUCKY" ? h("div.row-btns", btn(".coral", st.lucky ? "뽑힌 별자리: " + E.SIGNS[st.lucky.sign].name : "🎰 룰렛 돌리기", (b) => act("spin", {}, b), { disabled: !!st.lucky })) : null,
        h("div.za-move", btn(".ghost", "← 이전 단계", (b) => act("prev", {}, b), { disabled: st.phase === "LOBBY" }),
          btn(".coral.za-next", nextLabel(st) + " →", (b) => next(b), { disabled: (st.phase === "CARD" && !R.card) || (st.phase === "LUCKY" && !st.lucky) || (st.phase === "RESULTS" && st.award >= 4) })),
      ];
    });
  }
  async function next(b) {
    const st = Z.state;
    if (st.phase === "QUESTION" && left() > 0 && Z.answers.length < Z.teams.length && !(await ctx.ask("아직 " + (Z.teams.length - Z.answers.length) + "개 조가 제출하지 않았고 시간이 남아 있어요.\n지금 마감할까요?", "마감하기"))) return;
    if (st.phase === "LOBBY") {
      const none = Z.people.filter((p) => p.plays && !p.born).length;
      if (Z.run === "live" && none && !(await ctx.ask("아직 생일을 입력하지 않은 사람이 " + none + "명 있어요.\n그래도 시작할까요? (최종 추리 전까지는 늦게라도 입력할 수 있어요)", "시작하기"))) return;
    }
    act("next", {}, b);
  }

  function drawBoard(st, R) {
    const round = ["QUESTION", "LOCKED", "ANSWER"].includes(st.phase), change = st.phase === "QUESTION" || st.phase === "LOCKED";
    const data = Z.teams.map((t) => {
      const all = Z.people.filter((p) => p.team_no === t.no && p.plays), born = all.filter((p) => p.born);
      const a = Z.answers.find((x) => x.team_no === t.no);
      return { t, total: all.length, born: born.length, online: all.filter((p) => p.online).length, guessed: all.filter((p) => p.guessed).length, a: a && round ? a : null,
        rep: round ? (R.reps || {})[t.no] : null, off: round && !(all.find((p) => p.pid === (R.reps || {})[t.no]) || {}).online, members: change ? born.map((p) => [p.pid, p.name]) : [], hint: Z.hints.includes(t.no) };
    });
    fill(ui.board, [st.phase, R.card, data], () => [
      h("div.between", h("h2", "조별 현황"), h("div.sub", round ? "제출 " + data.filter((d) => d.a).length + " / " + data.length + "개 조" : st.phase === "FINAL_GUESS" ? "추리 시작 " + data.reduce((a, d) => a + d.guessed, 0) + "명" : "생일 입력 " + data.reduce((a, d) => a + d.born, 0) + " / " + data.reduce((a, d) => a + d.total, 0) + "명")),
      data.length ? h("div.za-board", ...data.map((d) => h("div.za-team" + (d.a || (!round && d.born === d.total) ? ".on" : ""),
        h("div.between", h("b", d.t.name), h("span.sub", "접속 " + d.online + " · 생일 " + d.born + "/" + d.total)),
        round ? h("div.za-sent", d.a ? "● " + (d.a.a ? "O" : "X") + " · " + chipName(d.a.chip) + (d.a.pid ? "" : " (대리)") : "○ 미제출", d.hint ? " · 🎁 사용" : "") : st.phase === "FINAL_GUESS" ? h("div.sub", "추리 " + d.guessed + "명") : null,
        change ? h("label.sub", "대표" + (d.off && Z.run === "live" ? " (접속 안 됨)" : ""), sel(d.t.name + " 대표", d.members, d.rep, (v, s) => { s.blur(); act("rep", { team_no: d.t.no, pid: v }, null, d.t.name + " 대표를 바꿨어요"); })) : null,
        change ? h("div.row-btns", btn(".ghost.small", "답 대신 입력", () => proxy(d))) : null))) : h("div.empty", "명단에 조가 없어요. '명단 · 조' 탭에서 먼저 조를 나눠 주세요."),
    ]);
  }
  async function proxy(d) {
    const v = await ctx.askText(d.t.name + "의 답을 적어 주세요.\n예: O 1배, X 2배, O 올인", "O 1배", 10);
    if (v == null) return;
    const s = v.replace(/\s/g, "").toUpperCase(), m = s.match(/^([OX0○✕])(1배?|2배?|올인)$/);
    if (!m) return ctx.toast("'O 1배', 'X 2배', 'O 올인'처럼 적어 주세요");
    act("answer", { team_no: d.t.no, answer: "O0○".includes(m[1]), chip: m[2][0] === "1" ? 1 : m[2][0] === "2" ? 2 : 4 }, null, d.t.name + "의 답을 넣었어요");
  }

  function drawRank(st) {
    fill(ui.rank, [Z.ranking, st.adjust, st.r[st.round] && st.r[st.round].results], () => {
      const name = (no) => (Z.teams.find((t) => t.no === no) || {}).name || no + "조";
      const team = h("select.sel", { "aria-label": "조" }, ...Z.teams.map((t) => h("option", { value: t.no }, t.name)));
      const pts = h("input.sel", { type: "number", placeholder: "예: -10", "aria-label": "더하거나 뺄 점수" }), why = h("input.sel", { type: "text", maxLength: 60, placeholder: "사유", "aria-label": "사유" });
      return [h("h2", "팀 점수"), h("div.za-rank", ...Z.ranking.map((r) => h("div", h("span", r.rank + "위"), h("b", r.name), h("em", r.score + "점")))),
        h("details", h("summary", "점수 직접 고치기" + (st.adjust.length ? " (" + st.adjust.length + "건)" : "")), h("div.stack", h("div.za-adjust", team, pts, why),
          btn(".small", "점수 반영", async (b) => { if (await act("adjust", { team_no: Number(team.value), points: pts.value === "" ? null : Number(pts.value), reason: why.value }, b, "점수를 고쳤어요")) { document.activeElement.blur(); forced(ui.rank); paint(); } }),
          ...st.adjust.map((a) => h("div.between.sub", h("span", name(a.team_no) + " " + (a.points > 0 ? "+" : "") + a.points + "점 · " + a.reason), btn(".ghost.small", "취소", (b) => act("adjust_delete", { at: a.at }, b))))))];
    });
  }

  // ── 문제 ──
  const split = (id) => { const v = Z.preview[id] || { O: [], X: [] }; return v.O.length + v.X.length ? "O " + v.O.length + " · X " + v.X.length : "–"; };
  const same = (id) => { const v = Z.preview[id]; return v && v.O.length + v.X.length > 1 && (!v.O.length || !v.X.length); };
  function drawBank(st) {
    const picks = st.picks.slice(0, st.settings.rounds);
    fill(ui.picks, [picks, st.bank, st.round, st.phase, Z.preview], () => [h("h2", "라운드별 문제"), h("div.sub", "O · X는 지금 입력된 생일로 계산한 정답별 조 수예요. 이 화면에만 보여요."),
      ...picks.map((id, i) => {
        const r = i + 1, locked = r < st.round || (r === st.round && st.phase !== "CARD") || ["FINAL_GUESS", "LUCKY", "SIGN_REVEAL", "RESULTS"].includes(st.phase);
        const s = sel(r + "라운드 문제", st.bank.map((q) => [q.id, "[" + q.stage + "단계] " + q.text + " (" + split(q.id) + ")"]), id, (v, x) => { x.blur(); act("pick", { round: r, id: v }, null, r + "라운드 문제를 바꿨어요"); });
        s.disabled = locked;
        return h("label.za-pick", h("b", r + "라운드"), s, h("span.sub" + (same(id) ? ".za-warn" : ""), same(id) ? "모든 조의 정답이 같아요" : split(id)));
      })]);
    fill(ui.list, [st.bank, picks, Z.preview], () => [h("div.between", h("h2", "문제 은행 " + st.bank.length + "개"), h("div.row-btns",
      btn(".ghost.small", "새 문제", () => { edit = { id: "my-" + Date.now().toString(36), stage: 2, text: "", template: "COUNT", params: { cond: "h1", op: "gte", n: 2 }, fresh: true }; paint(); ui.form.scrollIntoView({ block: "nearest" }); }),
      btn(".ghost.small", "파일로 받기", () => save("zodiac-questions.json", JSON.stringify(st.bank, null, 2))),
      h("label.btn.ghost.small", "파일에서 넣기", h("input", { type: "file", accept: ".json,application/json", hidden: true, onchange: async (e) => {
        try { const bank = JSON.parse(await e.target.files[0].text()); if (await ctx.ask("지금 문제를 모두 바꿀까요?", "바꾸기")) act("bank_set", { bank }, null, "문제를 바꿨어요"); } catch (x) { ctx.toast("JSON 파일을 읽지 못했어요"); }
        e.target.value = "";
      } })), btn(".ghost.small", "기본 문제로", async (b) => { if (await ctx.ask("고친 문제를 버리고 기본 문제로 되돌릴까요?", "되돌리기")) act("bank_set", { bank: null }, b, "기본 문제로 되돌렸어요"); }))),
      ...st.bank.slice().sort((a, b) => a.stage - b.stage).map((q) => h("div.za-q", h("span.za-stage", q.stage + "단계"), h("b", q.text), h("span.sub" + (same(q.id) ? ".za-warn" : ""), split(q.id)),
        h("div.row-btns", btn(".ghost.small", "고치기", () => { edit = JSON.parse(JSON.stringify(q)); paint(); ui.form.scrollIntoView({ block: "nearest" }); }),
          btn(".ghost.small", picks.includes(q.id) ? picks.indexOf(q.id) + 1 + "R 사용" : "지우기", async (b) => { if (await ctx.ask("이 문제를 지울까요?\n" + q.text, "지우기")) act("question_delete", { id: q.id }, b, "문제를 지웠어요"); }, { disabled: picks.includes(q.id) }))))]);
    ui.form.hidden = !edit;
    if (edit) fill(ui.form, edit, () => form());
  }
  function save(name, text) {
    const a = h("a", { href: URL.createObjectURL(new Blob([text], { type: "application/json" })), download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  const START = { SUM: { of: "month", op: "even" }, COUNT: { cond: "h1", op: "gte", n: 2 }, EXTREME: { which: "first", op: "before", m: 2, d: 15 }, PAIR_WITHIN: { n: 14 }, DUP_SIGN: {}, HAS_SIGN: { sign: 10 }, DUP_ELEMENT_ALL: {} };
  function form() {
    const q = edit, p = q.params;
    if (p.op === "more" && !p.vs) p.vs = "evenm";
    if (q.template === "COUNT" && p.op !== "more" && p.n == null) p.n = 2;
    if (q.template === "SUM" && p.op === "gte" && p.n == null) p.n = p.of === "day" ? 100 : 50;
    let auto = "";
    try { auto = E.describe(q.template, p); } catch (e) { auto = "값을 채워 주세요"; }
    const text = h("input.sel", { type: "text", maxLength: 80, value: q.text, placeholder: auto, "aria-label": "문제 문구" });
    const redo = (patch, params) => { q.text = text.value; Object.assign(q, patch); if (params) q.params = params; else Object.assign(q.params, patch.p || {}); delete q.p; paint(); };
    const S = (label, key, options) => h("label.sub", label, sel(label, options, p[key], (v) => { const n = key === "sign" ? Number(v) : v; q.text = ""; text.value = ""; redo({ p: { [key]: n } }); }));
    const N = (label, key) => h("label.sub", label, h("input.sel", { type: "number", value: p[key] === "half" ? "" : p[key] == null ? "" : p[key], onchange: (e) => { q.text = text.value = ""; redo({ p: { [key]: e.target.value === "" ? (q.template === "COUNT" ? "half" : null) : Number(e.target.value) } }); } }));
    const conds = E.CONDITIONS.map((c) => [c, E.condText(c)]);
    const fields = { SUM: () => [S("무엇을", "of", [["month", "생일 '월'"], ["day", "생일 '일'"]]), S("조건", "op", [["even", "짝수다"], ["odd", "홀수다"], ["gte", "N 이상이다"]]), p.op === "gte" ? N("N", "n") : null],
      COUNT: () => [S("누구를", "cond", conds), S("조건", "op", [["gte", "N명 이상"], ["lte", "N명 이하"], ["eq", "정확히 N명"], ["more", "다른 조건보다 많다"]]),
        p.op === "more" ? S("비교 대상", "vs", conds) : N("N (비우면 조원 수의 절반)", "n")],
      EXTREME: () => [S("어느 생일", "which", [["first", "가장 빠른"], ["last", "가장 늦은"]]), N("월", "m"), N("일", "d"), S("조건", "op", [["before", "그날까지(이전)"], ["after", "그날부터(이후)"]])],
      PAIR_WITHIN: () => [N("며칠 이내", "n")], HAS_SIGN: () => [S("별자리", "sign", E.SIGNS.map((s, i) => [i, s.name]))], DUP_SIGN: () => [], DUP_ELEMENT_ALL: () => [] }[q.template]();
    return [h("h2", q.fresh ? "새 문제" : "문제 고치기"), h("div.za-form", h("label.sub", "형식", sel("형식", Object.entries(E.TEMPLATES), q.template, (v) => { text.value = ""; redo({ template: v }, { ...START[v] }); })),
      h("label.sub", "단계", sel("단계", [1, 2, 3, 4].map((n) => [n, n + "단계"]), q.stage, (v) => redo({ stage: Number(v) }))), ...fields.filter(Boolean)),
      h("label.sub", "문구 (비우면 자동으로 만들어요)", text), h("div.row-btns", btn(".coral", "저장", async (b) => {
        const { fresh, ...rest } = q;
        if (await act("question_save", { question: { ...rest, text: text.value } }, b, "문제를 저장했어요")) { edit = null; paint(); }
      }), btn(".ghost", "취소", () => { edit = null; paint(); }))];
  }

  // ── 참가자 ──
  function drawPeople() {
    const list = Z.people.filter((p) => p.plays && (!filter || p.name.includes(filter) || p.pid.includes(filter.toLowerCase()) || ((Z.teams.find((t) => t.no === p.team_no) || {}).name || "").includes(filter)));
    const out = Z.people.filter((p) => !p.plays).length;
    fill(ui.whoList, [list, out], () => [...Z.teams.map((t) => {
      const mine = list.filter((p) => p.team_no === t.no);
      return mine.length ? h("div.za-group", h("b", t.name), ...mine.map((p) => h("div.za-person", h("span", h("i.za-dot" + (p.online ? ".on" : ""), { title: p.online ? "접속 중" : "접속 안 됨" }), p.name, h("small", p.pid)), h("span.sub", (p.online ? "접속" : p.joined ? "끊김" : "미입장") + " · " + (p.born ? "생일 ✓" : "생일 –")),
        h("div.row-btns", btn(".ghost.small", "생일 입력", () => birth(p)), btn(".ghost.small", "기기 해제", async (b) => { if (await ctx.ask(p.name + "님이 다른 휴대폰으로 다시 들어올 수 있게 할까요?\n입력한 생일은 그대로 남아요.", "해제")) act("unlink", { pid: p.pid }, b, "이제 다른 휴대폰으로 들어올 수 있어요"); }, { disabled: !p.joined })))))
        : null;
    }), out ? h("div.sub", "조가 없거나 운영진 조라서 게임에서 빠진 사람 " + out + "명") : null, !list.length ? h("div.empty", "해당하는 참가자가 없어요") : null]);
  }
  async function birth(p) {
    const v = await ctx.askText(p.name + "님의 생일을 '월/일'로 적어 주세요.\n발표 화면에 보이지 않는지 확인하세요.", "", 7);
    if (v == null) return;
    const m = v.trim().match(/^(\d{1,2})\s*[\/.\-월 ]\s*(\d{1,2})일?$/);
    if (!m) return ctx.toast("'3/21'처럼 적어 주세요");
    act("birth", { pid: p.pid, m: Number(m[1]), d: Number(m[2]) }, null, p.name + "님의 생일을 넣었어요");
  }

  // ── 설정 · 마무리 ──
  function drawSettings(st) {
    fill(ui.conf, st.settings, () => {
      const s = st.settings, num = (label, v) => { const i = h("input.sel", { type: "number", value: v }); return [h("label.sub", label, i), i]; };
      const [a, rounds] = num("라운드 수 (3~8)", s.rounds), [b, discuss] = num("토론 시간(초)", s.discuss), [c, final] = num("최종 추리 시간(초)", s.final);
      const sound = h("input", { type: "checkbox", checked: s.sound }), staff = h("input", { type: "checkbox", checked: s.staff });
      return [h("h2", "설정"), h("div.za-form", a, b, c), h("label.check", sound, "발표 화면 효과음"), h("label.check", staff, "운영진 조도 게임에 참가"),
        btn("", "설정 저장", async (x) => { if (await act("settings", { settings: { rounds: rounds.value, discuss: discuss.value, final: final.value, sound: sound.checked, staff: staff.checked } }, x, "설정을 저장했어요")) { forced(ui.conf); paint(); } }),
        h("div.sub", "시간은 다음 문제부터 적용돼요. 5라운드는 약 39분, 4라운드는 약 35분이 걸려요.")];
    });
    fill(ui.test, Z.run, () => (Z.run === "rehearsal"
      ? [h("h2", "리허설"), h("div.sub", "가짜 참가자들이 알아서 답을 냅니다. 관리 화면을 열어 둔 동안만 움직여요. 휴대폰으로 출석하면 가짜 참가자 한 명의 역할을 맡아 볼 수 있어요."), h("div.row-btns", btn(".coral", "리허설 끝내기", async (b) => { if (await ctx.ask("리허설 자료를 지우고 실제 게임으로 돌아갈까요?\n리허설에서 고친 문제와 설정은 남아요.", "끝내기")) act("rehearsal_stop", {}, b, "실제 게임으로 돌아왔어요"); }),
        btn(".ghost", "리허설 처음부터", async (b) => { if (await ctx.ask("리허설을 처음부터 다시 할까요?", "다시 하기")) act("rehearsal_start", {}, b, "리허설을 새로 시작했어요"); }))]
      : [h("h2", "리허설"), h("div.sub", "가짜 참가자 100명, 13개 조로 처음부터 시상까지 해 봅니다. 실제 자료와 섞이지 않아요."), h("div.row-btns", btn("", "리허설 시작", async (b) => { if (await ctx.ask("모든 화면을 리허설로 바꿀까요?\n실제 게임이 진행 중이었다면 리허설을 끝낸 뒤 이어서 할 수 있어요.", "시작")) act("rehearsal_start", {}, b, "리허설을 시작했어요"); }))]));
    fill(ui.end, [st.phase, Z.run], () => [h("h2", "마무리"),
      h("div.row-btns", btn(".ghost", "결과 CSV 받기", async (b) => { const out = await act("results", {}, b); if (out) WS.csv("별자리탐정_결과.csv", out.table); }, { disabled: st.phase !== "RESULTS" }), btn(".ghost", "게임 처음부터", async (b) => {
        if (await ctx.ask("점수, 답, 추리를 모두 지우고 입장 단계로 돌아갈까요?\n생일과 문제는 그대로 남아요.", "처음부터")) act("restart", {}, b, "처음으로 돌아왔어요"); })),
      h("div.sub", "결과 CSV는 시상 단계에서 받을 수 있고, 생일은 들어 있지 않아요."),
      h("div.between", h("div", h("div.h", "모든 개인정보 삭제"), h("div.sub", "생일, 별자리, 추리, 답과 점수를 영구 삭제해요. 명단과 석식·우수팀 투표는 남습니다.")), btn(".danger", "삭제", async (b) => {
        if (!(await ctx.ask("모든 참가자의 생일, 추리, 점수를 영구 삭제할까요?\n결과 CSV가 필요하면 먼저 받아 주세요.", "계속"))) return;
        if (await ctx.ask("정말 삭제할까요? 되돌릴 수 없어요.", "영구 삭제")) act("wipe", {}, b, "게임의 개인정보를 모두 지웠어요");
      }))]);
  }

  window.ZodiacAdmin = { mount, update };
})();
