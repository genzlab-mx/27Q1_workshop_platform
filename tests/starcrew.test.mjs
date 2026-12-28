// 별자리 원정대 규칙 시험:  node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import "../js/modules/starcrew-engine.js";
const E = globalThis.StarcrewEngine;
const nos = (n) => Array.from({ length: n }, (_, i) => i + 1);
const V = (list) => Object.fromEntries(list.map((v, i) => [i + 1, v == null ? undefined : { v }]).filter((x) => x[1]));
const score = (id, list, x = {}) => { const s = V(list), n = { nos: nos(list.length), ...x }; return nos(list.length).map((no) => E.decide(id, no, s[no], s, n)); };
function game(size = [8, 8, 7, 9], plan) {
  const people = size.flatMap((n, t) => nos(n).map((i) => ({ pid: `p${t + 1}.${i}`, uid: `u${t + 1}.${i}`, name: "사람" + i, team_no: t + 1, sign: (i * 5 + t) % 12, survey: [i % 2 === 0, true, false], joined: true, seen: 1 })));
  const G = { run: "live", now: 0, state: E.newState(null), people, caps: [], answers: [], votes: [], teams: size.map((_, t) => ({ team_no: t + 1, name: t + 1 + "조", is_staff: false })) };
  if (plan) G.state.plan = plan;
  return G;
}
const go = (G, name, a) => E.act(G, name, a || {}, 1000);
const until = (G, phase) => { for (let i = 0; i < 80 && G.state.phase !== phase; i++) go(G, "next"); assert.equal(G.state.phase, phase); };

test("별자리: 이름, 기호, 생일을 모두 읽는다", () => {
  for (const [t, i] of [["사자자리", 4], ["사자", 4], ["♌", 4], ["♌ 사자자리", 4], ["8/1", 4], ["8월 1일", 4], ["2000-12-22", 9], ["1/19", 9], ["1.20", 10], ["leo", 4]]) assert.equal(E.parseSign(t), i, t);
  for (const t of ["", "모름", "13/1", "2/30"]) assert.equal(E.parseSign(t), null, t);
  for (let m = 1; m <= 12; m++) for (let d = 1; d <= 28; d++) assert.ok(E.signOf(m, d) >= 0);
});
test("간식 실종 사건: 답은 하나뿐이고 단서 8개가 모두 필요하다", () => {
  E.CASES.forEach((c) => {
    assert.equal(E.solveCase(c).length, 1, c.title);
    for (let i = -1; i < 7; i++) assert.ok(E.solveCase(c, i).length > 1, c.title + " 단서 " + i);
    assert.equal(E.clueTexts(c).length, 8);
  });
});
test("우리 100명: 가까울수록 높다", () => assert.deepEqual(score("hundred", [50, 53, 56, 60, 65, 75, 76], { truth: 50, n: 100 }), [50, 50, 40, 30, 20, 10, 0]));
test("용암 다리: 4개 조가 몰리면 무너진다(13개 조)", () => {
  assert.equal(E.lavaLimit(13), 4);
  assert.deepEqual(score("lava", [5, 5, 5, 5, 4, 4, 4, 3, 2, 1, 1, null, null]), [0, 0, 0, 0, 40, 40, 40, 30, 20, 10, 10, 0, 0]);
});
test("욕심쟁이 동굴: 가장 깊은 조들은 0점", () => assert.deepEqual(score("cave", [5, 5, 4, 1, null]), [0, 0, 40, 10, 0]));
test("무인도: 다른 조가 많이 고를수록 높다", () => {
  const s = score("island", [[0, 1, 2], [0, 1, 2], [0, 1, 2], [3, 4, 5]]);
  assert.equal(s[3], 0); assert.ok(s[0] > 0 && s.every((x) => x <= 50));
});
test("가치관: 맞은 순위 하나에 10점", () => assert.deepEqual(score("values", [[0, 1, 2, 3, 4], [1, 0, 2, 3, 4], [0, 1, 2, 3, 4]], { ranks: { 1: [0, 1, 2, 3, 4], 2: [0, 1, 2, 3, 4] } }), [50, 30, 0]));
test("변명: 표가 많을수록 높고 최대 50, 냈으면 10", () => assert.deepEqual(score("excuse", ["a", "b", "c", null], { votes: { 1: 10, 2: 3 }, views: { 1: 10, 2: 10, 3: 10 } }), [50, 25, 10, 0]));
test("사건: 범인 30 + 장소 20", () => assert.deepEqual(score("case", [[1, 0], [1, 2], [0, 0], [0, 1]], { answer: { who: 1, where: 0 } }), [50, 30, 20, 0]));
test("협상: 짝과 마지막 세 조", () => {
  assert.deepEqual(E.groupsOf(nos(13)).at(-1), [11, 12, 13]);
  assert.deepEqual(E.groupsOf(nos(4)), [[1, 2], [3, 4]]);
  assert.deepEqual(score("nego", ["share", "share", "steal", "share"]), [30, 30, 50, 0]);
  assert.deepEqual(score("nego", ["steal", "steal", "steal", "share", "share"]), [0, 0, 50, 0, 0]);
});
test("특기 12개의 점수", () => {
  const run = (sign, id, list, x = {}, last = {}, alts = {}) => E.settle({ id, nos: nos(list.length), caps: { 1: { pid: "a", sign } }, subs: V(list), alts, last, x })[0];
  assert.equal(run(0, "lava", [5, 1]).total, 20 + 50 + 10);            // 양: 불 미션
  assert.equal(run(1, "cave", [5, 1]).total, 10 + 0 + 15);             // 황소
  assert.equal(run(3, "lava", [5, 1], {}, { 1: { dec: 0, sign: 0 } }).skill, 20); // 게
  assert.equal(run(3, "lava", [5, 1], {}, { 1: { dec: 10, sign: 0 } }).skill, 0);
  assert.equal(run(4, "lava", [5, 1]).total, 20 + 50 + 20);            // 사자
  assert.equal(run(5, "lava", [5, 1]).out, 20);                       // 처녀는 어디서나 유리
  assert.equal(run(8, "lava", [5, 1]).skill, 20);                     // 사수
  assert.equal(run(8, "cave", [5, 1]).skill, -10);
  assert.equal(run(2, "lava", [5, 1], {}, { 1: { dec: 10, sign: 9 } }).skill, 10); // 염소 다음 대장
  assert.equal(run(10, "cave", [5, 4], {}, {}, { 1: { v: 3 } }).dec, 30); // 물병: 두 번째 답
  assert.equal(run(4, "cave", [5, 4], {}, {}, { 1: { v: 3 } }).dec, 0);   // 물병이 아니면 무시
  assert.equal(run(11, "lava", [5, 1]).skill, 10);                    // 물고기
});
test("조원 수가 달라도 모두 한 번은 나간다", () => {
  for (const plan of [undefined, ["lava", "cave", "island", "nego", "case"]]) {
    const G = game([8, 8, 7, 9, 10, 3], plan); until(G, "RESULTS");
    G.people.forEach((p) => assert.ok(G.caps.some((c) => c.pid === p.pid), p.pid));
    const outs = (t) => G.people.filter((p) => p.team_no === t).map((p) => G.caps.filter((c) => c.pid === p.pid).length);
    if (!plan) { assert.deepEqual(outs(1), Array(8).fill(1)); assert.deepEqual(outs(3).sort(), [1, 1, 1, 1, 1, 1, 2]); }
  }
});
test("이전 단계로 돌아가도 점수가 두 번 더해지지 않는다", () => {
  const G = game(); until(G, "REVEAL"); const a = E.ranking(G);
  go(G, "prev"); assert.ok(E.ranking(G).every((x) => x.score === 0));
  go(G, "next"); assert.deepEqual(E.ranking(G), a);
  go(G, "next"); go(G, "prev"); assert.deepEqual(E.ranking(G), a);
});
test("단서 8개는 조마다 빠짐없이 나뉜다", () => {
  const G = game([8, 7, 9, 3], ["case"]); until(G, "MEET"); const all = E.clueTexts(E.CASES[0]).sort();
  for (const t of [1, 2, 3, 4]) assert.deepEqual([...new Set(G.people.filter((p) => p.team_no === t).flatMap((p) => G.state.r[1].clues[p.pid] || []))].sort(), all);
  G.people.filter((p) => p.team_no === 1).slice(0, 5).forEach((p) => { p.seen = 999; });
  go(G, "redeal", { team_no: 1 });
  assert.equal(new Set(G.people.filter((p) => p.team_no === 1 && p.seen < 90).flatMap((p) => G.state.r[1].clues[p.pid])).size, 8);
});
test("공개 상태에 정답, 단서, 다른 조의 답이 없다", () => {
  const G = game([8, 8, 8]);
  for (let i = 0; i < 80 && G.state.phase !== "RESULTS"; i++) {
    const R = G.state.r[G.state.round], pub = E.publicState(G), raw = JSON.stringify(pub);
    if (G.state.phase !== "REVEAL") { assert.ok(!pub.results && !pub.show); assert.ok(!/truth|clues|ballots|peek|answer|crime/.test(raw), raw); }
    assert.ok(!/p\d\.\d/.test(raw), "Knox ID"); assert.ok(R || true);
    if (G.state.phase === "BRIEF" && !raw.includes('"mission":"hundred"')) assert.ok(!pub.survey);
    go(G, "next");
  }
});
test("변명 숨기기: 투표에서 빠지고 화면에도 나오지 않는다", () => {
  const G = game([8, 8, 8], ["excuse"]); until(G, "MEET");
  for (const t of [1, 2, 3]) go(G, "answer", { team_no: t, text: t + " 오리가 엘리베이터를 탔다" });
  go(G, "next"); assert.ok(Object.values(G.state.r[1].ballots).every((b) => b.length === 2));
  G.people.filter((p) => p.team_no === 1).forEach((p) => E.apply(G, { op: "vote", round: 1, pid: p.pid, team_no: 2 }));
  go(G, "hide", { team_no: 2, on: true }); go(G, "next");
  assert.ok(!JSON.stringify(E.publicState(G)).includes("2 오리가")); assert.equal(G.state.r[1].results[1].dec, 10);
});
test("대장이 바뀌면 비밀 순위와 답을 지운다", () => {
  const G = game([8, 8], ["values"]); until(G, "MEET"); const c = E.capOf(G, 1, 1).pid;
  E.apply(G, { op: "rank", round: 1, team_no: 1, rank: [0, 1, 2, 3, 4] }); go(G, "answer", { team_no: 1, text: "1 2 3 4 5" });
  go(G, "captain", { team_no: 1, pid: c }); assert.ok(E.answerOf(G, 1, 1).rank);
  go(G, "captain", { team_no: 1, pid: G.people.find((p) => p.team_no === 1 && p.pid !== c).pid });
  assert.equal(E.answerOf(G, 1, 1).rank, null); assert.equal(E.answerOf(G, 1, 1).data, null);
});
test("정보 특기: 우리 조를 빼고 센다", () => {
  const G = game([8, 8, 8, 8], ["lava"]); until(G, "MEET");
  [["1", "50"], ["2", "50"], ["3", "50"], ["4", "20"]].forEach(([t, x]) => go(G, "answer", { team_no: Number(t), text: x })); go(G, "next");
  assert.match(E.useSkill(G, 1, 2, { team: 4 }), /4조의 선택: 20점 다리/);
  assert.match(E.useSkill(G, 1, 6, { a: 4, b: 1 }), /50점/); assert.match(E.useSkill(G, 2, 6, { a: 1, b: 4 }), /50점/);
  assert.match(E.useSkill(G, 1, 7, {}), /50점/); assert.throws(() => E.useSkill(G, 1, 2, { team: 1 }));
});
test("진행한 미션은 바꿀 수 없고, 미션을 빼면 짧아진다", () => {
  const G = game(); go(G, "plan", { plan: ["cave", "lava"] }); until(G, "MEET");
  assert.throws(() => go(G, "plan", { plan: ["lava", "cave"] })); go(G, "plan", { plan: ["cave", "nego", "lava"] });
  until(G, "RESULTS"); assert.equal(Object.keys(G.state.r).length, 3);
  assert.ok(!E.awardList(G.state).includes("excuse")); assert.ok(E.resultTable(G).length > 10);
});
test("설문 질문을 고치면 답을 다시 받는다", () => {
  const G = game(); go(G, "content", { id: "hundred", content: { questions: ["가", "나", "다"], pick: 1 } });
  assert.ok(G.people.every((p) => p.survey === null)); assert.throws(() => { until(G, "MEET"); }, /설문/);
});
