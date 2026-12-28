// demo: ?demo=1 에서 서버 대신 쓰는 가짜 데이터. 같은 브라우저에서 연 관리·발표·휴대폰 미리보기 탭끼리 이어지고, 3시간이 지나면 처음으로 돌아갑니다.
// 프로그램마다의 동작은 각 모듈의 demoApi 가 맡습니다.
window.WSDemo = (function () {
  const names = ["강민서", "김도윤", "김서연", "박지호", "서하준", "이수아", "이준우", "정예린", "최시우", "한지민", "홍길동", "윤채원", "조은우", "임하린", "김서연"];
  const S = {
    session: {
      id: "demo", code: "demo", program: "lobby", notice: null, settings: {}, module_state: {},
      teamvote_reveal: "hidden", roster_rev: 0, entry_rev: 0,
    },
    teams: [1, 2, 3, 4].map((n) => ({ team_no: n, name: n + "조", votable: true, is_staff: false, cc_name: ["민영", "민영", "수연", null][n - 1] }))
      .concat({ team_no: 13, name: "Chief Crew", votable: false, is_staff: true, cc_name: null }),
    participants: names.map((name, i) => ({
      knox_id: "demo.user" + (i + 1), name, team_no: i === 11 ? null : i === 12 ? 13 : (i % 4) + 1,
      is_preregistered: i !== 11, joined_at: i % 5 === 3 ? null : "2027-01-08T00:00:00Z",
      late_min: i === 3 ? 20 : i === 8 ? 0 : null,
      dinner: i === 0 || i % 5 === 3 ? null : i % 4 === 0 ? "no" : "yes",
      vote: i === 0 || i % 5 === 3 ? null : ((i + 1) % 4) + 1 === (i % 4) + 1 ? 1 : ((i * 2 + 1) % 4) + 1 === (i % 4) + 1 ? null : ((i * 2 + 1) % 4) + 1,
    })),
  };
  const listeners = [];
  const copy = (v) => JSON.parse(JSON.stringify(v));
  const person = (id) => S.participants.find((p) => p.knox_id === String(id || "").trim().toLowerCase());
  const team = (no) => S.teams.find((t) => t.team_no === no);
  const changed = () => { S.session.roster_rev++; };
  function rename(t, name) {
    if (/chief|치프/i.test(name) && name !== t.name) { t.is_staff = true; t.votable = false; }
    t.name = name;
  }

  // ── 탭끼리 잇기 ── 특정 장면만 보는 주소(demo·p·tab 말고 다른 값이 있을 때)는 따로 움직입니다.
  const KEY = "ws-demo", FIELDS = ["notice", "settings", "teamvote_reveal", "roster_rev", "entry_rev"];
  const alone = [...new URLSearchParams(location.search).keys()].some((k) => !["demo", "p", "tab"].includes(k));
  let program = "lobby", saved = "";
  function shared() {
    const out = { program };
    FIELDS.forEach((k) => { out[k] = S.session[k]; });
    return Object.assign(out, { teams: S.teams, participants: S.participants });
  }
  function adopt(v) {
    program = S.session.program = v.program;
    FIELDS.forEach((k) => { S.session[k] = v[k]; });
    if (v.participants) { S.teams = v.teams; S.participants = v.participants; }
    saved = JSON.stringify(shared());
  }
  function share() {
    const now = JSON.stringify(shared());
    if (alone || now === saved) return;
    saved = now;
    try { localStorage.setItem(KEY, JSON.stringify({ at: Date.now(), v: JSON.parse(now) })); } catch (e) { /* 이 탭 안에서만 바뀝니다 */ }
  }
  saved = JSON.stringify(shared());
  if (new URLSearchParams(location.search).get("demo") === "1" && !alone) {
    try { const x = JSON.parse(localStorage.getItem(KEY)); if (x && Date.now() - x.at < 3 * 3600e3) adopt(x.v); } catch (e) { /* 처음 상태로 시작 */ }
    addEventListener("storage", (e) => {
      if (e.key !== KEY || !e.newValue) return;
      adopt(JSON.parse(e.newValue).v);
      listeners.forEach((fn) => fn(copy(S.session)));
    });
  }

  function modules(name, args) {
    for (const id in window.WS.modules) {
      const m = window.WS.modules[id];
      const out = m.demoApi && m.demoApi(name, args, S);
      if (out) return copy(out);
    }
    return null;
  }

  const RPC = {
    wc_me({ p_knox_id }) {
      const p = person(p_knox_id);
      if (!p) return { found: false };
      p.joined_at = p.joined_at || new Date().toISOString();
      const t = team(p.team_no);
      return { found: true, knox_id: p.knox_id, name: p.name, team_no: p.team_no, team_name: t ? t.name : null, dinner: p.dinner,
        teammates: S.participants.filter((m) => t && m.team_no === p.team_no && m !== p).map((m) => m.name) };
    },
    wc_enter({ p_knox_id, p_name }) {
      if (!person(p_knox_id)) {
        if (!p_name) return { found: false, needs_name: true };
        S.participants.push({ knox_id: p_knox_id, name: p_name, team_no: null, is_preregistered: false, joined_at: null, dinner: null, vote: null });
      }
      return RPC.wc_me({ p_knox_id });
    },
    wc_leave({ p_knox_id }) { const p = person(p_knox_id); if (p) p.joined_at = null; return { ok: true }; },
    wc_progress() {
      const main = S.participants.filter((p) => !(team(p.team_no) || {}).is_staff);
      const here = S.participants.filter((p) => p.joined_at);
      return { total: main.length, joined: main.filter((p) => p.joined_at).length,
        dinner_total: S.participants.length, dinner_done: S.participants.filter((p) => p.dinner).length,
        vote_total: here.length, vote_done: here.filter((p) => p.vote != null).length };
    },
  };

  const API = {
    verify() {}, roster() {},
    set_program(a) { program = S.session.program = a.program; },
    set_notice(a) { S.session.notice = a.notice.trim() || null; },
    roster_import(a) {
      if (a.replace) { S.participants = []; S.teams = []; }
      a.rows.forEach((r) => {
        if (r.team_no && !team(r.team_no)) S.teams.push({ team_no: r.team_no, name: r.team_no + "조", votable: true, is_staff: false, cc_name: null });
        const cur = person(r.knox_id);
        if (cur) Object.assign(cur, { name: r.name, team_no: r.team_no });
        else S.participants.push({ knox_id: r.knox_id, name: r.name, team_no: r.team_no, is_preregistered: true, joined_at: null, dinner: null, vote: null });
      });
      S.teams.sort((x, y) => x.team_no - y.team_no);
      changed();
      if (a.replace) modules("roster_replaced", {});
      return { imported: a.rows.length };
    },
    participant_update(a) {
      const p = person(a.knox_id);
      if ("late_min" in a) p.late_min = a.late_min;
      if (!("team_no" in a)) return;
      p.team_no = a.team_no;
      if (p.vote === a.team_no) p.vote = null;
      changed();
    },
    participant_delete(a) { S.participants = S.participants.filter((p) => p.knox_id !== a.knox_id); changed(); },
    team_update(a) {
      const t = team(a.team_no);
      if ("name" in a) rename(t, a.name);
      if ("cc_name" in a) t.cc_name = a.cc_name || null;
      if ("is_staff" in a && a.is_staff !== t.is_staff) { t.is_staff = a.is_staff; t.votable = !a.is_staff; }
      if (!t.votable) S.participants.forEach((p) => { if (p.vote === t.team_no) p.vote = null; });
      changed();
    },
    team_delete(a) {
      S.teams = S.teams.filter((t) => t.team_no !== a.team_no);
      S.participants.forEach((p) => { if (p.team_no === a.team_no) p.team_no = null; if (p.vote === a.team_no) p.vote = null; });
      changed();
    },
    attendance_reset() { S.participants.forEach((p) => { p.joined_at = null; }); S.session.entry_rev++; changed(); },
    theme_save(a) { if (a.theme) S.session.settings.theme = a.theme; else delete S.session.settings.theme; },
    texts_save(a) { if (a.texts) S.session.settings.texts = a.texts; else delete S.session.settings.texts; },
  };

  return {
    // 미리보기 휴대폰의 주인. 명단을 새로 올렸으면 그 명단의 첫 번째 조원
    owner() {
      const p = person("demo.user1") || S.participants.find((x) => x.team_no != null && !(team(x.team_no) || {}).is_staff);
      return p ? p.knox_id : "";
    },
    session: () => Promise.resolve(copy(S.session)),
    subscribe: (fn) => { listeners.push(fn); },
    async rpc(name, args) {
      const out = RPC[name] ? RPC[name](args) : modules(name, args);
      if (!out) throw new Error("미리보기에서는 쓸 수 없는 동작이에요");
      share();
      return copy(out);
    },
    async api(action, extra) {
      const a = copy(extra || {});
      const out = API[action] ? API[action](a) || {} : modules(action, a);
      if (!out) throw new Error("미리보기에서는 쓸 수 없는 동작이에요");
      share();
      listeners.forEach((fn) => fn(copy(S.session)));
      return Object.assign({ ok: true, session: copy(S.session), teams: copy(S.teams), participants: copy(S.participants) }, out);
    },
    // 주소의 ?p= 로 진행 중인 프로그램을 정합니다.
    // 새로고침했을 때는 관리 화면이 마지막으로 띄운 프로그램을 따라갑니다.
    start(first) {
      let again = false;
      try { again = !alone && sessionStorage.getItem(KEY) === location.href; sessionStorage.setItem(KEY, location.href); } catch (e) { /* 처음 연 것으로 봅니다 */ }
      if (first && !(again && localStorage.getItem(KEY))) S.session.program = first;
    },
  };
})();
