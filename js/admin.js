// admin: 관리 화면의 뼈대. 로그인, 탭, 메인 관제. 모든 변경은 Edge Function(admin)을 거칩니다.
//   명단 · 조 탭은 js/admin-roster.js, 화면 꾸미기 탭은 js/admin-theme.js,
//   프로그램 탭은 js/modules/<id>.js 의 admin 이 그립니다.
(function () {
  const WS = window.WS;
  const { h, cfg, code, demo, toast, ask, askText, getSession, subscribe, programs, modules } = WS;
  const $ = (id) => document.getElementById(id);

  let password = null; // 메모리에만 둡니다. 새로고침하면 다시 입력합니다.
  let session = null;
  let roster = { teams: [], participants: [] };
  let noticeDirty = false;

  // ── 서버 호출 ───────────────────────────────────────────────────
  async function request(action, extra) {
    if (demo) return window.WSDemo.api(action, extra);
    let res;
    try {
      res = await fetch(cfg.supabaseUrl + "/functions/v1/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: cfg.supabaseKey },
        body: JSON.stringify(Object.assign({}, extra, { password, code, action })),
        signal: AbortSignal.timeout(20000),
      });
    } catch (e) { throw new Error("서버에 연결하지 못했어요. 네트워크를 확인하고 다시 눌러 주세요"); }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || data.message || "요청에 실패했어요 (" + res.status + ")");
    return data;
  }

  // 요청은 누른 순서대로 하나씩 보냅니다. 늦게 온 옛 응답이 새 내용을 덮지 않습니다.
  let line = Promise.resolve(), waiting = 0, version = 0;
  function accept(out) {
    if (out.teams) roster = { teams: out.teams, participants: out.participants };
    if (out.session) session = out.session;
    return out;
  }
  function enqueue(action, extra) {
    waiting++;
    version++;
    const job = line.then(() => request(action, extra)).then(accept);
    line = job.catch(() => {}).then(() => { waiting--; });
    return job;
  }
  // 저절로 다시 읽기. 누른 동작을 기다리게 하지 않고, 읽는 사이 무언가 바뀌었으면 결과를 버립니다.
  async function peek(action, extra) {
    if (waiting) return null;
    const at = version, out = await request(action, extra);
    return at === version ? accept(out) : null;
  }
  // 성공하면 결과를, 실패하면 이유를 알리고 null 을 돌려줍니다.
  async function api(action, extra, button) {
    if (button) button.disabled = true;
    try { return await enqueue(action, extra); }
    catch (e) { toast(e.message); return null; }
    finally {
      if (button) button.disabled = false;
      render();
    }
  }

  // ── 도우미 ──────────────────────────────────────────────────────
  const teamName = (no) => {
    if (no == null) return "미배정";
    const t = roster.teams.find((x) => x.team_no === no);
    return t ? t.name : no + "조";
  };
  async function copy(text, done) {
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch (e) { /* 아래 방법으로 */ }
    if (!ok) {
      const ta = h("textarea", { value: text, style: "position:fixed;top:0;left:0;opacity:0" });
      document.body.append(ta);
      ta.select();
      try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
      ta.remove();
    }
    if (ok) toast(done);
    else askText("자동 복사가 막혀 있어요. 아래 글자를 복사해 주세요", text, 300);
  }
  // 지각 예정으로 표시했고 아직 오지 않은 사람
  const isLate = (p) => !p.joined_at && p.late_min != null;
  // 운영진 조를 뺀 출석 인원
  function attendance() {
    const staff = new Set(roster.teams.filter((t) => t.is_staff).map((t) => t.team_no));
    const people = roster.participants.filter((p) => !staff.has(p.team_no));
    const joined = people.filter((p) => p.joined_at).length;
    const late = people.filter(isLate).length;
    return { staff, total: people.length, joined, late, absent: people.length - joined - late, staffCount: roster.participants.length - people.length };
  }

  const ctx = {
    get session() { return session; },
    get roster() { return roster; },
    db: WS.db, rpc: WS.rpc, api, request: enqueue, peek, toast, ask, askText, joinUrl: WS.joinUrl, qrSvg: WS.qrSvg,
    teamName, copy, attendance, isLate, rerender: () => render(),
  };

  // ── 탭 ─────────────────────────────────────────────────────────
  const control = {
    mount(el) {
      this.buttons = programs.map((p) => {
        const b = h("button.program", { type: "button", onclick: async () => {
          const before = session.program;
          if (before === p.id) return;
          session = Object.assign({}, session, { program: p.id }); // 누른 즉시 표시하고, 실패하면 되돌립니다
          render();
          if (await api("set_program", { program: p.id }, b)) return toast("모든 화면을 '" + p.label + "'(으)로 바꿨어요");
          if (session.program === p.id) session = Object.assign({}, session, { program: before });
          render();
        } }, h("b", p.label), h("span", p.desc));
        b.dataset.program = p.id;
        return b;
      });
      const stat = (k, label, color) => h("div", label, (this[k] = h("b", { style: color ? "color:" + color : "" }, "0명")));
      this.notice = h("textarea", { id: "notice-text", rows: 2, maxLength: 120, placeholder: "모든 참여자 화면 위에 띄울 한 줄 (비우고 저장하면 사라져요)", oninput: () => { noticeDirty = true; } });
      el.append(h("div.cols",
        h("section.glass.half", h("h2", "지금 진행할 프로그램"), h("div.sub", "누르는 즉시 모든 참여 화면과 발표 화면이 그 프로그램으로 넘어갑니다."), h("div.programs", ...this.buttons)),
        h("div.left",
          h("section.glass", h("h2", "출석 현황"), h("div.stats", stat("total", "전체"), stat("joined", "참석", "#1F7A50"), stat("late", "지각 예정", "#8A6100"), stat("absent", "미참석", "#B93434")), (this.note = h("div.sub"))),
          h("section.glass", h("label.h", { htmlFor: "notice-text" }, "공지"), this.notice,
            h("div.between", h("span.sub", "최대 120자"), h("button.btn", { type: "button", onclick: async (e) => {
              const text = this.notice.value;
              if (!(await api("set_notice", { notice: text }, e.currentTarget))) return;
              if (this.notice.value === text) noticeDirty = false;
              toast(text.trim() ? "공지를 띄웠어요" : "공지를 지웠어요");
            } }, "공지 저장"))))));
    },
    update() {
      this.buttons.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.program === session.program)));
      if (!noticeDirty && document.activeElement !== this.notice) this.notice.value = session.notice || "";
      const a = attendance();
      ["total", "joined", "late", "absent"].forEach((k) => { this[k].textContent = a[k] + "명"; });
      this.note.textContent = (a.staffCount ? "운영진 " + a.staffCount + "명은 세지 않습니다 · " : "")
        + "명단에 없이 들어온 사람 " + roster.participants.filter((p) => !p.is_preregistered).length + "명 · 조 미배정 "
        + roster.participants.filter((p) => p.team_no == null).length + "명";
    },
  };

  // 스크립트를 못 받은 프로그램도 탭은 남기고 이유를 적습니다.
  const missing = {
    mount(el) { el.append(h("section.glass", h("h2", "이 탭의 파일을 불러오지 못했어요"), h("div.sub", "Ctrl + F5 로 새로고침해 주세요. 다른 탭은 그대로 쓸 수 있습니다."))); },
    update() {},
  };
  const tabs = [{ id: "control", label: "메인 관제", part: control }, { id: "roster", label: "명단 · 조", part: window.WSAdminRoster }]
    .concat(programs.filter((p) => p.tab).map((p) => ({ id: p.id, label: p.label, part: (modules[p.id] && modules[p.id].admin) || missing })))
    .concat({ id: "theme", label: "화면 꾸미기", part: window.WSAdminTheme });

  function guard(t, fn) {
    if (t.broken) return;
    try { fn(); } catch (e) {
      console.error("[" + t.id + "]", e);
      t.broken = true;
      t.pane.replaceChildren(h("section.glass", "이 탭을 그리지 못했어요. 새로고침해 주세요. 다른 탭은 그대로 쓸 수 있습니다."));
    }
  }
  function showTab(id) {
    tabs.forEach((t) => {
      t.button.setAttribute("aria-pressed", String(t.id === id));
      t.pane.hidden = t.id !== id;
      if (t.id === id) t.button.scrollIntoView({ block: "nearest", inline: "nearest" });
    });
  }
  function buildTabs() {
    tabs.forEach((t) => {
      t.button = h("button.tab", { type: "button", onclick: () => { showTab(t.id); if (!demo) api("roster"); } }, t.label);
      t.pane = h("div.tabpane.m-" + t.id, { id: "tab-" + t.id });
      $("tabs").append(t.button);
      $("panes").append(t.pane);
      guard(t, () => t.part.mount(t.pane, ctx));
    });
    const first = WS.params.get("tab");
    showTab(tabs.some((t) => t.id === first) ? first : "control");
  }

  function render() {
    if (!session || !tabs[0].pane) return;
    window.WSTheme.apply(session.settings && session.settings.theme);
    const now = programs.find((p) => p.id === session.program);
    $("status-text").textContent = "진행 중: " + (now ? now.label : session.program);
    tabs.forEach((t) => guard(t, () => t.part.update(ctx)));
  }

  // ── 로그인 ──────────────────────────────────────────────────────
  $("login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = $("login-btn");
    btn.disabled = true;
    btn.textContent = "확인하는 중…";
    $("login-err").hidden = true;
    password = $("pw").value;
    try {
      await enqueue("roster");
      $("pw").value = "";
      enter();
    } catch (err) {
      password = null;
      $("login-err").textContent = err.message;
      $("login-err").hidden = false;
    }
    btn.disabled = false;
    btn.textContent = "들어가기";
  });

  function enter() {
    $("login").hidden = true;
    $("panel").hidden = false;
    if (demo) document.querySelectorAll(".pills a").forEach((a) => { a.href += "?demo=1"; });
    buildTabs();
    render();
    if (demo) return;
    const follow = (s) => {
      if (!s) return;
      const changed = s.roster_rev !== session.roster_rev;
      session = s;
      version++;
      render();
      if (changed) refresh();
    };
    // 달라진 것이 있을 때만 다시 그립니다. last_seen 은 화면에 나오지 않아 견주지 않습니다.
    const look = () => JSON.stringify([session, roster], (k, v) => (k === "last_seen" ? undefined : v));
    let reading = false;
    const refresh = async () => {
      if (reading) return;
      reading = true;
      const before = look();
      try { await peek("roster"); if (look() !== before) render(); } catch (e) { /* 다음에 다시 */ }
      reading = false;
    };
    subscribe(session.id, follow, () => getSession().then(follow, () => {}));
    setInterval(() => { if (!document.hidden) refresh(); }, 2000); // 입장과 투표는 실시간 알림이 없어 다시 읽습니다
  }

  if (demo) enqueue("roster").then(enter);
  else if (!WS.configured) {
    $("login-err").textContent = "아직 Supabase가 연결되지 않아 로그인할 수 없고, 관리 탭도 보이지 않아요. (연결 방법: supabase/SETUP.md) 지금은 미리보기로 모든 탭을 볼 수 있습니다.";
    $("login-err").hidden = false;
    $("login-btn").disabled = true;
    const look = new URL(location.href);
    look.searchParams.set("demo", "1");
    $("login-form").append(h("a.btn", { id: "open-demo", href: look.href, style: "display:block;text-align:center;text-decoration:none;margin-top:12px" }, "미리보기로 열기"));
  } else getSession().then((s) => s && window.WSTheme.apply(s.settings && s.settings.theme), () => {});
})();
