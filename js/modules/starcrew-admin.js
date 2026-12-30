// starcrew-admin: 별자리 원정대의 관리 탭 (진행 · 미션 · 참가자 · 설정)
(function () {
  const WS = window.WS, E = window.StarcrewEngine;
  const { h } = WS;
  const clock = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };
  const signName = (i) => (i == null ? "별자리 없음" : E.SIGNS[i].name);
  let ctx = null, Z = null, ui = {}, offset = 0, view = "play", filter = "", asking = false, failed = false;

  const active = () => ctx.session.program === "starcrew";
  function take(out) { if (out && out.starcrew) { Z = out.starcrew; offset = Z.now - Date.now(); } return out; }
  async function act(name, extra, button, done) {
    const out = take(await ctx.api("starcrew_" + name, extra || {}, button));
    paint();
    if (out && room && extra && extra.team_no != null) room.ping("t" + extra.team_no); // 그 조의 휴대폰이 바로 다시 읽게
    if (out && done) ctx.toast(done);
    return out;
  }
  // 조용히 다시 읽기. 리허설에서는 휴대폰이 없는 사람들도 알아서 움직입니다.
  async function refresh() {
    if (asking) return;
    asking = true;
    const bots = Z && Z.run === "rehearsal" && ["LOBBY", "INTRO", "GUIDE", "RULES", "BRIEF", "MEET", "SKILL", "VOTE"].includes(Z.state.phase);
    // 조용한 읽기는 진행자가 누른 동작을 기다리게 하지 않습니다. 그사이 무언가 눌렀으면 결과를 버립니다.
    const read = Z ? ctx.peek : ctx.request;
    try { take(await (bots ? read("starcrew_bots", {}).catch(() => read("starcrew_view", {})) : read("starcrew_view", {}))); /* 그사이 리허설이 끝났으면 읽기만 */ failed = false; paint(); }
    catch (e) { failed = e.message; paint(); }
    asking = false;
    if (again) { again = false; refresh(); }
  }
  // 휴대폰에서 답이나 출전자가 바뀌면 신호가 옵니다. 신호에는 내용이 없고, 다시 읽으라는 뜻만 있습니다.
  let room = null, again = false;
  const nudge = () => { if (asking) again = true; else refresh(); };
  function listen() {
    room = room || WS.rooms(nudge);
    room.set(Z && active() ? Z.teams.map((t) => "t" + t.no) : []);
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
    ui.seg = h("div.seg", ...[["play", "진행"], ["plan", "미션"], ["people", "참가자"], ["set", "설정 · 마무리"]].map(([id, t]) => {
      const b = h("button", { type: "button", onclick: () => { view = id; paint(); } }, t);
      b.dataset.view = id;
      return b;
    }));
    ["play", "plan", "people", "set"].forEach((k) => { ui[k] = h("div.ca"); });
    ui.board = h("section.glass.right"); ui.rank = h("section.glass.left"); ui.rank._form = ui.board._form = true;
    ui.play.append(h("div.cols", ui.board, ui.rank));
    ui.order = h("section.glass"); ui.edit = h("section.glass.right"); ui.edit._form = true;
    ui.plan.append(h("div.cols", h("div.left", ui.order), ui.edit));
    ui.who = h("section.glass"); ui.whoList = h("div.ca-people"); ui.whoList._form = true;
    ui.paste = h("textarea", { rows: 4, spellcheck: false, "aria-label": "별자리 붙여 넣기", placeholder: "gildong.hong, 사자자리\nyounghee.kim, 8/30" });
    ui.who.append(h("div.between", h("div", h("h2", "참가자"), h("div.sub", "참가자는 자기 별자리를 바꿀 수 없어요. 틀린 별자리는 여기서 고쳐 주세요.")),
      h("input.sel.ca-find", { type: "search", placeholder: "이름이나 조 찾기", "aria-label": "이름이나 조 찾기", oninput: (e) => { filter = e.target.value.trim(); paint(); } })),
      h("details", h("summary", "별자리 한꺼번에 넣기"), h("div.stack", h("div.sub", "한 줄에 한 명씩 Knox ID와 별자리를 적거나 엑셀에서 두 칸을 복사해 붙여 넣으세요. '사자자리', '사자', '8/1' 모두 됩니다."), ui.paste, btn("", "별자리 넣기", pasteSigns))), ui.whoList);
    ui.people.append(ui.who);
    ui.conf = h("section.glass"); ui.test = h("section.glass"); ui.end = h("section.glass"); ui.skills = h("section.glass"); ui.conf._form = ui.skills._form = true;
    ui.set.append(h("div.cols", h("div.left", ui.conf), h("div.left", ui.test, ui.end)), ui.skills);
    el.append(ui.err, ui.head, ui.seg, ui.play, ui.plan, ui.people, ui.set);
    refresh();
    let n = 0;
    setInterval(() => { // 게임 중에는 2초마다
      const t = ui.head.querySelector("[data-timer]");
      if (t && Z) { const ms = left(); t.textContent = clock(ms); t.classList.toggle("soon", ms <= 10000); }
      if (++n % 8 === 0 && !document.hidden && Z && active() && el.offsetParent) refresh();
    }, 250);
  }
  const left = () => { const t = Z.state.timer; return t.left != null ? t.left : t.ends != null ? t.ends - Date.now() - offset : 0; };

  function update(c) {
    ctx = c;
    const pub = (c.session.module_state || {}).starcrew;
    if (Z && pub && (pub.tick !== Z.state.tick || pub.run !== Z.run)) refresh(); // 다른 진행자가 조작함
    paint();
  }

  function nextLabel(st) {
    const m = st.round ? E.missionNow(st) : null, more = st.round < st.plan.length, list = E.awardList(st);
    switch (st.phase) {
      case "LOBBY": return "자기소개 시작";
      case "INTRO": return "별자리 능력 설명으로";
      case "GUIDE": return st.settings.practice === false ? "작전 짜기로" : "연습 문제로";
      case "RULES": return "1라운드 미션 소개";
      case "BRIEF": return "회의 시작";
      case "MEET": return "능력 시간으로";
      case "SKILL": return m.id === "excuse" ? "변명 투표 시작" : "결과 공개";
      case "VOTE": return "결과 공개";
      case "REVEAL": return E.waiting(st) ? "✨ 능력 사용하기" : st.practice ? "연습 끝내고 작전 짜기로" : more ? st.round + 1 + "라운드 미션 소개" : "시상으로";
      default: return st.award < list.length ? E.AWARD_NAMES[list[st.award]] + " 공개" : "끝";
    }
  }

  function paint() {
    ui.err.hidden = !failed && !!Z;
    ui.err.textContent = failed ? (/admin_starcrew|starcrew_/.test(failed) && !/다른 진행자/.test(failed) ? "게임 DB가 아직 없어요. Supabase SQL Editor에서 supabase/modules/starcrew.sql을 실행해 주세요.\n(" + failed + ")" : failed) : "게임 정보를 불러오는 중…";
    [ui.head, ui.seg].forEach((x) => { x.hidden = !Z; });
    ["play", "plan", "people", "set"].forEach((k) => { ui[k].hidden = !Z || view !== k; });
    if (!Z) return;
    listen();
    ui.seg.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.view === view)));
    const st = Z.state;
    drawHead(st, st.r[st.round] || {});
    if (view === "play") { drawBoard(st, st.r[st.round] || {}); drawRank(st); }
    if (view === "plan") drawPlan(st);
    if (view === "people") drawPeople();
    if (view === "set") drawSettings(st);
  }

  // ── 진행 ──
  const fake = () => Z.people.some((p) => p.pid.startsWith("bot."));
  function drawHead(st, R) {
    const m = st.round && !["RESULTS"].includes(st.phase) ? E.missionNow(st) : null;
    fill(ui.head, [Z.run, st.phase, st.round, st.plan, st.settings, st.timer, st.award, active(), Z.caseAnswer, R.hint, R.truth, R.fire, Z.surveyed], () => {
      const timer = ["INTRO", "MEET", "SKILL", "VOTE"].includes(st.phase), paused = st.timer.left != null;
      return [
        Z.run === "rehearsal" ? h("div.sub.warn", h("b", "리허설 중"), " · " + (fake() ? "명단에 조가 2개보다 적어 가짜 참가자 108명으로 해요." : "명단의 " + Z.people.length + "명이 모두 입장한 것으로 해요.") + " 실제 게임의 별자리와 점수에는 영향이 없습니다. 끝나면 '설정 · 마무리'에서 리허설을 끝내 주세요.") : null,
        active() ? null : h("div.between.sub.warn", h("span", "지금 다른 프로그램이 진행 중이라 참가자에게 게임이 보이지 않아요."), btn(".coral", "모든 화면에 게임 띄우기", (b) => ctx.api("set_program", { program: "starcrew" }, b))),
        h("div.between", h("div", h("div.ca-phase", (m ? (st.practice ? "" : st.round + "/" + st.plan.length + " ") + m.icon + " " + m.name + " · " : "") + E.PHASES[st.phase] + (st.phase === "RESULTS" ? " " + st.award + "/" + E.awardList(st).length : "")),
          h("div.sub", !m ? (st.phase === "LOBBY" && st.plan.includes("hundred") ? "우리 100명 설문 답 " + Z.surveyed + "명" : st.phase === "INTRO" ? "조별로 돌아가며 소개해요. 시간이 끝나도 저절로 넘어가지 않아요." : st.phase === "GUIDE" ? "발표 화면을 보며 능력과 점수를 설명해 주세요." : "") : st.practice ? "정답 " + E.answerText("quiz", { v: R.truth == null ? E.quizJoin([E.practiceOf(st).tower, E.practiceOf(st).floor]) : R.truth }) + " · 진행자만 보세요. 연습의 답과 점수는 끝나면 모두 지워져요." : m.id === "hundred" ? "정답 " + (R.truth == null ? "은 회의를 시작할 때 정해져요 (설문 답 " + Z.surveyed + "명)" : R.truth + "명 / " + R.n + "명") + " · 진행자만 보세요" : Z.caseAnswer ? "정답: " + Z.caseAnswer + " · 진행자만 보세요" : m.rule), st.phase === "REVEAL" && R.results ? h("div.sub", E.waiting(st) ? "발표 화면에는 문제 점수까지만 나와 있어요. '능력 사용하기'를 누르면 능력 " + E.revealPlan(R.results).acts.length + "개가 차례로 나와요." : (shows(R) ? "능력 " + shows(R) + "개를 차례로 보여 주고 있어요. 약 " + Math.round(shows(R) * E.revealPlan(R.results, R.pace).each / 1000 + 2) + "초 걸려요. " : "이번 라운드에는 보여 줄 능력이 없어요. ") + "순위가 나온 뒤에 넘겨 주세요.") : null),
        timer ? h("div.ca-timer", { "data-timer": "1" }, clock(left())) : null),
        timer ? h("div.row-btns", btn(".ghost", paused ? "▶ 이어서" : "⏸ 일시정지", (b) => act("timer", { do: paused ? "resume" : "pause" }, b)), btn(".ghost", "+30초", (b) => act("timer", { do: "add" }, b)), btn(".ghost", "즉시 종료", (b) => act("timer", { do: "end" }, b)),
          m && m.id === "case" && st.phase === "MEET" ? btn(".ghost", R.hint ? "힌트 숨기기" : "💡 힌트 보여 주기", (b) => act("hint", {}, b)) : null) : null,
        h("div.ca-move", btn(".ghost", "← 이전 단계", async (b) => {
          const again = st.phase === "REVEAL" && R.fire && shows(R); // 능력을 보여 준 뒤라면 보여 주기 전으로만 돌아갑니다
          if (["MEET", "REVEAL"].includes(st.phase) && !again && !(await ctx.ask(st.phase === "MEET" ? "미션 소개로 돌아가면 이번 라운드에 낸 답이 지워져요. 돌아갈까요?" : "결과를 취소하고 30초 동안 답을 고칠 수 있게 할까요?", "돌아가기"))) return;
          act("prev", {}, b);
        }, { disabled: st.phase === "LOBBY" }), st.practice ? btn(".ghost", "연습 건너뛰기", async (b) => { if (await ctx.ask("연습을 그만하고 작전 짜기로 넘어갈까요?", "건너뛰기")) act("skip", {}, b); }) : null, btn(".coral.ca-next", nextLabel(st) + " →", (b) => next(b), { disabled: st.phase === "RESULTS" && st.award >= E.awardList(st).length })),
      ];
    });
  }
  const shows = (R) => E.revealPlan(R.results || []).acts.length;
  async function next(b) {
    const st = Z.state, R = st.r[st.round] || {};
    if (st.phase === "REVEAL" && R.fire && shows(R) && Date.now() + offset < R.at + E.revealPlan(R.results, R.pace, R.at, R.fire).end) {
      if (!(await ctx.ask("발표 화면에서 아직 능력을 보여 주고 있어요.\n그만 보고 넘어갈까요?", "넘어가기"))) return;
    }
    if (st.phase === "LOBBY") {
      const none = Z.people.filter((p) => p.plays && !p.active).length;
      if (Z.run === "live" && none && !(await ctx.ask("아직 들어오지 않았거나 별자리를 고르지 않은 사람이 " + none + "명 있어요.\n그래도 시작할까요? (늦게 들어와도 다음 라운드부터 함께할 수 있어요)", "시작하기"))) return;
    }
    if (st.phase === "BRIEF") {
      const none = Z.teams.filter((t) => !Z.caps.some((c) => c.team_no === t.no)).length;
      if (none && !(await ctx.ask("출전자를 정하지 않은 조가 " + none + "곳 있어요.\n지금 시작하면 자동으로 정해져요.", "회의 시작"))) return;
    }
    if (st.phase === "MEET" && left() > 0) {
      const none = (R.nos || []).filter((no) => !Z.answers.some((a) => a.team_no === no && a.sent)).length;
      if (none && !(await ctx.ask("아직 " + none + "개 조가 답을 내지 않았고 시간이 남아 있어요.\n" + (st.settings.auto !== false ? "지금 마감하면 그 조의 답은 무작위로 정해져요. " : "") + "마감할까요?", "마감하기"))) return;
    }
    act("next", {}, b);
  }

  function drawBoard(st, R) {
    const round = ["MEET", "SKILL", "VOTE", "REVEAL"].includes(st.phase), change = ["BRIEF", "MEET", "SKILL"].includes(st.phase), write = ["MEET", "SKILL"].includes(st.phase);
    const id = st.round ? E.missionNow(st).id : null, person = (pid) => Z.people.find((p) => p.pid === pid);
    const data = Z.teams.map((t) => {
      const all = Z.people.filter((p) => p.team_no === t.no && p.plays), c = Z.caps.find((x) => x.team_no === t.no && x.pos === 1), co = Z.caps.find((x) => x.team_no === t.no && x.pos === 2);
      return { t, total: all.length, ready: all.filter((p) => p.active).length, online: all.filter((p) => p.online).length, a: round ? Z.answers.find((x) => x.team_no === t.no) : null,
        cap: c && st.phase !== "RESULTS" ? c.pid : null, co: co ? (person(co.pid) || {}).name : null, off: c && !(person(c.pid) || {}).online,
        members: change ? all.filter((p) => p.active).map((p) => [p.pid, p.name + " · " + signName(p.sign).replace("자리", "") + (p.outs - (c && c.pid === p.pid ? 1 : 0) > 0 ? " (이미 나감)" : "")]) : [], hidden: (R.hidden || []).includes(t.no), votes: Z.votes[t.no] || 0, clues: id === "case" && st.phase === "MEET" };
    });
    const auto = st.settings.auto !== false && write;
    fill(ui.board, [st.phase, id, data, Z.voted, auto], () => [
      h("div.between", h("h2", "조별 현황"), h("div.sub", st.phase === "VOTE" ? "투표 " + Z.voted + "명" : round ? "제출 " + data.filter((d) => d.a && d.a.sent).length + " / " + data.length + "개 조" : "입장 " + data.reduce((a, d) => a + d.ready, 0) + " / " + data.reduce((a, d) => a + d.total, 0) + "명")),
      data.length ? h("div.ca-board", ...data.map((d) => h("div.ca-team" + ((d.a && d.a.sent) || (!round && d.ready === d.total) ? ".on" : ""),
        h("div.between", h("b", d.t.name), h("span.sub", "접속 " + d.online + " · 입장 " + d.ready + "/" + d.total)),
        change ? h("label.sub", "출전자" + (d.co ? " (공동 출전자 " + d.co + ")" : "") + (d.cap && d.off && Z.run === "live" ? " · 접속 안 됨" : ""), sel(d.t.name + " 출전자", [["", "아직 없음", true], ...d.members], d.cap || "", (v, s) => { s.blur(); act("captain", { team_no: d.t.no, pid: v }, null, d.t.name + " 출전자를 바꿨어요"); })) : null,
        round ? h("div.ca-sent", d.a && d.a.sent ? "● " + d.a.text + (d.a.proxy ? " (대리)" : d.a.auto ? " (🎲 자동)" : "") : d.a && d.a.ranked ? "○ 순위 정함 · 답 기다리는 중" : auto ? "○ 고르는 중 · 안 내면 자동 선택" : "○ 미제출", d.a && d.a.aim ? h("div.sub", "◎ 능력으로 " + d.a.aim + " 지목") : null) : null,
        id === "excuse" && round && d.a && d.a.sent ? h("div.row-btns", ["VOTE", "REVEAL"].includes(st.phase) ? h("span.sub", d.votes + "표") : null, btn(".ghost.small", d.hidden ? "숨김 · 다시 보이기" : "이 변명 숨기기", (b) => act("hide", { team_no: d.t.no, on: !d.hidden }, b))) : null,
        write ? h("div.row-btns", btn(".ghost.small", "답 대신 입력", () => proxy(d, id, st)), d.clues ? btn(".ghost.small", "단서 다시 나누기", (b) => act("redeal", { team_no: d.t.no }, b, d.t.name + "에서 지금 접속한 사람에게 단서를 다시 나눴어요")) : null) : null))) : h("div.empty", "명단에 조가 없어요. '명단 · 조' 탭에서 먼저 조를 나눠 주세요."),
    ]);
  }
  async function proxy(d, id, st) {
    const c = st.content, k = E.CASES[c.case.pick], list = id === "values" || id === "island" ? c[id].items : id === "case" ? k.people : null;
    const v = await ctx.askText(d.t.name + "의 답을 적어 주세요.\n" + E.PROXY[id] + (list ? "\n" + list.map((x, i) => i + 1 + " " + x).join(", ") : ""), "", 80);
    if (v != null) act("answer", { team_no: d.t.no, text: v }, null, d.t.name + "의 답을 넣었어요");
  }

  function drawRank(st) {
    fill(ui.rank, [Z.ranking, st.adjust, st.r[st.round] && st.r[st.round].results], () => {
      const name = (no) => (Z.teams.find((t) => t.no === no) || {}).name || no + "조";
      const team = h("select.sel", { "aria-label": "조" }, ...Z.teams.map((t) => h("option", { value: t.no }, t.name)));
      const pts = h("input.sel", { type: "number", placeholder: "예: -10", "aria-label": "더하거나 뺄 점수" }), why = h("input.sel", { type: "text", maxLength: 60, placeholder: "사유", "aria-label": "사유" });
      return [h("h2", "팀 점수"), h("div.ca-rank", ...Z.ranking.map((r) => h("div", h("span", r.rank + "위"), h("b", r.name), h("em", r.score + "점")))),
        h("details", h("summary", "점수 직접 고치기" + (st.adjust.length ? " (" + st.adjust.length + "건)" : "")), h("div.stack", h("div.ca-adjust", team, pts, why),
          btn(".small", "점수 반영", async (b) => { if (await act("adjust", { team_no: Number(team.value), points: pts.value === "" ? null : Number(pts.value), reason: why.value }, b, "점수를 고쳤어요")) { document.activeElement.blur(); forced(ui.rank); paint(); } }),
          ...st.adjust.map((a) => h("div.between.sub", h("span", name(a.team_no) + " " + (a.points > 0 ? "+" : "") + a.points + "점 · " + a.reason), btn(".ghost.small", "취소", (b) => act("adjust_delete", { at: a.at }, b))))))];
    });
  }

  // ── 미션 ──
  const pace = (st) => Math.round(Z.teams.length * 0.75) * (st.settings.pace || E.PACE); // 한 라운드에 네 조 가운데 세 조쯤은 능력이 나옵니다
  const minutes = (st) => Math.round((690 + E.introSec(st) + (st.settings.practice === false ? 0 : 89 + pace(st) + Math.min(60, st.settings.meet) + st.settings.skill) + st.plan.reduce((a, id) => { const m = E.mission(id); return a + 89 + pace(st) + st.settings.meet + m.extra + st.settings.skill + (id === "excuse" ? E.voteSec(st) : 0); }, 0)) / 60);
  function drawPlan(st) {
    const save = (plan, b) => act("plan", { plan }, b, "미션 순서를 저장했어요"), done = E.played(st), off = E.MISSIONS.filter((m) => !st.plan.includes(m.id));
    fill(ui.order, [Z.teams.length, st.plan, st.round, st.phase, st.settings, st.practice], () => [h("h2", "미션 순서"), h("div.sub", st.plan.length + "라운드 · " + (st.settings.practice === false ? "" : "연습까지 ") + "약 " + minutes(st) + "분. 시간이 모자라면 미션을 빼세요. 라운드 수가 조원 수와 같으면 모두 딱 한 번씩 나가요. 라운드가 적으면 공동 출전자가 함께 나가고, 많으면 한 번 더 나가요."),
      ...st.plan.map((id, i) => { const m = E.mission(id), lock = i < done || st.phase === "RESULTS", swap = (j) => { const p = st.plan.slice(); [p[i], p[j]] = [p[j], p[i]]; return p; };
        return h("div.ca-plan", h("b", i + 1 + ". " + m.icon + " " + m.name), h("div.row-btns", btn(".ghost.small", "↑", (b) => save(swap(i - 1), b), { disabled: lock || i - 1 < done, "aria-label": m.name + " 위로" }), btn(".ghost.small", "↓", (b) => save(swap(i + 1), b), { disabled: lock || i === st.plan.length - 1, "aria-label": m.name + " 아래로" }), btn(".ghost.small", "빼기", (b) => save(st.plan.filter((x) => x !== id), b), { disabled: lock || st.plan.length < 2 }))); }),
      ...off.map((m) => h("div.ca-plan.off", h("b", m.icon + " " + m.name), h("div.row-btns", btn(".ghost.small", "넣기", (b) => save([...st.plan, m.id], b), { disabled: st.phase === "RESULTS" }))))]);
    fill(ui.edit, [st.content, st.plan, st.round, st.phase, st.practice], () => {
      const c = st.content, field = (v, label, max) => h("input.sel", { type: "text", value: v, maxLength: max, "aria-label": label });
      const block = (id, note, fields, read) => { const m = id === "practice" ? E.PRACTICE : E.mission(id), at = st.plan.indexOf(id), lock = id === "practice" ? !!st.practice && st.phase !== "BRIEF" : at >= 0 && (at < E.played(st) - 1 || (at === E.played(st) - 1 && st.phase !== "BRIEF"));
        return h("div.ca-edit", h("h3", m.icon + " " + m.name), h("div.sub", note), h("div.ca-form", ...fields), btn(".small", lock ? (id === "practice" ? "연습 중이에요" : "이미 진행했어요") : "저장", async (b) => {
          const content = read();
          if (id === "hundred" && Z.surveyed && content.questions.join() !== c.hundred.questions.join() && !(await ctx.ask("질문을 바꾸면 이미 받은 설문 답 " + Z.surveyed + "개가 지워지고 다시 답하게 됩니다. 바꿀까요?", "바꾸기"))) return;
          if (await act("content", { id, content }, b, m.name + " 내용을 저장했어요")) { forced(ui.edit); paint(); }
        }, { disabled: lock })); };
      const qs = c.hundred.questions.map((x, i) => field(x, "설문 " + (i + 1), 40)), vs = c.values.items.map((x, i) => field(x, "가치관 " + (i + 1), 14)), is = c.island.items.map((x, i) => field(x, "물건 " + (i + 1), 14));
      const s = field(c.excuse.situation, "상황", 50), ws = c.excuse.words.map((x, i) => field(x, "단어 " + (i + 1), 10));
      const pr = E.practiceOf(st), pq = field(pr.question, "연습 질문", 60), pa = h("input.sel", { type: "number", min: 1, max: 99, value: pr.floor, "aria-label": "연습 정답 층" });
      pq.style.gridColumn = "1 / -1"; // 질문이 길어서 한 줄을 다 씁니다
      let tower = pr.tower;
      let pick = c.hundred.pick, file = c.case.pick;
      return [h("h2", "미션 내용"), block("practice", "본게임 전에 점수 없이 한 번 풀어 봅니다. 타워(A · B)를 고르고 층을 숫자로 적는 문제예요. 하나만 맞으면 25점, 둘 다 맞으면 50점이에요. 연습을 할지 말지는 '설정 · 마무리'에서 정해요.", [pq, h("label.sub", "정답 타워", sel("연습 정답 타워", E.TOWERS.map((x, i) => [i, x + "타워"]), tower, (v) => { tower = Number(v); })), h("label.sub", "정답 층", pa)], () => ({ question: pq.value, tower, floor: pa.value })), block("hundred", "입장할 때 세 가지를 모두 물어보고, 아래에서 고른 하나만 문제로 냅니다. '네 / 아니요'로 답할 수 있게 적어 주세요.", [...qs, h("label.sub", "문제로 낼 질문", sel("문제로 낼 질문", [0, 1, 2].map((i) => [i, i + 1 + "번 질문"]), pick, (v) => { pick = Number(v); }))], () => ({ questions: qs.map((x) => x.value), pick })),
        block("values", "출전자가 중요한 순서를 매길 5가지", vs, () => ({ items: vs.map((x) => x.value) })), block("island", "무인도에 가져갈 물건 6가지", is, () => ({ items: is.map((x) => x.value) })),
        block("excuse", "상황과 꼭 넣어야 할 단어 2개", [s, ...ws], () => ({ situation: s.value, words: ws.map((x) => x.value) })),
        block("case", "사건 3개 가운데 하나를 고르세요. 모두 단서 8개를 다 써야 풀리는 어려운 사건입니다. 막히는 조가 많으면 진행 중에 힌트를 띄울 수 있어요.", [h("label.sub", "사건", sel("사건", E.CASES.map((x, i) => [i, x.title]), file, (v) => { file = Number(v); }))], () => ({ pick: file }))];
    });
  }

  // ── 참가자 ──
  function drawPeople() {
    const list = Z.people.filter((p) => p.plays && (!filter || p.name.includes(filter) || p.pid.includes(filter.toLowerCase()) || ((Z.teams.find((t) => t.no === p.team_no) || {}).name || "").includes(filter)));
    const out = Z.people.filter((p) => !p.plays).length, none = Z.people.filter((p) => p.plays && p.sign == null);
    fill(ui.whoList, [list, out, none.length], () => [none.length ? h("div.sub.warn.ca-none", "별자리가 없는 사람 " + none.length + "명: " + none.slice(0, 12).map((p) => p.name).join(", ") + (none.length > 12 ? " …" : "") + ". 여기서 넣어 주세요. 비워 두면 본인이 휴대폰에서 한 번만 고를 수 있어요.") : null, ...Z.teams.map((t) => {
      const mine = list.filter((p) => p.team_no === t.no);
      return mine.length ? h("div.ca-group", h("b", t.name), ...mine.map((p) => h("div.ca-person", h("span", h("i.ca-dot" + (p.online ? ".on" : ""), { title: p.online ? "접속 중" : "접속 안 됨" }), p.name, h("small", p.pid)), h("span.sub", (p.online ? "접속" : p.joined ? "끊김" : "미입장") + " · 출전 " + p.outs + "번"),
        h("div.row-btns", sel(p.name + "의 별자리", [["", "별자리 없음", true], ...E.SIGNS.map((s, i) => [i, s.icon + "\uFE0E " + s.name])], p.sign == null ? "" : p.sign, (v, s) => { s.blur(); act("sign", { pid: p.pid, sign: Number(v) }, null, p.name + "님의 별자리를 저장했어요"); }), btn(".ghost.small", "기기 해제", async (b) => { if (await ctx.ask(p.name + "님이 다른 휴대폰으로 다시 들어올 수 있게 할까요?", "해제")) act("unlink", { pid: p.pid }, b, "이제 다른 휴대폰으로 들어올 수 있어요"); }, { disabled: !p.joined })))))
        : null;
    }), out ? h("div.sub", "조가 없거나 운영진 조라서 게임에서 빠진 사람 " + out + "명") : null, !list.length ? h("div.empty", "해당하는 참가자가 없어요") : null]);
  }
  // [{knox_id, text}] 를 별자리로 바꾸어 저장합니다. 명단 올리기의 네 번째 칸도 이리로 옵니다.
  // 확인이 필요한 사람이 있으면 그 내용을 돌려줍니다. blank: 별자리 칸이 비어 있던 사람 수
  async function saveSigns(list, c, button, blank) {
    const rows = [], bad = [];
    list.forEach((x) => { const sign = (x.cells || [x.text]).map(E.parseSign).find((v) => v != null); if (sign == null) bad.push(x.knox_id + " '" + x.text + "'"); else rows.push({ pid: x.knox_id, sign }); });
    let saved = 0;
    if (rows.length) { const out = take(await c.api("starcrew_signs", { rows }, button)); if (!out) return "별자리를 저장하지 못했어요. 명단을 다시 올려 주세요"; saved = out.saved; if (Z && ui.head) paint(); }
    const lost = rows.length - saved;
    c.toast("별자리 " + saved + "명 저장" + (lost ? " · 명단에 없는 사람 " + lost + "명" : "") + (bad.length ? " · 읽지 못함 " + bad.length + "명: " + bad.slice(0, 3).join(", ") : ""));
    return [bad.length && "별자리를 읽지 못한 사람 " + bad.length + "명: " + bad.slice(0, 8).join(", ") + (bad.length > 8 ? " …" : ""), blank && "별자리 칸이 비어 있는 사람 " + blank + "명"].filter(Boolean).join("\n");
  }
  async function pasteSigns(b) {
    const list = ui.paste.value.split(/\r?\n/).filter((x) => x.trim()).map((x) => { const c = x.split(x.includes("\t") ? "\t" : ","); return { knox_id: c[0].trim().toLowerCase(), text: (c[c.length - 1] || "").trim() }; });
    if (!list.length) return ctx.toast("'Knox ID, 별자리' 형식으로 붙여 넣어 주세요");
    if (!(await saveSigns(list, ctx, b))) ui.paste.value = "";
  }

  // ── 설정 · 마무리 ──
  const KINDS = [["다른 조 지목 (능력 시간에 고름)", (f) => f.aim], ["엿보기 · 답 두 개 (숫자·선택을 겨루는 4개 미션에서만)", (f) => f.info], ["저절로 적용", (f) => !f.aim && !f.info && !f.own], ["직접 쓰기 (진행자가 말로 진행, 점수는 '점수 직접 고치기'로)", (f) => f.own]];
  function drawSkills(st) {
    fill(ui.skills, [st.skills], () => {
      const now = E.SIGNS.map((_, i) => E.skillOf(st.skills, i));
      const rows = E.SIGNS.map((s, i) => {
        const k = now[i], say = h("div.sub");
        const name = h("input.sel", { type: "text", value: k.name, maxLength: 10, "aria-label": s.name + " 능력 이름" });
        const fx = h("select.sel", { "aria-label": s.name + " 효과", onchange: () => { v.value = E.FX[fx.value].v || ""; show(); } }, ...KINDS.map(([t, is]) => h("optgroup", { label: t }, ...Object.keys(E.FX).filter((x) => is(E.FX[x])).map((x) => h("option", { value: x, selected: x === k.fx }, E.FX[x].name)))));
        const v = h("input.sel", { type: "number", min: 1, max: 50, value: k.v == null ? "" : k.v, "aria-label": s.name + " 점수", oninput: () => show() });
        const text = h("input.sel", { type: "text", maxLength: 60, value: k.text || "", placeholder: "예: 회의 중 진행자에게 질문 한 번 하기", "aria-label": s.name + " 설명" });
        const show = () => { const f = E.FX[fx.value]; v.hidden = !f.v; text.hidden = !f.own; say.hidden = !!f.own; say.textContent = f.own ? "" : f.text(Number(v.value) || 0); };
        show();
        return { el: h("div.ca-skill", h("b", s.icon + "\uFE0E " + s.name), name, fx, h("div.ca-num", v), h("div.ca-say", say, text)), read: () => ({ fx: fx.value, name: name.value, v: v.value === "" ? null : Number(v.value), text: text.value }) };
      });
      const save = async (extra, b, done) => { if (await act("skills", extra, b, done)) { document.activeElement.blur(); forced(ui.skills); paint(); } };
      return [h("h2", "별자리 능력"), h("div.sub", "이름과 효과를 바꾸면 휴대폰 안내와 점수 계산이 함께 바뀝니다. 회의가 이미 시작된 라운드는 그대로 두고 다음 라운드부터 적용해요."),
        h("div.ca-skills", ...rows.map((r) => r.el)),
        h("div.row-btns", btn("", "능력 저장", (b) => save({ skills: rows.map((r) => r.read()) }, b, "능력을 저장했어요")), btn(".ghost", "기본 능력으로", async (b) => { if (await ctx.ask("12개 능력을 모두 처음 상태로 되돌릴까요?", "되돌리기")) save({ reset: true }, b, "기본 능력으로 되돌렸어요"); }))];
    });
  }
  function drawSettings(st) {
    drawSkills(st);
    fill(ui.conf, [st.settings, st.plan, Z.teams.length], () => {
      const s = st.settings, num = (label, v) => { const i = h("input.sel", { type: "number", value: v }); return [h("label.sub", label, i), i]; };
      const [i, intro] = num("자기소개 시간(초)", E.introSec(st)), [a, meet] = num("회의 시간(초)", s.meet), [b, skill] = num("능력 시간(초)", s.skill), [c, vote] = num("변명 투표 시간(초)", E.voteSec(st)), [d, speed] = num("능력 연출 하나(초, 2~6)", s.pace || E.PACE);
      Object.assign(speed, { min: 2, max: 6, step: 0.5 });
      const save = async (x) => { await act("settings", { settings: { hello: intro.value, intro: intro.value /* 예전 서버용 */, meet: meet.value, skill: skill.value, read: vote.value, vote: Math.min(300, vote.value) /* 예전 서버용 */, pace: speed.value, practice: practice.checked, sound: sound.checked, staff: staff.checked, auto: auto.checked } }, x, "설정을 저장했어요"); forced(ui.conf); paint(); };
      const check = (on) => h("input", { type: "checkbox", checked: on, onchange: () => save() }); // 체크는 누르는 즉시 저장
      const sound = check(s.sound), staff = check(s.staff), auto = check(s.auto !== false), practice = check(s.practice !== false);
      return [h("h2", "설정"), h("div.ca-form", i, a, b, c, d), h("label.check", practice, "본게임 전에 연습 문제 한 번 하기 (점수는 남지 않음)"), h("label.check", auto, "답을 내지 않은 조는 무작위로 자동 선택 (끄면 '미제출'로 0점)"), h("label.check", sound, "발표 화면 효과음"), h("label.check", staff, "운영진 조도 게임에 참가"),
        btn("", "시간 저장", save),
        h("div.sub", "체크는 누르는 즉시 저장돼요. 시간은 저장을 누르면 다음 단계부터 적용돼요. 간식 실종 사건은 회의가 2분 더 길어요. 지금 설정이면 약 " + minutes(st) + "분이 걸려요.")];
    });
    fill(ui.test, [Z.run], () => (Z.run === "rehearsal"
      ? [h("h2", "리허설"), h("div.sub", "휴대폰으로 들어오지 않은 사람은 알아서 설문과 답을 냅니다. 관리 화면을 열어 둔 동안만 움직여요. 휴대폰으로 출석하면 본인 자리를, 운영진은 빈자리 하나를 맡아요. 명단이나 운영진 참가를 바꿨으면 '리허설 처음부터'를 눌러 주세요."), h("div.row-btns", btn(".coral", "리허설 끝내기", async (b) => { if (await ctx.ask("리허설 자료를 지우고 실제 게임으로 돌아갈까요?\n리허설에서 고친 미션과 설정은 남아요.", "끝내기")) act("rehearsal_stop", {}, b, "실제 게임으로 돌아왔어요"); }),
        btn(".ghost", "리허설 처음부터", async (b) => { if (await ctx.ask("리허설을 처음부터 다시 할까요?", "다시 하기")) act("rehearsal_start", {}, b, "리허설을 새로 시작했어요"); }))]
      : [h("h2", "리허설"), h("div.sub", "실제 명단의 모든 사람이 입장한 것으로 하고 처음부터 시상까지 해 봅니다. 별자리가 없는 사람은 리허설에서만 무작위로 정해요. 실제 자료와 섞이지 않아요."), h("div.row-btns", btn("", "리허설 시작", async (b) => { if (await ctx.ask("모든 화면을 리허설로 바꿀까요?\n실제 게임이 진행 중이었다면 리허설을 끝낸 뒤 이어서 할 수 있어요.", "시작")) act("rehearsal_start", {}, b, "리허설을 시작했어요"); }))]));
    fill(ui.end, [st.phase, Z.run], () => [h("h2", "마무리"),
      h("div.row-btns", btn(".ghost", "결과 CSV 받기", async (b) => { const out = await act("results", {}, b); if (out) WS.csv("별자리원정대_결과.csv", out.table); }, { disabled: st.phase !== "RESULTS" }), btn(".ghost", "게임 처음부터", async (b) => {
        if (await ctx.ask("점수와 답을 모두 지우고 입장 단계로 돌아갈까요?\n별자리, 설문, 미션 내용은 그대로 남아요.", "처음부터")) act("restart", {}, b, "처음으로 돌아왔어요"); })),
      h("div.sub", "결과 CSV는 시상 단계에서 받을 수 있어요."),
      h("div.between", h("div", h("div.h", "게임 정보 모두 삭제"), h("div.sub", "별자리, 설문, 답과 점수를 영구 삭제해요. 명단과 석식·우수팀 투표는 남습니다.")), btn(".danger", "삭제", async (b) => {
        if (!(await ctx.ask("모든 참가자의 별자리, 설문, 점수를 영구 삭제할까요?\n결과 CSV가 필요하면 먼저 받아 주세요.", "계속"))) return;
        if (await ctx.ask("정말 삭제할까요? 되돌릴 수 없어요.", "영구 삭제")) act("wipe", {}, b, "게임 정보를 모두 지웠어요");
      }))]);
  }

  window.StarcrewAdmin = { mount, update, onRoster: saveSigns };
})();
