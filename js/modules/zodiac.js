// zodiac: 아이스브레이킹 「별자리 탐정」의 휴대폰 화면과 발표 화면
//   규칙 zodiac-engine.js · 관리 탭 zodiac-admin.js · 미리보기 서버 zodiac-demo.js
(function () {
  const WS = window.WS, E = window.ZodiacEngine;
  const { h, store } = WS;
  const SPIN = 5200;                                  // 룰렛이 멈추는 시간(ms)
  const STAGE = [900, 2600, 4300, 7200];              // 정답 → 베팅 → 점수 → 순위가 나오는 시간(ms)
  const icon = (i) => E.SIGNS[i].icon + "\uFE0E";     // 그림문자 대신 글자 모양으로
  const signed = (n) => (n > 0 ? "+" : n < 0 ? "−" : "") + Math.abs(n);
  const ox = (v) => (v == null ? "–" : v ? "O" : "X");
  const chipName = (c) => (c === 4 ? "올인" : c ? c + "배" : "–");
  const card = (id) => E.CARDS.find((c) => c.id === id);
  const clock = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };
  const key = () => h("div.zk", { "aria-hidden": "true" }, h("i"));  // 황금 열쇠 구멍
  const theme = (on) => document.documentElement.classList.toggle("zodiac-on", on);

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
  const pubOf = (ctx) => (ctx.session.module_state || {}).zodiac || null;

  // ═════════════ 휴대폰 ═════════════
  let P = null;
  function token() {
    let t = store.get("zodiac-token");
    if (!t) {
      t = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
      store.set("zodiac-token", t);
    }
    return t;
  }
  const phone = {
    mount(el, ctx) {
      theme(true);
      best = Infinity;
      const mine = (P = { el, ctx, me: null, key: null, sig: null, form: {}, alive: true, busy: false, token: P ? P.token : token(), last: 0, wait: 0, buzzed: null });
      mine.tick = setInterval(() => tick(mine), 250);
    },
    update(ctx) {
      const pub = pubOf(ctx);
      const k = pub && [pub.run, pub.tick, pub.phase, ctx.session.roster_rev, ctx.me.knox_id].join("|");
      if (k !== P.key) {
        const first = P.key === null;
        P.key = k;
        P.stale = true;
        // 100명이 같은 순간에 몰리지 않게 조금씩 나누어 읽습니다
        P.wait = Date.now() + (first ? 0 : Math.random() * 600);
      }
      draw(P);
    },
    unmount() { P.alive = false; clearInterval(P.tick); theme(false); },
  };
  function tick(p) {
    const pub = pubOf(p.ctx);
    if (!p.alive || !pub || document.hidden) return;
    const every = pub.phase === "QUESTION" ? 5000 : 15000;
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
      const me = await p.ctx.rpc("wc_zodiac_me", { p_knox_id: p.ctx.me.knox_id, p_token: p.token });
      if (!p.alive) return;
      sync(me.now, sent);
      if (p.key !== asked) p.stale = true;
      else { p.me = me; p.meKey = asked; }
    } catch (e) { p.stale = true; p.wait = Date.now() + 2500; }
    p.loading = false;
    p.last = Date.now();
    if (p.alive) draw(p);
  }
  async function send(p, name, args, done) {
    if (p.busy) return;
    p.busy = true;
    draw(p);
    try {
      const asked = p.key;
      const me = await p.ctx.rpc(name, Object.assign({ p_knox_id: p.ctx.me.knox_id, p_token: p.token }, args));
      if (p.key === asked) { p.me = me; p.meKey = asked; }
      if (done) done();
    } catch (e) { p.ctx.toast(e.message); p.stale = true; }
    p.busy = false;
    if (p.alive) draw(p);
  }

  const fold = (...kids) => h("div.stack.gap", ...kids);
  const box = (...kids) => h("div.zc", ...kids);
  const say = (title, text, extra) => box(key(), h("div.z-title", title), text && h("p.z-sub.lines", text), extra);
  const waitScreen = (title, text) => fold(say(title, text));

  function draw(p) {
    const pub = pubOf(p.ctx), me = p.me;
    const open = pub && (pub.phase === "QUESTION" || pub.phase === "FINAL_GUESS") && remain(pub) > 0;
    const t = pub ? now() : 0;
    const spun = pub && pub.lucky && t > pub.lucky.at + SPIN;
    const shown = pub && pub.at && t > pub.at + STAGE[2] + 800;
    // 바뀐 것이 있을 때만 다시 그립니다. 고르던 날짜 선택창이 닫히지 않습니다.
    const { now: _, ...rest } = me || {};
    const sig = JSON.stringify([pub, rest, p.form, p.busy, open, spun, shown, p.meKey === p.key]);
    if (sig === p.sig) return;
    p.sig = sig;
    const y = scrollY;
    p.el.replaceChildren(screenOf(p, pub, me, { open, spun, shown }));
    if (p.scene !== (pub && pub.phase + pub.round)) { p.scene = pub && pub.phase + pub.round; scrollTo(0, 0); } else scrollTo(0, y);
  }

  function screenOf(p, pub, me, is) {
    if (!pub || !me) return waitScreen("별자리 탐정", "게임을 준비하고 있어요.\n잠시만 기다려 주세요.");
    if (me.status === "noteam") return waitScreen("조 배정을 기다리고 있어요", "진행자가 조를 정해 주면\n자동으로 시작돼요.");
    if (me.status === "staff") return waitScreen("운영진은 응원해 주세요", "이번 게임은 참가자 조끼리 진행해요.\n앞쪽 화면을 봐 주세요!");
    if (me.status === "blocked") return waitScreen("다른 휴대폰에서 참여 중이에요", "이 Knox ID는 이미 다른 휴대폰에서 쓰고 있어요.\n본인이라면 진행자에게 문의해 주세요.");
    if (me.status !== "ok") return waitScreen("자리가 없어요", "진행자에게 문의해 주세요.");
    // 단계가 막 바뀌어 아직 새 내용을 받는 중이면 예전 내용으로 잘못 그리지 않습니다
    const fresh = p.meKey === p.key;
    const top = pub.run === "rehearsal" ? h("div.z-test", "리허설 중 · " + me.team_name + " " + me.name + " 역할이에요") : null;
    if (!me.birth && !["FINAL_GUESS", "LUCKY", "SIGN_REVEAL", "RESULTS"].includes(pub.phase)) return fold(top, birthForm(p, me, pub));
    const f = SCENES[pub.phase];
    if (!fresh && ["QUESTION", "FINAL_GUESS", "SIGN_REVEAL", "RESULTS"].includes(pub.phase)) return fold(top, say("잠시만요", "새 화면을 불러오고 있어요."));
    return fold(top, ...[].concat(f(p, pub, me, is)));
  }

  function birthForm(p, me, pub) {
    const f = p.form, m = f.m || (me.birth && me.birth.m) || "", d = f.d || (me.birth && me.birth.d) || "";
    const select = (label, value, n, unit, set) => h("label.z-pick", h("span", label), h("select", { "aria-label": label, onchange: (e) => set(Number(e.target.value)) },
      h("option", { value: "", disabled: true, selected: !value }, "선택"), ...Array.from({ length: n }, (_, i) => h("option", { value: i + 1, selected: i + 1 === value }, i + 1 + unit))));
    return box(key(), h("div.z-title", "생일을 몰래\n입력해 주세요"), h("p.z-sub", "별자리는 자동으로 계산돼요. 옆 사람에게 화면을 보여 주지 마세요!"),
      h("div.z-row", select("월", m, 12, "월", (v) => { f.m = v; if (d > E.DAYS[v - 1]) f.d = E.DAYS[v - 1]; draw(p); }), select("일", d, m ? E.DAYS[m - 1] : 31, "일", (v) => { f.d = v; draw(p); })),
      h("button.z-gold", { type: "button", disabled: !m || !d || p.busy, onclick: () => send(p, "wc_zodiac_birth", { p_month: m, p_day: d }, () => { p.form = {}; }) }, p.busy ? "저장하는 중…" : "입력 완료"),
      pub.phase !== "LOBBY" ? h("p.z-sub", "입력하면 다음 문제부터 함께할 수 있어요.") : null);
  }

  const timerRow = (pub, left) => h("div.z-timer", h("span", left), h("b", { "data-timer": "1" }, clock(remain(pub))), pub.left != null ? h("em", "일시정지") : null);
  const cardTag = (pub) => (pub.card ? h("div.z-card-tag", h("b", card(pub.card).icon + " " + card(pub.card).name), h("span", card(pub.card).text.replace("\n", " "))) : null);

  const SCENES = {
    LOBBY(p, pub, me) {
      if (p.form.edit) return birthForm(p, me, pub);
      const secret = icon(me.sign) + " " + E.SIGNS[me.sign].name + " · " + E.ELEMENTS[me.sign % 4] + " 원소";
      return [box(key(), h("div.z-title", "입력 완료!"), h("p.z-sub.lines", me.team_name + " " + me.name + "님\n곧 게임이 시작돼요."),
        h("button.z-line", { type: "button", onclick: () => { p.form.show = !p.form.show; draw(p); } }, p.form.show ? secret : "내 별자리 보기"),
        h("button.linklike", { type: "button", onclick: () => { p.form = { edit: true, m: me.birth.m, d: me.birth.d }; draw(p); } }, "생일 고치기"))];
    },
    RULES: () => [box(h("div.z-title", "대화 규칙"), h("ul.z-rules",
      h("li", h("b", "금지"), "생일, 월, 별자리를 직접 말하기"), h("li", h("b", "금지"), "거짓말하기"),
      h("li.ok", h("b", "가능"), "조각 정보로 힌트 주기"), h("li.ok", h("b", "가능"), "대답 거절하기"))),
      h("p.z-sub.center", "함께 문제를 맞히고, 마지막엔 조원의 별자리를 추리해요.")],
    CARD: (p, pub) => [h("div.z-round", pub.round + " 라운드"), pub.card
      ? box(h("div.z-emoji", card(pub.card).icon), h("div.z-title", card(pub.card).name), h("p.z-sub.lines", card(pub.card).text))
      : say("황금 열쇠를 뽑는 중", "앞쪽 화면을 봐 주세요!")],
    QUESTION(p, pub, me, is) {
      const f = p.form, a = me.answer, storm = pub.card === "storm";
      const head = [timerRow(pub, pub.round + " 라운드"), box(h("div.z-q", pub.question)), cardTag(pub)];
      const luck = pub.card === "luck" ? hintBox(p, pub, me, is.open) : null;
      if (f.hint && is.open && !me.hint && luck) return [head[0], luck];
      if (!is.open) return [...head, luck, say("시간이 다 됐어요", a ? "우리 조 답: " + ox(a.a) + " · " + chipName(a.chip) : "제출한 답이 없어요.")];
      if (!me.is_rep) return [...head, luck, box(h("div.z-who", "이번 대표: ", h("b", me.rep || "없음")),
        h("div.z-state" + (a ? ".on" : ""), a ? "● 우리 조 제출 완료" : "○ 아직 제출하지 않았어요"), h("p.z-sub", "조원과 이야기한 뒤 대표에게 알려 주세요."))];
      const pick = f.round === pub.round && f.a != null ? f.a : a ? a.a : null;
      const canAll = pub.allin.includes(me.team_no);
      let chip = storm ? 2 : f.round === pub.round && f.chip ? f.chip : a ? a.chip : null;
      if (chip === 4 && !canAll) chip = null;
      const same = a && a.a === pick && a.chip === chip;
      const set = (x) => { Object.assign(f, { round: pub.round, a: pick, chip }, x); draw(p); };
      const chipB = (c, sub) => h("button.z-chip", { type: "button", disabled: storm || (c === 4 && !canAll), "aria-pressed": String(chip === c), onclick: () => set({ chip: c }) }, h("b", chipName(c)), h("span", sub));
      return [...head, luck, box(h("div.z-who", "이번 라운드 ", h("b", "대표는 나!")),
        h("div.z-ox", ...[true, false].map((v) => h("button", { type: "button", "aria-pressed": String(pick === v), "aria-label": v ? "O 맞다" : "X 아니다", onclick: () => set({ a: v }) }, v ? "O" : "X"))),
        h("div.z-chips", chipB(1, "+10 / 0"), chipB(2, "+20 / −10"), chipB(4, canAll || storm ? "+40 / −20" : "사용함")),
        storm ? h("p.z-sub", "💥 폭주의 문: 모두 2배로 고정이에요.") : null,
        h("button.z-gold", { type: "button", disabled: pick == null || !chip || same || p.busy, onclick: () => send(p, "wc_zodiac_answer", { p_round: pub.round, p_answer: pick, p_chip: chip }, () => { p.form = {}; }) },
          p.busy ? "보내는 중…" : same ? "✓ 제출 완료" : a ? "바꿔서 다시 제출" : "제출하기"),
        a ? h("p.z-sub", "마감 전까지 바꿀 수 있어요.") : null)];
    },
    LOCKED: (p, pub, me) => [h("div.z-round", pub.round + " 라운드"), say("제출 마감!", me.answer ? "우리 조 답: " + ox(me.answer.a) + " · " + chipName(me.answer.chip) + "\n앞쪽 화면을 봐 주세요!" : "우리 조는 제출하지 않았어요.\n앞쪽 화면을 봐 주세요!")],
    ANSWER(p, pub, me, is) {
      const r = (pub.results || []).find((x) => x.no === me.team_no);
      if (!is.shown || !r) return [h("div.z-round", pub.round + " 라운드"), say("정답 공개 중", "앞쪽 화면을 봐 주세요!")];
      const rank = pub.ranking.find((x) => x.no === me.team_no);
      return [h("div.z-round", pub.round + " 라운드"), box(h("div.z-title", r.answer == null ? "미제출" : r.ok ? "정답이에요!" : "아쉬워요"),
        h("div.z-big" + (r.points < 0 ? ".minus" : ""), signed(r.points) + "점"),
        h("p.z-sub.lines", "우리 조 정답은 " + ox(r.truth) + (pub.card === "exchange" ? "\n바꿔 받은 답은 " + ox(r.answer) : "")),
        h("div.z-state.on", "누적 " + rank.score + "점 · " + rank.rank + "위"))];
    },
    FINAL_GUESS(p, pub, me, is) {
      if (!me.birth) return [say("앞쪽 화면을 봐 주세요", "생일을 입력한 사람끼리 추리하고 있어요.")];
      const mates = me.mates || [], done = mates.filter((x) => x.sign != null).length;
      if (!mates.length) return [say("추리할 조원이 없어요", "앞쪽 화면을 봐 주세요!")];
      const head = timerRow(pub, "최종 추리");
      if (!is.open) return [head, say("추리 마감!", mates.length + "명 중 " + done + "명을 추리했어요.")];
      const target = mates.find((x) => x.uid === p.form.who);
      if (target) return [head, box(h("div.z-title", target.name + "님의 별자리는?"),
        h("div.z-signs", ...E.SIGNS.map((s, i) => h("button", { type: "button", disabled: p.busy, "aria-pressed": String(target.sign === i), onclick: () => send(p, "wc_zodiac_guess", { p_uid: target.uid, p_sign: i }, () => {
          const next = p.me.mates.find((x) => x.sign == null); // 다음 사람으로 바로 넘어갑니다
          p.form = next && target.sign == null ? { who: next.uid } : {};
        }) }, h("i", icon(i)), s.name))), h("button.linklike", { type: "button", onclick: () => { p.form = {}; draw(p); } }, "목록으로"))];
      return [head, box(h("div.z-title", "조원의 별자리를\n맞혀 보세요"), h("div.z-mates", ...mates.map((x) => h("button" + (x.sign != null ? ".on" : ""), { type: "button", onclick: () => { p.form = { who: x.uid }; draw(p); } },
        h("b", x.name), h("span", x.sign == null ? "고르기" : icon(x.sign) + " " + E.SIGNS[x.sign].name)))),
        h("div.z-state" + (done === mates.length ? ".on" : ""), mates.length + "명 중 " + done + "명 저장됨"), h("p.z-sub", "고르면 바로 저장돼요. 마감 전까지 바꿀 수 있어요."))];
    },
    LUCKY(p, pub, me, is) {
      if (!is.spun) return [say("럭키 별자리", pub.lucky ? "룰렛이 돌아가고 있어요!" : "곧 룰렛을 돌려요.\n앞쪽 화면을 봐 주세요!")];
      const mine = me.sign === pub.lucky.sign;
      return [box(h("div.z-sign", icon(pub.lucky.sign)), h("div.z-title", E.SIGNS[pub.lucky.sign].name), mine ? h("div.z-big", "+3점") : null,
        h("p.z-sub.lines", mine ? "내 별자리가 뽑혔어요!\n아직 티 내지 마세요." : "이 별자리 조원을 맞혔다면\n한 명당 1점을 더 받아요."))];
    },
    SIGN_REVEAL(p, pub, me) {
      const s = pub.revealed - 1;
      if (s < 0) return [say("별자리를 공개해요", "내 별자리가 불리면\n자리에서 일어나 주세요!")];
      if (me.sign === s) {
        const once = pub.run + pub.tick;
        if (p.buzzed !== once) { p.buzzed = once; try { navigator.vibrate && navigator.vibrate([300, 120, 300, 120, 500]); } catch (e) { /* 진동이 없는 휴대폰 */ } }
        return [h("div.z-stand", h("div.z-sign", icon(s)), h("b", "일어나세요!"), h("span", E.SIGNS[s].name))];
      }
      const hits = (me.reveals || []).filter((r) => r.sign === s);
      return [box(h("div.z-sign", icon(s)), h("div.z-title", E.SIGNS[s].name), hits.length ? h("div.z-hits", ...hits.map(hitRow)) : h("p.z-sub", "내가 추리한 조원 중에는 없어요.")), h("div.z-round", "내 점수 " + (me.score || 0) + "점")];
    },
    RESULTS(p, pub, me) {
      if (!me.birth) return [say("별자리 탐정 끝!", "앞쪽 화면에서 시상을 봐 주세요!")];
      const hits = me.reveals || [];
      return [box(h("div.z-title", "내 결과"), h("div.z-big", (me.score || 0) + "점"),
        h("div.z-pair", h("div", h("b", hits.filter((r) => r.sign === r.guess).length + "명"), h("span", "정확히 맞힘")), h("div", h("b", (me.caught || 0) + "명"), h("span", "나를 맞힌 조원"))),
        hits.length ? h("div.z-hits", ...hits.map(hitRow)) : null), h("p.z-sub.center", "앞쪽 화면에서 시상을 봐 주세요!")];
    },
  };
  const hitRow = (r) => h("div.z-hit" + (r.sign === r.guess ? ".ok" : ""), h("b", r.name), h("span", r.sign === r.guess ? "✓ 정답" : "✕ " + E.SIGNS[r.guess].name + "로 추리" + (r.points ? " (원소 일치)" : "")), h("em", signed(r.points)));

  // 익명 집계권
  function hintBox(p, pub, me, open) {
    if (me.hint) return h("div.z-hint", h("span", "익명 집계 · " + me.hint.label), h("b", me.hint.count + "명"));
    if (!open) return null;
    if (!p.form.hint) return h("button.z-line", { type: "button", onclick: () => { p.form = Object.assign({}, p.form, { hint: true }); draw(p); } }, "🎁 익명 집계권 쓰기 (조에 1장)");
    const kinds = [["h1", "상반기(1~6월) 생일"], ["oddm", "홀수 달 생일"], ["d15", "'일'이 15 이하"], ...E.ELEMENTS.map((x, i) => ["el:" + i, x + " 원소"]), ...Object.keys(E.SEASONS).map((k) => ["se:" + k, E.SEASONS[k] + " 생일"])];
    return box(h("div.z-title", "몇 명인지\n물어볼까요?"), h("p.z-sub", "숫자만 조원 모두에게 보여요. 누구인지는 알 수 없어요."),
      h("div.z-kinds", ...kinds.map(([k, t]) => h("button", { type: "button", disabled: p.busy, onclick: async () => {
        if (await p.ctx.ask("'" + t + "' 사람 수를 확인할까요?\n우리 조는 한 번만 쓸 수 있어요.", "확인하기")) send(p, "wc_zodiac_hint", { p_round: pub.round, p_kind: k }, () => { p.form = {}; });
      } }, t))), h("button.linklike", { type: "button", onclick: () => { p.form = {}; draw(p); } }, "나중에 쓰기"));
  }

  // ═════════════ 발표 화면 ═════════════
  let V = null;
  const screen = {
    mount(el, ctx) {
      theme(true);
      best = Infinity;
      const mine = (V = { el, ctx, alive: true, board: null, sig: null, timers: [], beeped: null });
      mine.sound = makeSound(el);
      mine.body = h("div.zs");
      el.append(mine.body, mine.sound.hint);
      const load = async () => {
        const sent = Date.now();
        try { const b = await ctx.rpc("wc_zodiac_board"); if (!mine.alive) return; sync(b.now, sent); mine.board = b; paint(mine); } catch (e) { /* 다음에 다시 */ }
      };
      load();
      mine.timers.push(setInterval(load, 2000), setInterval(() => beat(mine), 200));
    },
    update() { paint(V); },
    unmount() { V.alive = false; V.timers.forEach(clearInterval); clearTimeout(V.later); V.sound.close(); theme(false); },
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
    v.sound.on = !!pub && pub.sound;
    const sig = pub ? JSON.stringify([pub.run, pub.phase, pub.round, pub.card, pub.question, pub.at, pub.lucky, pub.revealed, pub.award, pub.teams, pub.phase === "RESULTS" || pub.phase === "ANSWER" ? pub.ranking : 0]) : "none";
    if (sig !== v.sig) {
      const before = v.pub;
      v.sig = sig;
      v.pub = pub;
      v.live = null;
      v.beeped = null;
      clearTimeout(v.later);
      v.body.className = "zs p-" + (pub ? pub.phase.toLowerCase() : "none");
      v.body.replaceChildren(...(pub ? SHOW[pub.phase](v, pub, before) : [h("div.zs-title", "별자리 탐정")]).filter(Boolean));
      if (pub && pub.run === "rehearsal") v.body.append(h("div.zs-test", "리허설"));
    }
    if (v.live && v.board) v.live(v.board, pub);
  }
  const teamCells = (pub, cls) => {
    const cells = {};
    const el = h("div.zs-teams" + (cls || ""), ...pub.teams.map((t) => { const b = h("b", ""); cells[t.no] = h("div.zs-team", h("span", t.name), b); cells[t.no].num = b; return cells[t.no]; }));
    return { el, cells };
  };
  const tags = (pub) => h("div.zs-tags", h("span.zs-tag", pub.round + " / " + pub.rounds + " 라운드"), pub.card ? h("span.zs-tag.gold", card(pub.card).icon + " " + card(pub.card).name) : null);

  const SHOW = {
    LOBBY(v, pub) {
      const tile = h("div.qr-tile");
      try { tile.innerHTML = WS.qrSvg(WS.joinUrl()); } catch (e) { tile.textContent = "QR을 만들지 못했어요"; }
      const T = teamCells(pub), sum = h("div.zs-sum");
      v.live = (b) => {
        b.teams.forEach((t) => { const c = T.cells[t.no]; if (!c) return; c.num.textContent = t.born + "/" + t.total; c.classList.toggle("on", t.born === t.total); });
        const n = (k) => b.teams.reduce((a, t) => a + t[k], 0);
        sum.textContent = "입장 " + n("joined") + "명 · 생일 입력 " + n("born") + "명 / 전체 " + n("total") + "명";
      };
      return [h("div.zs-lobby", h("div.zs-qr", tile, h("div.zs-addr", WS.joinUrl().replace(/^https?:\/\//, "").replace(/\/$/, ""))),
        h("div.zs-lead", h("div.zs-eyebrow", "아이스브레이킹"), h("div.zs-title", "별자리 탐정"), h("div.zs-text.lines", "QR로 들어와 생일을 몰래 입력해 주세요\n옆 사람에게 보여 주면 안 돼요!"), sum)), T.el];
    },
    RULES: () => [h("div.zs-title", "서로의 별자리를 추리하라!"), h("div.zs-cols",
      h("div.zs-glass", h("h3", "이렇게 진행해요"), h("ol", h("li", "라운드마다 우리 조에 대한 O/X 문제를 풀어요"), h("li", "조원끼리 이야기해서 답과 베팅을 정해요"), h("li", "마지막에 조원의 별자리를 추리해요"), h("li", "잘 맞히면 명탐정, 안 들키면 철벽상!"))),
      h("div.zs-glass", h("h3", "대화 규칙"), h("div.zs-rule.no", h("b", "✕"), "생일, 월, 별자리를 직접 말하기"), h("div.zs-rule.no", h("b", "✕"), "거짓말하기"),
        h("div.zs-rule", h("b", "○"), "조각 정보로 힌트 주기"), h("div.zs-rule", h("b", "○"), "대답 거절하기"))),
      h("div.zs-bets", h("span", h("b", "1배"), " +10 / 0"), h("span", h("b", "2배"), " +20 / −10"), h("span", h("b", "올인"), " +40 / −20 · 한 번만"))],
    CARD(v, pub, before) {
      const c = pub.card && card(pub.card);
      const flip = c && before && before.phase === "CARD" && !before.card;
      if (flip) v.sound.play("flip");
      return [tags({ ...pub, card: null }), h("div.zs-flip" + (c ? (flip ? ".turn" : ".done") : ""), h("div.zs-back", key(), h("span", "황금 열쇠")),
        h("div.zs-front", c ? h("div.zs-emoji", c.icon) : null, c ? h("b", c.name) : null, c ? h("p.lines", c.text) : null)),
        c ? null : h("div.zs-text", "어떤 문이 열릴까요?")];
    },
    QUESTION(v, pub) {
      const T = teamCells(pub, ".dots"), low = pub.low.map((no) => (pub.teams.find((t) => t.no === no) || {}).name);
      v.live = (b) => b.teams.forEach((t) => { const c = T.cells[t.no]; if (c) { c.num.textContent = t.sent ? "● 제출" : "○"; c.classList.toggle("on", t.sent); } });
      return [tags(pub), h("div.zs-timer", { "data-timer": "1" }, clock(remain(pub))), h("div.zs-q" + (pub.question.length > 34 ? ".long" : ""), pub.question),
        h("div.zs-note", pub.low.length ? "득점 3배: " + (low.length > 6 ? low.slice(0, 6).join(", ") + " 외 " + (low.length - 6) + "개 조" : low.join(", ")) : card(pub.card).text.replace("\n", " ")), T.el];
    },
    LOCKED: (v, pub) => { v.sound.play("end"); return [tags(pub), h("div.zs-q" + (pub.question.length > 34 ? ".long" : ""), pub.question), h("div.zs-title.gold", "제출 마감!"), h("div.zs-text", "과연 우리 조의 정답은?")]; },
    ANSWER(v, pub) {
      const swap = pub.card === "exchange";
      const el = h("div.zs-answer", h("div.zs-table" + (pub.results.length > 7 ? ".two" : ""), ...pub.results.map((r) => h("div.zs-line" + (r.ok ? ".ok" : ""),
        h("span.n", (pub.teams.find((t) => t.no === r.no) || {}).name || r.no + "조"), h("b.t.s1", ox(r.truth)),
        h("span.a.s2", (swap ? "받은 답 " : "우리 답 ") + (r.answer == null ? "없음" : ox(r.answer)), h("small", chipName(r.chip))), h("b.p.s3" + (r.points < 0 ? ".minus" : ""), signed(r.points))))),
        h("div.zs-rank.s4", h("h3", "누적 순위"), h("div" + (pub.ranking.length > 8 ? ".tight" : ""), ...pub.ranking.map((r) => h("div" + (r.rank === 1 ? ".top" : ""), h("i", r.rank), h("span", r.name), h("b", String(r.score)))))));
      // 정답 → 베팅 → 점수 → 순위. 새로고침해도 서버 시각에 맞춰 이어집니다.
      const step = () => {
        const t = now() - pub.at, n = STAGE.filter((x) => t >= x).length;
        if (n && n !== v.shown && t < STAGE[3] + 1500) v.sound.play(n === 3 ? "good" : "tick");
        v.shown = n;
        el.dataset.step = n;
        if (n < STAGE.length) v.later = setTimeout(step, Math.max(60, STAGE[n] - t));
      };
      v.shown = 0;
      step();
      return [tags(pub), h("div.zs-q.small", pub.question), el];
    },
    FINAL_GUESS(v, pub) {
      const n = h("b"), bar = h("i");
      v.live = (b) => { n.textContent = b.guess_done + " / " + b.guess_total + "명"; bar.style.width = (b.guess_total ? (b.guess_done / b.guess_total) * 100 : 0) + "%"; };
      return [h("div.zs-eyebrow", "최종 추리"), h("div.zs-title", "조원의 별자리를 맞혀 보세요"), h("div.zs-timer.huge", { "data-timer": "1" }, clock(remain(pub))),
        h("div.zs-text", "정확히 맞히면 2점 · 원소만 맞으면 1점"), h("div.zs-progress", h("div", h("span", "추리 시작한 사람"), n), h("div.bar", bar))];
    },
    LUCKY(v, pub) {
      const wheel = h("div.zs-wheel", ...E.SIGNS.map((s, i) => h("span", { style: "transform:rotate(" + i * 30 + "deg) translateY(-265px)" }, icon(i))));
      const name = h("div.zs-title", pub.lucky ? "두구두구…" : "럭키 별자리"), text = h("div.zs-text.lines", "뽑힌 별자리는 3점!\n그 별자리 조원을 맞힌 사람은 한 명당 1점 더!");
      if (pub.lucky) {
        const s = pub.lucky.sign, past = now() - pub.lucky.at, end = 360 * 6 - s * 30;
        const finish = () => { name.textContent = icon(s) + " " + E.SIGNS[s].name; name.classList.add("gold"); text.textContent = E.SIGNS[s].name + "인 사람은 3점!\n그 별자리 조원을 맞힌 사람은 한 명당 1점 더!"; };
        if (past > SPIN) { wheel.style.transform = "rotate(" + end + "deg)"; finish(); }
        else {
          wheel.animate([{ transform: "rotate(0deg)" }, { transform: "rotate(" + end + "deg)" }], { duration: Math.max(800, SPIN - 400 - past), easing: "cubic-bezier(.12,.7,.1,1)", fill: "forwards" });
          v.sound.play("spin");
          v.later = setTimeout(() => { finish(); v.sound.play("good"); }, SPIN - past);
        }
      }
      return [h("div.zs-lucky", h("div.zs-wheelbox", h("div.zs-pin"), wheel, key()), h("div", name, text))];
    },
    SIGN_REVEAL(v, pub, before) {
      const s = pub.revealed - 1;
      const row = h("div.zs-strip", ...E.SIGNS.map((x, i) => h("span" + (i === s ? ".now" : i < s ? ".past" : ""), icon(i))));
      if (s < 0) return [h("div.zs-title", "별자리를 공개합니다"), h("div.zs-text", "내 별자리가 불리면 자리에서 일어나 주세요!"), row];
      if (before) v.sound.play("good");
      return [h("div.zs-sign", icon(s)), h("div.zs-title.huge", E.SIGNS[s].name + (pub.counts[s] ? " 일어나세요!" : "")), h("div.zs-text.big", pub.counts[s] ? "모두 " + pub.counts[s] + "명이에요" : "오늘은 아무도 없네요"), row];
    },
    RESULTS(v, pub, before) {
      const A = pub.awards, n = pub.award;
      if (before && before.award !== n) v.sound.play("good");
      if (!n) return [key(), h("div.zs-title.huge", "시상식"), h("div.zs-text.big", "오늘의 명탐정은 누구일까요?")];
      const names = (x) => (x.length > 3 ? x.slice(0, 3).join(", ") + " 외 " + (x.length - 3) + "명" : x.join(", ") || "없음");
      const head = h("div.zs-title", ["🏆 ", "🔍 ", "🔍 ", "🛡️ "][n - 1] + E.AWARDS[n - 1]);
      if (n === 1) return [head, h("div.zs-final" + (A.ranking.length > 6 ? ".two" : ""), ...A.ranking.map((r) => h("div" + (r.rank === 1 ? ".top" : ""), h("i", r.rank + "위"), h("span", r.name), h("b", r.score + "점"))))];
      if (n === 2) return [head, h("div.zs-top" + (A.top.length > 4 ? ".many" : ""), ...(A.top.length ? A.top.slice(0, 12).map((r) => h("div" + (r.rank === 1 ? ".top" : ""), h("i", r.rank + "위"), h("b", r.name), h("span", r.team), h("em", r.score + "점"))) : [h("div.zs-text.big", "점수를 얻은 사람이 없어요")])),
        A.top.length > 12 ? h("div.zs-text", "외 " + (A.top.length - 12) + "명") : null];
      const list = n === 3 ? A.byTeam : A.wall;
      return [head, h("div.zs-text", n === 3 ? "조마다 추리 점수가 가장 높은 사람" : "조마다 별자리를 가장 적게 들킨 사람"),
        h("div.zs-by", ...list.map((r) => h("div", h("span", r.team), h("b", names(r.names)), h("em", !r.names.length ? "" : n === 3 ? r.score + "점" : r.exact + "명에게 들킴"))))];
    },
  };

  // 짧은 효과음. 파일 없이 만들어 저작권 문제가 없습니다. 브라우저 규칙상 화면을 한 번 눌러야 소리가 납니다.
  function makeSound() {
    const AC = window.AudioContext || window.webkitAudioContext;
    const hint = h("button.zs-sound", { type: "button", hidden: true }, "🔊 화면을 한 번 클릭하면 소리가 켜져요");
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
      spin: () => { for (let i = 0, t = 0; t < 4.6; i++) { note(700, t, 0.05, 0.1, "square"); t += 0.06 + i * i * 0.00035; } },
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

  WS.register("zodiac", { phone, screen, admin: window.ZodiacAdmin || null, demoApi: window.ZodiacDemo });
  if (WS.demo) window.WSDemo.api("zodiac_view");
})();
