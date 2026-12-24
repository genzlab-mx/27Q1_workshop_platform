// 별자리 탐정 규칙 시험:  node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import "../js/modules/zodiac-engine.js";
const E = globalThis.ZodiacEngine;
const b = (...list) => list.map(([m, d]) => ({ m, d }));
const q = (template, params) => ({ template, params });
const is = (question, births, want) => assert.equal(E.evaluate(question, births), want);

test("별자리 경계일: 모든 시작일과 끝일, 2월 29일", () => {
  const edges = [[3, 21, 4, 19], [4, 20, 5, 20], [5, 21, 6, 21], [6, 22, 7, 22], [7, 23, 8, 22], [8, 23, 9, 22], [9, 23, 10, 22], [10, 23, 11, 22], [11, 23, 12, 21], [12, 22, 1, 19], [1, 20, 2, 18], [2, 19, 3, 20]];
  edges.forEach(([m1, d1, m2, d2], i) => { assert.equal(E.signOf(m1, d1), i); assert.equal(E.signOf(m2, d2), i); });
  assert.equal(E.signOf(2, 29), 11);
  assert.equal(E.signOf(12, 31), 9);
  assert.equal(E.signOf(1, 1), 9);
  assert.deepEqual(E.SIGNS.map((_, i) => E.ELEMENTS[E.elementOf(i)]).join(), "불,흙,바람,물,불,흙,바람,물,불,흙,바람,물");
  assert.ok(E.validDate(2, 29) && !E.validDate(2, 30) && !E.validDate(4, 31) && !E.validDate(13, 1) && !E.validDate(0, 1));
});

test("SUM", () => {
  is(q("SUM", { of: "month", op: "even" }), b([1, 5], [3, 5]), true);
  is(q("SUM", { of: "month", op: "odd" }), b([1, 5], [3, 5]), false);
  is(q("SUM", { of: "day", op: "gte", n: 10 }), b([1, 5], [3, 5]), true);
  is(q("SUM", { of: "day", op: "gte", n: 11 }), b([1, 5], [3, 5]), false);
});
test("COUNT", () => {
  const g = b([1, 5], [6, 30], [7, 1], [3, 25], [12, 31]);
  is(q("COUNT", { cond: "h1", op: "gte", n: 3 }), g, true);
  is(q("COUNT", { cond: "h1", op: "gte", n: "half" }), g, true); // 5명의 절반은 올림해서 3명
  is(q("COUNT", { cond: "h2", op: "gte", n: "half" }), g, false);
  is(q("COUNT", { cond: "se:winter", op: "eq", n: 2 }), g, true);
  is(q("COUNT", { cond: "el:0", op: "lte", n: 0 }), g, false);
  is(q("COUNT", { cond: "oddm", op: "more", vs: "evenm" }), g, true);
  is(q("COUNT", { cond: "oddm", op: "more", vs: "evenm" }), b([1, 1], [2, 1]), false);
  is(q("COUNT", { cond: "sg:9", op: "eq", n: 2 }), g, true);
  is(q("COUNT", { cond: "d15", op: "eq", n: 2 }), g, true);
});
test("EXTREME: 이전과 이후는 그날을 포함", () => {
  const g = b([2, 15], [11, 1]);
  is(q("EXTREME", { which: "first", op: "before", m: 2, d: 15 }), g, true);
  is(q("EXTREME", { which: "first", op: "before", m: 2, d: 14 }), g, false);
  is(q("EXTREME", { which: "last", op: "after", m: 11, d: 1 }), g, true);
  is(q("EXTREME", { which: "last", op: "after", m: 11, d: 2 }), g, false);
});
test("PAIR_WITHIN: 연말과 연초를 이어서", () => {
  is(q("PAIR_WITHIN", { n: 3 }), b([12, 30], [1, 2]), true);
  is(q("PAIR_WITHIN", { n: 2 }), b([12, 30], [1, 2]), false);
  is(q("PAIR_WITHIN", { n: 0 }), b([5, 5], [5, 5]), true);
  is(q("PAIR_WITHIN", { n: 100 }), b([5, 5]), false);
});
test("DUP_SIGN · HAS_SIGN · DUP_ELEMENT_ALL · 빈 조", () => {
  is(q("DUP_SIGN", {}), b([3, 21], [4, 19]), true);
  is(q("DUP_SIGN", {}), b([3, 21], [4, 20]), false);
  is(q("HAS_SIGN", { sign: 10 }), b([1, 20]), true);
  is(q("HAS_SIGN", { sign: 10 }), b([1, 19]), false);
  is(q("DUP_ELEMENT_ALL", {}), b([3, 21], [4, 20], [5, 21], [6, 22]), true);
  is(q("DUP_ELEMENT_ALL", {}), b([3, 21], [4, 20], [5, 21], [7, 23]), false);
  E.BANK.forEach((x) => is(x, [], null));
});
test("기본 문제: 15개 이상, 단계마다 있음, 모두 검사를 통과", () => {
  assert.ok(E.BANK.length >= 15);
  [1, 2, 3, 4].forEach((s) => assert.ok(E.BANK.filter((x) => x.stage === s).length >= 3));
  E.BANK.forEach((x) => assert.deepEqual(E.cleanQuestion(x), x));
  for (let n = 3; n <= 8; n++) { const p = E.defaultPicks(E.BANK, n); assert.equal(new Set(p).size, n); }
  assert.deepEqual(E.defaultPicks(E.BANK, 5).map((id) => E.BANK.find((x) => x.id === id).stage), [1, 2, 2, 3, 4]);
  assert.throws(() => E.cleanQuestion({ id: "x", stage: 1, template: "EXTREME", params: { which: "first", op: "before", m: 2, d: 30 } }));
  assert.throws(() => E.cleanQuestion({ id: "x", stage: 1, template: "NOPE", params: {} }));
});

// ── 점수 ──
const run = (card, subs, truth, low) => Object.fromEntries(E.settle({ card, subs, truth, low }).map((r) => [r.no, r]));
const s = (a, chip) => ({ a, chip });
test("칩 3종", () => {
  const r = run("calm", { 1: s(true, 1), 2: s(true, 2), 3: s(true, 4), 4: s(false, 1), 5: s(false, 2), 6: s(false, 4) }, { 1: true, 2: true, 3: true, 4: true, 5: true, 6: true, 7: true });
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map((n) => r[n].points), [10, 20, 40, 0, -10, -20, 0]);
  assert.equal(r[7].ok, null);
  assert.equal(r[3].allin && r[6].allin, true);
});
test("침묵 · 고요 · 행운 · 재충전은 점수에 영향 없음", () => {
  for (const c of ["silence", "calm", "luck", "recharge"]) assert.equal(run(c, { 1: s(true, 4) }, { 1: true })[1].points, 40);
});
test("교환: 답만 바꾸고 칩과 정답은 자기 것", () => {
  const r = run("exchange", { 1: s(true, 4), 2: s(false, 2) }, { 1: true, 2: true });
  assert.deepEqual([r[1].answer, r[1].points, r[2].answer, r[2].points], [false, -20, true, 20]);
});
test("교환 + 미제출: 양쪽 모두 0점, 올인은 쓰지 않은 것으로", () => {
  const r = run("exchange", { 1: s(true, 4) }, { 1: true, 2: true });
  assert.deepEqual([r[1].points, r[2].points, r[1].allin], [0, 0, false]);
});
test("교환: 홀수면 마지막 세 조가 순환", () => {
  assert.deepEqual(E.exchangeFrom([1, 2, 3, 4, 5]), { 1: 2, 2: 1, 3: 5, 4: 3, 5: 4 });
  assert.deepEqual(E.exchangeFrom([1, 2, 5, 9]), { 1: 2, 2: 1, 5: 9, 9: 5 });
  assert.deepEqual(E.exchangeFrom([1, 2, 3]), { 1: 3, 2: 1, 3: 2 });
});
test("보험 + 올인: 틀려도 0점, 올인은 소모", () => {
  const r = run("insurance", { 1: s(false, 4), 2: s(true, 4) }, { 1: true, 2: true });
  assert.deepEqual([r[1].points, r[1].allin, r[2].points], [0, true, 40]);
});
test("폭주 + 올인: 2배로 고정, 올인은 소모하지 않음", () => {
  const r = run("storm", { 1: s(true, 4), 2: s(false, 1) }, { 1: true, 2: true });
  assert.deepEqual([r[1].points, r[1].allin, r[2].points], [20, false, -10]);
});
test("역전: 꼴찌(동점 모두)만 득점 3배, 감점은 그대로", () => {
  const r = run("comeback", { 1: s(true, 4), 2: s(false, 2), 3: s(true, 2) }, { 1: true, 2: true, 3: true }, [1, 2]);
  assert.deepEqual([r[1].points, r[2].points, r[3].points], [120, -10, 20]);
});

// ── 진행 ──
function game(rounds = 5) {
  const G = { run: "live", now: 0, state: E.newState(), answers: [], guesses: [], hints: [],
    teams: [1, 2, 3].map((n) => ({ team_no: n, name: n + "조", is_staff: false })).concat({ team_no: 9, name: "Chief", is_staff: true }),
    people: [[1, 3, 25], [1, 4, 25], [1, 8, 1], [2, 1, 25], [2, 1, 26], [3, 12, 25], [3, 7, 1], [9, 5, 5]].map(([team_no, m, d], i) => ({ pid: "p" + i, name: "사람" + i, team_no, m, d, joined: true, seen: 1 })) };
  G.state.settings.rounds = rounds;
  const go = (name, a = {}, now = 1000) => E.act(G, name, a, now);
  const play = (card, answers) => { // 카드 → 문제 → 답 → 마감 → 정답
    go("draw", { card }); go("next");
    for (const no in answers) go("answer", { team_no: Number(no), answer: answers[no][0], chip: answers[no][1] });
    go("next"); go("next");
  };
  return { G, st: () => G.state, go, play };
}
const truth = (G, no) => E.evaluate(G.state.bank.find((x) => x.id === G.state.picks[G.state.round - 1]), G.people.filter((p) => p.team_no === no));

test("올인은 한 번, 재충전의 문이 나오면 한 번 더", () => {
  const { G, go, play } = game();
  go("next"); go("next");
  play("calm", { 1: [true, 4] });
  go("next"); go("draw", { card: "silence" }); go("next");
  assert.throws(() => go("answer", { team_no: 1, answer: true, chip: 4 }), /이미 썼어요/);
  assert.ok(E.canAllin(G.state, 2));
  go("next"); go("next"); go("next");
  play("recharge", { 1: [true, 4] });
  assert.equal(G.answers.filter((a) => a.team_no === 1 && a.chip === 4).length, 2);
  go("next"); go("draw", { card: "luck" }); go("next");
  assert.ok(!E.canAllin(G.state, 1) && E.canAllin(G.state, 2));
});
test("카드는 다시 나오지 않고, 이전 단계로 돌아가도 점수가 두 번 더해지지 않음", () => {
  const { G, go, play } = game();
  go("next"); go("next");
  const right = truth(G, 1);
  play("calm", { 1: [right, 2] });
  assert.equal(E.totals(G)[1], 20);
  for (let i = 0; i < 3; i++) { go("prev"); assert.equal(E.totals(G)[1], 0); go("next"); assert.equal(E.totals(G)[1], 20); }
  go("next");
  assert.throws(() => go("draw", { card: "calm" }), /이미 나온/);
  const seen = new Set(["calm"]);
  for (let i = 0; i < 40; i++) { go("draw"); assert.notEqual(G.state.r[2].card, "calm"); seen.add(G.state.r[2].card); }
  assert.equal(seen.size, 8);
});
test("대표는 돌아가며, 운영진 조와 미입력자는 제외, 늦게 온 사람은 다음 문제부터", () => {
  const { G, go, play } = game();
  G.people.push({ pid: "late", name: "가", team_no: 1, m: null, d: null });
  go("next"); go("next");
  play("calm", {});
  const first = G.state.r[1];
  assert.ok(!("9" in first.reps) && !first.members.includes("late") && !first.members.includes("p7"));
  E.act(G, "birth", { pid: "late", m: 5, d: 5 }, 0);
  go("next"); play("luck", {});
  assert.ok(G.state.r[2].members.includes("late"));
  assert.notEqual(G.state.r[2].reps[1], first.reps[1]);
  go("next"); play("storm", {}); go("next"); play("silence", {});
  assert.equal(new Set([1, 2, 3, 4].map((r) => G.state.r[r].reps[1])).size, 4); // 4명이 한 번씩
});
test("타이머: 일시정지, +30초, 종료, 되돌아오면 적어도 30초", () => {
  const { G, go } = game();
  go("next"); go("next"); go("draw"); go("next", {}, 10000);
  assert.equal(G.state.timer.ends, 130000);
  go("timer", { do: "pause" }, 20000); assert.equal(G.state.timer.left, 110000);
  go("timer", { do: "add" }, 25000); assert.equal(G.state.timer.left, 140000);
  go("timer", { do: "resume" }, 30000); assert.equal(G.state.timer.ends, 170000);
  go("timer", { do: "end" }, 40000); assert.equal(G.state.timer.ends, 40000);
  go("timer", { do: "add" }, 50000); assert.equal(G.state.timer.ends, 80000);
  go("next", {}, 79000); go("prev", {}, 79500); assert.equal(G.state.timer.ends, 109500);
});
test("개인 점수 · 럭키 보너스 · 철벽 · 동점 시상", () => {
  const { G } = game();
  // 1조: p0 양(불), p1 황소(흙), p2 사자(불) / 럭키 = 사자
  G.state.lucky = { sign: 4, at: 0 };
  const g = (pid, target, sign) => G.guesses.push({ pid, target, sign });
  g("p0", "p2", 4); // 정확 + 럭키 → 3점
  g("p0", "p1", 5); // 원소만 → 1점
  g("p1", "p2", 4); g("p1", "p0", 8); // 3점 + 1점
  g("p2", "p0", 0); // 2점, 본인이 럭키라 +3
  g("p2", "p3", 10); // 다른 조는 무시
  const P = Object.fromEntries(E.personal(G).map((r) => [r.pid, r]));
  assert.deepEqual([P.p0.score, P.p1.score, P.p2.score], [4, 4, 5]);
  assert.deepEqual([P.p0.exact, P.p0.near, P.p1.exact, P.p1.near, P.p2.exact], [1, 1, 0, 1, 2]);
  assert.ok(!P.p7, "운영진 조 제외");
  const A = E.awards(G);
  assert.deepEqual(A.top.map((t) => [t.name, t.rank]), [["사람2", 1], ["사람0", 2], ["사람1", 2]]);
  assert.deepEqual(A.wall.find((w) => w.team === "1조").names, ["사람1"]);
  assert.deepEqual(A.wall.find((w) => w.team === "2조").names, ["사람3", "사람4"]); // 동점은 함께
});
test("공개 상태에 비밀이 없음", () => {
  const { G, go, play } = game(3);
  const check = () => {
    const text = JSON.stringify(E.publicState(G));
    assert.ok(!/forced|preview|members|reps|bank|picks|"p\d"/.test(text), text);
    if (!["ANSWER"].includes(G.state.phase)) assert.ok(!/truth/.test(text));
    assert.equal(E.publicState(G).counts.length, G.state.phase === "SIGN_REVEAL" || G.state.phase === "RESULTS" ? G.state.revealed : 0);
    const admin = JSON.stringify(E.adminView(G).people);
    assert.ok(!/"m":|"d":|sign/.test(admin), "진행자에게도 생일을 보내지 않음");
  };
  check(); go("next"); check(); go("next"); check();
  for (const c of ["calm", "luck", "storm"]) { play(c, { 1: [true, 1] }); check(); go("prev"); check(); go("next"); go("next"); check(); }
  assert.equal(G.state.phase, "FINAL_GUESS");
  go("next"); check(); go("spin"); check();
  for (let i = 0; i < 14; i++) { go("next"); check(); }
  assert.equal(G.state.phase, "RESULTS");
  assert.equal(E.publicState(G).awards.ranking, null);
  for (let i = 0; i < 4; i++) go("next");
  assert.ok(E.publicState(G).awards.wall.length);
  assert.throws(() => go("next"), /마지막/);
  assert.ok(E.resultTable(G).flat().every((x) => typeof x !== "object"));
});
