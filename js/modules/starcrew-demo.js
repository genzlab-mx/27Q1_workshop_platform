// starcrew-demo: ?demo=1 에서 쓰는 가짜 서버. 가짜 참가자 108명(18개 조)으로 처음부터 끝까지 해 볼 수 있습니다.
// 같은 브라우저에서 연 관리·발표·휴대폰 미리보기 탭끼리는 게임 상태가 이어집니다.
//   특정 장면만 보기: ?demo=1&p=starcrew&sphase=MEET&smission=case&srole=cap&ssign=2
(function () {
  const WS = window.WS, E = window.StarcrewEngine;
  if (!WS.demo) return;
  const KEY = "starcrew-demo", q = (k) => WS.params.get(k), scene = q("sphase");
  const token = Math.random().toString(36).slice(2);
  let D = null, S = null;

  function rehearsal(old) {
    const people = E.makeBots().map((p) => ({ ...p, uid: "u" + p.pid, joined: false, seen: null, token: null })).sort((a, b) => a.name.localeCompare(b.name) || a.pid.localeCompare(b.pid));
    const G = { run: "rehearsal", now: Date.now(), state: E.newState(old), people, caps: [], answers: [], votes: [],
      teams: Array.from({ length: Math.max(...people.map((p) => p.team_no)) }, (_, i) => ({ team_no: i + 1, name: i + 1 + "조", is_staff: false })) };
    G.state.tick = Date.now() % 1e6;
    return G;
  }
  const again = () => { // 리허설 시작: 실제 서버처럼 명단의 사람으로
    const g = E.rehearse(D.runs.live || live(G().state), G().state);
    g.people.forEach((p) => Object.assign(p, { uid: "u" + p.pid, joined: false, seen: null, token: null }));
    g.people.sort((a, b) => a.name.localeCompare(b.name) || a.pid.localeCompare(b.pid));
    g.now = Date.now();
    g.state.tick = Date.now() % 1e6;
    return g;
  };
  const live = (old) => ({ run: "live", now: Date.now(), state: E.newState(old), caps: [], answers: [], votes: [], teams: S.teams,
    people: S.participants.map((p) => ({ pid: p.knox_id, uid: "u" + p.knox_id, name: p.name, team_no: p.team_no, sign: null, survey: null, joined: false, seen: null, token: null })) });
  const G = () => D.runs[D.active];
  // 실제 게임의 사람과 조는 언제나 플랫폼 명단을 따릅니다. 별자리와 설문은 Knox ID로 이어 둡니다.
  function sync() {
    const g = D.runs.live;
    if (!g) return;
    const old = new Map(g.people.map((p) => [p.pid, p]));
    g.teams = S.teams;
    g.people = live(null).people.map((p) => (old.has(p.pid) ? Object.assign(old.get(p.pid), { name: p.name, team_no: p.team_no }) : p));
    g.caps = g.caps.filter((c) => g.people.some((p) => p.pid === c.pid));
  }
  const useLive = () => { D.runs.live = D.runs.live || live(G().state); D.active = "live"; sync(); };

  function load() {
    if (scene) return;
    try {
      const saved = JSON.parse(localStorage.getItem(KEY));
      if (saved && Date.now() - saved.at < 3 * 3600e3) D = saved;
    } catch (e) { /* 저장된 것이 없으면 새로 시작 */ }
  }
  function save() {
    S.session.module_state.starcrew = E.publicState(G());
    if (scene) return;
    D.at = Date.now();
    try { localStorage.setItem(KEY, JSON.stringify(D)); } catch (e) { /* 이 탭 안에서만 이어집니다 */ }
  }
  addEventListener("storage", (e) => {
    if (e.key !== KEY || !e.newValue || !S || scene) return;
    D = JSON.parse(e.newValue);
    S.session.module_state.starcrew = E.publicState(G());
    window.WSDemo.api("roster");
  });

  // 원하는 장면까지 가짜 참가자만으로 진행합니다.
  function jump() {
    const g = G(), st = () => g.state, want = q("spractice") ? "quiz" : q("smission") || "hundred", role = q("srole"), award = Number(q("sstep")) || 0;
    const go = (name, a) => E.act(g, name, a || {}, Date.now());
    const p = me();
    if (q("ssign") !== "none") p.sign = q("ssign") == null ? 4 : Number(q("ssign")); else p.sign = null;
    if (!q("snosurvey")) p.survey = [true, false, true];
    if (q("splan")) go("plan", { plan: q("splan").split(",") });
    for (let i = 0; i < 100; i++) {
      const s = st(), here = s.round && !!s.practice === !!q("spractice") && E.missionNow(s).id === want;
      if (s.phase === scene && (!s.round || scene === "RESULTS" || here)) break;
      for (let k = 0; k < 8; k++) go("bots");
      if (s.phase === "BRIEF" && here) { // 원하는 역할로 맞춥니다
        const other = g.people.find((x) => x.team_no === p.team_no && x !== p);
        go("captain", { team_no: p.team_no, pid: role === "cap" ? p.pid : other.pid });
        if (scene === "BRIEF") break;
      }
      if (s.phase === "MEET" && !g.answers.some((x) => x.round === s.round && x.team_no === p.team_no && x.data)) fillMine(g, p);
      if (s.phase === "VOTE" && s.r[s.round].ballots[p.pid].length) E.apply(g, { op: "vote", round: s.round, pid: p.pid, team_no: s.r[s.round].ballots[p.pid][0] });
      go("next");
    }
    if (scene === "BRIEF" && role === "none") g.caps = g.caps.filter((c) => !(c.round === st().round && c.team_no === p.team_no));
    if (["LOBBY", "RULES", "MEET", "VOTE"].includes(scene)) for (let k = 0; k < 4; k++) go("bots");
    if (scene === "MEET" && role !== "sent") g.answers.filter((x) => x.round === st().round && x.team_no === p.team_no).forEach((x) => { x.data = null; });
    if (scene === "RESULTS") for (let i = 0; i < award; i++) go("next");
    if (scene === "REVEAL") { // 연출이 끝난 화면으로. &swait=1 이면 능력을 쓰기 전 화면
      if (E.waiting(st()) && !q("swait")) { go("next"); st().r[st().round].fire -= 60000; }
      st().r[st().round].at -= 60000;
    }
  }
  function fillMine(g, p) {
    const s = g.state, id = s.r[s.round].id, v = { quiz: 14, hundred: 40, lava: 3, values: [0, 1, 2, 3, 4], island: [0, 3, 5], excuse: s.content.excuse.words.join("가 ") + "를 막고 있어서 계단으로 걸어왔습니다", cave: 3, case: [1, 2], nego: "share" }[id];
    if (id === "values") E.apply(g, { op: "rank", round: s.round, team_no: p.team_no, rank: [0, 2, 1, 3, 4] });
    E.apply(g, { op: "answer", round: s.round, team_no: p.team_no, data: { v }, pid: p.pid });
  }

  function boot(s) {
    S = s;
    load();
    if (!D) { D = { active: "rehearsal", runs: { rehearsal: rehearsal(null) } }; if (scene) { me(); jump(); } save(); }
    S.session.module_state.starcrew = E.publicState(G());
  }

  // ── 휴대폰: supabase/modules/starcrew.sql 의 wc_starcrew_me 와 같은 모양 ──
  let caller = null; // 지금 부른 휴대폰의 Knox ID
  function me() {
    const g = G();
    if (g.run === "live") { // 실제 서버처럼 Knox ID로 찾습니다
      const mine = g.people.find((x) => x.pid === caller);
      if (mine) { mine.joined = true; mine.seen = 0; }
      return mine;
    }
    let p = g.people.find((x) => x.pid === caller) || g.people.find((x) => x.token === token);
    if (p && !p.joined) { p.token = token; p.joined = true; }
    if (!p) { p = g.people.filter((x) => !x.token && x.team_no != null).sort((a, b) => a.team_no - b.team_no || a.pid.localeCompare(b.pid))[0]; p.token = token; p.joined = true; }
    p.seen = 0;
    return p;
  }
  const posOf = (g, p) => { const c = g.caps.find((x) => x.round === g.state.round && x.pid === p.pid); return c ? c.pos : null; };
  function can(g, p) {
    const n = g.state.round, no = p.team_no;
    if (posOf(g, p) || p.sign == null) return null;
    if (!E.capOf(g, n, no)) return E.eligible(g, no).includes(p) ? 1 : null;
    return E.coList(g, no).includes(p) ? 2 : null;
  }
  function view() {
    const g = G(), st = g.state, p = me();
    if (!p || p.team_no == null) return { now: Date.now(), status: "noteam" };
    if (!E.inGame(g).includes(p)) return { now: Date.now(), status: "staff" };
    const R = st.r[st.round] || {}, n = st.round, role = posOf(g, p), on = E.active(g);
    const out = { now: Date.now(), status: "ok", name: p.name, team_no: p.team_no, team_name: E.teamName(g, p.team_no), sign: p.sign, surveyed: !!p.survey, role,
      crew: g.people.filter((x) => x.team_no === p.team_no).map((x) => ({ uid: x.uid, name: x.name, sign: x.sign, ready: on.includes(x), outs: E.outings(g, x.pid, n), now: posOf(g, x), me: x === p })) };
    if (st.phase === "BRIEF") out.can = can(g, p);
    if (["MEET", "SKILL", "VOTE", "REVEAL"].includes(st.phase)) {
      const a = E.answerOf(g, n, p.team_no) || {}, open = st.phase === "REVEAL";
      Object.assign(out, { sent: !!a.data, ranked: !!a.rank, info: a.info || null, aim: a.aim == null ? null : a.aim, alt: a.alt || null, answer: R.id === "values" && role === 1 && !open ? null : a.data || null, rank: role === 1 || open ? a.rank || null : null });
      if (R.id === "case" && st.phase === "MEET") out.clues = R.clues[p.pid] || [];
      if (st.phase === "VOTE") {
        const b = R.ballots[p.pid] || [], v = g.votes.find((x) => x.round === n && x.pid === p.pid);
        out.lines = b.map((no, i) => ({ i, text: R.lines[no], no })).filter((x) => !(R.hidden || []).includes(x.no)).map(({ i, text }) => ({ i, text }));
        out.vote = v ? b.indexOf(v.team_no) : null;
      }
    }
    if (st.phase === "RESULTS") out.mine = Object.keys(st.r).flatMap((r) => (st.r[r].results || []).filter((x) => x.pid === p.pid || x.co === p.pid).map((x) => ({ mission: st.r[r].id, sign: x.sign, total: x.total })));
    return out;
  }
  const no = (m) => { throw new Error(m); };
  const open = (st) => st.timer.left != null || st.timer.ends > Date.now() - 1000;

  const RPC = {
    wc_starcrew_me: () => {},
    wc_starcrew_sign(a) { const p = me(); if (p.sign != null) no("별자리는 바꿀 수 없어요. 틀렸다면 진행자에게 말씀해 주세요"); p.sign = a.p_sign; },
    wc_starcrew_survey(a) { me().survey = a.p_survey; },
    wc_starcrew_captain(a) {
      const g = G(), p = me(), n = g.state.round;
      if (g.state.phase !== "BRIEF") no("출전자는 회의 전에만 정할 수 있어요");
      if (!a.p_on) return E.apply(g, { op: "giveup", round: n, team_no: p.team_no, pid: p.pid });
      const pos = can(g, p) || no("지금은 출전자로 나갈 수 없어요. 다른 조원이 먼저 나섰을 수 있어요");
      E.apply(g, { op: pos === 1 ? "captain" : "cocaptain", round: n, team_no: p.team_no, pid: p.pid });
    },
    wc_starcrew_answer(a) {
      const g = G(), st = g.state, p = me(), id = E.missionNow(st).id, R = st.r[st.round];
      if (!["MEET", "SKILL"].includes(st.phase) || !open(st)) no("제출이 마감되었어요");
      if (id === "values" ? posOf(g, p) === 1 : !posOf(g, p)) no("이번 라운드의 출전자만 제출할 수 있어요");
      if (!E.validAnswer(id, a.p_data, st.content, R.n)) no("답을 다시 확인해 주세요");
      E.apply(g, { op: "answer", round: st.round, team_no: p.team_no, data: a.p_data, alt: a.p_alt, pid: p.pid });
    },
    wc_starcrew_rank(a) {
      const g = G(), st = g.state, p = me(), x = E.answerOf(g, st.round, p.team_no);
      if (st.phase !== "MEET" || !open(st)) no("제출이 마감되었어요");
      if (x && x.data) no("조원이 이미 답을 내서 바꿀 수 없어요");
      E.apply(g, { op: "rank", round: st.round, team_no: p.team_no, rank: a.p_rank });
    },
    wc_starcrew_skill(a) {
      const g = G(), st = g.state, p = me(), x = E.answerOf(g, st.round, p.team_no);
      if (posOf(g, p) === 1 && E.skillOf(st.r[st.round].skills, p.sign).aim) {
        if (!["MEET", "SKILL"].includes(st.phase) || !open(st)) no("지목이 마감되었어요");
        if (a.p_team === p.team_no || !st.r[st.round].nos.includes(a.p_team)) no("다른 조를 골라 주세요");
        return E.apply(g, { op: "aim", round: st.round, team_no: p.team_no, aim: a.p_team });
      }
      if (st.phase !== "SKILL" || !open(st)) no("능력 시간이 끝났어요");
      if (posOf(g, p) !== 1) no("이번 라운드의 출전자만 쓸 수 있어요");
      if (x && x.info) no("능력은 이미 썼어요");
      E.apply(g, { op: "info", round: st.round, team_no: p.team_no, info: E.useSkill(g, p.team_no, p.sign, { team: a.p_team, a: a.p_a, b: a.p_b }) });
    },
    wc_starcrew_vote(a) {
      const g = G(), st = g.state, p = me();
      if (st.phase !== "VOTE" || !open(st)) no("투표가 마감되었어요");
      E.apply(g, { op: "vote", round: st.round, pid: p.pid, team_no: st.r[st.round].ballots[p.pid][a.p_line] });
    },
  };
  function board() {
    const g = G(), st = g.state, people = E.inGame(g), on = E.active(g);
    return { now: Date.now(), signs: E.SIGNS.map((_, i) => people.filter((p) => p.sign === i).length), surveyed: people.filter((p) => p.survey).length, voted: g.votes.filter((v) => v.round === st.round).length,
      teams: E.teamNos(g).map((n) => {
        const t = people.filter((p) => p.team_no === n), c = E.capOf(g, st.round, n), a = E.answerOf(g, st.round, n);
        return { no: n, name: E.teamName(g, n), total: t.length, ready: t.filter((p) => on.includes(p)).length, cap: c ? g.people.find((p) => p.pid === c.pid).sign : null, sent: !!(a && a.data) };
      }) };
  }

  window.StarcrewDemo = function (action, a, s) {
    if (!S) boot(s);
    sync();
    if (action === "roster_replaced") { useLive(); save(); return null; } // 올린 명단으로 바로 해 볼 수 있게
    if (action === "wc_starcrew_board") return board();
    if (RPC[action]) { caller = String(a.p_knox_id || "").trim().toLowerCase(); const had = G().people.some((p) => p.joined && (p.pid === caller || (G().run !== "live" && p.token === token))); RPC[action](a); const out = view(); if (action !== "wc_starcrew_me" || !had) save(); return out; }
    if (!action.startsWith("starcrew_")) return null;
    const name = action.slice(9);
    let saved = 0;
    if (name === "results") return { table: E.resultTable(G()) };
    if (name === "rehearsal_start") { D.runs.rehearsal = again(); D.active = "rehearsal"; }
    else if (name === "rehearsal_stop") {
      const { plan, content, settings, skills } = D.runs.rehearsal ? D.runs.rehearsal.state : G().state;
      useLive();
      if (G().state.phase === "LOBBY") Object.assign(G().state, { plan, content, settings, skills });
      delete D.runs.rehearsal;
    } else if (name === "wipe") { D = { active: "live", runs: { live: live(G().state) } }; D.runs.live.state.tick = Date.now() % 1e6; }
    else if (name === "signs") { useLive(); saved = E.act(G(), name, a, Date.now()).ops.length; }
    else if (name !== "view") E.act(G(), name, a, Date.now());
    G().now = Date.now();
    if (name !== "view") save();
    return { starcrew: E.adminView(G()), saved };
  };
})();
