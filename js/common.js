// common: 세 화면이 함께 쓰는 연결과 도우미 (window.WS)
window.WS = (function () {
  const cfg = window.WORKSHOP_CONFIG;
  const params = new URLSearchParams(location.search);
  const demo = params.get("demo") === "1"; // 서버 없이 보는 미리보기
  const code = cfg.sessionCode;
  const configured = !!(cfg.supabaseUrl && cfg.supabaseKey && window.supabase);
  const db = !demo && configured
    ? window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey, { auth: { persistSession: false, autoRefreshToken: false } })
    : null;

  // ── 이 기기에 저장 ───────────────────────────────────────────────
  // GitHub Pages 는 분기별 사이트가 모두 같은 도메인이라, 키 앞에 세션 코드를 붙여 지난 분기와 섞이지 않게 합니다.
  const store = {
    get(name) { if (demo) return null; try { return localStorage.getItem(code + ":" + name); } catch (e) { return null; } },
    set(name, v) {
      if (demo) return;
      try { v == null ? localStorage.removeItem(code + ":" + name) : localStorage.setItem(code + ":" + name, v); } catch (e) { /* 무시 */ }
    },
  };

  // ── 서버 ────────────────────────────────────────────────────────
  async function getSession() {
    if (demo) return window.WSDemo.session();
    if (!db) throw new Error("not configured");
    const { data, error } = await db.from("sessions").select("*").eq("code", code).maybeSingle();
    if (error) throw new Error(error.message);
    return data;
  }

  async function rpc(name, args) {
    if (demo) return window.WSDemo.rpc(name, args || {});
    const { data, error } = await db.rpc(name, args);
    if (error) throw new Error(/fetch|network/i.test(error.message) ? "연결이 불안정해요. 잠시 뒤 다시 눌러 주세요" : error.message);
    return data;
  }

  function subscribe(sessionId, onSession, onReady) {
    if (demo) return window.WSDemo.subscribe(onSession);
    return db.channel("ws-" + sessionId)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "sessions", filter: "id=eq." + sessionId }, (p) => onSession(p.new))
      .subscribe((status) => { if (status === "SUBSCRIBED" && onReady) onReady(); });
  }

  // 신호 채널: 내용 없이 "바뀌었으니 다시 읽으세요"만 주고받습니다. 누가 보내도 다시 읽기만 하므로 안전합니다.
  // 신호가 막혀도 각 화면이 몇 초마다 다시 읽으므로 게임은 이어집니다.
  function rooms(onPing) {
    const open = new Map();
    let queued = null;
    return {
      set(names) {
        if (demo || !db) return;
        for (const [name, r] of open) if (!names.includes(name)) { open.delete(name); db.removeChannel(r.ch); }
        names.forEach((name) => {
          if (open.has(name)) return;
          const r = { on: false };
          open.set(name, r);
          r.ch = db.channel(code + ":" + name).on("broadcast", { event: "ping" }, () => {
            if (!queued) queued = setTimeout(() => { queued = null; if (open.size) onPing(); }, 60); // 겹친 신호는 한 번만
          });
          r.ch.subscribe((s) => { r.on = s === "SUBSCRIBED"; });
        });
      },
      ping(name) { const r = open.get(name); if (r && r.on) r.ch.send({ type: "broadcast", event: "ping", payload: {} }); },
    };
  }

  // 저장한 문구가 없으면 js/defaults.js 의 문구
  const texts = (session) => Object.assign({}, window.WS_DEFAULTS.texts, session && session.settings && session.settings.texts);

  // ── 주소와 QR ───────────────────────────────────────────────────
  function joinUrl() {
    const u = new URL("./", location.href);
    u.search = u.hash = "";
    return u.href;
  }
  function qrSvg(text) {
    const qr = window.qrcode(0, "M");
    qr.addData(text);
    qr.make();
    return qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
  }

  // ── 화면 만들기 ─────────────────────────────────────────────────
  // h("button.btn.coral", { onclick }, "저장"). 글자는 항상 textContent 로 들어가 안전합니다.
  function h(spec, props) {
    const [tag, ...classes] = spec.split(".");
    const el = document.createElement(tag || "div");
    if (classes.length) el.className = classes.join(" ");
    let kids = [].slice.call(arguments, 2);
    if (props && (typeof props !== "object" || props.nodeType || Array.isArray(props))) { kids.unshift(props); props = null; }
    for (const k in props || {}) {
      const v = props[k];
      if (k === "style") el.style.cssText = v;
      else if (k in el) el[k] = v;
      else if (v != null && v !== false) el.setAttribute(k, v);
    }
    kids.flat().forEach((c) => { if (c != null && c !== false) el.append(c); });
    return el;
  }
  const mascot = () => h("img.mascot", { src: "assets/glimming.png", alt: "" });

  let toastTimer;
  function toast(message) {
    let el = document.querySelector(".toast");
    if (!el) document.body.append((el = h("div.toast", { role: "status" })));
    el.textContent = message;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 3200);
  }

  // 확인창·입력창. 앱 안 브라우저는 기본 confirm()/prompt() 를 막기도 해서 화면 안에 직접 그립니다.
  function dialog(message, opts) {
    return new Promise((resolve) => {
      const input = opts.input ? h("input.field", { type: "text", value: opts.value || "", maxLength: opts.maxLength || 40, "aria-label": message }) : null;
      const no = h("button.dlg-no", { type: "button" }, "취소");
      const yes = h("button.dlg-yes", { type: "button" }, opts.yes || "확인");
      const back = h("div.dlg", { role: "dialog", "aria-modal": "true", "aria-label": message },
        h("div.dlg-box", h("div.dlg-text", message), input, h("div.dlg-row", no, yes)));
      const before = document.activeElement;
      const done = (ok) => {
        document.removeEventListener("keydown", onKey, true);
        back.remove();
        if (before && before.focus) before.focus({ preventScroll: true });
        resolve(input ? (ok ? input.value : null) : ok);
      };
      const onKey = (e) => {
        if (e.isComposing) return;
        if (e.key === "Escape") { e.preventDefault(); done(false); }
        else if (e.key === "Enter") { e.preventDefault(); done(document.activeElement !== no); }
        else if (e.key === "Tab") {
          const all = [input, no, yes].filter(Boolean);
          e.preventDefault();
          all[(all.indexOf(document.activeElement) + (e.shiftKey ? -1 : 1) + all.length) % all.length].focus();
        }
      };
      no.onclick = () => done(false);
      yes.onclick = () => done(true);
      back.onclick = (e) => { if (e.target === back) done(false); };
      document.addEventListener("keydown", onKey, true);
      document.body.append(back);
      (input || yes).focus();
      if (input) input.select();
    });
  }
  const ask = (message, yes) => dialog(message, { yes });
  const askText = (message, value, maxLength) => dialog(message, { input: true, value, maxLength });

  // 엑셀에서 바로 열리는 CSV. = + - @ 로 시작하는 칸은 수식으로 실행되지 않게 ' 를 붙입니다.
  function csv(filename, table) {
    const cell = (v) => {
      let s = v == null ? "" : String(v);
      if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
      return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    const text = "\uFEFF" + table.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
    const a = h("a", { href: URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" })), download: filename });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // ── 프로그램 모듈 ───────────────────────────────────────────────
  const modules = {};
  const programs = window.WS_PROGRAMS;
  const register = (id, mod) => { modules[id] = mod; };

  // 브라우저에 남은 예전 HTML 은 새 프로그램의 스크립트를 부르지 않아 화면이나 관리 탭이 빠집니다.
  // 그럴 때는 새 HTML 을 받아 한 번만 다시 엽니다. (1분 안에 되풀이하지 않습니다)
  document.addEventListener("DOMContentLoaded", async () => {
    const admin = !!document.getElementById("panel");
    if (programs.every((p) => modules[p.id] && (!admin || !p.tab || modules[p.id].admin))) return;
    try {
      if (Date.now() - Number(sessionStorage.getItem("ws-fresh") || 0) < 60000) return;
      sessionStorage.setItem("ws-fresh", String(Date.now()));
      const res = await fetch(location.href.split("#")[0], { cache: "reload" });
      if (res.ok) location.reload();
    } catch (e) { /* 다시 열지 못하면 지금 화면을 그대로 씁니다 */ }
  });

  // 한 자리에 프로그램 하나를 띄우고 바꿔 끼웁니다. 모듈에서 오류가 나도 플랫폼은 계속 움직입니다.
  function createHost(surface, el, ctx, fallback) {
    let id = null, part = null, broken = false;
    function guard(fn) {
      try { fn(); } catch (e) {
        console.error("[" + id + "]", e);
        broken = true;
        el.replaceChildren(h("div.glass.card.module-error", "이 화면을 그리지 못했어요. 새로고침해 주세요."));
      }
    }
    return {
      show(next) {
        const known = programs.some((p) => p.id === next) && modules[next];
        if (!known) next = "lobby";
        if (next !== id) {
          if (part && part.unmount) try { part.unmount(); } catch (e) { console.error(e); }
          id = next;
          broken = false;
          part = modules[id][surface] || fallback(programs.find((p) => p.id === id));
          el.replaceChildren();
          el.className = "host m-" + id;
          guard(() => part.mount(el, ctx));
        }
        if (!broken && part.update) guard(() => part.update(ctx));
      },
    };
  }

  return { cfg, code, demo, configured, db, params, store, getSession, rpc, subscribe, rooms, texts, joinUrl, qrSvg,
    h, mascot, toast, ask, askText, csv, modules, programs, register, createHost };
})();
