// zodiac-demo: ?demo=1 에서 쓰는 가짜 서버. 가짜 참가자 100명으로 처음부터 끝까지 해 볼 수 있습니다.
// 같은 브라우저에서 연 관리·발표·휴대폰 미리보기 탭끼리는 게임 상태가 이어집니다.
//   특정 장면만 보기: ?demo=1&p=zodiac&zphase=QUESTION&zround=2&zcard=luck
(function () {
  const WS = window.WS, E = window.ZodiacEngine;
  if (!WS.demo) return;
  const KEY = "zodiac-demo", scene = WS.params.get("zphase");
  const token = Math.random().toString(36).slice(2);
  let D = null, S = null;

  function rehearsal(old) {
    const people = E.makeBots().map((p) => ({ ...p, uid: "u" + p.pid, m: null, d: null, joined: false, seen: null, token: null })).sort((a, b) => a.name.localeCompare(b.name) || a.pid.localeCompare(b.pid));
    const G = { run: "rehearsal", now: Date.now(), state: E.newState(old), people, answers: [], guesses: [], hints: [],
      teams: Array.from({ length: 13 }, (_, i) => ({ team_no: i + 1, name: i + 1 + "조", is_staff: false })) };
    G.state.tick = Date.now() % 1e6;
    return G;
  }
  const live = (old) => ({ run: "live", now: Date.now(), state: E.newState(old), answers: [], guesses: [], hints: [], teams: S.teams,
    people: S.participants.map((p) => ({ pid: p.knox_id, uid: "u" + p.knox_id, name: p.name, team_no: p.team_no, m: null, d: null, joined: false, seen: null, token: null })) });
  const G = () => D.runs[D.active];

  function load() {
    if (scene) return;
    try {
      const saved = JSON.parse(localStorage.getItem(KEY));
      if (saved && Date.now() - saved.at < 3 * 3600e3) D = saved;
    } catch (e) { /* 저장된 것이 없으면 새로 시작 */ }
  }
  function save() {
    S.session.module_state.zodiac = E.publicState(G());
    if (scene) return;
    D.at = Date.now();
    try { localStorage.setItem(KEY, JSON.stringify(D)); } catch (e) { /* 이 탭 안에서만 이어집니다 */ }
  }
  addEventListener("storage", (e) => {
    if (e.key !== KEY || !e.newValue || !S || scene) return;
    D = JSON.parse(e.newValue);
    S.session.module_state.zodiac = E.publicState(G());
    window.WSDemo.api("roster");
  });

  // 원하는 장면까지 봇만으로 진행합니다.
  function jump() {
    const round = Number(WS.params.get("zround")) || 1, card = WS.params.get("zcard"), step = Number(WS.params.get("zstep")) || 0;
    const g = G(), go = (name, a) => E.act(g, name, a || {}, Date.now());
    if (scene === "LOBBY") { go("bots"); go("bots"); return; }
    Object.assign(me(), { m: 8, d: 1 });
    for (let i = 0; i < 200; i++) {
      const st = g.state;
      if (st.phase === scene && (!["CARD", "QUESTION", "LOCKED", "ANSWER"].includes(scene) || st.round === round)) {
        if (scene === "SIGN_REVEAL" && st.revealed < step) { go("next"); continue; }
        if (scene === "RESULTS" && st.award < step) { go("next"); continue; }
        if (scene === "CARD" && card) go("draw", { card });
        if (scene === "LUCKY" && step) { go("spin"); st.lucky.at -= 6000; }
        if (scene === "QUESTION" && WS.params.get("zrep")) st.r[st.round].reps[me().team_no] = me().pid;
        if (scene === "ANSWER") g.state.r[st.round].at -= 20000;
        if (scene === "QUESTION" || scene === "FINAL_GUESS") { go("bots"); go("bots"); }
        return;
      }
      if (st.phase === "CARD") go("draw", { card: st.round === round && card ? card : null });
      if (st.phase === "QUESTION") for (let k = 0; k < 6; k++) go("bots");
      if (st.phase === "FINAL_GUESS") {
        for (let k = 0; k < 8; k++) go("bots");
        E.born(g).filter((p) => p.team_no === me().team_no && p !== me()).forEach((p, i) => E.apply(g, { op: "guess", pid: me().pid, target: p.pid, sign: i % 2 ? E.signOf(p.m, p.d) : i }));
      }
      if (st.phase === "LUCKY") go("spin");
      go("next");
    }
  }

  function boot(s) {
    S = s;
    load();
    if (!D) { D = { active: "rehearsal", runs: { rehearsal: rehearsal(null) } }; if (scene) { me(); jump(); } save(); }
    S.session.module_state.zodiac = E.publicState(G());
  }

  // ── 휴대폰 ──
  function me() {
    const g = G();
    let p = g.people.find((x) => x.token === token);
    if (!p) { p = g.people.filter((x) => !x.token && x.team_no != null).sort((a, b) => a.team_no - b.team_no || a.pid.localeCompare(b.pid))[0]; p.token = token; p.joined = true; }
    p.seen = 0;
    return p;
  }
  function view() {
    const g = G(), st = g.state, p = me(), R = st.r[st.round] || {}, has = (...x) => x.includes(st.phase);
    const mates = E.born(g).filter((x) => x.team_no === p.team_no && x !== p);
    const out = { now: Date.now(), status: "ok", name: p.name, team_no: p.team_no, team_name: E.teamName(g, p.team_no),
      birth: p.m ? { m: p.m, d: p.d } : null, sign: p.m ? E.signOf(p.m, p.d) : null };
    if (has("QUESTION", "LOCKED", "ANSWER")) {
      const rep = g.people.find((x) => x.pid === R.reps[p.team_no]), a = g.answers.find((x) => x.round === st.round && x.team_no === p.team_no);
      Object.assign(out, { is_rep: rep === p, rep: rep ? rep.name : null, answer: a ? { a: a.a, chip: a.chip } : null, hint: g.hints.find((x) => x.round === st.round && x.team_no === p.team_no) || null });
    }
    const guess = (x) => { const y = g.guesses.find((z) => z.pid === p.pid && z.target === x.pid); return y ? y.sign : null; };
    if (has("FINAL_GUESS") && p.m) out.mates = mates.map((x) => ({ uid: x.uid, name: E.label(g, x), sign: guess(x) }));
    if (has("LUCKY", "SIGN_REVEAL", "RESULTS") && p.m) {
      const lucky = st.lucky ? st.lucky.sign : null;
      out.reveals = mates.map((x) => ({ name: x.name, sign: E.signOf(x.m, x.d), guess: guess(x) })).filter((x) => x.guess != null && x.sign < st.revealed).sort((a, b) => a.sign - b.sign)
        .map((x) => ({ ...x, points: x.sign === x.guess ? 2 + (x.sign === lucky ? 1 : 0) : x.sign % 4 === x.guess % 4 ? 1 : 0 }));
      out.score = out.reveals.reduce((a, b) => a + b.points, 0) + (lucky === out.sign ? 3 : 0);
    }
    if (has("RESULTS")) out.caught = g.guesses.filter((x) => x.target === p.pid && x.sign === out.sign).length;
    return out;
  }
  const no = (m) => { throw new Error(m); };
  const open = (st) => st.timer.left != null || st.timer.ends > Date.now() - 1000;
  const HINT = { h1: "상반기(1~6월) 생일", oddm: "홀수 달 생일", d15: "생일의 '일'이 15 이하" };

  const RPC = {
    wc_zodiac_me: () => {},
    wc_zodiac_birth(a) {
      if (!E.validDate(a.p_month, a.p_day)) no("날짜를 확인해 주세요");
      Object.assign(me(), { m: a.p_month, d: a.p_day });
    },
    wc_zodiac_answer(a) {
      const g = G(), st = g.state, p = me();
      if (st.phase !== "QUESTION" || !open(st)) no("제출이 마감되었어요");
      if (st.r[st.round].reps[p.team_no] !== p.pid) no("이번 라운드의 대표만 제출할 수 있어요");
      const chip = st.r[st.round].card === "storm" ? 2 : a.p_chip;
      if (chip === 4 && !E.canAllin(st, p.team_no)) no("올인은 이미 썼어요");
      E.apply(g, { op: "answer", round: st.round, team_no: p.team_no, a: a.p_answer, chip, pid: p.pid });
    },
    wc_zodiac_hint(a) {
      const g = G(), st = g.state, p = me();
      if (st.phase !== "QUESTION" || !open(st)) no("지금은 집계권을 쓸 수 없어요");
      if (g.hints.some((h) => h.round === st.round && h.team_no === p.team_no)) no("우리 조 집계권은 이미 썼어요");
      const [k, v] = a.p_kind.split(":");
      E.apply(g, { op: "hint", round: st.round, team_no: p.team_no, label: HINT[k] || (k === "el" ? E.ELEMENTS[v] + " 원소" : E.SEASONS[v] + " 생일"),
        count: E.born(g).filter((x) => x.team_no === p.team_no && E.matches(a.p_kind, x)).length });
    },
    wc_zodiac_guess(a) {
      const g = G(), p = me();
      if (g.state.phase !== "FINAL_GUESS" || !open(g.state)) no("추리가 마감되었어요");
      E.apply(g, { op: "guess", pid: p.pid, target: g.people.find((x) => x.uid === a.p_uid).pid, sign: a.p_sign });
    },
  };
  function board() {
    const g = G(), st = g.state, people = E.inGame(g), nos = [...new Set(people.map((p) => p.team_no))].sort((a, b) => a - b);
    return { now: Date.now(), guess_total: E.born(g).length, guess_done: new Set(g.guesses.map((x) => x.pid)).size,
      teams: nos.map((n) => {
        const t = people.filter((p) => p.team_no === n);
        return { no: n, name: E.teamName(g, n), total: t.length, joined: t.filter((p) => p.joined || p.m).length, born: t.filter((p) => p.m).length, sent: g.answers.some((a) => a.round === st.round && a.team_no === n) };
      }) };
  }

  window.ZodiacDemo = function (action, a, s) {
    if (!S) boot(s);
    if (action === "wc_zodiac_board") return board();
    if (RPC[action]) { const had = G().people.some((p) => p.token === token); RPC[action](a); const out = view(); if (action !== "wc_zodiac_me" || !had) save(); return out; }
    if (!action.startsWith("zodiac_")) return null;
    const name = action.slice(7);
    if (name === "results") return { table: E.resultTable(G()) };
    if (name === "rehearsal_start") { D.runs.rehearsal = rehearsal(G().state); D.active = "rehearsal"; }
    else if (name === "rehearsal_stop" || name === "wipe") { D = { active: "live", runs: { live: live(G().state) } }; D.runs.live.state.tick = Date.now() % 1e6; }
    else if (name !== "view") E.act(G(), name, a, Date.now());
    G().now = Date.now();
    if (name !== "view") save();
    return { zodiac: E.adminView(G()) };
  };
})();
