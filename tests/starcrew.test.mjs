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
  G.state.settings.practice = false; // 연습은 아래에서 따로 시험합니다
  if (plan) G.state.plan = plan;
  return G;
}
const go = (G, name, a) => E.act(G, name, a || {}, 1000);
const until = (G, phase) => { for (let i = 0; i < 80 && G.state.phase !== phase; i++) go(G, "next"); assert.equal(G.state.phase, phase); };

test("별자리: 이름, 기호, 생일을 모두 읽는다", () => {
  for (const [t, i] of [["사자자리", 4], ["사자", 4], ["♌", 4], ["♌ 사자자리", 4], ["8/1", 4], ["8월 1일", 4], ["2000-12-22", 9], ["1/19", 9], ["1.20", 10], ["leo", 4],
    ["사자자리(Leo)", 4], ["궁수자리", 8], ["사수", 8], ["저울자리", 6], ["천칭", 6], ["산양자리", 9], ["양자리", 0], ["게자리", 3], ["19950801", 4], ["950801", 4], ["0801", 4], ["95.8.1", 4], ["1995. 8. 1.", 4]]) assert.equal(E.parseSign(t), i, t);
  for (const t of ["", "모름", "13/1", "2/30", "1301", "사자자리 또는 게자리"]) assert.equal(E.parseSign(t), null, t);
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
test("욕심쟁이 동굴: 5층이 3곳 이하면 그 조들만 50점, 아니면 가장 깊은 조들이 0점", () => {
  assert.deepEqual(score("cave", [5, 4, 4, 1, null]), [50, 0, 0, 0, 0]);
  assert.deepEqual(score("cave", [5, 5, 5, 4, 1, null]), [50, 50, 50, 0, 0, 0]);
  assert.deepEqual(score("cave", [5, 5, 5, 5, 4, 1, null]), [0, 0, 0, 0, 40, 10, 0]);
  assert.deepEqual(score("cave", [4, 4, 3, 1, null]), [0, 0, 30, 10, 0]); // 5층에 아무도 없으면
  const alt = (list, a) => { const s = V(list); return E.decide("cave", 1, { v: a }, s, { nos: nos(list.length) }); }; // 1조의 두 번째 답
  assert.equal(alt([3, 5, 5, 1], 5), 50); assert.equal(alt([3, 5, 5, 5], 5), 0); assert.equal(alt([5, 5, 5, 5], 3), 30); assert.equal(alt([5, 5, 5], 3), 0);
  const G = game([6, 6, 6, 6, 6], ["cave"]); until(G, "MEET"); [5, 5, 5, 4, 2].forEach((x, i) => go(G, "answer", { team_no: i + 1, text: String(x) })); until(G, "REVEAL");
  assert.deepEqual(E.publicState(G).show, { counts: [0, 1, 0, 1, 3], win: true }); assert.deepEqual(E.publicState(G).results.map((r) => r.dec), [50, 50, 50, 0, 0]);
});
test("무인도: 다른 조가 많이 고를수록 높다", () => {
  const s = score("island", [[0, 1, 2], [0, 1, 2], [0, 1, 2], [3, 4, 5]]);
  assert.equal(s[3], 0); assert.ok(s[0] > 0 && s.every((x) => x <= 50));
});
test("가치관: 맞은 순위 하나에 10점", () => assert.deepEqual(score("values", [[0, 1, 2, 3, 4], [1, 0, 2, 3, 4], [0, 1, 2, 3, 4]], { ranks: { 1: [0, 1, 2, 3, 4], 2: [0, 1, 2, 3, 4] } }), [50, 30, 0]));
test("변명: 평균 표면 25, 두 배부터 50, 냈으면 10, 표가 같으면 점수도 같다", () => {
  assert.deepEqual(score("excuse", ["a", "b", "c", "d", "e", null], { votes: { 1: 12, 2: 6, 3: 6, 4: 1, 5: 5 }, lines: 5 }), [50, 25, 25, 10, 20, 0]);
  assert.deepEqual(score("excuse", ["a", "b"], { votes: {}, lines: 2 }), [10, 10]);
});
test("사건: 범인 30 + 장소 20", () => assert.deepEqual(score("case", [[1, 0], [1, 2], [0, 0], [0, 1]], { answer: { who: 1, where: 0 } }), [50, 30, 20, 0]));
test("눈치싸움: 짝과 마지막 세 조", () => {
  assert.deepEqual(E.groupsOf(nos(13)).at(-1), [11, 12, 13]);
  assert.deepEqual(E.groupsOf(nos(4)), [[1, 2], [3, 4]]);
  assert.deepEqual(score("nego", ["share", "share", "steal", "share"]), [30, 30, 50, 0]);
  assert.deepEqual(score("nego", ["steal", "steal", "steal", "share", "share"]), [0, 0, 50, 0, 0]);
});
// fx: 조마다의 능력 {조: [효과, 점수]}, list: 조마다의 문제 점수 ÷ 10 (5는 0점, null은 미제출). 순위 맞히기로 그 점수를 만듭니다
const fight = (fx, list, { aims = {}, last = {}, alts = {}, id = "values", turn = 0 } = {}) => {
  const skills = E.SKILLS.map((s) => ({ ...s })), caps = {};
  nos(list.length).forEach((no) => { const [f, v] = fx[no] || ["custom", null]; skills[no] = { fx: f, name: "시험", v: v || null, text: "" }; caps[no] = { pid: "p" + no, sign: no }; });
  return E.settle({ id, nos: nos(list.length), caps, subs: id === "values" ? V(list.map((k) => (k == null ? null : [0, 1, 2, 3, 4].map((i) => (i < k % 5 ? i : -1))))) : V(list), alts, last, aims, skills, turn, x: { ranks: Object.fromEntries(nos(list.length).map((no) => [no, [0, 1, 2, 3, 4]])) } });
};
test("답을 내지 않은 조는 자동으로 고르고, 끄면 미제출로 둔다", () => {
  for (const id of ["hundred", "lava", "values", "island", "nego", "cave", "case", "excuse"]) for (const on of [true, false]) {
    const G = game(undefined, [id]);
    G.people.forEach((p) => { p.joined = true; });
    go(G, "settings", { settings: { ...G.state.settings, auto: on } });
    until(G, "MEET");
    if (id === "nego") go(G, "answer", { team_no: 1, text: "나누기" });
    until(G, "REVEAL");
    const R = G.state.results || G.state.round_data?.results || E.publicState(G).results;
    assert.equal(R.length, 4, id);
    R.forEach((r) => {
      const own = id === "nego" && r.no === 1;
      assert.equal(r.auto, on && !own, id + " " + on);
      assert.equal(/미제출|순위 없음/.test(r.text), !on && !own, id + " " + on + " " + r.text);
    });
  }
});
test("자동 선택 설정이 없는 예전 저장값은 켜진 것으로 본다", () => {
  const G = game(undefined, ["lava"]); delete G.state.settings.auto;
  until(G, "REVEAL"); assert.ok(E.publicState(G).results.every((r) => r.auto));
});
test("리허설은 실제 명단으로, 입장하지 않은 사람도 모두 참가한다", () => {
  const L = game([3, 2, 2]);
  L.teams[1].name = "두 번째"; L.teams[2].is_staff = true;
  L.people.forEach((p) => { p.joined = false; }); L.people[0].sign = null;
  const G = E.rehearse(L, L.state);
  assert.deepEqual(G.people.map((p) => [p.pid, p.name, p.team_no]), L.people.slice(0, 5).map((p) => [p.pid, p.name, p.team_no]));
  assert.deepEqual(G.teams.map((t) => t.name), ["1조", "두 번째"]);
  assert.ok(G.people[0].sign >= 0 && L.people[0].sign === null); assert.equal(G.people[1].sign, L.people[1].sign);
  assert.equal(E.active(G).length, 5);
  for (let i = 0; i < 3; i++) go(G, "bots");
  until(G, "RESULTS");
  assert.equal(E.rehearse({ ...L, people: [] }, null).people.length, 108);
});
test("입장 → 자기소개 → 능력 설명 → 작전 짜기, 거꾸로도 된다", () => {
  const G = game();
  assert.equal(E.introSec(G.state), 600); assert.equal(E.introSec({ settings: { intro: 300 } }), 600); // 예전 기본값도 10분으로
  go(G, "settings", { settings: { ...G.state.settings, hello: 300 } }); assert.equal(E.introSec(G.state), 300); // 직접 5분으로 정하면 5분
  go(G, "settings", { settings: { ...G.state.settings, hello: 90 } });
  go(G, "next"); assert.equal(G.state.phase, "INTRO"); assert.equal(E.publicState(G).ends, 91000);
  go(G, "timer", { do: "add" }); assert.equal(G.state.timer.ends, 121000);
  go(G, "next"); assert.equal(G.state.phase, "GUIDE"); assert.equal(G.state.timer.ends, null);
  go(G, "next"); assert.equal(G.state.phase, "RULES");
  for (const p of ["GUIDE", "INTRO", "LOBBY"]) { go(G, "prev"); assert.equal(G.state.phase, p); }
  assert.equal(G.state.timer.ends, null);
  assert.ok(E.TRAITS.length === 12 && E.TRAITS.every((t) => new Set(t).size === 3));
  E.SIGNS.forEach((_, i) => assert.ok(E.skillOf(null, i).gain));
});
const S = (r) => r.map((x) => x.skill);
test("지목하는 능력", () => {
  const D = [3, 1, 5, 0]; // 문제 점수 30, 10, 0(가장 깊음), 미제출 0
  const at = (f, v, to, more = {}) => S(fight({ 1: [f, v], ...more }, D, { aims: { 1: to } }));
  assert.deepEqual(at("duel", 10, 2), [10, -10, 0, 0]);
  assert.deepEqual(S(fight({ 2: ["duel", 10] }, D, { aims: { 2: 1 } })), [10, -10, 0, 0]); // 지면 내준다
  assert.deepEqual(at("steal", 20, 2), [10, -10, 0, 0]);  // 있는 만큼만
  assert.deepEqual(at("steal", 20, 3), [0, 0, 0, 0]);
  assert.deepEqual(at("swap", null, 2), [-20, 20, 0, 0]);
  assert.deepEqual(S(fight({ 2: ["swap"] }, D, { aims: { 2: 1 } })), [-20, 20, 0, 0]);
  assert.deepEqual(S(fight({ 2: ["share"] }, D, { aims: { 2: 1 } })), [-10, 10, 0, 0]);
  assert.deepEqual(at("ally", 10, 2), [10, 10, 0, 0]); assert.deepEqual(at("ally", 10, 3), [0, 0, 0, 0]);
  assert.deepEqual(S(fight({ 2: ["copy"] }, D, { aims: { 2: 1 } })), [0, 20, 0, 0]); assert.deepEqual(at("copy", null, 2), [0, 0, 0, 0]);
  assert.deepEqual(S(fight({ 2: ["bet", 20] }, D, { aims: { 2: 1 } })), [0, 20, 0, 0]); assert.deepEqual(at("bet", 20, 2), [0, 0, 0, 0]);
  assert.deepEqual(S(fight({ 1: ["duel", 10] }, D)), [0, 0, 0, 0]); assert.deepEqual(at("duel", 10, 1), [0, 0, 0, 0]); // 지목 없음, 자기 조
});
test("철벽은 해로운 지목만 막고, 여러 조가 노려도 가진 점수보다 많이 잃지 않는다", () => {
  assert.deepEqual(S(fight({ 1: ["steal", 10], 2: ["shield", 10] }, [3, 1, 5], { aims: { 1: 2 } })), [0, 0, 0]);
  assert.deepEqual(S(fight({ 1: ["ally", 10], 2: ["shield", 10] }, [3, 1, 5], { aims: { 1: 2 } })), [10, 10, 0]);
  assert.deepEqual(S(fight({ 3: ["shield", 10] }, [3, 1, 5])), [0, 0, 10]);
  // 황소 조(2조)가 점수를 얻거나 그대로면 막지 않습니다. 3 → 30점, 1 → 10점, 5 → 0점(철벽 +10)
  const wall = (fx, list, v = 10) => { const x = fight({ 1: [fx, v], 2: ["shield", 10] }, list, { aims: { 1: 2 } }); return [x[0].total, x[1].total]; };
  assert.deepEqual(wall("share", [3, 1, 5]), [20, 20]); assert.deepEqual(wall("share", [1, 3, 5]), [10, 30]);
  assert.deepEqual(wall("swap", [3, 1, 5]), [10, 30]); assert.deepEqual(wall("swap", [1, 3, 5]), [10, 30]);
  assert.deepEqual(wall("duel", [1, 3, 5]), [0, 40]); assert.deepEqual(wall("duel", [3, 1, 5]), [30, 10]); assert.deepEqual(wall("duel", [3, 3, 5]), [30, 30]);
  assert.deepEqual(wall("steal", [1, 5, 4]), [10, 10]); // 철벽으로 받은 10점도 지킨다
  const r = fight({ 1: ["steal", 20], 2: ["steal", 20], 3: ["steal", 20] }, [1, 1, 1, 3, 5], { aims: { 1: 4, 2: 4, 3: 4 } });
  assert.equal(fight({ 1: ["swap"], 2: ["steal", 30] }, [4, 1, 5], { aims: { 1: 3, 2: 1 } })[0].total, 0); // 맞바꾸고 빼앗겨도 0점까지
  assert.equal(r[3].skill, -30); assert.equal(r[3].total, 0);
});
test("앞의 능력으로 바뀐 점수가 다음 능력으로 이어진다", () => {
  const D = [4, 3, 1, 5]; // 40, 30, 10, 0
  assert.deepEqual(S(fight({ 3: ["steal", 10], 4: ["swap"] }, D, { aims: { 3: 1, 4: 1 } })), [-40, 0, 10, 30]); // 40 → 30 으로 준 점수를 맞바꾼다
  assert.deepEqual(S(fight({ 1: ["swap"], 4: ["swap"] }, D, { aims: { 1: 4, 4: 1 } })), [0, 0, 0, 0]); // 서로 맞바꾸면 제자리
  assert.deepEqual(S(fight({ 1: ["swap"], 2: ["swap"] }, D, { aims: { 1: 3, 2: 3 } })), [-30, 10, 20, 0]); // 1↔3 다음 2↔3
  assert.deepEqual(S(fight({ 1: ["swap"], 2: ["swap"] }, D, { aims: { 1: 3, 2: 3 }, turn: 1 })), [-10, -20, 30, 0]); // 다음 라운드에는 2조부터
  assert.deepEqual(S(fight({ 1: ["steal", 30], 2: ["steal", 30] }, D, { aims: { 1: 3, 2: 3 } })), [10, 0, -10, 0]); // 먼저 가져간 조만
  assert.deepEqual(S(fight({ 2: ["plus", 20], 1: ["duel", 10] }, D, { aims: { 1: 2 } })), [-10, 30, 0, 0]); // 오른 점수로 결투
});
test("저절로 적용되는 능력", () => {
  const one = (f, v, list, o) => fight({ 1: [f, v] }, list, o)[0];
  assert.equal(one("top", 15, [3, 1, 5]).skill, 15); assert.equal(one("top", 15, [1, 3, 5]).skill, 0);
  assert.equal(one("comfort", 20, [3, 5], { last: { 1: { dec: 0 } } }).skill, 20); assert.equal(one("comfort", 20, [3, 5], { last: { 1: { dec: 10 } } }).skill, 0);
  assert.equal(one("neighbor", 10, [5, 3]).skill, 10); assert.equal(one("plus", 10, [3, 5]).skill, 10);
  assert.equal(one("gamble", 20, [3, 5]).skill, 20); assert.equal(one("gamble", 20, [5, 3]).skill, -10);
  assert.equal(one("floor", 20, [1, 5]).total, 20); assert.equal(one("floor", 20, [5, 3]).total, 20); assert.equal(one("floor", 20, [3, 5]).skill, 0);
  const baton = { last: { 1: { dec: 10, fx: "baton", v: 15 } } };
  assert.equal(one("plus", 10, [3, 5], baton).skill, 25); assert.equal(one("plus", 10, [5, 3], baton).skill, 0);
  assert.equal(E.skillOf([{ fx: "없어진 효과" }], 0).fx, "duel");
  assert.match(E.skillOf([{ fx: "baton", name: "큰 그림", v: null }], 0).text, /\+15/); // 점수 없이 저장된 예전 능력
  assert.equal(one("alt", null, [4, 4], { id: "cave", alts: { 1: { v: 3 } } }).dec, 30); assert.equal(one("plus", 10, [4, 4], { id: "cave", alts: { 1: { v: 3 } } }).dec, 0);
});
test("능력 고치기: 확인하고, 다음 라운드부터 적용하고, 다시 시작해도 남는다", () => {
  const G = game([8, 8, 8]), list = E.SKILLS.map((s) => ({ ...s })); list[0] = { fx: "steal", name: "낚아채기", v: 25, text: null };
  for (const bad of [{ fx: "없음" }, { fx: "toString" }, { fx: "steal", v: 0 }, { fx: "steal", v: 99 }, { name: "" }, { fx: "custom", text: "" }]) assert.throws(() => go(G, "skills", { skills: list.map((s, i) => (i ? s : { ...s, ...bad })) }));
  assert.throws(() => go(G, "skills", { skills: list.slice(1) }));
  until(G, "MEET"); go(G, "skills", { skills: list });
  assert.equal(E.publicState(G).skills[0].fx, "duel"); until(G, "REVEAL"); until(G, "BRIEF");
  assert.equal(E.publicState(G).skills[0].name, "낚아채기"); assert.match(E.skillOf(E.publicState(G).skills, 0).text, /25점/);
  go(G, "restart"); assert.equal(G.state.skills[0].fx, "steal"); go(G, "skills", { reset: true }); assert.deepEqual(G.state.skills, E.SKILLS);
});
test("출전자가 바뀌면 지목을 지우고, 합계는 항상 맞는다", () => {
  const G = game([8, 8, 8], ["cave"]); until(G, "MEET"); const c = E.capOf(G, 1, 1).pid;
  E.apply(G, { op: "aim", round: 1, team_no: 1, aim: 2 }); go(G, "captain", { team_no: 1, pid: G.people.find((p) => p.team_no === 1 && p.pid !== c).pid });
  assert.equal(E.answerOf(G, 1, 1).aim, null); until(G, "REVEAL");
  G.state.r[1].results.forEach((x) => { assert.equal(x.total, x.dec + x.skill); assert.equal(x.skill, x.notes.reduce((a, n) => a + n.p, 0)); });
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
test("변명 투표: 자기 조를 뺀 모든 변명이 한 번씩, 사람마다 다른 차례로", () => {
  const G = game(Array(18).fill(6), ["excuse"]); until(G, "VOTE");
  const all = G.people.map((p) => [p.team_no, G.state.r[1].ballots[p.pid]]);
  for (const [no, b] of all) assert.deepEqual(b.slice().sort((x, y) => x - y), nos(18).filter((x) => x !== no));
  assert.ok(new Set(all.map(([, b]) => b[0])).size > 5);
  assert.equal(E.voteSec({ settings: { vote: 60 } }), 120); // 예전 설정이 남아 있어도 2분
});
test("변명 숨기기: 투표에서 빠지고 화면에도 나오지 않는다", () => {
  const G = game([8, 8, 8], ["excuse"]); until(G, "MEET");
  for (const t of [1, 2, 3]) go(G, "answer", { team_no: t, text: t + " 오리가 엘리베이터를 탔다" });
  until(G, "VOTE"); assert.ok(Object.values(G.state.r[1].ballots).every((b) => b.length === 2));
  G.people.filter((p) => p.team_no === 1).forEach((p) => E.apply(G, { op: "vote", round: 1, pid: p.pid, team_no: 2 }));
  go(G, "hide", { team_no: 2, on: true }); go(G, "next");
  assert.ok(!JSON.stringify(E.publicState(G)).includes("2 오리가")); assert.equal(G.state.r[1].results[1].dec, 10);
});
test("출전자가 바뀌면 비밀 순위와 답을 지운다", () => {
  const G = game([8, 8], ["values"]); until(G, "MEET"); const c = E.capOf(G, 1, 1).pid;
  E.apply(G, { op: "rank", round: 1, team_no: 1, rank: [0, 1, 2, 3, 4] }); go(G, "answer", { team_no: 1, text: "1 2 3 4 5" });
  go(G, "captain", { team_no: 1, pid: c }); assert.ok(E.answerOf(G, 1, 1).rank);
  go(G, "captain", { team_no: 1, pid: G.people.find((p) => p.team_no === 1 && p.pid !== c).pid });
  assert.equal(E.answerOf(G, 1, 1).rank, null); assert.equal(E.answerOf(G, 1, 1).data, null);
});
test("정보 능력: 우리 조를 빼고 센다", () => {
  const G = game([8, 8, 8, 8], ["lava"]); until(G, "MEET");
  [["1", "50"], ["2", "50"], ["3", "50"], ["4", "20"]].forEach(([t, x]) => go(G, "answer", { team_no: Number(t), text: x })); go(G, "next");
  assert.match(E.useSkill(G, 1, 2, { team: 4 }), /4조의 선택: 20점 다리/); const other = G.state.r[1].skills; other[6] = { ...other[6], fx: "scale" }; other[7] = { ...other[7], fx: "danger" };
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
test("발표 연출: 차례대로 더하면 서버가 계산한 점수와 같다", () => {
  const ids = Object.keys(E.FX);
  for (let g = 0; g < 400; g++) {
    const n = 3 + (g % 11), pick = (k) => Math.floor(Math.random() * k), fx = {}, aims = {}, last = {};
    nos(Math.min(n, 11)).forEach((no) => { const f = ids[pick(ids.length)]; fx[no] = [f, E.FX[f].v]; aims[no] = 1 + pick(n); last[no] = { dec: pick(2) * 10, fx: pick(2) ? "baton" : "plus", v: 15, sign: 9, sk: "큰 그림" }; });
    const res = fight(fx, nos(Math.min(n, 11)).map(() => 1 + pick(5)), { aims, last }), plan = E.revealPlan(res), sum = {};
    plan.acts.forEach((a) => { assert.ok(a.t && a.sk && a.sign != null); a.ch.forEach(([no, d]) => { sum[no] = (sum[no] || 0) + d; }); });
    res.forEach((x) => assert.equal(sum[x.no] || 0, x.skill));
    assert.equal(plan.each, plan.acts.length ? 3000 : 0); // 능력이 많아도 빨라지지 않습니다
    assert.equal(E.revealPlan(res, 4.5).end, 4600 + plan.acts.length * 4500);
  }
  const s = E.revealPlan(fight({ 2: ["swap"] }, [3, 1, 5], { aims: { 2: 1 } }));
  assert.deepEqual(s.acts.map((a) => [a.no, a.to, a.ch]), [[2, 1, [[2, 20], [1, -20]]]]); assert.equal(E.revealPlan([{ no: 1 }]).end, 4600);
});
test("연습 문제: 본게임처럼 풀고, 끝나면 답과 점수와 출전 기록이 사라진다", () => {
  const G = game(undefined, ["hundred", "cave"]); G.state.settings.practice = true;
  until(G, "GUIDE"); go(G, "next");
  let pub = E.publicState(G);
  assert.deepEqual([pub.phase, pub.practice, pub.round, pub.mission, pub.data.n, pub.rounds], ["BRIEF", true, 1, "hundred", 199, 2]);
  assert.ok(pub.survey, "연습 중에도 본게임 설문을 받는다"); assert.ok(!JSON.stringify(pub).includes("truth"));
  go(G, "next"); assert.equal(G.state.timer.ends, 1000 + 60000); assert.ok(G.caps.length >= 4);
  go(G, "answer", { team_no: 1, text: "a 14" }); go(G, "answer", { team_no: 2, text: "B타워 14층" }); go(G, "answer", { team_no: 3, text: "A 3" }); go(G, "answer", { team_no: 4, text: "b 3" });
  for (const text of ["14", "A", "C 14", "A 0", "B 100"]) assert.throws(() => go(G, "answer", { team_no: 1, text }), /형식/);
  assert.throws(() => go(G, "plan", { plan: ["hundred", "quiz"] }));
  go(G, "plan", { plan: ["cave", "hundred"] }); go(G, "plan", { plan: ["hundred", "cave"] }); // 본게임은 아직 시작 전입니다
  assert.throws(() => go(G, "content", { id: "practice", content: { question: "가", tower: 0, floor: 1 } }), /연습/);
  go(G, "next"); assert.equal(G.state.phase, "SKILL"); go(G, "next");
  pub = E.publicState(G); assert.deepEqual(pub.results.slice(0, 4).map((x) => [x.dec, x.text]), [[50, "A타워 14층"], [25, "B타워 14층"], [25, "A타워 3층"], [0, "B타워 3층"]]); assert.equal(pub.show.answer, "A타워 14층"); assert.equal(pub.show.one, 2); assert.equal(pub.pace, 3);
  go(G, "prev"); go(G, "next"); go(G, "next");
  assert.deepEqual([G.state.phase, G.state.round, G.state.practice, G.state.r, G.caps, G.answers], ["RULES", 0, false, {}, [], []]);
  assert.ok(E.ranking(G).every((t) => t.score === 0));
  go(G, "next"); pub = E.publicState(G); assert.deepEqual([pub.practice, pub.round, pub.data.n], [false, 1, 32]);
  go(G, "prev"); assert.equal(G.state.phase, "RULES"); go(G, "prev"); assert.equal(G.state.phase, "GUIDE");
  until(G, "RESULTS"); assert.equal(E.resultTable(G)[1].filter((x) => x === "우리 100명").length, 1);
});
test("모든 미션에 능력 시간이 있고, 변명 대회는 그다음에 투표한다", () => {
  for (const { id } of E.MISSIONS) {
    const G = game([6, 6, 6], [id]); until(G, "MEET"); go(G, "next"); assert.equal(G.state.phase, "SKILL", id); assert.equal(G.state.timer.ends, 31000);
    if (id === "excuse" || id === "nego") assert.throws(() => E.useSkill(G, 1, 2, { team: 2 }), /이번 미션/);
    go(G, "prev"); assert.equal(G.state.phase, "MEET"); go(G, "next"); go(G, "next"); assert.equal(G.state.phase, id === "excuse" ? "VOTE" : "REVEAL");
    if (id === "excuse") { go(G, "prev"); assert.equal(G.state.phase, "SKILL"); go(G, "next"); go(G, "next"); assert.equal(G.state.phase, "REVEAL"); }
  }
});
test("결과 공개: 진행자가 눌러야 능력이 발동되고, 이전 단계로 다시 보여 줄 수 있다", () => {
  const G = game([6, 6, 6], ["cave", "lava"]); G.state.skills = G.state.skills.map(() => ({ fx: "plus", name: "시험", v: 10, text: null }));
  until(G, "MEET"); [["1", "2"], ["2", "3"], ["3", "4"]].forEach(([t, x]) => go(G, "answer", { team_no: Number(t), text: x })); until(G, "REVEAL");
  let pub = E.publicState(G); const plan = () => E.revealPlan(pub.results, pub.pace, pub.at, pub.fire);
  assert.equal(pub.fire, null); assert.ok(E.waiting(G.state)); assert.equal(plan().begin, Infinity); assert.equal(plan().end, Infinity);
  E.act(G, "next", {}, 21000); pub = E.publicState(G); assert.deepEqual([pub.phase, pub.round, pub.fire], ["REVEAL", 1, 21000]); assert.equal(plan().begin, 20600); assert.equal(plan().end, 20600 + 2 * 3000);
  const rank = E.ranking(G); go(G, "prev"); assert.ok(E.waiting(G.state)); assert.deepEqual(E.ranking(G), rank);
  go(G, "next"); assert.equal(E.publicState(G).fire, 1000); go(G, "next"); assert.deepEqual([G.state.phase, G.state.round], ["BRIEF", 2]);
  const N = game([6, 6], ["cave"]); N.state.skills = N.state.skills.map(() => ({ fx: "custom", name: "시험", v: null, text: "말로" })); until(N, "REVEAL");
  assert.ok(!E.waiting(N.state)); go(N, "next"); assert.equal(N.state.phase, "RESULTS"); // 보여 줄 능력이 없으면 기다리지 않는다
});
test("리허설: 회의 중에 지목하지 않고 능력 시간에 지목한다", () => {
  for (const [plan, info] of [["hundred", true], ["lava", true], ["nego", true]]) {
    const G = E.rehearse(game([6, 6, 6, 6, 6, 6]), null); G.state.settings.practice = info && plan === "hundred"; G.state.plan = [plan];
    G.state.skills = G.state.skills.map(() => ({ fx: "steal", name: "시험", v: 10, text: null }));
    for (let k = 0; k < 8; k++) go(G, "bots"); until(G, "MEET"); for (let k = 0; k < 20; k++) go(G, "bots");
    assert.equal(G.answers.filter((a) => a.data).length, 6); assert.equal(G.answers.filter((a) => a.aim != null).length, info ? 0 : 6);
    if (info) { go(G, "next"); for (let k = 0; k < 9; k++) go(G, "bots"); assert.equal(G.answers.filter((a) => a.aim != null).length, 6); }
  }
});
test("연습 문제: 건너뛰기, 되돌아가기, 처음부터, 끄기", () => {
  for (const at of ["BRIEF", "MEET", "SKILL", "REVEAL"]) {
    const G = game(); G.state.settings.practice = true; until(G, at); assert.ok(G.state.practice);
    go(G, "skip"); assert.deepEqual([G.state.phase, G.state.practice, G.state.round, G.caps, G.answers], ["RULES", false, 0, [], []]); assert.throws(() => go(G, "skip"));
  }
  const G = game(); G.state.settings.practice = true; until(G, "BRIEF"); go(G, "prev"); assert.deepEqual([G.state.phase, G.state.round, G.state.practice], ["GUIDE", 0, false]);
  until(G, "MEET"); assert.ok(!E.rehearse(G, G.state).state.practice); go(G, "restart"); assert.ok(!G.state.practice); assert.equal(G.state.phase, "LOBBY");
  go(G, "content", { id: "practice", content: { question: "회의실은 어디일까요?", tower: 1, floor: "30" } }); until(G, "MEET"); assert.equal(E.publicState(G).data.question, "회의실은 어디일까요?"); assert.equal(G.state.r[1].truth, 130);
  for (const floor of ["", 100, "가"]) assert.throws(() => { go(G, "restart"); go(G, "content", { id: "practice", content: { question: "가", tower: 0, floor } }); }, /정답/);
  go(G, "settings", { settings: { ...G.state.settings, practice: false, pace: "4.5" } }); until(G, "RULES"); assert.equal(G.state.settings.pace, 4.5);
  assert.throws(() => go(G, "settings", { settings: { ...G.state.settings, pace: 1 } }), /2~6/);
  const old = game(); delete old.state.settings.practice; delete old.state.settings.pace; old.state.content.practice = { question: "예전 문제", truth: 59 }; until(old, "REVEAL"); assert.ok(old.state.practice); assert.equal(E.publicState(old).pace, 3); // 예전에 저장된 상태
});
