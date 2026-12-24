// dinner: 석식 투표
(function () {
  const { h, mascot, register, csv } = window.WS;
  const WORD = { yes: "참석", no: "미참석" };
  let ui = null, S = null;

  // ── 참여 화면: 고르고 '확인'을 눌러야 저장됩니다 ──
  const phone = {
    mount(el, ctx) {
      S = { pick: null, editing: false, busy: false };
      ui = {};
      const choice = (c) => (ui[c] = h("button.choice", { type: "button", onclick: () => { S.pick = c; phone.update(ctx); } }, WORD[c]));
      ui.status = h("p.hint.left");
      ui.confirm = h("button.btn-coral", { type: "button", onclick: () => save(ctx) }, "확인");
      ui.ask = h("div.stack.gap", h("h1", "오늘 석식에", h("br"), "참석하시나요?"),
        h("div.glass.card.with-mascot", mascot(), h("div.choice-row", choice("yes"), choice("no")), ui.status, ui.confirm));
      ui.badge = h("span.badge");
      ui.title = h("div.title");
      ui.done = h("div.stack.gap", h("h1", "석식 응답을", h("br"), "받았어요"),
        h("div.glass.card.closed", mascot(), ui.badge, ui.title,
          h("p.desc", "응답이 저장됐어요.", h("br"), "마음이 바뀌면 아래에서 다시 고를 수 있어요."),
          h("button.linklike", { type: "button", onclick: () => { S.editing = true; S.pick = null; phone.update(ctx); } }, "다시 바꾸기")));
      el.append(ui.ask, ui.done);
    },
    update({ me }) {
      const done = !!me.dinner && !S.editing;
      ui.ask.hidden = done;
      ui.done.hidden = !done;
      if (done) {
        ui.badge.textContent = WORD[me.dinner];
        ui.title.textContent = me.name + "님, " + WORD[me.dinner] + "으로 받았어요";
        return;
      }
      const pick = S.pick || me.dinner;
      ["yes", "no"].forEach((c) => { ui[c].setAttribute("aria-pressed", String(pick === c)); ui[c].disabled = S.busy; });
      ui.status.textContent = pick ? WORD[pick] + "을 골랐어요. 확인을 누르면 저장돼요." : "하나를 고르고 확인을 눌러 주세요.";
      ui.confirm.disabled = S.busy || !pick;
      ui.confirm.textContent = S.busy ? "저장하는 중…" : "확인";
    },
  };
  async function save(ctx) {
    const mine = S, choice = S.pick || ctx.me.dinner;
    if (S.busy || !choice) return;
    S.busy = true;
    phone.update(ctx);
    try {
      const out = await ctx.rpc("wc_dinner", { p_knox_id: ctx.me.knox_id, p_choice: choice });
      if (ctx.me) ctx.me.dinner = out.dinner;
      Object.assign(mine, { pick: null, editing: false });
    } catch (e) { ctx.toast("저장하지 못했어요. " + e.message); }
    mine.busy = false;
    ctx.rerender();
  }

  // ── 발표 화면 ──
  const screen = {
    mount(el, ctx) {
      ui = ctx.qrCard({ eyebrow: "석식 투표", title: "오늘 석식에\n참석하시나요?", sub: "휴대폰에서 참석 / 미참석을 골라 주세요" });
      el.append(ui.el);
    },
    update({ progress }) { ui.setStat(progress && progress.dinner_total, progress && progress.dinner_done, "응답"); },
  };

  // ── 관리 탭 ──
  const box = {};
  const byName = (a, b) => a.name.localeCompare(b.name, "ko");
  const admin = {
    mount(el, ctx) {
      const stat = (k, label) => h("div", label, (box[k] = h("b", "0명")));
      const col = (k, label) => h("div", h("h2", label), (box[k + "List"] = h("div.namelist")));
      const link = ctx.joinUrl() + "?p=dinner";
      el.append(h("div.cols",
        h("div.left",
          h("section.glass", h("h2", "석식 참석"),
            h("div.stats.three", stat("yes", "참석"), stat("no", "미참석"), stat("none", "미응답")),
            h("div.between",
              h("button.btn.ghost", { type: "button", onclick: (e) => ctx.api("roster", {}, e.currentTarget) }, "새로고침"),
              h("button.btn", { type: "button", onclick: () => download(ctx) }, "명단 CSV 받기"))),
          h("section.glass", h("h2", "석식 투표 링크"),
            h("div.sub", "이 링크로 열면 진행 중인 프로그램과 상관없이 석식 투표가 나옵니다."),
            h("div.linkbox", link),
            h("div.between", h("span"), h("button.btn.ghost", { type: "button", onclick: () => ctx.copy(link, "링크를 복사했어요") }, "링크 복사")),
            h("div.sub.warn", "링크로 들어와도 출석으로 잡혀요. 미리 돌렸다면 당일 시작 전에 명단 · 조 탭에서 출석 초기화를 눌러 주세요.")),
          h("section.glass", h("div.between",
            h("div", h("div.h", "투표 초기화"), h("div.sub", "석식 투표를 모두 지웁니다.")),
            h("button.btn.danger", { type: "button", onclick: async (e) => {
              const b = e.currentTarget;
              if (await ctx.ask("석식 투표를 모두 지울까요?\n되돌릴 수 없어요.", "모두 지우기") && await ctx.api("dinner_reset", {}, b)) ctx.toast("석식 투표를 지웠어요");
            } }, "모두 지우기")))),
        h("section.glass.right", h("div.dinner-cols", col("yes", "참석"), col("no", "미참석"), col("none", "미응답")))));
    },
    update({ roster, teamName }) {
      const groups = { yes: [], no: [], none: [] };
      roster.participants.forEach((p) => groups[p.dinner || "none"].push(p));
      for (const k in groups) {
        box[k].textContent = groups[k].length + "명";
        box[k + "List"].replaceChildren(...(groups[k].length
          ? groups[k].sort(byName).map((p) => h("div", h("b", p.name), h("span", p.knox_id + " · " + teamName(p.team_no))))
          : [h("div.none", "없음")]));
      }
    },
  };
  function download({ roster, teamName }) {
    const order = { yes: 0, no: 1 };
    const rows = roster.participants.slice().sort((a, b) => (order[a.dinner] ?? 2) - (order[b.dinner] ?? 2) || byName(a, b));
    csv("석식_참석_명단.csv", [["이름", "Knox ID", "조", "석식"]].concat(rows.map((p) => [p.name, p.knox_id, teamName(p.team_no), WORD[p.dinner] || "미응답"])));
  }

  register("dinner", {
    phone, screen, admin,
    demoApi(action, a, s) {
      if (action === "wc_dinner") { s.participants.find((p) => p.knox_id === a.p_knox_id).dinner = a.p_choice; return { dinner: a.p_choice }; }
      if (action === "dinner_reset") { s.participants.forEach((p) => { p.dinner = null; }); s.session.roster_rev++; return {}; }
      return null;
    },
  });
})();
