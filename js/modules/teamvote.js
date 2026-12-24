// teamvote: 우수팀 투표와 결과 공개
(function () {
  const { h, mascot, register } = window.WS;
  let ui = null, S = null;

  // ── 참여 화면 ──
  const phone = {
    mount(el, ctx) {
      S = { state: null, pick: null, editing: false, busy: false, loadedFor: null, alive: true };
      ui = { choices: h("div.choice-row.teams"), status: h("p.hint.left"), title: h("div.title") };
      ui.confirm = h("button.btn-coral", { type: "button", onclick: () => save(ctx) }, "확인");
      ui.ask = h("div.stack.gap", h("h1", "발표가 가장 좋았던", h("br"), "조를 골라 주세요"),
        h("div.glass.card.with-mascot", mascot(), ui.choices, ui.status, ui.confirm),
        h("p.hint", "우리 조는 고를 수 없어요 · 한 사람 한 표"));
      ui.done = h("div.stack.gap", h("h1", "투표를", h("br"), "받았어요"),
        h("div.glass.card.closed", mascot(), h("span.badge", "우수팀 투표"), ui.title,
          h("p.desc", "투표가 저장됐어요.", h("br"), "마감 전까지 다시 고를 수 있어요."),
          h("button.linklike", { type: "button", onclick: () => { S.editing = true; S.pick = null; phone.update(ctx); } }, "다시 바꾸기")));
      ui.closed = h("div.stack.gap", h("h1", "투표가", h("br"), "마감되었어요"),
        h("div.glass.card.closed", mascot(), h("span.badge", "투표 마감"), h("div.title", "앞쪽 화면을 봐 주세요!")));
      el.append(ui.ask, ui.done, ui.closed);
    },
    update(ctx) {
      // 조나 공개 상태가 바뀌면 후보와 내 표를 다시 읽습니다.
      const key = [ctx.session.roster_rev, ctx.session.teamvote_reveal, ctx.me.knox_id, ctx.me.team_no].join("|");
      if (S.loadedFor !== key) { S.loadedFor = key; load(ctx, key); }
      const st = S.state;
      const closed = ctx.session.teamvote_reveal !== "hidden";
      const done = !closed && !!st && st.vote != null && !S.editing;
      ui.closed.hidden = !closed;
      ui.done.hidden = !done;
      ui.ask.hidden = closed || done;
      if (closed) return;
      if (done) { ui.title.textContent = st.vote_name + "에 투표했어요"; return; }
      const list = st ? st.candidates : [];
      const picked = S.pick != null ? S.pick : st && st.vote;
      const chosen = list.find((t) => t.team_no === picked);
      ui.choices.replaceChildren(...list.map((t) => h("button.choice", {
        type: "button", disabled: S.busy, "aria-pressed": String(t === chosen), onclick: () => { S.pick = t.team_no; phone.update(ctx); },
      }, t.name)));
      ui.status.textContent = !st ? "투표를 준비하고 있어요. 잠시만 기다려 주세요."
        : !list.length ? "투표할 조가 아직 없어요."
        : chosen ? chosen.name + "을(를) 골랐어요. 확인을 누르면 저장돼요." : "한 조를 고르고 확인을 눌러 주세요.";
      ui.confirm.disabled = S.busy || !chosen;
      ui.confirm.textContent = S.busy ? "저장하는 중…" : "확인";
    },
    unmount() { S.alive = false; },
  };
  async function load(ctx, key) {
    const mine = S;
    try {
      const state = await ctx.rpc("wc_teamvote_state", { p_knox_id: ctx.me.knox_id });
      if (!mine.alive || mine.loadedFor !== key) return;
      mine.state = state;
      ctx.rerender();
    } catch (e) {
      // 잠깐 끊긴 경우: 조금 뒤 다시 읽습니다.
      setTimeout(() => { if (mine.alive && mine.loadedFor === key) { mine.loadedFor = null; ctx.rerender(); } }, 3000);
    }
  }
  async function save(ctx) {
    const mine = S, choice = S.pick != null ? S.pick : S.state && S.state.vote;
    if (S.busy || choice == null) return;
    S.busy = true;
    phone.update(ctx);
    try {
      mine.state = await ctx.rpc("wc_teamvote", { p_knox_id: ctx.me.knox_id, p_team_no: choice });
      Object.assign(mine, { pick: null, editing: false });
    } catch (e) {
      ctx.toast(e.message);
      mine.loadedFor = null; // 그 사이 후보가 바뀌었을 수 있으니 다시 읽습니다
    }
    mine.busy = false;
    ctx.rerender();
  }

  // ── 발표 화면: 투표 중에는 인원만, 공개하면 결과 ──
  const screen = {
    mount(el, ctx) {
      S = { alive: true, key: null, loading: false, result: null };
      ui = { card: ctx.qrCard({ eyebrow: "우수팀 투표", title: "발표가 가장 좋았던\n조를 골라 주세요", sub: "우리 조는 고를 수 없어요 · 한 사람 한 표" }), result: h("div.tv-result") };
      el.append(ui.card.el, ui.result);
    },
    update(ctx) {
      const { session, progress } = ctx;
      const open = session.teamvote_reveal === "hidden";
      ui.card.el.hidden = !open;
      ui.result.hidden = open;
      if (open) { S.key = null; ui.result.replaceChildren(); ui.card.setStat(progress && progress.vote_total, progress && progress.vote_done, "투표 완료"); return; }
      const key = session.teamvote_reveal + "|" + session.roster_rev;
      if (S.key === key || S.loading) return;
      const mine = S;
      S.loading = true;
      ctx.rpc("wc_teamvote_result").then((r) => {
        mine.loading = false;
        if (!mine.alive || !r || ctx.session.teamvote_reveal !== r.mode) return;
        mine.key = key;
        drawResult(r);
      }, () => { mine.loading = false; }); // 실패하면 다음 갱신(5초) 때 다시 읽습니다
    },
    unmount() { S.alive = false; },
  };
  function drawResult(r) {
    const top = r.rows.filter((x) => x.rank === 1 && x.votes > 0);
    const rest = r.mode === "all" ? r.rows : [];
    const max = top.length ? top[0].votes : 1;
    ui.result.className = "tv-result" + (rest.length ? " with-all" : "");
    ui.result.replaceChildren(
      h("div.tv-win.glass", mascot(), h("div.eyebrow", top.length > 1 ? "공동 1위" : "발표 우수팀"),
        h("div.tv-names" + (top.length > 2 ? ".many" : ""), ...top.map((t) => h("b", t.name))),
        h("div.tv-votes", (top.length > 1 ? "각 " : "") + (top.length ? max : 0) + "표"), h("div.tv-cheer", "축하합니다!")),
      rest.length ? h("div.tv-all.glass" + (rest.length > 8 ? ".two" : ""), ...rest.map((t) =>
        h("div.tv-row" + (t.rank === 1 ? ".top" : ""), h("span", t.rank + "위"), h("b", t.name),
          h("i", h("i", { style: "width:" + Math.round((t.votes / max) * 100) + "%" })), h("em", t.votes + "표")))) : "");
  }

  // ── 관리 탭 ──
  const box = {};
  const admin = {
    mount(el, ctx) {
      const reveal = async (mode, message, yes, button) => {
        if (await ctx.ask(message, yes) && await ctx.api("teamvote_reveal", { mode }, button)) ctx.toast(mode === "hidden" ? "투표를 다시 열었어요" : "결과를 발표 화면에 공개했어요");
      };
      box.top = h("button.btn.coral", { type: "button", onclick: (e) => reveal("top", "투표를 마감하고 1위를 발표 화면에 공개할까요?", "1위 공개", e.currentTarget) }, "1위만 공개");
      box.all = h("button.btn.ghost", { type: "button", onclick: (e) => reveal("all", "투표를 마감하고 전체 순위와 득표수를 발표 화면에 공개할까요?", "전체 공개", e.currentTarget) }, "전체 순위 공개");
      box.hide = h("button.btn", { type: "button", onclick: (e) => reveal("hidden", "결과를 숨기고 투표를 다시 열까요?", "공개 취소", e.currentTarget) }, "공개 취소");
      el.append(h("div.cols",
        h("div.left",
          h("section.glass", h("h2", "발표 우수팀 투표"),
            h("div.stats", h("div", "투표", (box.done = h("b"))), h("div", "미투표 (참석자 중)", (box.none = h("b")))),
            h("div.between", (box.lead = h("span.sub")), h("button.btn.ghost", { type: "button", onclick: (e) => ctx.api("roster", {}, e.currentTarget) }, "새로고침"))),
          h("section.glass", h("h2", "결과 공개"), (box.state = h("div.sub")), h("div.row-btns", box.top, box.all, box.hide)),
          h("section.glass", h("div.between",
            h("div", h("div.h", "투표 초기화"), h("div.sub", "우수팀 투표를 모두 지우고 다시 엽니다.")),
            h("button.btn.danger", { type: "button", onclick: async (e) => {
              const b = e.currentTarget;
              if (await ctx.ask("우수팀 투표를 모두 지울까요?\n되돌릴 수 없어요.", "모두 지우기") && await ctx.api("teamvote_reset", {}, b)) ctx.toast("우수팀 투표를 지웠어요");
            } }, "모두 지우기")))),
        h("section.glass.right", h("div.between", h("h2", "조별 득표"), h("div.sub", "이 화면에서만 보여요 · 많이 받은 순")),
          (box.list = h("div.votelist")), (box.outLabel = h("div.sub", "후보에서 뺀 조 (누르면 다시 후보에 넣습니다)")), (box.out = h("div.row-btns")))));
    },
    update(ctx) {
      const { teams, participants } = ctx.roster;
      const here = participants.filter((p) => p.joined_at);
      const total = participants.filter((p) => p.vote != null).length;
      box.done.textContent = total + "명";
      box.none.textContent = here.filter((p) => p.vote == null).length + "명";
      const rows = teams.filter((t) => t.votable).map((t) => ({ t, n: participants.filter((p) => p.vote === t.team_no).length }))
        .sort((a, b) => b.n - a.n || a.t.team_no - b.t.team_no);
      const max = rows.length ? rows[0].n : 0;
      box.lead.textContent = max ? "지금 1위: " + rows.filter((r) => r.n === max).map((r) => r.t.name).join(", ") + " (" + max + "표)" : "아직 표가 없어요";
      const mode = ctx.session.teamvote_reveal;
      box.state.textContent = mode === "hidden" ? (max ? "공개하는 순간 투표가 마감됩니다." : "표가 들어오면 공개할 수 있어요. 공개하는 순간 투표가 마감됩니다.")
        : (mode === "top" ? "1위를 공개했어요." : "전체 순위를 공개했어요.") + " 투표는 마감된 상태예요."
          + (ctx.session.program === "teamvote" ? "" : " 메인 관제에서 '우수팀 투표'를 눌러야 발표 화면에 나옵니다.");
      box.top.disabled = !max || mode === "top";
      box.all.disabled = !max || mode === "all";
      box.hide.hidden = mode === "hidden";
      box.list.replaceChildren(...rows.map(({ t, n }) => h("div.voterow" + (max && n === max ? ".top" : ""), h("b", t.name),
        h("div.bar", h("i", { style: "width:" + (max ? Math.round((n / max) * 100) : 0) + "%" })), h("span.n", n + "표"),
        h("button.btn.ghost", { type: "button", onclick: async (e) => {
          const b = e.currentTarget;
          if (n && !(await ctx.ask(t.name + "을(를) 후보에서 빼면 받은 " + n + "표도 지워져요. 뺄까요?", "빼기"))) return;
          ctx.api("team_votable", { team_no: t.team_no, votable: false }, b);
        } }, "후보에서 빼기"))));
      if (!rows.length) box.list.append(h("div.empty", "후보 조가 없어요."));
      const out = teams.filter((t) => !t.votable);
      box.outLabel.hidden = !out.length;
      box.out.replaceChildren(...out.map((t) => h("button.btn.ghost", { type: "button", onclick: (e) => ctx.api("team_votable", { team_no: t.team_no, votable: true }, e.currentTarget) }, t.name)));
    },
  };

  // ── 미리보기용 가짜 서버 ──
  function demoState(s, id) {
    const p = s.participants.find((x) => x.knox_id === id);
    const mine = s.teams.find((t) => t.team_no === p.vote);
    return { vote: p.vote, vote_name: mine && mine.name, closed: s.session.teamvote_reveal !== "hidden",
      candidates: s.teams.filter((t) => t.votable && t.team_no !== p.team_no).map((t) => ({ team_no: t.team_no, name: t.name })) };
  }
  register("teamvote", {
    phone, screen, admin,
    demoApi(action, a, s) {
      if (action === "wc_teamvote_state") return demoState(s, a.p_knox_id);
      if (action === "wc_teamvote") { s.participants.find((p) => p.knox_id === a.p_knox_id).vote = a.p_team_no; return demoState(s, a.p_knox_id); }
      if (action === "wc_teamvote_result") {
        const list = s.teams.filter((t) => t.votable).map((t) => ({ name: t.name, votes: s.participants.filter((p) => p.vote === t.team_no).length })).sort((x, y) => y.votes - x.votes);
        list.forEach((r) => { r.rank = 1 + list.filter((x) => x.votes > r.votes).length; });
        return { mode: s.session.teamvote_reveal, rows: s.session.teamvote_reveal === "all" ? list : list.filter((r) => r.rank === 1 && r.votes) };
      }
      if (action === "teamvote_reveal") { s.session.teamvote_reveal = a.mode; return {}; }
      if (action === "teamvote_reset") { s.participants.forEach((p) => { p.vote = null; }); s.session.teamvote_reveal = "hidden"; s.session.roster_rev++; return {}; }
      if (action === "team_votable") {
        s.teams.find((t) => t.team_no === a.team_no).votable = a.votable;
        if (!a.votable) s.participants.forEach((p) => { if (p.vote === a.team_no) p.vote = null; });
        s.session.roster_rev++;
        return {};
      }
      return null;
    },
  });
})();
