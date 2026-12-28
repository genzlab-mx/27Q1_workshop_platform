// app: 참여 화면의 뼈대. Knox ID로 입장하고, 진행자가 고른 프로그램(sessions.program)을 보여 줍니다.
// 프로그램마다의 화면은 js/modules/<id>.js 가 그립니다.
(function () {
  const WS = window.WS;
  const { rpc, getSession, subscribe, store, toast, ask, askText, texts, programs } = WS;
  const $ = (id) => document.getElementById(id);
  // ?p=dinner 처럼 열면 진행 중인 프로그램과 상관없이 그 화면을 보여 줍니다.
  const wanted = WS.params.get("p");
  const forced = programs.some((p) => p.id === wanted) ? wanted : null;

  let session = null, me = null, needsName = false, busy = false, retry = false;

  const ctx = {
    get session() { return session; },
    get me() { return me; },
    db: WS.db, rpc, toast, ask, askText, joinUrl: WS.joinUrl, qrSvg: WS.qrSvg,
    refreshMe: () => refreshMe().then(render),
    rerender: () => render(),
  };
  const host = WS.createHost("phone", $("host"), ctx, () => WS.modules.lobby.phone);

  function render() {
    if (!session) return;
    window.WSTheme.apply(session.settings && session.settings.theme);
    $("view-loading").hidden = true;
    $("view-login").hidden = !!me;
    $("host").hidden = !me;
    $("user").hidden = !me;
    $("notice").hidden = !me || !session.notice;
    $("notice").textContent = session.notice || "";
    if (me) {
      $("user-name").textContent = me.name;
      $("user-team").textContent = me.team_name || "조 미배정";
      host.show((!WS.demo && forced) || session.program);
    } else {
      $("welcome").textContent = texts(session).welcome;
      $("login-name-row").hidden = !needsName;
      $("login-help").textContent = needsName
        ? "명단에 없는 Knox ID예요. 이름을 적으면 입장할 수 있고, 조는 진행자가 배정해 드려요."
        : "Knox ID를 적으면 출석이 확인돼요.";
      $("login-btn").textContent = busy ? "확인하는 중…" : "출석하기";
      $("login-btn").disabled = busy;
    }
  }

  // ── 입장과 로그아웃 ──────────────────────────────────────────────
  $("login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const knox = $("login-knox").value.trim().toLowerCase();
    const name = $("login-name").value.trim();
    if (busy) return;
    if (!knox) return toast("Knox ID를 적어 주세요");
    if (needsName && !name) return toast("이름을 적어 주세요");
    busy = true;
    render();
    try {
      const out = await rpc("wc_enter", { p_knox_id: knox, p_name: needsName ? name : null });
      needsName = !out.found;
      if (out.found) {
        me = out;
        retry = false;
        store.set("knox-id", me.knox_id);
        store.set("entry-rev", session.entry_rev);
        scrollTo(0, 0);
      }
    } catch (err) { toast(err.message); }
    busy = false;
    render();
    if (needsName) $("login-name").focus();
  });
  $("login-knox").addEventListener("input", () => { if (needsName) { needsName = false; render(); } });

  $("user").addEventListener("click", async () => {
    if (!me || !(await ask("로그아웃하고 다른 Knox ID로 다시 출석할까요?\n출석은 취소되고, 투표한 내용은 남아요.", "로그아웃"))) return;
    const id = me.knox_id;
    forget();
    render();
    rpc("wc_leave", { p_knox_id: id }).catch(() => toast("출석 취소가 전달되지 않았어요. 진행자에게 알려 주세요"));
  });

  // 이 휴대폰에 남은 입장 정보만 지웁니다.
  function forget() {
    me = null;
    needsName = retry = false;
    store.set("knox-id", null);
    $("login-knox").value = $("login-name").value = "";
  }

  // 진행자가 출석을 초기화했으면(entry_rev 가 바뀜) 로그아웃합니다.
  // wc_me 는 부르기만 해도 출석이 되므로, 반드시 그보다 먼저 확인합니다.
  function syncReset() {
    if (!me && !store.get("knox-id")) return;
    const cur = String(session.entry_rev);
    const known = me && WS.demo ? cur : store.get("entry-rev") || "0";
    if (known === cur) return;
    forget();
    store.set("entry-rev", cur);
    toast("진행자가 출석을 초기화했어요. 다시 출석해 주세요");
  }

  async function refreshMe() {
    syncReset();
    const id = me ? me.knox_id : store.get("knox-id");
    if (!id) return;
    try {
      const out = await rpc("wc_me", { p_knox_id: id });
      if ((me ? me.knox_id : store.get("knox-id")) !== id) return; // 기다리는 사이 로그아웃함
      retry = false;
      if (out.found) me = out;
      else forget(); // 명단에서 지워진 경우
    } catch (e) { retry = true; } // 잠깐 끊겨도 화면은 그대로 두고 다음에 다시 읽습니다
  }

  // ── 세션 따라가기 ────────────────────────────────────────────────
  async function follow(next) {
    if (!next) return;
    const changed = !session || next.roster_rev !== session.roster_rev || next.entry_rev !== session.entry_rev;
    session = next;
    syncReset();
    render();
    if (changed || retry) { await refreshMe(); render(); }
  }
  // 실시간 연결이 막히거나 끊겨도 따라오도록 다시 읽습니다.
  const pull = () => getSession().then(follow, () => {});

  async function start() {
    const message = (t) => { $("loading-text").textContent = t; };
    if (WS.demo) window.WSDemo.start(forced);
    else if (!WS.configured) return message("아직 준비 중이에요. 잠시 뒤 다시 열어 주세요.");
    let first = null;
    try { first = await getSession(); } catch (e) { /* 아래에서 안내 */ }
    if (!first) {
      message("워크샵에 연결하지 못했어요. 자동으로 다시 시도하고 있어요.");
      return setTimeout(start, 5000);
    }
    session = first;
    if (WS.demo) {
      const out = await rpc("wc_me", { p_knox_id: window.WSDemo.owner() });
      me = out.found ? out : null;
    }
    else await refreshMe();
    // 저장된 ID가 있는데 연결이 잠깐 실패했으면 입력칸에 채워 둡니다.
    if (!me && store.get("knox-id")) $("login-knox").value = store.get("knox-id");
    render();
    subscribe(session.id, follow, pull);
    if (WS.demo) return;
    document.addEventListener("visibilitychange", () => { if (!document.hidden) pull(); });
    setInterval(() => { if (!document.hidden) pull(); }, 30000);
  }
  start();
})();
