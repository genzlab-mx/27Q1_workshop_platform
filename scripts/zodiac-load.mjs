// 별자리 탐정 동시 접속 시험: 가짜 휴대폰 130대가 실제 서버에 접속해 처음부터 시상까지 진행합니다.
//   $env:ADMIN_PASSWORD = "관리자 비밀번호"; node scripts/zodiac-load.mjs --yes
//   옵션: --people 130  --teams 13  --rounds 5
// config.js 의 실제 DB 를 씁니다. 명단이 비어 있을 때만 시작하고, 끝나면 만든 것을 모두 지웁니다.
import fs from "node:fs";
import "../js/modules/zodiac-engine.js";
const E = globalThis.ZodiacEngine;
const opt = (name, value) => { const i = process.argv.indexOf("--" + name); return i < 0 ? value : Number(process.argv[i + 1]); };
const N = opt("people", 130), T = opt("teams", 13), ROUNDS = opt("rounds", 5);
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
    Object.assign(this, { i, id: "zbot." + i, team: (i % T) + 1, token: "zodiac-load-token-" + i + "-" + Math.random(), m: 1 + Math.floor(Math.random() * 12), pub: null, me: null });
    this.d = 1 + Math.floor(Math.random() * E.DAYS[this.m - 1]);
    this.sign = E.signOf(this.m, this.d);
  }
  call(name, args) { return rpc(name, { p_knox_id: this.id, p_token: this.token, ...args }); }
  async join(session) {
    await rpc("wc_enter", { p_knox_id: this.id });
    this.me = await this.call("wc_zodiac_me");
    await this.call("wc_zodiac_birth", { p_month: this.m, p_day: this.d });
    this.ws = new WebSocket(url.replace(/^http/, "ws") + "/realtime/v1/websocket?apikey=" + encodeURIComponent(key) + "&vsn=2.0.0");
    await new Promise((ok, no) => {
      const timer = setTimeout(() => no(new Error("실시간 연결 시간 초과")), 15000);
      this.ws.onerror = () => no(new Error("실시간 연결 실패"));
      this.ws.onopen = () => this.ws.send(JSON.stringify(["1", "1", "realtime:ws-" + this.i, "phx_join", { config: { broadcast: { ack: false, self: false }, presence: { key: "" }, postgres_changes: [{ event: "UPDATE", schema: "public", table: "sessions", filter: "id=eq." + session.id }] }, access_token: key }]));
      this.ws.onmessage = (e) => {
        const [, , , event, p] = JSON.parse(e.data);
        if (event === "system" && p.status === "ok") { clearTimeout(timer); ok(); }
        if (event === "postgres_changes") this.follow(p.data.record.module_state.zodiac).catch((x) => check(false, "휴대폰 오류: " + x.message));
      };
    });
    this.beat = setInterval(() => this.ws.send(JSON.stringify([null, "9", "phoenix", "heartbeat", {}])), 25000);
  }
  close() { clearInterval(this.beat); if (this.ws) this.ws.close(); }
  async follow(pub) {
    if (this.pub && pub.tick <= this.pub.tick) return;
    this.pub = pub;
    await new Promise((r) => setTimeout(r, Math.random() * 600)); // 실제 휴대폰처럼 조금씩 나누어 읽습니다
    const me = await this.call("wc_zodiac_me");
    if (this.pub !== pub) return;
    this.me = me;
    this.inspect(me, pub);
    if (pub.phase === "QUESTION" && me.is_rep) {
      const canAll = pub.allin.includes(this.team), chip = Math.random() < 0.25 && canAll ? 4 : 1 + Math.floor(Math.random() * 2);
      const send = () => this.call("wc_zodiac_answer", { p_round: pub.round, p_answer: this.i % 2 === 0, p_chip: chip });
      await Promise.all([send(), send()]); // 두 번 눌러도 결과가 같아야 합니다
    }
    if (pub.phase === "QUESTION" && pub.card === "luck") this.hint = await this.call("wc_zodiac_hint", { p_round: pub.round, p_kind: "h1" }).then(() => 1, () => 0);
    if (pub.phase === "FINAL_GUESS") for (const mate of me.mates) await this.call("wc_zodiac_guess", { p_uid: mate.uid, p_sign: (this.i + mate.name.length * 5 + Number(mate.name.slice(2))) % 12 });
    this.done = pub.tick;
  }
  // 공개 전에 다른 사람의 정보가 섞여 오는지
  inspect(me, pub) {
    const raw = JSON.stringify(me);
    check(!/zbot\./.test(raw), "다른 사람의 Knox ID가 휴대폰에 전달됨");
    check(!("reveals" in me) || me.reveals.every((r) => r.sign < pub.revealed), "공개 전 별자리가 휴대폰에 전달됨");
    check((me.mates || []).every((x) => Object.keys(x).sort().join() === "name,sign,uid"), "추리 화면에 불필요한 정보가 있음");
    check(me.sign === this.sign, "내 별자리 계산이 다름");
  }
}

const phones = Array.from({ length: N }, (_, i) => new Phone(i));
const began = Date.now();
const log = (t) => console.log(((Date.now() - began) / 1000).toFixed(1).padStart(6) + "초  " + t);
let view;
const step = async (name, extra) => { const out = await admin("zodiac_" + name, extra); view = out.zodiac; return out; };
const settle = (what) => { const tick = view.state.tick; return until(what, () => phones.every((p) => p.done >= tick)); };

try {
  await admin("roster_import", { rows: phones.map((p) => ({ knox_id: p.id, name: "가짜" + p.i, team_no: p.team })), replace: false });
  await step("view");
  if (view.run !== "live" || view.state.phase !== "LOBBY") throw new Error("게임이 입장 단계가 아니에요. 리허설을 끝내거나 '게임 처음부터'를 눌러 주세요");
  await step("settings", { settings: { ...view.state.settings, rounds: ROUNDS } });
  await admin("set_program", { program: "zodiac" });
  await Promise.all(phones.map((p) => p.join(start.session)));
  log(N + "대 접속, 생일 입력 완료");
  const other = await rpc("wc_zodiac_me", { p_knox_id: phones[0].id, p_token: "another-device-token" });
  check(other.status === "blocked", "다른 기기에서 같은 이름으로 들어와도 막히지 않음");

  const births = (no) => phones.filter((p) => p.team === no), score = {};
  await step("next"); await settle("규칙 화면");
  await step("next"); await settle("카드 화면");
  for (let r = 1; r <= ROUNDS; r++) {
    await step("draw", r === 1 ? { card: "luck" } : r === 2 ? { card: "exchange" } : {}); await settle(r + "라운드 카드");
    await step("next"); await settle(r + "라운드 제출");
    const rep = phones.find((p) => p.me.is_rep), not = phones.find((p) => !p.me.is_rep);
    if (not) await not.call("wc_zodiac_answer", { p_round: r, p_answer: true, p_chip: 1 }).then(() => check(false, "대표가 아닌데 제출됨"), () => {});
    if (r === 1) check(phones.filter((p) => p.hint).length === T, "집계권이 조마다 정확히 한 번 쓰이지 않음");
    await step("view");
    check(view.answers.length === T, r + "라운드에 제출하지 못한 조가 있음");
    await step("next"); await settle("마감 화면");
    await rep.call("wc_zodiac_answer", { p_round: r, p_answer: true, p_chip: 1 }).then(() => check(false, "마감 뒤에 제출됨"), () => {});
    await step("next"); await settle("정답 화면");
    phones[0].pub.results.forEach((x) => {
      score[x.no] = (score[x.no] || 0) + x.points;
      check(x.truth === E.evaluate(view.state.r[r].q, births(x.no)), "조의 정답이 직접 계산한 값과 다름");
    });
    check(phones[0].pub.ranking.every((x) => x.score === score[x.no]), "누적 점수가 라운드 합계와 다름");
    log(r + "라운드 끝 · " + E.CARDS.find((c) => c.id === view.state.r[r].card).name);
    await step("next"); await settle("다음 단계");
  }
  log("최종 추리 완료");
  await step("next"); await step("spin"); await settle("룰렛");
  await step("next");
  for (let i = 0; i < 12; i++) await step("next");
  await step("next"); await settle("시상 화면");
  for (let i = 0; i < 4; i++) await step("next");
  await settle("시상 공개");
  const table = (await admin("zodiac_results")).table, rows = new Map(table.filter((x) => String(x[1]).startsWith("가짜")).map((x) => [x[1], x]));
  phones.forEach((p) => {
    const row = rows.get("가짜" + p.i);
    check(row && row[2] === E.SIGNS[p.sign].name && row[3] === p.me.score && row[5] === p.me.caught, "휴대폰의 내 점수와 시상 결과가 다름");
  });
  check(phones.every((p) => p.pub.awards.wall.length === T), "시상 결과가 모두에게 전달되지 않음");
  log("시상까지 완료");
} catch (e) { problems.push(e.message); }
finally {
  phones.forEach((p) => p.close());
  const clean = [() => admin("zodiac_wipe"), () => admin("set_program", { program: "lobby" })];
  for (let i = 0; i < N; i += 100) clean.push(() => admin("participant_delete", { knox_ids: phones.slice(i, i + 100).map((p) => p.id) }));
  for (let t = 1; t <= T; t++) if (!before.has(t)) clean.push(() => admin("team_delete", { team_no: t }));
  for (const f of clean) await f().catch((e) => problems.push("정리 실패: " + e.message));
  const left = await admin("roster");
  check(!left.participants.some((p) => p.knox_id.startsWith("zbot.")), "가짜 참가자가 남아 있음");
}
times.sort((a, b) => a - b);
console.log("요청 " + times.length + "번 · 보통 " + Math.round(times[times.length >> 1]) + "ms · 느린 1% " + Math.round(times[Math.floor(times.length * 0.99)]) + "ms");
console.log(problems.length ? "문제가 있어요:\n- " + problems.join("\n- ") : "모두 정상이에요. 가짜 참가자도 지웠습니다.");
process.exit(problems.length ? 1 : 0);
