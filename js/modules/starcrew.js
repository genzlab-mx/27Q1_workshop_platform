// starcrew: 아이스브레이킹 「별자리 원정대」의 휴대폰 화면과 발표 화면
//   규칙 starcrew-engine.js · 관리 탭 starcrew-admin.js · 미리보기 서버 starcrew-demo.js
(function () {
  const WS = window.WS, E = window.StarcrewEngine;
  const { h, store } = WS;
  const signed = (n) => (n > 0 ? "+" : n < 0 ? "−" : "") + Math.abs(n);
  const clock = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };
  const face = (sign, cls) => (sign == null ? h("span.cf.none" + (cls || ""), "?") : h("img.cf" + (cls || ""), { src: "assets/starcrew/" + E.SIGNS[sign].id + ".svg", alt: E.SIGNS[sign].name, draggable: false }));
  let skills = null; // 지금 별자리들의 능력 (진행자가 바꿀 수 있음)
  const skill = (sign) => E.skillOf(skills, sign);
  const nameOf = (pub, no) => (pub.teams.find((t) => t.no === no) || {}).name || no + "조";
  const day = (k) => Math.floor(k / 100) + "." + (k % 100);
  const theme = (on) => document.documentElement.classList.toggle("starcrew-on", on);

  // 서버 시각과의 차이. 휴대폰 시계가 틀려도 모두 같은 시간을 봅니다.
  let offset = 0, best = Infinity;
  function sync(serverNow, sentAt) {
    const trip = Date.now() - sentAt;
    if (!serverNow || trip > best + 50) return;
    best = Math.min(best, trip);
    offset = serverNow + trip / 2 - Date.now();
  }
  const now = () => Date.now() + offset;
  const remain = (pub) => (pub.left != null ? pub.left : pub.ends != null ? pub.ends - now() : 0);
  const pubOf = (ctx) => (ctx.session.module_state || {}).starcrew || null;

  // ═════════════ 휴대폰 ═════════════
  // ⓘ 별자리 한눈에 보기. 게임 화면과 따로 떠 있어, 단계가 넘어가도 읽던 자리가 그대로입니다.
  const guide = { btn: null, el: null, sig: null };
  function guideOn(p) {
    guide.btn = h("button.ci-btn", { type: "button", "aria-label": "별자리 능력 한눈에 보기", onclick: () => openGuide(p) }, "i");
    document.getElementById("user").after(guide.btn); // 로그아웃하면 이름표와 함께 숨습니다
    addEventListener("popstate", dropGuide);
    addEventListener("keydown", guideKey);
  }
  function guideOff() {
    closeGuide();
    guide.btn.remove();
    removeEventListener("popstate", dropGuide);
    removeEventListener("keydown", guideKey);
  }
  const guideKey = (e) => { if (e.key === "Escape") closeGuide(); };
  function openGuide(p) {
    if (guide.el) return;
    guide.list = h("div.ci-list");
    guide.time = h("b.ci-time");
    const x = h("button.ci-x", { type: "button", "aria-label": "닫기", onclick: closeGuide }, "✕");
    guide.el = h("div.m-starcrew.ci", { role: "dialog", "aria-modal": "true", "aria-label": "별자리 한눈에 보기" }, h("div.ci-in", h("div.ci-head", h("h2", "별자리 한눈에 보기"), guide.time, x), guide.list));
    guide.sig = null;
    document.body.append(guide.el);
    document.documentElement.classList.add("ci-open");
    history.pushState({ ci: true }, ""); // 휴대폰의 뒤로 가기로도 닫힙니다
    drawGuide(p);
    x.focus();
  }
  function dropGuide() {
    if (!guide.el) return;
    guide.el.remove();
    guide.el = null;
    document.documentElement.classList.remove("ci-open");
    if (guide.btn) guide.btn.focus({ preventScroll: true });
  }
  function closeGuide() {
    if (!guide.el) return;
    dropGuide();
    if (history.state && history.state.ci) history.back();
  }
  function drawGuide(p) {
    if (!guide.el) return;
    if (p.el.hidden) return closeGuide(); // 진행자가 출석을 초기화한 경우
    const pub = pubOf(p.ctx), mine = p.me ? p.me.sign : null;
    guide.time.textContent = pub && ["MEET", "SKILL", "VOTE"].includes(pub.phase) ? clock(remain(pub)) : "";
    const sig = JSON.stringify([skills, mine]);
    if (sig === guide.sig) return;
    guide.sig = sig;
    guide.list.replaceChildren(h("p.c-sub", "내가 출전자로 나간 라운드에 내 능력을 쓸 수 있어요."),
      h("section.ci-el", ...E.SIGNS.map((_, k) => k).map((k) => { const s = skill(k); return h("div.ci-row" + (k === mine ? ".me" : ""), face(k), h("div", h("div.ci-name", h("b", E.SIGNS[k].name), k === mine ? h("em", "나") : null, h("span", day(E.SIGNS[k].from) + "~" + day(E.SIGNS[k].to))), h("div.ci-skill", s.name), h("p", s.text, s.info ? h("small", "숫자·선택을 겨루는 미션에서만") : null))); })));
  }
  let P = null;
  function token() {
    let t = store.get("starcrew-token");
    if (!t) {
      t = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
      store.set("starcrew-token", t);
    }
    return t;
  }
  const phone = {
    mount(el, ctx) {
      theme(true);
      best = Infinity;
      const mine = (P = { el, ctx, me: null, key: null, sig: null, form: {}, alive: true, busy: false, token: P ? P.token : token(), last: 0, wait: 0, buzzed: null });
      mine.tick = setInterval(() => tick(mine), 250);
      el.onfocusout = () => { mine.hold = Date.now() + 500; }; // 입력칸에서 나오며 누른 버튼이 사라지지 않게 잠깐 기다립니다
      guideOn(mine);
    },
    update(ctx) {
      const pub = pubOf(ctx);
      const k = pub && [pub.run, pub.tick, pub.phase, ctx.session.roster_rev, ctx.me.knox_id].join("|");
      if (k !== P.key) {
        const first = P.key === null;
        P.key = k;
        P.stale = true;
        // 100명이 같은 순간에 몰리지 않게 조금씩 나누어 읽습니다
        P.wait = Date.now() + (first ? 0 : Math.random() * 250);
      }
      draw(P);
    },
    unmount() { P.alive = false; clearInterval(P.tick); if (P.room) P.room.set([]); P.el.onfocusout = null; guideOff(); theme(false); },
  };
  function tick(p) {
    const pub = pubOf(p.ctx);
    if (!p.alive || !pub || document.hidden) return;
    const every = pub.phase === "BRIEF" || pub.phase === "MEET" ? 5000 : 15000;
    if (!p.loading && Date.now() > p.wait && (p.stale || Date.now() - p.last > every)) read(p);
    const t = p.el.querySelector("[data-timer]");
    if (t) { const ms = remain(pub); t.textContent = clock(ms); t.classList.toggle("soon", ms <= 10000); }
    draw(p);
  }
  async function read(p) {
    const asked = p.key, sent = Date.now();
    p.loading = true;
    p.stale = false;
    try {
      const me = await p.ctx.rpc("wc_starcrew_me", { p_knox_id: p.ctx.me.knox_id, p_token: p.token });
      if (!p.alive) return;
      sync(me.now, sent);
      if (p.key !== asked) p.stale = true;
      else { p.me = me; p.meKey = asked; }
      // 우리 조의 누군가 답·출전자를 바꾸면 바로 다시 읽습니다. 100명이 한꺼번에 연결하지 않게 조금씩 나눕니다
      const team = me.team_no == null ? [] : ["t" + me.team_no];
      if (!p.room) { p.room = WS.rooms(() => { p.stale = true; p.wait = Date.now() + Math.random() * 150; }); setTimeout(() => { if (p.alive) { p.near = true; p.room.set(p.team || []); } }, Math.random() * 1500); }
      p.team = team;
      if (p.near) p.room.set(team);
    } catch (e) { p.stale = true; p.wait = Date.now() + 2500; }
    p.loading = false;
    p.last = Date.now();
    if (p.alive) draw(p);
  }
  async function send(p, name, args, done) {
    if (p.busy) return;
    if (document.activeElement && p.el.contains(document.activeElement)) document.activeElement.blur();
    p.busy = true;
    p.hold = 0;
    draw(p);
    try {
      const asked = p.key;
      const me = await p.ctx.rpc("wc_starcrew_" + name, Object.assign({ p_knox_id: p.ctx.me.knox_id, p_token: p.token }, args));
      if (p.key === asked) { p.me = me; p.meKey = asked; }
      if (p.room && !["vote", "survey", "sign"].includes(name)) p.room.ping("t" + me.team_no);
      if (done) done();
    } catch (e) { p.ctx.toast(e.message); p.stale = true; }
    p.busy = false;
    if (p.alive) draw(p);
  }
  const act = (p, pub, name, args, done) => send(p, name, Object.assign({ p_round: pub.round }, args), done);

  const fold = (...kids) => h("div.stack.gap", ...kids);
  const box = (...kids) => h("div.cc", ...kids);
  const say = (title, text) => box(h("div.c-star", "✦"), h("div.c-title", title), text && h("p.c-sub", text));

  // 연습은 라운드 1과 번호가 같아서 따로 구분합니다
  const roundKey = (pub) => (pub.practice ? "연습" : pub.round);
  const missionOf = (pub) => (!pub.practice ? E.mission(pub.mission) : pub.data && !pub.data.quiz ? { ...E.mission("hundred"), icon: "✏️", name: "연습 문제" } /* 예전 서버 */ : E.PRACTICE);
  // 연습 때만 보이는 도움말 [발표 화면, 휴대폰]
  const COACH = {
    BRIEF: ["조원 한 명이 휴대폰에서 “이번 출전자는 나!”를 눌러 보세요", "조에서 한 명만 ‘이번 출전자는 나!’를 눌러 보세요. 출전자의 별자리 능력을 쓰게 돼요."],
    MEET: ["지금은 문제만! 함께 의논하고, 출전자가 휴대폰으로 타워와 층을 내요", "조원과 의논해서 출전자가 답을 제출해요. 능력은 다음 ‘능력 시간’에 써요."],
    SKILL: ["이제 능력! ◎ 지목은 상대 조를 고르고, 💡 정보는 힌트를 봐요. ⚡ 자동은 저절로 적용돼요", "이제 출전자가 능력을 써요. ◎ 지목은 상대 조를 고르고, 💡 정보는 힌트를 봐요. ⚡ 자동은 저절로 적용돼요. 답도 마지막으로 고칠 수 있어요."],
    REVEAL: ["문제 점수 + 능력 점수 = 라운드 점수. 연습 점수는 지우고 0점부터 시작해요!", "문제 점수와 능력 점수를 더한 것이 라운드 점수예요. 연습 점수는 지우고, 본게임은 0점부터 시작해요."],
  };

  function draw(p) {
    const pub = pubOf(p.ctx), me = p.me;
    if (pub) skills = pub.skills;
    drawGuide(p);
    const open = !!pub && ["MEET", "SKILL", "VOTE"].includes(pub.phase) && remain(pub) > 0;
    const shown = !!pub && !!pub.at && now() > pub.at + E.revealPlan(pub.results, pub.pace, pub.at, pub.fire).end + 800;
    const scene = pub ? pub.run + pub.phase + roundKey(pub) + open : "";
    // 바뀐 것이 있을 때만, 글을 적는 중이 아닐 때만 다시 그립니다. 키보드가 닫히거나 글자가 날아가지 않습니다.
    const a = document.activeElement, typing = a && p.el.contains(a) && /^(TEXTAREA|INPUT|SELECT)$/.test(a.tagName);
    if (p.scene === scene && (typing || Date.now() < (p.hold || 0))) return;
    if (pub && p.round !== pub.run + roundKey(pub)) { p.round = pub.run + roundKey(pub); p.form = {}; }
    const { now: _, ...rest } = me || {};
    const sig = JSON.stringify([pub, rest, p.form, p.busy, open, shown, p.meKey === p.key]);
    if (sig === p.sig) return;
    p.sig = sig;
    const y = scrollY, page = pub && pub.phase + roundKey(pub);
    p.scene = scene;
    p.el.replaceChildren(screenOf(p, pub, me, { open, shown }));
    if (p.page !== page) { p.page = page; scrollTo(0, 0); } else scrollTo(0, y);
  }

  function screenOf(p, pub, me, is) {
    const alone = (title, text) => fold(say(title, text));
    if (!pub || !me) return alone("별자리 원정대", "게임을 준비하고 있어요.\n잠시만 기다려 주세요.");
    if (me.status === "noteam") return alone("조 배정을 기다리고 있어요", "진행자가 조를 정해 주면\n자동으로 시작돼요.");
    if (me.status === "staff") return alone("운영진은 응원해 주세요", "이번 게임은 참가자 조끼리 진행해요.\n앞쪽 화면을 봐 주세요!");
    if (me.status === "blocked") return alone("다른 휴대폰에서 참여 중이에요", "이 Knox ID는 이미 다른 휴대폰에서 쓰고 있어요.\n본인이라면 진행자에게 문의해 주세요.");
    if (me.status !== "ok") return alone("자리가 없어요", "진행자에게 문의해 주세요.");
    const top = pub.run === "rehearsal" ? h("div.c-test", "리허설 중 · " + me.team_name + " " + me.name + " 역할이에요") : null;
    if (me.sign == null) return fold(top, pickSign(p));
    if (p.meKey !== p.key && !["LOBBY", "INTRO", "GUIDE", "RULES"].includes(pub.phase)) return fold(top, say("잠시만요", "새 화면을 불러오고 있어요.")); // 예전 내용으로 잘못 그리지 않습니다
    if (pub.survey && !me.surveyed && ["LOBBY", "INTRO", "GUIDE", "RULES", "BRIEF"].includes(pub.phase)) return fold(top, survey(p, pub));
    return fold(top, pub.practice ? h("div.c-test", "✏️ 연습 중 · 점수는 남지 않아요") : null, ...[].concat(SCENES[pub.phase](p, pub, me, is)), pub.practice && COACH[pub.phase] ? h("div.cc.left", h("h3", "이렇게 해 보세요"), h("p.c-sub", COACH[pub.phase][1])) : null);
  }

  // 명단에 별자리가 없는 사람만 한 번 고릅니다. 정한 뒤에는 진행자만 바꿀 수 있습니다.
  function pickSign(p) {
    const v = p.form.sign;
    return box(h("div.c-title", "내 별자리를\n골라 주세요"), h("p.c-sub", "한 번 정하면 바꿀 수 없어요."), h("div.c-signs", ...E.SIGNS.map((s, i) => h("button", { type: "button", "aria-pressed": String(v === i), onclick: () => { p.form.sign = i; draw(p); } },
      face(i), h("b", s.name), h("span", day(s.from) + "~" + day(s.to))))),
      h("button.c-gold", { type: "button", disabled: v == null || p.busy, onclick: () => send(p, "sign", { p_sign: v }, () => { p.form = {}; }) }, p.busy ? "저장하는 중…" : v == null ? "별자리를 눌러 주세요" : E.SIGNS[v].name + "로 정하기"));
  }
  function survey(p, pub) {
    const f = p.form.survey || (p.form.survey = [null, null, null]);
    return box(h("div.c-title", "잠깐 설문!"), h("p.c-sub", "첫 번째 미션에 쓸 설문이에요. 누가 답했는지는 아무에게도 보이지 않고, 합계만 써요."),
      ...pub.survey.map((q, i) => h("div.c-ask", h("b", q), h("div.c-two", ...[true, false].map((v) => h("button.c-opt", { type: "button", "aria-pressed": String(f[i] === v), onclick: () => { f[i] = v; draw(p); } }, v ? "네" : "아니요"))))),
      h("button.c-gold", { type: "button", disabled: f.includes(null) || p.busy, onclick: () => send(p, "survey", { p_survey: f }, () => { p.form = {}; }) }, p.busy ? "보내는 중…" : "답 보내기"));
  }

  // 내 캐릭터 카드
  const myCard = (me) => { const s = E.SIGNS[me.sign], k = skill(me.sign); return box(face(me.sign, ".big"), h("div.c-role", s.title), h("div.c-title", s.name),
    h("div.c-skill", h("b", "능력 · " + k.name), h("span", k.text), k.info ? h("small", "우리 100명 · 용암 다리 · 이상한 무인도 · 욕심쟁이 동굴에서만 쓸 수 있어요") : null)); };
  const crewList = (me, outs) => h("div.cc.left", h("h3", me.team_name + " 원정대"), h("div.c-crew", ...me.crew.map((x) => h("div" + (x.me ? ".me" : ""), face(x.sign), h("b", x.name), h("span", x.sign == null ? "별자리 고르는 중" : !x.ready ? "입장 전" : outs && x.now ? "이번 출전자" : outs && x.outs ? "출전 " + x.outs + "번 ✓" : skill(x.sign).name)))), h("button.linklike", { type: "button", onclick: () => openGuide(P) }, "ⓘ 별자리 능력 한눈에 보기"));
  const missionCard = (pub, m) => box(h("div.c-round", pub.practice ? "본게임 전에" : pub.round + " / " + pub.rounds + " 라운드"), h("div.c-emoji", m.icon), h("div.c-title", m.name), h("p.c-sub", m.rule));
  const timerRow = (pub, label) => h("div.c-timer", h("span", label), h("b", { "data-timer": "1" }, clock(remain(pub))), pub.left != null ? h("em", "일시정지") : null);

  // 능력의 종류 [짧은 이름, 설명]
  const KIND = (k) => k.own ? ["진행자 확인", "진행자가 확인하고 점수를 더해 줘요."] : k.aim ? ["◎ 지목", "능력 시간에 다른 조 하나를 지목해서 써요."] : k.info ? ["💡 정보", "점수 대신 힌트를 얻어 답을 고칠 수 있어요. 숫자·선택을 겨루는 미션에서만 써요."] : ["⚡ 자동", "조건이 맞으면 저절로 적용돼요."];
  // 자기소개: 내 별자리의 키워드 세 개
  const introCard = (me) => box(face(me.sign, ".mid"), h("div.c-title", E.SIGNS[me.sign].name + "는\n" + E.SIGNS[me.sign].title), h("div.c-traits", ...E.TRAITS[me.sign].map((w) => h("b", w))), h("p.c-sub", "나와 맞는 키워드인지, 사례를 들어 소개해 주세요."));
  const SCENES = {
    LOBBY: (p, pub, me) => [myCard(me), crewList(me)],
    INTRO: (p, pub, me) => [timerRow(pub, "별자리 자기소개"), introCard(me), h("div.cc.left", h("h3", me.team_name + "의 별자리"), ...me.crew.filter((x) => x.sign != null).map((x) => h("div.c-mini", face(x.sign), h("div", h("b", x.name + (x.me ? " (나)" : "")), h("span", E.SIGNS[x.sign].name + " · " + E.TRAITS[x.sign].join(", "))))))],
    GUIDE: (p, pub, me) => { const k = skill(me.sign); return [box(h("div.c-title", "점수는 이렇게 정해져요"), h("div.c-sum", h("span", h("b", "문제 점수"), "최대 50점"), h("i", "+"), h("span", h("b", "능력 점수"), "출전자의 능력")), h("p.c-sub", "예를 들어 문제 30점에 능력 +10점이면 40점이에요. 라운드마다 출전자로 나간 사람의 능력만 쓸 수 있어요.")),
      h("div.cc.left", h("h3", "내 능력"), h("div.c-mini", face(me.sign), h("div", h("b", k.name + (k.gain ? " · " + k.gain : "")), h("span", k.text), h("span", KIND(k)[1])))),
      h("button.c-line", { type: "button", onclick: () => openGuide(p) }, "12개 별자리 능력 모두 보기")]; },
    RULES: (p, pub, me) => [h("div.cc.left", h("h3", "작전 짜기: 누가 언제 나갈까요?"), h("p.c-sub", "라운드마다 한 명이 출전자로 나가고, 모두 한 번씩 나갑니다. 출전자의 능력을 쓸 수 있으니 언제 나가면 좋을지 정해 보세요!"),
      h("div.c-plan", ...pub.plan.map((id, i) => { const m = E.mission(id); return h("div", h("i", String(i + 1)), h("b", m.icon + " " + m.name), h("span", skill(me.sign).info && !m.info ? "내 능력 사용 불가" : "")); }))),
      h("div.cc.left", h("div.c-mini", face(me.sign), h("div", h("b", skill(me.sign).name), h("span", skill(me.sign).text)))), crewList(me)],
    BRIEF(p, pub, me) {
      const m = missionOf(pub), cap = me.crew.find((x) => x.now === 1), co = me.crew.find((x) => x.now === 2);
      const go = (on) => act(p, pub, "captain", { p_on: on });
      return [missionCard(pub, m), box(cap ? h("div.c-cap", face(cap.sign, ".mid"), h("div", h("span", "이번 출전자"), h("b", cap.name + (cap.me ? " (나)" : "")), co ? h("span", "공동 출전자 " + co.name + (co.me ? " (나)" : "")) : null)) : h("div.c-title", "이번 출전자는\n누구인가요?"),
        me.can === 1 ? h("button.c-gold", { type: "button", disabled: p.busy, onclick: () => go(true) }, "이번 출전자는 나!")
          : me.can === 2 ? [h("button.c-line", { type: "button", disabled: p.busy, onclick: () => go(true) }, "공동 출전자로 함께 나가기")] : null,
        me.role ? h("button.linklike", { type: "button", disabled: p.busy, onclick: () => go(false) }, "다른 조원에게 양보하기") : null,
        h("p.c-sub", cap ? m.captain : me.can ? "조원과 이야기하고 한 명만 눌러 주세요." : "아직 나가지 않은 조원이 나갈 차례예요.")), crewList(me, true)];
    },
    MEET(p, pub, me, is) {
      const m = missionOf(pub), cap = me.crew.find((x) => x.now === 1);
      if (!pub.playing.includes(me.team_no) || !cap) return [timerRow(pub, m.icon + " " + m.name), say("다음 라운드부터 함께해요", "이번 라운드는 앞쪽 화면을 봐 주세요!")];
      return [timerRow(pub, m.icon + " " + m.name), capRow(cap, me, m), ...PLAY[m.id === "values" || m.id === "case" ? m.id : "basic"](p, pub, me, is, m), meetSkill(p, pub, me, is, cap)];
    },
    SKILL(p, pub, me, is) {
      const m = missionOf(pub), cap = me.crew.find((x) => x.now === 1);
      if (!pub.playing.includes(me.team_no) || !cap) return [say("능력 시간", "앞쪽 화면을 봐 주세요!")];
      return [timerRow(pub, "능력 · 마지막 수정"), skillBox(p, pub, me, is, m, cap), ...PLAY[m.id === "values" || m.id === "case" ? m.id : "basic"](p, pub, me, is, m)];
    },
    VOTE(p, pub, me, is) {
      const lines = me.lines || [], v = p.form.vote != null ? p.form.vote : me.vote;
      if (!lines.length) return [timerRow(pub, "🦆 변명 투표"), say("투표할 변명이 없어요", "앞쪽 화면을 봐 주세요!")];
      if (!is.open) return [timerRow(pub, "🦆 변명 투표"), say("투표 마감!", "과연 최고의 변명은?")];
      // 마지막 변명까지 내려야 고를 수 있습니다
      const seen = me.vote != null || p.form.seen, buttons = lines.map((x) => h("button", { type: "button", disabled: p.busy, "aria-pressed": String(v === x.i), onclick: () => (seen ? act(p, pub, "vote", { p_line: x.i }) : p.ctx.toast("마지막 변명까지 읽은 다음 골라 주세요")) }, "“" + x.text + "”"));
      if (p.io) p.io.disconnect();
      if (!seen) { p.io = new IntersectionObserver((list) => { if (list.some((x) => x.isIntersecting)) { p.io.disconnect(); p.form.seen = true; draw(p); } }, { threshold: 0.6 }); p.io.observe(buttons[buttons.length - 1]); }
      const state = h("div.c-state" + (me.vote != null ? ".on" : ""), me.vote != null ? "✓ 투표 완료 (마감 전까지 바꿀 수 있어요)" : seen ? "이제 하나를 눌러 주세요. 바로 저장돼요" : "변명 " + lines.length + "개를 끝까지 읽으면 고를 수 있어요 ↓");
      return [h("div.c-stick", timerRow(pub, "🦆 변명 투표"), state), box(h("div.c-title", "가장 웃긴 변명은?"), h("p.c-sub", pub.data.situation + " 그 이유는…"),
        h("div.c-lines" + (seen ? "" : ".wait"), ...buttons))];
    },
    REVEAL(p, pub, me, is) {
      const m = missionOf(pub), r = (pub.results || []).find((x) => x.no === me.team_no), round = h("div.c-round", pub.practice ? m.name : pub.round + " 라운드 · " + m.name);
      if (!r) return [round, say("결과 공개 중", "앞쪽 화면을 봐 주세요!")];
      if (!is.shown) return [round, say("두구두구…", "앞쪽 화면에서 능력이 발동돼요!")];
      const rank = pub.ranking.find((x) => x.no === me.team_no);
      return [round, box(h("div.c-cap", face(r.sign, ".mid"), h("div", h("span", "우리 조 점수"), h("div.c-big" + (r.total < 0 ? ".minus" : ""), signed(r.total) + "점"))),
        h("div.c-sums", h("div", h("span", "문제 점수"), h("b", signed(r.dec))), h("div", h("span", "능력 점수"), h("b", signed(r.skill)))),
        h("p.c-sub", (r.auto ? "🎲 자동 선택: " : "") + r.text + (r.alt ? " (두 번째 답으로 득점!)" : "")), r.notes.length ? h("div.c-notes", ...r.notes.map((n) => h("div", h("span", n.t), h("b" + (n.p < 0 ? ".minus" : ""), n.p ? signed(n.p) : "–")))) : null, h("div.c-state.on", (pub.practice ? "연습 " : "누적 ") + rank.score + "점 · " + rank.rank + "위")),
        m.id === "values" && me.rank ? box(h("h3", "출전자의 진짜 순위"), h("div.c-cmp", ...me.rank.map((x, i) => { const g = me.answer ? me.answer.v[i] : null; return h("div" + (g === x ? ".ok" : ""), h("i", i + 1 + "위"), h("b", pub.data.items[x]), h("span", g === x ? "✓ 맞힘" : g == null ? "–" : "우리: " + pub.data.items[g])); }))) : null];
    },
    RESULTS: (p, pub, me) => [box(face(me.sign, ".big"), h("div.c-title", me.name + " 님의 출전 기록"), (me.mine || []).length ? h("div.c-plan", ...me.mine.map((x) => h("div.good", h("i", "★"), h("b", E.mission(x.mission).icon + " " + E.mission(x.mission).name), h("span"), h("span", signed(x.total) + "점")))) : h("p.c-sub", "이번에는 응원을 맡았어요!")), h("p.c-sub.center", "앞쪽 화면에서 시상을 봐 주세요!")],
  };
  const capRow = (cap, me, m) => { const co = me.crew.find((x) => x.now === 2); return h("div.c-caprow", face(cap.sign), h("b", me.role === 1 ? "내가 이번 출전자!" : "출전자 " + cap.name), h("span", (co ? "공동 출전자 " + co.name + " · " : "") + skill(cap.sign).name + (skill(cap.sign).info && !m.info ? " (이번엔 사용 불가)" : ""))); };

  // ── 미션마다의 답 고르기. set(v) 로 고른 값을 바꿉니다 ──
  const opt = (label, on, fn, sub, cls) => h("button.c-opt" + (cls || ""), { type: "button", "aria-pressed": String(!!on), onclick: fn }, h("b", label), sub ? h("span", sub) : null);
  const EDIT = {
    hundred(p, pub, v, set) {
      const input = h("input", { type: "number", inputMode: "numeric", min: 0, max: pub.data.n, value: v == null ? "" : v, placeholder: "?", "aria-label": "예상 인원", oninput: (e) => { set(e.target.value === "" ? null : Math.round(Number(e.target.value)), true); } });
      const step = (d) => h("button", { type: "button", onclick: () => set(Math.max(0, Math.min(pub.data.n, (v == null ? Math.round(pub.data.n / 2) : v) + d))) }, signed(d));
      return [h("div.c-num", h("label", input, "명"), step(-5), step(-1), step(1), step(5))];
    },
    // v = [타워(0 A · 1 B), 층]
    quiz(p, pub, v, set) {
      const now = v ? v.slice() : [null, null];
      const input = h("input", { type: "number", inputMode: "numeric", min: 1, max: 99, value: now[1] == null ? "" : now[1], placeholder: "?", "aria-label": "층", oninput: (e) => { now[1] = e.target.value === "" ? null : Number(e.target.value); set(now.slice(), true); } });
      return [h("div.c-two", ...E.TOWERS.map((x, i) => opt(x + "타워", now[0] === i, () => { input.blur(); now[0] = i; set(now.slice()); }))), h("div.c-num", h("label", input, "층"))];
    },
    lava: (p, pub, v, set) => [h("div.c-five", ...E.LAVA.map((x, i) => opt(String(x), v === i + 1, () => set(i + 1), "점")))],
    cave: (p, pub, v, set) => [h("div.c-floors", ...[1, 2, 3, 4, 5].map((x) => opt(x + "층", v === x, () => set(x), x * 10 + "점")))],
    values: (p, pub, v, set) => order(pub.data.items, v || [], set),
    island: (p, pub, v, set) => { const now = v || []; return [h("div.c-two", ...pub.data.items.map((x, i) => opt(x, now.includes(i), () => (now.includes(i) ? set(now.filter((y) => y !== i)) : now.length < 3 ? set([...now, i]) : p.ctx.toast("3개까지 고를 수 있어요. 하나를 눌러 빼 주세요")), null, ".small")))]; },
    excuse(p, pub, v, set) {
      const chips = h("div.c-words"), left = h("span"), paint = (t) => { chips.replaceChildren(...pub.data.words.map((w) => h("b" + (t.includes(w) ? ".on" : ""), (t.includes(w) ? "✓ " : "") + w)), left); left.textContent = t.length + " / 80"; };
      const area = h("textarea", { rows: 4, maxLength: 80, placeholder: "예: 사실은 " + pub.data.words[0] + "가…", "aria-label": "변명 한 문장", oninput: (e) => { const t = e.target.value.replace(/\n/g, " "); set(t, true); paint(t); } });
      area.value = v || "";
      paint(v || "");
      return [area, chips];
    },
    case: (p, pub, v, set) => { const [a, b] = v || [null, null]; return [h("h3", "범인은?"), h("div.c-two", ...pub.data.people.map((x, i) => opt(x, a === i, () => set([i, b]), null, ".small"))), h("h3", "사라진 곳은?"), h("div.c-two", ...pub.data.floors.map((x, i) => opt(i + 1 + "층 " + x, b === i, () => set([a, i]), null, ".small")))]; },
    nego: (p, pub, v, set) => [h("div.c-two", opt("🤝 나누기", v === "share", () => set("share"), "모두 나누면 30점씩"), opt("💰 독차지", v === "steal", () => set("steal"), "혼자만 하면 50점"))],
  };
  // 누른 차례대로 1위부터 정합니다
  function order(items, v, set) {
    return [h("div.c-order", ...items.map((x, i) => { const at = v.indexOf(i); return h("button", { type: "button", "aria-pressed": String(at >= 0), onclick: () => set(at >= 0 ? v.filter((y) => y !== i) : [...v, i]) }, h("i", at >= 0 ? at + 1 + "위" : "–"), h("b", x)); })), h("p.c-sub", v.length < 5 ? "중요한 것부터 차례로 눌러 주세요. 다시 누르면 빠져요." : "순서가 다 정해졌어요!")];
  }
  function question(pub, m) {
    const d = pub.data;
    if (m.id === "hundred") return [h("p.c-sub", pub.practice ? "100명 가운데" : "설문에 답한 " + d.n + "명 가운데"), h("div.c-title", "“" + d.question + "”\n모두 몇 명일까요?")];
    if (m.id === "quiz") return [h("div.c-title", d.question), h("p.c-sub", "하나만 맞으면 25점, 둘 다 맞으면 50점!")];
    if (m.id === "excuse") return [h("p.c-sub", "이런! " + d.situation + "."), h("div.c-title", "'" + d.words.join("', '") + "'를 넣어\n변명해 보세요")];
    if (m.id === "lava") return [h("div.c-title", m.ask), h("p.c-sub", d.limit + "개 조 이상이 고른 다리는 무너져 0점!")];
    if (m.id === "nego") return null;
    return [h("div.c-title", m.ask), h("p.c-sub", m.rule)];
  }
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  // 답을 고르고 내는 상자. alt: 능력으로 내는 두 번째 답
  function answerBox(p, pub, me, m, alt) {
    const quiz = m.id === "quiz", pack = (x) => (quiz && x ? E.quizJoin(x) : x);
    const slot = alt ? "alt" : "v", saved = (alt ? me.alt : me.answer) || null, v = slot in p.form ? p.form[slot] : saved ? (quiz ? E.quizSplit(saved.v) : saved.v) : null;
    const set = (x, quiet) => { p.form[slot] = x; if (!quiet) draw(p); };
    const full = (x) => E.validAnswer(m.id, { v: x }, { excuse: pub.data }, pub.data.n);
    const text = quiz || m.id === "hundred" || m.id === "excuse", done = saved && same(saved.v, pack(v));
    return box(alt ? h("h3", "⚗️ " + skill(me.crew.find((x) => x.now === 1).sign).name + ": 두 번째 답") : question(pub, m), alt ? h("p.c-sub", "두 답 가운데 점수가 높은 쪽을 받아요.") : null, ...EDIT[m.id](p, pub, v, set),
      h("button.c-gold", { type: "button", disabled: p.busy || (!text && (done || !full(v))), onclick: () => {
        const x = pack(slot in p.form ? p.form[slot] : v);
        if (!full(x)) return p.ctx.toast(m.id === "excuse" ? "두 단어를 모두 넣어 한 문장으로 적어 주세요" : quiz ? "타워를 고르고, 층을 1~99 사이 숫자로 적어 주세요" : m.id === "hundred" ? "0~" + pub.data.n + " 사이 숫자를 적어 주세요" : "답을 골라 주세요");
        act(p, pub, "answer", { p_data: { v: x }, p_alt: !!alt }, () => { delete p.form[slot]; if (!alt && pub.phase === "SKILL") p.form.own = true; });
      } }, p.busy ? "보내는 중…" : done ? "✓ 제출 완료" : saved ? "바꿔서 다시 제출" : "제출하기"),
      saved ? h("p.c-sub", (picked(me, pub) ? "🎲 회의 때 답을 내지 않아 무작위로 골랐어요.\n" : "") + "제출한 답: " + E.answerText(m.id, saved, contentOf(pub)) + "\n마감 전까지 바꿀 수 있어요.") : null);
  }
  // 자동으로 고른 답인가. 능력 시간에 직접 고쳐 냈으면 아닙니다
  const picked = (me, pub) => (pub.auto || []).includes(me.team_no) && !P.form.own;
  // 화면에 받은 문제로 답을 글로 바꿉니다
  const contentOf = (pub) => ({ values: pub.data, island: pub.data, case: { pick: Math.max(0, E.CASES.findIndex((c) => c.title === pub.data.title)) } });
  const waitBox = (p, pub, me, m, note) => box(...[].concat(question(pub, m) || []), m.id === "island" ? h("div.c-tags", ...pub.data.items.map((x) => h("span", x))) : null, h("div.c-state" + (me.sent ? ".on" : ""), me.sent ? "● 제출 완료" + (me.answer ? ": " + E.answerText(m.id, me.answer, contentOf(pub)) : "") : "○ 아직 제출하지 않았어요"), h("p.c-sub", note + (pub.autoOn && !me.sent ? "\n시간 안에 내지 않으면 무작위로 정해져요." : "")));
  const over = (me, pub, m) => say("시간이 다 됐어요", picked(me, pub) ? "답을 내지 않아서 무작위로 골랐어요. 🎲" + (me.answer ? "\n" + E.answerText(m.id, me.answer, contentOf(pub)) : "") : me.answer ? "우리 조 답: " + E.answerText(m.id, me.answer, contentOf(pub)) : me.sent ? "우리 조 답을 냈어요." : pub.autoOn ? "답을 내지 않아서\n무작위로 골라 드려요. 🎲" : "제출한 답이 없어요.");

  const PLAY = {
    basic(p, pub, me, is, m) {
      const nego = m.id === "nego" ? negoBox(pub, me) : null;
      if (!is.open) return [nego, over(me, pub, m)];
      return me.role ? [nego, answerBox(p, pub, me, m)] : [nego, waitBox(p, pub, me, m, "조원과 의논하면 출전자가 제출해요.")];
    },
    values(p, pub, me, is, m) {
      if (!is.open) return [over(me, pub, m)];
      if (me.role === 1) {
        if (me.sent) return [say("조원이 답을 냈어요!", "과연 내 마음을 맞혔을까요?\n결과가 나올 때까지 비밀이에요.")];
        if (pub.phase === "SKILL") return [say("조원이 아직 답을 고르고 있어요", "순위는 비밀이에요. 힌트를 주면 안 돼요!")];
        const v = p.form.rank || me.rank || [], kept = me.rank && same(me.rank, v);
        return [box(h("div.c-title", "나에게 중요한\n순서는?"), h("p.c-sub", "솔직하게, 화면은 가리고! 힌트를 주면 안 돼요."), ...order(pub.data.items, v, (x) => { p.form.rank = x; draw(p); }),
          h("button.c-gold", { type: "button", disabled: v.length < 5 || kept || p.busy, onclick: () => act(p, pub, "rank", { p_rank: v }, () => { delete p.form.rank; }) }, p.busy ? "보내는 중…" : kept ? "✓ 비밀 순위 저장됨" : "비밀 순위 정하기"))];
      }
      if (!me.ranked && pub.phase === "SKILL") return [say("출전자가 순위를 정하지 않았어요", "이번 라운드는 답을 낼 수 없어요.")];
      if (!me.ranked) return [say("출전자가 순위를 정하는 중", "그동안 출전자가 뭘 중요하게 여길지\n조원끼리 이야기해 보세요!"), box(h("div.c-tags", ...pub.data.items.map((x) => h("span", x))))];
      return [answerBox(p, pub, me, m), h("p.c-sub.center", "출전자를 뺀 조원 가운데 한 명이 대표로 내면 돼요.")];
    },
    case(p, pub, me, is, m) {
      const d = pub.data, clues = me.clues || [];
      const mine = h("div.cc.left.c-clue", h("h3", "🔎 나만 아는 단서"), ...(clues.length ? clues.map((x) => h("p", x)) : [h("p.c-sub", "나에게 온 단서가 없어요. 조원의 단서를 정리해 주세요!")]), h("p.c-sub", "화면은 보여 주지 말고 말로만 알려 주세요."));
      const facts = h("div.cc.left", h("h3", d.title), h("p.c-sub", "다섯 사람이 다섯 층에 한 명씩, 물건도 하나씩 들고 있었어요. " + E.josa(d.snack, "이", "가") + " 사라진 층에 있던 사람이 범인!"), d.hint ? h("div.c-state.on", "💡 " + d.hint) : null, memo(p, d));
      return [pub.phase === "MEET" ? mine : null, facts, !is.open ? over(me, pub, m) : me.role ? answerBox(p, pub, me, m) : waitBox(p, pub, me, m, "추리가 끝나면 출전자가 범인과 장소를 지목해요.")];
    },
  };
  // 내 휴대폰에만 남는 추리 메모
  function memo(p, d) {
    const f = p.form.memo || (p.form.memo = {});
    const sel = (k, label, list) => h("select", { "aria-label": label, onchange: (e) => { f[k] = e.target.value; e.target.blur(); } }, h("option", { value: "" }, "–"), ...list.map((x) => h("option", { value: x, selected: f[k] === x }, x)));
    return h("div.c-memo", h("div", h("span", "추리 메모"), h("span", "사람"), h("span", "물건")), ...d.floors.map((x, i) => i).reverse().map((i) => h("div", h("b", i + 1 + "층 " + d.floors[i]), sel("p" + i, i + 1 + "층 사람", d.people), sel("i" + i, i + 1 + "층 물건", d.items))));
  }
  function negoBox(pub, me) {
    const g = (pub.data.groups.find((x) => x.includes(me.team_no)) || []).filter((x) => x !== me.team_no).map((x) => nameOf(pub, x));
    return box(h("div.c-round", "눈치싸움 상대"), h("div.c-title", g.join(" · ") || "없음"), h("div.c-pay", h("div", h("b", "모두 나누기"), h("span", "30점씩")), h("div", h("b", "한 조만 독차지"), h("span", "그 조 50점, 나머지 0점")), h("div", h("b", "둘 이상 독차지"), h("span", "모두 0점"))),
      h("p.c-sub", "자리에서 움직이지 않고 눈치로만 겨뤄요. 상대 조가 나눌지 독차지할지 짐작해서 조원과 정하세요. 우리 조의 선택은 끝까지 비밀!"));
  }
  // 다른 조를 지목하는 능력. 마감 전까지 몇 번이든 바꿀 수 있습니다.
  const aimed = (pub, me) => (me.aim == null ? null : nameOf(pub, me.aim));
  const skillHead = (cap, s) => h("div.c-mini", face(cap.sign), h("div", h("b", "능력 · " + s.name), h("span", s.text)));
  function aimBox(p, pub, me, is, cap, s) {
    const who = aimed(pub, me);
    if (me.role !== 1 || !is.open) return box(skillHead(cap, s), h("div.c-state" + (who ? ".on" : ""), who ? "◎ " + who + " 지목" : is.open ? "출전자가 어느 조를 지목할까요? 함께 의논해 주세요" : "아무 조도 지목하지 않았어요"));
    return box(skillHead(cap, s), h("div.c-tags.btns", ...pub.playing.filter((x) => x !== me.team_no).map((x) => h("button", { type: "button", disabled: p.busy, "aria-pressed": String(me.aim === x), onclick: () => act(p, pub, "skill", { p_team: x, p_a: null, p_b: null }) }, nameOf(pub, x)))),
      h("div.c-state" + (who ? ".on" : ""), who ? "◎ " + who + " 지목 완료 (마감 전까지 바꿀 수 있어요)" : "지목할 조를 눌러 주세요. 안 누르면 능력을 못 써요!"));
  }
  // 회의 시간에는 문제만 풉니다. 서버(admin 함수)가 예전 것이라 능력 시간이 없는 미션이 있으면(split 없음) 회의하면서 씁니다.
  function meetSkill(p, pub, me, is, cap) {
    const s = skill(cap.sign);
    if (pub.split || missionOf(pub).info) return pub.practice ? null : h("p.c-sub.center", "지금은 문제만 풀어요. 능력은 다음 ‘능력 시간’에 써요!");
    return s.aim ? aimBox(p, pub, me, is, cap, s) : s.own ? box(skillHead(cap, s)) : null;
  }
  function skillBox(p, pub, me, is, m, cap) {
    const s = skill(cap.sign), f = p.form, use = (a) => act(p, pub, "skill", Object.assign({ p_team: null, p_a: null, p_b: null }, a), () => { delete f.pair; });
    if (s.aim) return aimBox(p, pub, me, is, cap, s);
    const head = [skillHead(cap, s)];
    if (me.info) return box(...head, h("div.c-info", me.info), h("p.c-sub", "회의가 끝난 순간의 답이에요. 그 뒤에 바뀌었을 수도 있어요!"));
    if (s.info && !m.info) return box(...head, h("p.c-sub", "이번 미션에서는 쓸 수 없는 능력이에요."));
    if (!s.info) return box(...head, h("p.c-sub", s.own ? "진행자의 안내에 따라 써 주세요." : "이 능력은 점수를 계산할 때 저절로 적용돼요."));
    if (me.role !== 1) return box(...head, h("p.c-sub", "출전자가 능력을 쓸 수 있어요. 함께 의논해 주세요!"));
    if (!is.open) return box(...head);
    if (s.fx === "alt") return answerBox(p, pub, me, m, true);
    if (s.fx === "danger") return box(...head, h("button.c-line", { type: "button", disabled: p.busy, onclick: () => use({}) }, "위험한 선택 보기"));
    if (s.fx === "spy") return box(...head, h("p.c-sub", "어느 조의 답을 볼까요? 한 번만 볼 수 있어요."), h("div.c-tags.btns", ...pub.playing.filter((x) => x !== me.team_no).map((x) => h("button", { type: "button", disabled: p.busy, onclick: () => use({ p_team: x }) }, nameOf(pub, x)))));
    const opts = E.options(m.id, pub.data.items), pair = f.pair || (opts.length === 2 ? [0, 1] : []);
    return box(...head, h("p.c-sub", "견줄 선택지 2개를 골라 주세요."), h("div.c-tags.btns", ...opts.map((x, i) => h("button", { type: "button", "aria-pressed": String(pair.includes(i)), onclick: () => { f.pair = pair.includes(i) ? pair.filter((y) => y !== i) : [...pair, i].slice(-2); draw(p); } }, x))),
      h("button.c-line", { type: "button", disabled: pair.length !== 2 || p.busy, onclick: () => use({ p_a: pair[0], p_b: pair[1] }) }, "어느 쪽이 더 몰렸나 보기"));
  }

  // ═════════════ 발표 화면 ═════════════
  let V = null;
  const screen = {
    mount(el, ctx) {
      theme(true);
      best = Infinity;
      const mine = (V = { el, ctx, alive: true, board: null, sig: null, timers: [], beeped: null });
      mine.sound = makeSound(el);
      mine.body = h("div.cs");
      el.append(mine.body, mine.sound.hint);
      const load = async () => {
        const sent = Date.now();
        try { const b = await ctx.rpc("wc_starcrew_board"); if (!mine.alive) return; sync(b.now, sent); mine.board = b; paint(mine); } catch (e) { /* 다음에 다시 */ }
      };
      mine.room = WS.rooms(load);
      load();
      mine.timers.push(setInterval(load, 2000), setInterval(() => beat(mine), 200));
    },
    update() { paint(V); },
    unmount() { V.alive = false; V.room.set([]); V.timers.forEach(clearInterval); clearTimeout(V.later); (V.fx || []).forEach(clearTimeout); V.sound.close(); theme(false); },
  };
  function beat(v) {
    const pub = pubOf(v.ctx), t = v.body.querySelector("[data-timer]");
    if (!pub || !t) return;
    const ms = remain(pub), s = Math.ceil(ms / 1000);
    t.textContent = clock(ms);
    t.classList.toggle("soon", ms <= 10000);
    if (pub.left == null && s !== v.beeped && s <= 5 && s >= 0 && ms > -900) { v.beeped = s; v.sound.play(s ? "tick" : "end"); }
  }
  // 장면은 바뀔 때만 새로 그리고(연출이 처음부터 다시 돌지 않게), 숫자는 그때그때 고칩니다.
  function paint(v) {
    const pub = pubOf(v.ctx);
    if (v.room) v.room.set(pub ? pub.teams.map((t) => "t" + t.no) : []);
    v.sound.on = !!pub && pub.sound;
    if (pub) skills = pub.skills;
    const sig = pub ? JSON.stringify([pub.run, pub.phase, roundKey(pub), pub.plan, pub.data, pub.at, pub.fire, pub.show, pub.award, pub.teams, pub.phase === "RESULTS" ? pub.awards : 0, pub.phase === "GUIDE" ? pub.skills : 0]) : "none";
    if (sig !== v.sig) {
      const before = v.pub;
      v.sig = sig;
      v.pub = pub;
      v.live = null;
      v.beeped = null;
      clearTimeout(v.later);
      (v.fx || []).forEach(clearTimeout);
      v.body.className = "cs p-" + (pub ? pub.phase.toLowerCase() : "none");
      v.body.replaceChildren(...(pub ? SHOW[pub.phase](v, pub, before) : [h("div.cs-title", "별자리 원정대")]).filter(Boolean));
      if (pub && pub.run === "rehearsal") v.body.append(h("div.cs-test", "리허설"));
    }
    if (v.live && v.board) v.live(v.board, pub);
  }
  // 조마다 한 칸. set(b) 가 출전자 얼굴과 글자를 고칩니다.
  function teamCells(pub, text) {
    const cells = {}, list = pub.playing ? pub.teams.filter((t) => pub.playing.includes(t.no)) : pub.teams;
    const el = h("div.cs-teams" + (list.length > 14 ? ".many" : ""), ...list.map((t) => { const c = (cells[t.no] = h("div.cs-team", h("i"), h("span", t.name), h("b"))); return c; }));
    return { el, set(b) { b.teams.forEach((t) => {
      const c = cells[t.no];
      if (!c) return;
      if (c.sign !== t.cap) { c.sign = t.cap; c.firstChild.replaceChildren(...(t.cap == null ? [] : [face(t.cap)])); }
      const [word, on] = text(t);
      c.lastChild.textContent = word === "제출" && list.length > 14 ? "✓" : word;
      c.classList.toggle("on", !!on);
    }); } };
  }
  const tags = (pub) => { const m = missionOf(pub); return h("div.cs-tags", h("span.cs-tag", pub.practice ? "점수는 남지 않아요" : pub.round + " / " + pub.rounds + " 라운드"), h("span.cs-tag.gold", m.icon + " " + m.name)); };
  const chips = (list) => h("div.cs-chips", ...list.map((x) => h("div" + (x.cls || ""), h("b", x.t), x.s ? h("span", x.s) : null)));
  // 문제 그림
  function problem(pub) {
    const d = pub.data;
    switch (missionOf(pub).id) {
      case "quiz": return [h("div.cs-q.small", d.question), chips(E.TOWERS.map((x) => ({ t: x + "타워" })).concat({ t: "? 층" })), h("div.cs-text", "타워는 고르고, 층은 숫자로 적어 주세요 · 하나만 맞으면 25점, 둘 다 맞으면 50점")];
      case "hundred": return [h("div.cs-q", "“" + d.question + "”"), h("div.cs-text", (pub.practice ? "" : "설문에 답한 ") + d.n + "명 가운데 몇 명일까요?")];
      case "lava": return [h("div.cs-q.small", "어느 다리로 건널까요?"), chips(E.LAVA.map((x) => ({ t: x + "점", cls: ".lava" }))), h("div.cs-text", d.limit + "개 조 이상이 고른 다리는 무너져 0점!")];
      case "values": return [h("div.cs-q.small", "우리 출전자에게 중요한 순서는?"), chips(d.items.map((x) => ({ t: x }))), h("div.cs-text", "출전자는 힌트 금지! 맞은 순위 하나에 10점")];
      case "island": return [h("div.cs-q.small", "무인도에 가져갈 물건 3개는?"), chips(d.items.map((x) => ({ t: x }))), h("div.cs-text", "다른 조도 많이 고른 물건일수록 높은 점수")];
      case "excuse": return [h("div.cs-text.big", "이런! " + d.situation), h("div.cs-q", "‘" + d.words.join("’ + ‘") + "’"), h("div.cs-text", "두 단어를 모두 넣어 한 문장으로 변명하세요")];
      case "cave": return [h("div.cs-q.small", "몇 층까지 내려갈까요?"), chips([1, 2, 3, 4, 5].map((x) => ({ t: x + "층", s: x * 10 + "점" }))), h("div.cs-text", "가장 깊이 내려간 조들은 0점! 단, 5층에 간 조가 3곳 이하면 그 조들만 50점, 나머지는 0점")];
      case "case": return [h("div.cs-case", h("div", h("h3", "용의자"), ...d.people.map((x) => h("span", x))), h("div", h("h3", "들고 있던 물건"), ...d.items.map((x) => h("span", x))), h("div", h("h3", "건물"), ...d.floors.map((x, i) => h("span", i + 1 + "층 " + x)).reverse())),
        h("div.cs-text", d.hint ? "💡 힌트: " + d.hint : "다섯 층에 한 명씩, 물건도 하나씩! " + E.josa(d.snack, "이", "가") + " 사라진 층에 있던 사람이 범인입니다")];
      default: return [h("div.cs-pairs", ...d.groups.map((g) => h("div", g.map((x) => nameOf(pub, x)).join("  👀  ")))), h("div.cs-text", "모두 나누기 30점씩 · 혼자 독차지 50점 · 둘 이상 독차지 0점"), h("div.cs-text", "자리에서 움직이지 않고, 눈치로만 정해요!")];
    }
  }
  function summary(pub) {
    const s = pub.show, d = pub.data;
    switch (missionOf(pub).id) {
      case "quiz": return h("div.cs-q.small", "정답은 ", h("em", s.answer), " · 둘 다 맞힌 조 " + s.both + "곳, 하나만 맞힌 조 " + s.one + "곳");
      case "hundred": return h("div.cs-q.small", "“" + d.question + "” ", h("em", s.truth + "명"), " / " + s.n + "명");
      case "lava": return chips(E.LAVA.map((x, i) => ({ t: x + "점", s: s.counts[i] >= s.limit ? s.counts[i] + "개 조 · 붕괴!" : s.counts[i] + "개 조", cls: s.counts[i] >= s.limit ? ".bad" : "" })));
      case "cave": if (s.win) return chips(s.counts.map((n, i) => ({ t: i + 1 + "층", s: n + "개 조" + (!n ? "" : i === 4 ? " · 50점!" : " · 0점"), cls: !n ? "" : i === 4 ? ".hot" : ".bad" })));
      { const top = 4 - s.counts.slice().reverse().findIndex((x) => x > 0); return chips(s.counts.map((n, i) => ({ t: i + 1 + "층", s: n + "개 조" + (n && i === top ? " · 0점!" : ""), cls: n && i === top ? ".bad" : "" }))); }
      case "island": { const top = Math.max(...s.counts); return chips(d.items.map((x, i) => ({ t: x, s: s.counts[i] + "개 조", cls: top && s.counts[i] === top ? ".hot" : "" }))); }
      case "case": return h("div.cs-q.small", "범인은 ", h("em", s.answer), " · 완벽히 맞힌 조 " + s.right + "곳");
      case "nego": return h("div.cs-q.small", "나누기 ", h("em", s.share + "개 조"), " · 독차지 ", h("em", s.steal + "개 조"));
      case "excuse": return h("div.cs-lines", ...(s.lines.length ? s.lines.map((x, i) => h("div" + (i ? "" : ".top"), h("b", "“" + x.text + "”"), h("span", x.team + " · " + x.votes + "표"))) : [h("div", "제출된 변명이 없어요")]));
      default: return h("div.cs-q.small", "조원들은 출전자의 마음을 얼마나 알고 있었을까요?");
    }
  }

  // ── 능력 연출 ──
  const EMOJI = { duel: "⚔️", steal: "🪝", swap: "🔀", share: "⚖️", ally: "🤝", copy: "🪞", bet: "🔮", shield: "🛡️", floor: "🧱", baton: "📣", top: "👑", comfort: "🌱", neighbor: "💛", plus: "✨", gamble: "🎯" };
  const sayAct = (pub, a, count) => [h("i.cs-count", count), face(a.sign), h("div", h("span", nameOf(pub, a.no) + (a.fx === "baton" ? " 지난 출전자의 " : "의 ") + "능력 "), h("b", (EMOJI[a.fx] || "✨") + " " + a.sk)), h("strong", a.t + (/[!?요]$/.test(a.t) ? "" : "!"))];
  // 한 능력: 알림 → 움직임(20%) → 점수 반영(66%)
  function playAct(v, wrap, rows, a, time, land) {
    const A = rows[a.no], T = a.to != null && a.to !== a.no ? rows[a.to] : null, later = (ms, fn) => v.fx.push(setTimeout(() => { if (wrap.isConnected) fn(); }, ms));
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches, D = time * 0.46, start = time * 0.2;
    A.el.classList.add("hot");
    if (T) T.el.classList.add("hot");
    v.sound.play("cast");
    // 화면 크기에 맞춰 줄어든 비율을 되돌려 위치를 잽니다
    const spot = (el) => { const w = wrap.getBoundingClientRect(), k = w.width / wrap.offsetWidth, r = el.getBoundingClientRect(); return { x: (r.left + r.width / 2 - w.left) / k, y: (r.top + r.height / 2 - w.top) / k }; };
    const own = (w) => signed(w.r.dec + w.skill); // 앞의 능력까지 반영된 지금 점수
    const mid = (p, q) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
    // path: [[위치, 언제(0~1), 크기, 투명도]]
    const fly = (what, path, ms, cls) => {
      const el = typeof what === "string" ? h("b.cs-fly" + (cls || ""), what) : h("b.cs-fly.face", what);
      wrap.append(el);
      el.animate(path.map(([p, offset, scale, opacity]) => ({ offset, opacity: opacity == null ? 1 : opacity, transform: "translate(" + p.x + "px," + p.y + "px) translate(-50%,-50%) scale(" + (scale || 1) + ")", easing: "ease-in-out" })), { duration: ms, fill: "both" });
      later(ms, () => el.remove());
      return el;
    };
    // 두 곳 사이를 휘어서 오갑니다. bend: 휘는 쪽
    const arc = (p, q, bend) => { const m = mid(p, q), L = Math.hypot(q.x - p.x, q.y - p.y) || 1, b = bend * Math.min(150, 50 + L * 0.2); return [[p, 0, 1], [{ x: m.x + (q.y - p.y) / L * b, y: m.y - (q.x - p.x) / L * b }, 0.5, 1.45], [q, 1, 1]]; };
    const burst = (what, p, ms, cls) => fly(what, [[p, 0, 0.3, 0], [p, 0.3, 1.5], [p, 0.75, 1.25], [p, 1, 1.1, 0]], ms, ".big" + (cls || ""));
    const away = (...list) => { list.forEach((x) => x.el.classList.add("away")); };
    if (!still) later(start, () => {
      const p = spot(A.p), q = T && spot(T.p), icon = EMOJI[a.fx] || "✨", gain = (a.ch.find(([no]) => no === a.no) || [0, 0])[1];
      if (a.stop) { fly(icon, [[p, 0, 1], [q, 0.55, 1.4], [mid(p, q), 0.8, 1.1], [mid(p, q), 1, 0.6, 0]], D * 1.3, ".big"); later(D * 0.55, () => { burst("🛡️", q, D * 1.1); v.sound.play("block"); }); }
      else if (!T) burst(icon, p, D * 1.1);
      else if (a.fx === "swap") { away(A, T); fly(own(A), arc(p, q, 1), D); fly(own(T), arc(q, p, 1), D); }
      else if (a.fx === "share") {
        const m = mid(p, q), one = fly(own(A), [[p, 0], [m, 0.42, 1.3], [m, 0.58, 1.3], [p, 1]], D), two = fly(own(T), [[q, 0], [m, 0.42, 1.3], [m, 0.58, 1.3], [q, 1]], D);
        away(A, T);
        burst(icon, { x: m.x, y: m.y - 74 }, D);
        later(D * 0.5, () => { [[one, A], [two, T]].forEach(([el, w]) => { el.textContent = signed(w.r.dec + w.skill + (a.ch.find(([no]) => no === w.r.no) || [0, 0])[1]); }); });
      } else if (a.fx === "copy") fly(own(T), arc(q, p, 1), D, ".ghost");
      else if (a.fx === "duel") {
        const f = spot(A.el.firstChild), g = spot(T.el.firstChild), m = mid(f, g), side = f.x === g.x ? 0 : 50, up = side ? 0 : 50, c = (s) => ({ x: m.x + s * side * Math.sign(f.x - g.x), y: m.y + s * up * Math.sign(f.y - g.y) });
        fly(A.el.firstChild.cloneNode(), [[f, 0], [c(1), 0.4, 1.7], [c(2.2), 0.55, 1.6], [c(1), 0.68, 1.8], [f, 1]], D);
        fly(T.el.firstChild.cloneNode(), [[g, 0], [c(-1), 0.4, 1.7], [c(-2.2), 0.55, 1.6], [c(-1), 0.68, 1.8], [g, 1]], D);
        later(D * 0.36, () => burst(icon, m, D * 0.6));
      } else if (a.fx === "ally") { const m = mid(p, q); fly("💛", [[p, 0], [m, 0.5, 1.2], [m, 1, 0.5, 0]], D); fly("💛", [[q, 0], [m, 0.5, 1.2], [m, 1, 0.5, 0]], D); later(D * 0.4, () => burst(icon, m, D * 0.8)); }
      else if (a.fx === "neighbor") fly(icon, arc(q, p, 1), D, ".big");
      else { fly(icon, arc(p, q, 1), D * 0.48, ".big"); later(D * 0.5, () => fly(a.fx === "bet" ? "👑" : signed(gain), arc(q, p, 1), D * 0.5, a.fx === "bet" ? ".big" : "")); } // 가로채기, 1등 예언
    });
    later(still ? start : start + D, () => { [A, T].forEach((w) => w && w.el.classList.remove("away")); land(); if (!a.stop) v.sound.play("land"); });
  }

  const coach = (pub) => (pub.practice ? h("div.cs-eyebrow", COACH[pub.phase][0]) : null);
  const SHOW = {
    LOBBY(v, pub) {
      const tile = h("div.qr-tile");
      try { tile.innerHTML = WS.qrSvg(WS.joinUrl()); } catch (e) { tile.textContent = "QR을 만들지 못했어요"; }
      const nums = E.SIGNS.map(() => h("em")), T = teamCells(pub, (t) => [t.ready + "/" + t.total, t.ready === t.total]), sum = h("div.cs-sum");
      v.live = (b) => {
        T.set({ teams: b.teams.map((t) => ({ ...t, cap: null })) });
        b.signs.forEach((n, i) => { nums[i].textContent = n + "명"; nums[i].parentNode.classList.toggle("zero", !n); });
        sum.textContent = "입장 " + b.teams.reduce((a, t) => a + t.ready, 0) + " / " + b.teams.reduce((a, t) => a + t.total, 0) + "명" + (pub.survey ? " · 설문 " + b.surveyed + "명" : "");
      };
      return [h("div.cs-lobby", h("div.cs-qr", tile, h("div.cs-addr", WS.joinUrl().replace(/^https?:\/\//, "").replace(/\/$/, "")), sum),
        h("div", h("div.cs-title", "별자리 원정대"), h("div.cs-cast", ...E.SIGNS.map((s, i) => h("div", face(i), h("b", s.name), nums[i]))))), T.el];
    },
    INTRO: (v, pub) => [h("div.cs-intro", h("div", h("div.cs-title.mid", "나는 어떤 별자리일까요?"), h("div.cs-text", "① 이름과 별자리  ② 키워드가 나와 ", h("b.gold", "맞다 · 아니다"), "  ③ 그렇게 생각한 사례 하나")), h("div.cs-timer", { "data-timer": "1" }, clock(remain(pub)))),
      h("div.cs-traits", ...E.SIGNS.map((s, i) => h("div", face(i), h("b", s.name), h("em", s.title), h("div", ...E.TRAITS[i].flatMap((w, k) => (k === 2 ? [h("i"), h("span", w)] : [h("span", w)])))))),
      h("div.cs-eyebrow", "“‘추진력’은 저와 맞아요. 어제도 점심 메뉴를 3초 만에 골랐거든요!”")],
    GUIDE: () => [h("div.cs-title.mid", "출전자의 별자리 능력으로 점수가 바뀌어요"),
      h("div.cs-sumrow", h("span", h("b", "문제 점수"), " 최대 50점"), h("i", "+"), h("span", h("b", "능력 점수"), " 출전자의 능력"), h("i", "="), h("span", h("b", "라운드 점수"), " 예) 30 + 10 = 40점")),
      h("div.cs-skills", ...E.SIGNS.map((s, i) => { const k = skill(i); return h("div", face(i), h("div", h("small", s.name + " · " + KIND(k)[0]), h("b", k.name)), h("p", k.text), k.gain ? h("em", k.gain) : null); })),
      h("div.cs-kinds", h("span", h("b", "◎ 지목"), " 다른 조를 골라서 써요"), h("span", h("b", "💡 정보"), " 힌트를 보고 답을 고쳐요"), h("span", h("b", "⚡ 자동"), " 조건이 맞으면 저절로"), h("span", "점수를 빼앗겨도 0점 아래로는 안 내려가요"))],
    RULES: (v, pub) => [h("div.cs-title.mid", "누가 어떤 미션에 나갈까요?"), h("div.cs-board", { style: "--cols:" + (pub.plan.length < 4 ? pub.plan.length : Math.ceil(pub.plan.length / 2)) }, ...pub.plan.map((id, i) => { const m = E.mission(id); return h("div", h("i", String(i + 1)), h("span", m.icon), h("b", m.name)); })),
      h("div.cs-sumrow", h("span", h("b", "문제 점수"), " 최대 50점"), h("i", "+"), h("span", h("b", "능력 점수"), " 출전자의 별자리 능력")),
      h("div.cs-text", "라운드마다 한 명이 출전자로! 모두 한 번씩 나갑니다")],
    BRIEF(v, pub, before) {
      if (before && roundKey(before) !== roundKey(pub)) v.sound.play("flip");
      const m = missionOf(pub), T = teamCells(pub, (t) => [t.cap == null ? "" : "✓", t.cap != null]);
      v.live = (b) => T.set(b);
      return [h("div.cs-brief", h("div.cs-emoji", m.icon), h("div", tags(pub), h("div.cs-title", m.name), h("div.cs-text.big", m.ask), h("div.cs-text", m.rule))), h("div.cs-eyebrow", pub.practice ? COACH.BRIEF[0] : "이번 출전자는 휴대폰에서 “이번 출전자는 나!”"), T.el];
    },
    MEET(v, pub) {
      const T = teamCells(pub, (t) => [t.sent ? "제출" : "", t.sent]);
      v.live = (b) => T.set(b);
      return [tags(pub), h("div.cs-timer", { "data-timer": "1" }, clock(remain(pub))), ...problem(pub), coach(pub), T.el];
    },
    SKILL(v, pub) {
      const T = teamCells(pub, (t) => [t.sent ? "제출" : "", t.sent]);
      v.live = (b) => T.set(b);
      return [tags(pub), h("div.cs-title", "✨ 능력 시간"), h("div.cs-timer.huge", { "data-timer": "1" }, clock(remain(pub))), h("div.cs-text.big", "출전자는 능력을 쓰고, 마지막으로 답을 고칠 수 있어요"), coach(pub), T.el];
    },
    VOTE(v, pub) {
      const n = h("b");
      v.live = (b) => { n.textContent = b.voted + "명"; };
      return [tags(pub), h("div.cs-title", "가장 웃긴 변명에 투표하세요!"), h("div.cs-timer.huge", { "data-timer": "1" }, clock(remain(pub))), h("div.cs-text.big", "투표한 사람 ", n), h("div.cs-text", "다른 조의 변명을 끝까지 읽고 하나만 골라 주세요. 조 이름은 나오지 않아요")];
    },
    // 답 → 문제 점수 → 능력 하나씩 → 순위. 새로고침해도 서버 시각에 맞춰 이어집니다.
    REVEAL(v, pub) {
      const plan = E.revealPlan(pub.results, pub.pace, pub.at, pub.fire), rows = {}, wide = pub.results.length > 14; // 조가 많으면 표는 3칸씩, 순위는 아래쪽에
      const table = h("div.cs-table" + (wide ? "" : pub.results.length > 7 ? ".two" : ""), { style: "--rows:" + Math.ceil(pub.results.length / 3) }, ...pub.results.map((r) => {
        const sk = h("span.s3"), p = h("b.p.s2"), el = h("div.cs-line" + (r.dec > 0 ? ".ok" : ""), face(r.sign), h("span.n", nameOf(pub, r.no)),
          h("span.a", h("b.s1" + (r.text.length > 13 ? ".long" : ""), (r.auto ? "🎲 " : "") + r.text), h("small", h("span.s2", "문제 " + r.dec), sk)), p);
        rows[r.no] = { r, el, sk, p, skill: null };
        return el;
      }));
      const rank = h("div.cs-rank.s4", h("h3", pub.practice ? "연습 순위" : "누적 순위"), h("div" + (pub.ranking.length > 8 ? ".tight" : ""), ...pub.ranking.map((r) => h("div" + (r.rank === 1 ? ".top" : ""), h("i", String(r.rank)), h("span", r.name), h("b", String(r.score))))));
      const say = h("div.cs-say"), wrap = h("div.cs-steps" + (wide ? ".wide" : ""), h("div.cs-head", h("div.cs-show.s2", summary(pub)), say), h("div.cs-answer", table, rank));
      // 능력 n 개를 적용한 뒤의 점수. 끝에는 언제나 서버가 계산한 값을 그대로 씁니다.
      const after = [Object.fromEntries(pub.results.map((r) => [r.no, 0]))];
      plan.acts.forEach((x, i) => { const s = { ...after[i] }; x.ch.forEach(([no, d]) => { s[no] += d; }); after.push(s); });
      const show = (n, pop) => Object.values(rows).forEach((w) => {
        const skill = n < 0 ? w.r.skill : after[n][w.r.no], d = skill - w.skill, first = w.skill === null;
        if (!first && !d) return;
        w.skill = skill;
        w.sk.textContent = "능력 " + signed(skill);
        w.sk.classList.toggle("sk", !!skill);
        const total = n < 0 ? w.r.total : w.r.dec + skill;
        w.p.textContent = signed(total);
        w.p.classList.toggle("minus", total < 0);
        if (!pop || first) return;
        w.el.classList.add(d > 0 ? "gain" : "hurt");
        const tip = h("em.cs-tip" + (d < 0 ? ".minus" : ""), signed(d));
        w.el.append(tip);
        v.fx.push(setTimeout(() => tip.remove(), 1500));
      });
      const calm = () => { wrap.classList.remove("acting"); Object.values(rows).forEach((w) => { w.el.classList.remove("hot", "gain", "hurt", "away"); }); };
      v.fx = [];
      const step = () => {
        const t = now() - pub.at, { begin, each, end, acts } = plan;
        const n = t < 900 ? 0 : t < 2800 ? 1 : t < begin ? 2 : t < end ? 3 : 4, i = n === 3 ? Math.min(acts.length - 1, Math.floor((t - begin) / each)) : -1;
        if (n && n !== v.shown && n !== 3 && t < end + 1500) v.sound.play(n === 4 ? "good" : "tick");
        v.shown = n;
        wrap.dataset.step = n;
        let next = n === 0 ? 900 : n === 1 ? 2800 : n === 2 ? begin : begin + (i + 1) * each;
        if (n < 3) {
          show(0);
          if (n === 2 && begin === Infinity) return; // 진행자가 누르기를 기다립니다
        } else if (n === 4) { calm(); show(-1); return; }
        else if (i !== v.act) {
          v.act = i;
          calm();
          const late = t - begin - i * each;
          show(late < 500 ? i : i + 1);
          say.replaceChildren(...sayAct(pub, acts[i], i + 1 + " / " + acts.length));
          wrap.classList.add("acting");
          if (late < 500) playAct(v, wrap, rows, acts[i], each - late, () => show(i + 1, true));
        }
        v.later = setTimeout(step, Math.max(40, next - (now() - pub.at)));
      };
      v.shown = 0;
      v.act = -1;
      show(0);
      step();
      return [tags(pub), wrap, coach(pub)];
    },
    RESULTS(v, pub, before) {
      const n = pub.award, id = pub.awardList[n - 1], A = pub.awards;
      if (before && before.award !== n) v.sound.play("good");
      if (!n) return [h("div.cs-cast.row", ...E.SIGNS.map((s, i) => h("div", face(i)))), h("div.cs-title.huge", "시상식"), h("div.cs-text.big", "원정대 여러분, 수고하셨습니다!")];
      const head = h("div.cs-title", { captain: "👑 ", excuse: "🦆 ", team: "🏆 " }[id] + E.AWARD_NAMES[id]), list = A[id];
      if (id === "captain") return [head, h("div.cs-top" + (list.length > 4 ? ".many" : ""), ...(list.length ? list.slice(0, 12).map((r) => h("div" + (r.rank === 1 ? ".top" : ""), h("i", r.rank + "위"), face(r.sign), h("b", r.name), h("span", r.team + " · " + r.mission), h("em", r.score + "점"))) : [h("div.cs-text.big", "점수를 얻은 출전자가 없어요")])), list.length > 12 ? h("div.cs-text", "외 " + (list.length - 12) + "명") : null];
      if (id === "excuse") return [head, ...(list.length ? [h("div.cs-q", "“" + list[0].text + "”"), h("div.cs-text.big", list[0].team + " · " + list[0].votes + "표")] : [h("div.cs-text.big", "공개할 변명이 없어요")])];
      return [head, h("div.cs-final" + (list.length > 14 ? ".three" : list.length > 6 ? ".two" : ""), { style: "--rows:" + Math.ceil(list.length / 3) }, ...list.map((r) => h("div" + (r.rank === 1 ? ".top" : ""), h("i", r.rank + "위"), h("span", r.name), h("b", r.score + "점"))))];
    },
  };

  // 짧은 효과음. 파일 없이 만들어 저작권 문제가 없습니다. 브라우저 규칙상 화면을 한 번 눌러야 소리가 납니다.
  function makeSound() {
    const AC = window.AudioContext || window.webkitAudioContext;
    const hint = h("button.cs-sound", { type: "button", hidden: true }, "🔊 화면을 한 번 클릭하면 소리가 켜져요");
    let ac = null;
    try { ac = new AC(); } catch (e) { return { hint, play() {}, close() {}, on: false }; }
    const wake = () => ac.resume().then(check, () => {});
    const check = () => { hint.hidden = ac.state === "running" || !self.on; };
    const note = (f, at, len, vol, type) => {
      const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + at;
      o.type = type || "sine";
      o.frequency.value = f;
      g.gain.setValueAtTime(vol || 0.16, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + len);
      o.connect(g).connect(ac.destination);
      o.start(t);
      o.stop(t + len);
    };
    const SOUNDS = {
      tick: () => note(880, 0, 0.12), end: () => { note(330, 0, 0.35, 0.2, "triangle"); note(220, 0.18, 0.6, 0.2, "triangle"); },
      flip: () => [392, 523, 659, 784].forEach((f, i) => note(f, 0.5 + i * 0.09, 0.3)), good: () => [523, 659, 784, 1047].forEach((f, i) => note(f, i * 0.1, 0.5)),
      cast: () => [440, 660, 990].forEach((f, i) => note(f, i * 0.06, 0.22, 0.12, "triangle")), land: () => { note(784, 0, 0.3); note(1175, 0.07, 0.35); }, block: () => { note(180, 0, 0.3, 0.22, "square"); note(120, 0.08, 0.4, 0.2, "triangle"); },
    };
    const self = {
      hint, _on: false,
      get on() { return this._on; }, set on(v) { this._on = v; check(); },
      play(name) { if (this._on && ac.state === "running") SOUNDS[name](); },
      close() { removeEventListener("pointerdown", wake); ac.close().catch(() => {}); },
    };
    addEventListener("pointerdown", wake);
    return self;
  }

  WS.register("starcrew", { phone, screen, admin: window.StarcrewAdmin || null, demoApi: window.StarcrewDemo, onRoster: window.StarcrewAdmin && window.StarcrewAdmin.onRoster });
  if (WS.demo) window.WSDemo.api("starcrew_view");
})();
