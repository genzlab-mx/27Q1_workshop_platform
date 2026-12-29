// 별자리 원정대 동시 접속 시험: 가짜 휴대폰 108대가 실제 서버에 접속해 처음부터 시상까지 진행합니다.
//   $env:ADMIN_PASSWORD = "관리자 비밀번호"; node scripts/starcrew-load.mjs --yes
//   옵션: --people 108  --teams 18
// config.js 의 실제 DB 를 씁니다. 명단이 비어 있을 때만 시작하고, 끝나면 만든 것을 모두 지웁니다.
import fs from "node:fs";
import "../js/modules/starcrew-engine.js";
const E = globalThis.StarcrewEngine;
const opt = (name, value) => { const i = process.argv.indexOf("--" + name); return i < 0 ? value : Number(process.argv[i + 1]); };
const N = opt("people", 108), T = opt("teams", 18);
const text = fs.readFileSync(new URL("../config.js", import.meta.url), "utf8");
const conf = (k) => (text.match(new RegExp(k + '\\s*:\\s*"([^"]*)"')) || [])[1];
const url = conf("supabaseUrl"), key = conf("supabaseKey"), code = conf("sessionCode"), password = process.env.ADMIN_PASSWORD;
if (!url || !key) throw new Error("config.js 에 Supabase 주소와 공개 키가 없어요");
if (!password) throw new Error("환경 변수 ADMIN_PASSWORD 를 넣어 주세요");
if (!process.argv.includes("--yes")) { console.log(url + " 의 실제 DB에 가짜 참가자 " + N + "명이 들어갑니다. 계속하려면 --yes 를 붙이세요."); process.exit(); }

const headers = { apikey: key, "Content-Type": "application/json" };
const problems = [], times = [];
const check = (ok, what) => { if (!ok && !problems.includes(what)) problems.push(what); };
async function post(path, body) {
  const at = performance.now();
  const res = await fetch(url + path, { method: "POST", headers, body: JSON.stringify(body) });
  const data = await res.json().catch(() => null);
  if (path.startsWith("/rest")) times.push(performance.now() - at);
  if (!res.ok) throw new Error((data && (data.error || data.message)) || path + " " + res.status);
  return data;
}
const rpc = (name, args) => post("/rest/v1/rpc/" + name, args || {});
const admin = (action, extra) => post("/functions/v1/admin", { password, code, action, ...extra });
const until = async (what, fn, sec = 15) => { for (const end = Date.now() + sec * 1000; ; await new Promise((r) => setTimeout(r, 150))) { if (await fn()) return; if (Date.now() > end) { check(false, what + ": " + sec + "초 안에 끝나지 않음"); return; } } };

const start = await admin("roster");
if (start.participants.length) throw new Error("명단에 " + start.participants.length + "명이 있어요. 실제 자료를 지키기 위해 명단이 빈 프로젝트에서만 실행합니다");
const before = new Set(start.teams.map((t) => t.team_no));

class Phone {
  constructor(i) {
    Object.assign(this, { i, id: "sbot." + i, team: (i % T) + 1, token: "starcrew-load-token-" + i + "-" + Math.random(), pub: null, me: null });
    this.sign = i % 12;
    this.survey = [i % 3 !== 0, i % 2 === 0, i % 5 === 0];
  }
  call(name, args) { return rpc(name, { p_knox_id: this.id, p_token: this.token, ...args }); }
  async join(session) {
    await rpc("wc_enter", { p_knox_id: this.id });
    this.me = await this.call("wc_starcrew_me");
    if (this.i % 4 === 0) await this.call("wc_starcrew_sign", { p_sign: this.sign }); // 나머지는 관리자가 한꺼번에 넣습니다
    await this.call("wc_starcrew_survey", { p_survey: this.survey });
    this.ws = new WebSocket(url.replace(/^http/, "ws") + "/realtime/v1/websocket?apikey=" + encodeURIComponent(key) + "&vsn=2.0.0");
    await new Promise((ok, no) => {
      const timer = setTimeout(() => no(new Error("실시간 연결 시간 초과")), 15000);
      this.ws.onerror = () => no(new Error("실시간 연결 실패"));
      this.ws.onopen = () => this.ws.send(JSON.stringify(["1", "1", "realtime:ws-" + this.i, "phx_join", { config: { broadcast: { ack: false, self: false }, presence: { key: "" }, postgres_changes: [{ event: "UPDATE", schema: "public", table: "sessions", filter: "id=eq." + session.id }] }, access_token: key }]));
      this.ws.onmessage = (e) => {
        const [, , , event, p] = JSON.parse(e.data);
        if (event === "system" && p.status === "ok") { clearTimeout(timer); ok(); }
        if (event === "postgres_changes") this.follow(p.data.record.module_state.starcrew).catch((x) => check(false, "휴대폰 오류: " + x.message));
      };
    });
    this.beat = setInterval(() => this.ws.send(JSON.stringify([null, "9", "phoenix", "heartbeat", {}])), 25000);
  }
  close() { clearInterval(this.beat); if (this.ws) this.ws.close(); }
  async follow(pub) {
    if (this.pub && pub.tick <= this.pub.tick) return;
    this.pub = pub;
    await new Promise((r) => setTimeout(r, Math.random() * 600)); // 실제 휴대폰처럼 조금씩 나누어 읽습니다
    const me = await this.call("wc_starcrew_me");
    if (this.pub !== pub) return;
    this.me = me;
    this.inspect(me, pub);
    const round = { p_round: pub.round }, maybe = (name, args) => this.call("wc_starcrew_" + name, { ...round, ...args }).then((x) => x, () => null);
    if (pub.phase === "BRIEF" && me.can) await maybe("captain", { p_on: true }); // 여럿이 한꺼번에 누릅니다
    const skill = E.skillOf(pub.skills, me.sign == null ? this.sign : me.sign);
    if (pub.phase === "SKILL" && me.role === 1 && skill.aim) {
      const to = (this.team % T) + 1, aim = () => maybe("skill", { p_team: to, p_a: null, p_b: null });
      check((await Promise.all([aim(), aim()])).every((x) => x && x.aim === to), "지목한 조가 저장되지 않음");
    }
    if (pub.phase === "MEET") {
      this.clues = me.clues;
      if (pub.mission === "values") {
        if (me.role === 1) await this.call("wc_starcrew_rank", { ...round, p_rank: [2, 0, 1, 4, 3] });
        else if (Math.floor(this.i / T) % 3 === 0) await until("가치관 답", () => this.call("wc_starcrew_answer", { ...round, p_data: { v: [2, 0, 1, 3, 4] }, p_alt: false }).then(() => true, () => false));
      } else if (me.role === 1) {
        const send = () => this.call("wc_starcrew_answer", { ...round, p_data: { v: this.pick(pub) }, p_alt: false });
        await Promise.all([send(), send()]); // 두 번 눌러도 결과가 같아야 합니다
      }
    }
    if (pub.phase === "SKILL" && me.role === 1) {
      if (!E.mission(pub.mission).info) { /* 정보 능력을 쓸 수 없는 미션 */ }
      else if (skill.info && skill.fx !== "alt") {
        const use = () => maybe("skill", { p_team: (this.team % T) + 1, p_a: 0, p_b: 1 });
        const both = await Promise.all([use(), use()]);
        check(both.filter(Boolean).length === 1 && both.some((x) => x && x.info), "정보 능력이 정확히 한 번 쓰이지 않음");
      }
      if (skill.fx === "alt" && E.mission(pub.mission).info) check((await maybe("answer", { p_data: { v: this.pick(pub) }, p_alt: true }) || {}).alt, "두 번째 답이 저장되지 않음");
    }
    if (pub.phase === "VOTE" && me.lines.length) await this.call("wc_starcrew_vote", { ...round, p_line: me.lines[this.i % me.lines.length].i });
    this.done = pub.tick;
  }
  pick(pub) {
    const i = this.team, id = pub.mission;
    return id === "hundred" ? Math.min(pub.data.n, 40 + i * 3) : id === "lava" || id === "cave" ? (i % 5) + 1 : id === "island" ? [i % 6, (i + 1) % 6, (i + 3) % 6] : id === "excuse" ? pub.data.words.join(" 옆에 ") + " " + i : id === "case" ? [i % 5, i % 5] : i % 2 ? "share" : "steal";
  }
  // 보이면 안 되는 것이 섞여 오는지
  inspect(me, pub) {
    const raw = JSON.stringify(me), all = raw + JSON.stringify(pub);
    check(!/sbot\./.test(all), "다른 사람의 Knox ID가 휴대폰에 전달됨");
    check(!/"(truth|ballots|peek|hidden|token|survey)":\s*(\d|\{|"|\[(true|false))/.test(all) || pub.phase === "REVEAL", "진행자만 아는 정보가 휴대폰에 전달됨");
    if (pub.phase === "REVEAL") return;
    check(!pub.results && !pub.show, "공개 전 결과가 전달됨");
    check(!me.rank || me.role === 1, "출전자의 순위가 조원에게 전달됨");
    check(!(pub.mission === "values" && me.role === 1 && me.answer), "조원의 답이 출전자에게 전달됨");
    check(!me.clues || me.clues.length <= 8, "단서 수가 이상함");
  }
}

const phones = Array.from({ length: N }, (_, i) => new Phone(i));
const began = Date.now();
const log = (t) => console.log(((Date.now() - began) / 1000).toFixed(1).padStart(6) + "초  " + t);
let view;
const step = async (name, extra) => { const out = await admin("starcrew_" + name, extra); view = out.starcrew; return out; };
const settle = (what) => { const tick = view.state.tick; return until(what, () => phones.every((p) => p.done >= tick)); };

try {
  await admin("roster_import", { rows: phones.map((p) => ({ knox_id: p.id, name: "가짜" + p.i, team_no: p.team })), replace: false });
  await step("view");
  if (view.run !== "live" || view.state.phase !== "LOBBY") throw new Error("게임이 입장 단계가 아니에요. 리허설을 끝내거나 '게임 처음부터'를 눌러 주세요");
  const plan = E.MISSIONS.map((m) => m.id), ROUNDS = plan.length;
  await step("plan", { plan });
  await admin("set_program", { program: "starcrew" });
  await Promise.all(phones.map((p) => p.join(start.session)));
  await step("signs", { rows: phones.filter((p) => p.i % 4).map((p) => ({ pid: p.id, sign: p.sign })) });
  log(N + "대 접속, 별자리와 설문 입력 완료");
  const other = await rpc("wc_starcrew_me", { p_knox_id: phones[0].id, p_token: "another-device-token" });
  check(other.status === "blocked", "다른 기기에서 같은 이름으로 들어와도 막히지 않음");

  const score = {}, outs = {};
  await step("next"); await settle("자기소개");
  await step("next"); await settle("능력 설명");
  await step("next");
  if (view.state.practice) { await settle("연습 문제"); await step("skip"); }
  await settle("작전 짜기");
  for (let r = 1; r <= ROUNDS; r++) {
    await step("next"); await settle("미션 소개");
    await step("view");
    check(view.caps.filter((c) => c.pos === 1).length === T, r + "라운드에 출전자가 없는 조가 있음");
    await step("next"); await settle("회의");
    await step("view");
    view.caps.forEach((c) => { outs[c.pid] = (outs[c.pid] || 0) + 1; });
    const id = plan[r - 1], cap = phones.find((p) => p.me.role === 1), mate = phones.find((p) => p.team === cap.team && !p.me.role);
    const answer = (p, alt) => p.call("wc_starcrew_answer", { p_round: r, p_data: { v: p.pick(p.pub) }, p_alt: !!alt });
    check(view.answers.filter((a) => a.sent).length === T, r + "라운드에 제출하지 못한 조가 있음");
    if (id !== "values") await answer(mate).then(() => check(false, "출전자가 아닌데 제출됨"), () => {});
    if (id === "case") for (let t = 1; t <= T; t++) check(new Set(phones.filter((p) => p.team === t).flatMap((p) => p.clues)).size === 8, "조에 단서 8개가 모두 나뉘지 않음");
    await step("next"); await settle("능력");
    while (view.state.phase !== "REVEAL") { await step("next"); await settle("투표 · 결과"); }
    if (E.waiting(view.state)) { check(phones[0].pub.fire === null, "누르기 전에 능력이 발동됨"); await step("next"); await settle("능력 발동"); }
    if (id !== "values") await answer(cap).then(() => check(false, "마감 뒤에 제출됨"), () => {});
    phones[0].pub.results.forEach((x) => { score[x.no] = (score[x.no] || 0) + x.total; check(x.total === x.dec + x.skill, "점수 합이 다름"); });
    if (id === "hundred") check(phones[0].pub.show.truth === phones.filter((p) => p.survey[0]).length, "설문 집계가 직접 센 값과 다름");
    check(phones[0].pub.ranking.every((x) => x.score === score[x.no]), "누적 점수가 라운드 합계와 다름");
    log(r + "라운드 끝 · " + E.mission(id).name);
  }
  check(phones.every((p) => outs[p.id] >= 1) || N > T * ROUNDS * 2, "한 번도 나가지 못한 사람이 있음");
  await step("next"); await settle("시상 화면");
  for (let i = 0; i < 3; i++) await step("next");
  await settle("시상 공개");
  check((await admin("starcrew_results")).table.length > T * (ROUNDS + 1), "결과표가 비어 있음");
  check(phones.every((p) => p.pub.awards.team.length === T && p.me.mine.length >= 1), "시상 결과가 모두에게 전달되지 않음");
  log("시상까지 완료");
} catch (e) { problems.push(e.message); }
finally {
  phones.forEach((p) => p.close());
  const clean = [() => admin("starcrew_wipe"), () => admin("set_program", { program: "lobby" })];
  for (let i = 0; i < N; i += 100) clean.push(() => admin("participant_delete", { knox_ids: phones.slice(i, i + 100).map((p) => p.id) }));
  for (let t = 1; t <= T; t++) if (!before.has(t)) clean.push(() => admin("team_delete", { team_no: t }));
  for (const f of clean) await f().catch((e) => problems.push("정리 실패: " + e.message));
  const left = await admin("roster");
  check(!left.participants.some((p) => p.knox_id.startsWith("sbot.")), "가짜 참가자가 남아 있음");
}
times.sort((a, b) => a - b);
console.log("요청 " + times.length + "번 · 보통 " + Math.round(times[times.length >> 1]) + "ms · 느린 1% " + Math.round(times[Math.floor(times.length * 0.99)]) + "ms");
console.log(problems.length ? "문제가 있어요:\n- " + problems.join("\n- ") : "모두 정상이에요. 가짜 참가자도 지웠습니다.");
process.exit(problems.length ? 1 : 0);
