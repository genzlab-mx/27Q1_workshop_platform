// admin-roster: 관리 화면의 '명단 · 조' 탭
window.WSAdminRoster = (function () {
  const { h } = window.WS;
  const ui = {};
  const drafts = {}; // 조 박스의 '사람 추가' 칸에 적다 만 내용
  let ctx = null;

  const byAttendance = (a, b) => (a.joined_at ? 0 : 1) - (b.joined_at ? 0 : 1) || a.name.localeCompare(b.name, "ko");
  // 안에서 무언가 적거나 고르는 중이면 다시 그리지 않습니다. 다 적고 나가면 그때 그립니다.
  // 누르고 있는 동안에도 기다립니다. 칸에서 나오며 다시 그리면 막 누른 버튼이 사라져 눌리지 않습니다.
  let pressing = 0, skipped = false; // 누른 시각. 떼는 신호가 오지 않는 경우(고르기 창)가 있어 1초까지만 기다립니다
  const editing = (el) => {
    const held = Date.now() - pressing < 1000;
    if (held) skipped = true;
    return held || (el.contains(document.activeElement) && /^(INPUT|SELECT)$/.test(document.activeElement.tagName));
  };
  addEventListener("pointerdown", () => { pressing = Date.now(); }, true);
  const release = () => { pressing = 0; if (skipped) setTimeout(() => { skipped = false; if (ctx) draw(); }, 0); };
  addEventListener("pointerup", release, true);
  addEventListener("pointercancel", release, true);
  addEventListener("change", (e) => { if (e.target.tagName === "SELECT") release(); }, true);

  // ── 출석 상태 ── 참석(초록) · 지각 예정(노랑) · 미참석(빨강)
  const stateOf = (p) => (p.joined_at ? "in" : ctx.isLate(p) ? "late" : "out");
  const stateText = (p) => (p.joined_at ? "참석" : ctx.isLate(p) ? (p.late_min ? p.late_min + "분 " : "") + "지각 예정" : "미참석");

  // ── 명단 읽기: "Knox ID, 이름, 조" (쉼표 또는 엑셀에서 복사한 탭) ─────────────
  // 네 번째 칸부터는 게임 모듈이 onRoster 로 가져다 씁니다. 예: 별자리
  function parse(text) {
    const rows = [], bad = [], extra = [], seen = new Map();
    let first = true;
    text.split(/\r?\n/).forEach((raw, i) => {
      if (!raw.trim()) return;
      const c = raw.split(raw.includes("\t") ? "\t" : ",").map((x) => x.trim().replace(/^"|"$/g, "").trim());
      const header = first && /^(knox(\s*id)?|아이디|id)$/i.test(c[0].replace(/^\uFEFF/, ""));
      first = false;
      if (header) return;
      const line = i + 1, knox_id = c[0].toLowerCase(), name = c[1] || "", t = c[2] || "";
      const fail = (why) => bad.push(line + "번째 줄: " + why);
      if (!knox_id || knox_id.length > 40 || /\s/.test(knox_id)) return fail("Knox ID를 확인해 주세요");
      if (!name || name.length > 30) return fail("이름을 확인해 주세요");
      if (seen.has(knox_id)) return fail(knox_id + " 이(가) " + seen.get(knox_id) + "번째 줄에도 있어요");
      let team_no = null;
      if (t) {
        const num = t.match(/^(\d{1,2})\s*조?$/);
        const named = ctx.roster.teams.find((x) => x.name === t);
        team_no = num ? Number(num[1]) : named ? named.team_no : 0;
        if (!team_no) return fail("조 '" + t + "'을(를) 읽지 못했어요 (1~99 숫자)");
      }
      seen.set(knox_id, line);
      rows.push({ line, knox_id, name, team_no });
      const more = c.slice(3).filter(Boolean);
      if (more.length) extra.push({ knox_id, text: more[0], cells: more });
    });
    return { rows, bad, extra };
  }
  // 엑셀이 저장한 CSV 는 UTF-8 이 아닐 때가 많습니다.
  async function readFile(file) {
    const buf = await file.arrayBuffer();
    try { return new TextDecoder("utf-8", { fatal: true }).decode(buf); }
    catch (e) { return new TextDecoder("euc-kr").decode(buf); }
  }
  async function importList(button) {
    const { rows, bad, extra } = parse(ui.csv.value);
    ui.csvErr.textContent = bad.length ? "읽지 못한 줄 " + bad.length + "개\n" + bad.slice(0, 8).join("\n") + (bad.length > 8 ? "\n…" : "") : "";
    ui.csvErr.hidden = !bad.length;
    if (!rows.length) return ctx.toast("올릴 사람이 없어요. 'Knox ID, 이름, 조 번호' 형식인지 확인해 주세요");
    const replace = ui.replace.checked;
    const ask = [bad.length && "읽지 못한 " + bad.length + "줄은 빠집니다.",
      replace && "기존 명단을 모두 지웁니다. 출석, 지각 예정, 석식 투표, 우수팀 투표도 함께 지워집니다."].filter(Boolean);
    if (ask.length && !(await ctx.ask(ask.join("\n") + "\n" + rows.length + "명을 올릴까요?", "올리기"))) return;
    const out = await ctx.api("roster_import", { rows, replace }, button);
    if (!out) return;
    ctx.toast(out.imported + "명을 올렸어요");
    if (extra.length) for (const m of Object.values(window.WS.modules)) if (m.onRoster) {
      // 못 읽은 사람은 알림이 사라진 뒤에도 볼 수 있게 남깁니다
      const note = await m.onRoster(extra, ctx, button, rows.length - extra.length);
      if (note) { ui.csvErr.textContent += (ui.csvErr.hidden ? "" : "\n") + note; ui.csvErr.hidden = false; }
    }
    ui.csv.value = "";
    ui.replace.checked = false;
  }

  // ── 출석 한눈에 보기 ─────────────────────────────────────────────
  function drawBoard(boxes) {
    if (editing(ui.board)) return;
    const count = {};
    ctx.roster.participants.forEach((p) => { count[p.name] = (count[p.name] || 0) + 1; });
    const cells = boxes.filter((b) => !b.staff && b.members.length).map((b) => {
      const here = b.members.filter((p) => p.joined_at).length;
      return h("div.board-team" + (here === b.members.length ? ".full" : ""),
        h("div.board-head", h("b", b.title), b.cc ? h("em.board-cc", { title: "담당 CC" }, b.cc) : null, h("span", here + "/" + b.members.length)),
        h("div.board-names", ...b.members.map((p) => h("button.who." + stateOf(p), {
          type: "button", title: p.knox_id + " · " + stateText(p) + " (누르면 Knox ID 복사)",
          onclick: () => ctx.copy(p.knox_id, p.name + " 님의 Knox ID를 복사했어요 · " + p.knox_id),
        }, p.name, ctx.isLate(p) ? h("small", p.late_min ? p.late_min + "분 지각" : "지각 예정") : null, count[p.name] > 1 ? h("small", p.knox_id) : null))));
    });
    ui.board.replaceChildren(...(cells.length ? cells : [h("div.empty", "아직 명단이 없어요.")]));
  }

  // ── 조 설정 ─────────────────────────────────────────────────────
  function drawTeams() {
    if (editing(ui.teams)) return;
    const save = async (t, patch, el) => {
      const out = await ctx.api("team_update", Object.assign({ team_no: t.team_no }, patch));
      if (out) ctx.toast("저장했어요");
      else if (el.type === "checkbox") el.checked = t.is_staff;
      else el.value = ("name" in patch ? t.name : t.cc_name) || "";
    };
    ui.teams.replaceChildren(...ctx.roster.teams.map((t) => h("div.teamrow",
      h("input.sel", { value: t.name, maxLength: 20, "aria-label": t.team_no + "번 조 이름", onchange: (e) => {
        const v = e.target.value.trim();
        if (!v) { e.target.value = t.name; return; }
        save(t, { name: v }, e.target);
      } }),
      h("input.sel", { value: t.cc_name || "", maxLength: 20, placeholder: "담당 CC", "aria-label": t.name + " 담당 CC", onchange: (e) => save(t, { cc_name: e.target.value.trim() }, e.target) }),
      h("label.check", h("input", { type: "checkbox", checked: t.is_staff, onchange: (e) => { const el = e.target; el.blur(); save(t, { is_staff: el.checked }, el); } }), "운영진"))));
    if (!ctx.roster.teams.length) ui.teams.append(h("div.sub", "아직 조가 없어요. 명단을 올리면 자동으로 만들어집니다."));
  }

  // ── 참가자 ──────────────────────────────────────────────────────
  // 지각 예정: null 해제, 0 몇 분인지 모름, 1~999 분. 화면에 먼저 반영하고 저장합니다.
  async function saveLate(p, late_min) {
    const now = () => ctx.roster.participants.find((x) => x.knox_id === p.knox_id) || p;
    const before = p.late_min;
    now().late_min = late_min;
    draw();
    if (await ctx.api("participant_update", { knox_id: p.knox_id, late_min })) return true;
    now().late_min = before;
    draw();
    return false;
  }
  function lateLine(p) {
    const late = ctx.isLate(p);
    const minutes = late && h("input.sel.late-min", { value: p.late_min ? String(p.late_min) : "", inputMode: "numeric", maxLength: 3, placeholder: "몇", autocomplete: "off",
      "aria-label": p.name + "의 지각 예정 시간(분)",
      oninput: (e) => { e.target.value = e.target.value.replace(/\D/g, ""); },
      onkeydown: (e) => { if (e.key === "Enter" && !e.isComposing) e.target.blur(); },
      onchange: async (e) => {
        const n = Number(e.target.value) || 0;
        if (await saveLate(p, n)) ctx.toast(p.name + " 님을 " + (n ? n + "분 " : "") + "지각 예정으로 저장했어요");
      } });
    if (minutes) minutes.dataset.knox = p.knox_id;
    return h("div.late-line",
      h("label.check", h("input", { type: "checkbox", checked: late, "aria-label": p.name + " 지각 예정", onchange: (e) => {
        const on = e.target.checked;
        e.target.blur();
        saveLate(p, on ? 0 : null);
        // 체크하면 바로 몇 분인지 적을 수 있게
        const next = on && [...ui.list.querySelectorAll(".late-min")].find((x) => x.dataset.knox === p.knox_id);
        if (next) next.focus();
      } }), "지각 예정"),
      minutes && h("label.late-num", minutes, "분"));
  }
  function personRow(p, staff) {
    const select = h("select.sel", { "aria-label": p.name + "의 조", onchange: () => {
      select.blur();
      ctx.api("participant_update", { knox_id: p.knox_id, team_no: select.value === "" ? null : Number(select.value) }, select);
    } }, h("option", { value: "" }, "미배정"), ...ctx.roster.teams.map((t) => h("option", { value: String(t.team_no) }, t.name)));
    select.value = p.team_no == null ? "" : String(p.team_no);
    return h("div.tr.roster." + (staff ? "staff" : stateOf(p)),
      h("span.w", p.name), h("span.k", p.knox_id), h("span.att", staff ? "운영진" : p.joined_at ? "참석" : ctx.isLate(p) ? "지각 예정" : "미참석"),
      staff || p.joined_at ? null : lateLine(p), select,
      h("button.btn.ghost", { type: "button", onclick: async (e) => {
        const b = e.currentTarget;
        if (await ctx.ask(p.name + " (" + p.knox_id + ") 님을 명단에서 지울까요?\n이 사람의 투표도 함께 지워집니다.", "지우기")) ctx.api("participant_delete", { knox_id: p.knox_id }, b);
      } }, "삭제"));
  }
  function addRow(box) {
    const d = drafts[box.no] || (drafts[box.no] = { name: "", knox: "" });
    const input = (k, label, max) => h("input.sel", { value: d[k], placeholder: label, maxLength: max, autocomplete: "off", spellcheck: false,
      "aria-label": box.title + "에 추가할 사람의 " + label, oninput: (e) => { d[k] = e.target.value; } });
    const button = h("button.btn", { type: "submit" }, "추가");
    return h("form.tr.addrow", { onsubmit: async (e) => {
      e.preventDefault();
      const row = { knox_id: d.knox.trim().toLowerCase(), name: d.name.trim(), team_no: box.no };
      if (!row.knox_id || !row.name) return ctx.toast("이름과 Knox ID를 모두 적어 주세요");
      const cur = ctx.roster.participants.find((p) => p.knox_id === row.knox_id);
      if (cur && !(await ctx.ask(row.knox_id + " 은(는) 이미 명단에 있어요 (" + cur.name + " · " + ctx.teamName(cur.team_no) + ").\n"
        + box.title + "(으)로 옮기고 이름을 " + row.name + "(으)로 바꿀까요?"))) return;
      if (document.activeElement) document.activeElement.blur();
      drafts[box.no] = { name: "", knox: "" };
      if (await ctx.api("roster_import", { rows: [row], replace: false }, button)) ctx.toast(row.name + " 님을 " + box.title + "에 추가했어요");
      else { drafts[box.no] = { name: row.name, knox: row.knox_id }; draw(); }
    } }, input("name", "이름", 30), input("knox", "Knox ID", 40), button);
  }
  function drawList(boxes) {
    if (editing(ui.list)) return;
    ui.list.replaceChildren(...boxes.map((b, i) => {
      const here = b.members.filter((p) => p.joined_at).length, late = b.members.filter(ctx.isLate).length;
      return h("div.teambox." + (b.no == null ? "none" : "c" + (i % 5)),
        h("div.teambox-head", h("b", b.title),
          h("span", b.members.length + "명 · " + (b.staff ? "출석 집계에서 제외" : "참석 " + here + (late ? " · 지각 예정 " + late : "") + " · 미참석 " + (b.members.length - here - late))),
          b.no == null ? null : h("button.team-del", { type: "button", onclick: async (e) => {
            const btn = e.currentTarget;
            if (await ctx.ask(b.title + "를 삭제할까요?\n" + (b.members.length ? "조원 " + b.members.length + "명은 명단에 남고 '미배정'으로 옮겨집니다.\n" : "")
              + "이 조가 받은 우수팀 투표 표도 함께 지워집니다.", "조 삭제")) ctx.api("team_delete", { team_no: b.no }, btn);
          } }, "조 삭제")),
        ...(b.members.length ? b.members.map((p) => personRow(p, b.staff)) : [h("div.empty", "아직 아무도 없어요.")]),
        addRow(b));
    }));
    if (!ctx.roster.participants.length && !ctx.roster.teams.length) ui.list.replaceChildren(h("div.empty", "아직 명단이 없어요. '명단 올리기'에서 올려 주세요."));
  }

  function draw() {
    const { teams, participants } = ctx.roster;
    const boxes = teams.map((t) => ({ no: t.team_no, title: t.name, staff: t.is_staff, cc: t.cc_name }));
    if (participants.some((p) => p.team_no == null)) boxes.push({ no: null, title: "미배정" });
    boxes.forEach((b) => { b.members = participants.filter((p) => p.team_no === b.no).sort(byAttendance); });
    const a = ctx.attendance();
    ui.boardNote.textContent = "전체 " + a.total + "명 중 참석 " + a.joined + "명 · 지각 예정 " + a.late + "명 · 미참석 " + a.absent + "명" + (a.staffCount ? " (운영진 " + a.staffCount + "명 제외)" : "");
    drawBoard(boxes);
    drawTeams();
    drawList(boxes);
  }

  return {
    mount(el, c) {
      ctx = c;
      ui.csvErr = h("div.err.lines", { role: "alert", hidden: true });
      const file = h("input", { type: "file", id: "csv-file", accept: ".csv,.txt,text/csv,text/plain", hidden: true, onchange: async (e) => {
        const f = e.target.files[0];
        if (f) ui.csv.value = await readFile(f);
        e.target.value = "";
      } });
      const drop = () => setTimeout(() => ctx && draw(), 0); // 입력칸에서 나오면 밀린 내용을 그립니다
      el.append(
        h("section.glass.wide", h("div.between", h("h2", "출석 한눈에 보기"), (ui.boardNote = h("div.sub"))),
          h("div.sub", "초록은 참석, 노랑은 지각 예정, 빨강은 미참석이고 조 이름 옆은 담당 CC입니다. 이름을 누르면 Knox ID가 복사됩니다."), (ui.board = h("div.board"))),
        h("div.cols",
          h("div.left",
            h("section.glass", h("h2", "명단 올리기"),
              h("div.sub", "한 줄에 한 명씩 ", h("b", "Knox ID, 이름, 조 번호"), " 순서로 적습니다. 엑셀에서 복사해 붙여 넣어도 됩니다. 조 번호를 비우면 미배정으로 들어갑니다. 네 번째 칸에 ", h("b", "별자리"), "(또는 8/1 같은 생일)를 적으면 게임에 바로 들어가요."),
              (ui.csv = h("textarea", { id: "csv", rows: 8, spellcheck: false, "aria-label": "명단", placeholder: "gildong.hong, 홍길동, 1, 사자자리\nyounghee.kim, 김영희, 1, 물병자리\nchulsoo.lee, 이철수, 2, 8/30" })), ui.csvErr,
              h("label.check", (ui.replace = h("input", { type: "checkbox", id: "csv-replace" })), "기존 명단을 모두 지우고 새로 올리기 (출석, 지각 예정, 투표도 함께 지워져요)"),
              h("div.between", h("label.btn.ghost", { htmlFor: "csv-file" }, "CSV 파일 열기"), file,
                h("button.btn", { type: "button", onclick: (e) => importList(e.currentTarget) }, "명단 올리기"))),
            h("section.glass", h("h2", "조 설정"),
              h("div.sub", "칸에서 나오면 저장됩니다. 운영진 조는 출석 집계와 우수팀 후보에서 빠집니다. 이름에 Chief나 치프를 넣으면 자동으로 운영진 조가 됩니다."),
              (ui.teams = h("div.teamrows")))),
          h("section.glass.right", h("div.between", h("h2", "참가자"),
            h("button.btn.danger.small", { type: "button", onclick: async (e) => {
              const b = e.currentTarget;
              if (await ctx.ask("출석을 모두 초기화할까요?\n모든 참여자가 로그아웃되어 첫 화면으로 돌아갑니다. 명단 · 조 · 지각 예정 · 투표는 그대로 둡니다.", "초기화")
                && await ctx.api("attendance_reset", {}, b)) ctx.toast("출석을 초기화했어요");
            } }, "출석 초기화")),
            h("div.sub", "참석한 사람이 위, 아직 오지 않은 사람이 아래에 나옵니다. 늦는다고 연락 온 사람은 '지각 예정'에 체크하고 몇 분 늦는지 적어 주세요. 시간을 모르면 비워 둬도 되고, 도착해서 출석하면 초록으로 바뀝니다. 몇 초 안에 저절로 바뀝니다."),
            (ui.list = h("div", { id: "roster-list" })))));
      [ui.teams, ui.list].forEach((x) => x.addEventListener("focusout", drop));
    },
    update(c) { ctx = c; draw(); },
  };
})();
