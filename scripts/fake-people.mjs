// 가짜 참여자가 입장해서 석식 투표와 우수팀 투표를 하는 시험 (Node 18 이상, 설치할 것 없음)
//
//   node scripts/fake-people.mjs                    대상 주소만 보여 주고 끝냄
//   node scripts/fake-people.mjs --yes              100명이 약 30초에 걸쳐 참여
//   node scripts/fake-people.mjs --yes --people 30 --seconds 10
//   node scripts/fake-people.mjs --yes --clean      만든 사람(test.으로 시작)을 모두 지움
//                                                   먼저 환경 변수 ADMIN_PASSWORD 에 관리자 비밀번호를 넣습니다
// config.js 에 적힌 실제 DB 에 들어갑니다. 끝나면 꼭 --clean 으로 지우세요.

import { readFileSync } from "node:fs";

const arg = (name, fallback) => {
  const i = process.argv.indexOf("--" + name);
  return i > 0 ? Number(process.argv[i + 1]) || fallback : fallback;
};
const config = readFileSync(new URL("../config.js", import.meta.url), "utf8");
const pick = (key) => (config.match(new RegExp(key + '\\s*:\\s*"([^"]*)"')) || [])[1];
const base = pick("supabaseUrl"), key = pick("supabaseKey"), code = pick("sessionCode");
const people = Math.min(300, arg("people", 100)), seconds = arg("seconds", 30);

if (!base || !key) { console.error("config.js 에 Supabase 주소와 공개 키를 먼저 넣어 주세요."); process.exit(1); }
console.log(`대상: ${base} (세션 ${code})`);
if (!process.argv.includes("--yes")) { console.log("이 DB 에 실제로 데이터가 들어갑니다. 맞으면 --yes 를 붙여 다시 실행하세요."); process.exit(0); }

const headers = { apikey: key, "Content-Type": "application/json" };
async function post(path, body) {
  const res = await fetch(base + path, { method: "POST", headers, body: JSON.stringify(body) });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error((data && (data.message || data.error)) || "HTTP " + res.status);
  return data;
}
const rpc = (name, args) => post("/rest/v1/rpc/" + name, args);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (process.argv.includes("--clean")) {
  const password = process.env.ADMIN_PASSWORD;
  if (!password) { console.error("환경 변수 ADMIN_PASSWORD 에 관리자 비밀번호를 넣고 실행해 주세요."); process.exit(1); }
  const admin = (action, extra) => post("/functions/v1/admin", { password, code, action, ...extra });
  const ids = (await admin("roster")).participants.map((p) => p.knox_id).filter((id) => /^test\.\d+$/.test(id));
  for (let i = 0; i < ids.length; i += 100) await admin("participant_delete", { knox_ids: ids.slice(i, i + 100) });
  console.log(`가짜 참여자 ${ids.length}명을 지웠습니다.`);
  process.exit(0);
}

const errors = new Map();
let done = 0;
await Promise.all(Array.from({ length: people }, async (_, i) => {
  const id = "test." + (i + 1);
  await sleep(Math.random() * seconds * 1000);
  try {
    await rpc("wc_enter", { p_knox_id: id, p_name: "테스트" + (i + 1) });
    await rpc("wc_dinner", { p_knox_id: id, p_choice: Math.random() < 0.7 ? "yes" : "no" });
    const { candidates } = await rpc("wc_teamvote_state", { p_knox_id: id });
    if (candidates.length) await rpc("wc_teamvote", { p_knox_id: id, p_team_no: candidates[Math.floor(Math.random() * candidates.length)].team_no });
    done++;
  } catch (e) { errors.set(e.message, (errors.get(e.message) || 0) + 1); }
}));
console.log(`${people}명 중 ${done}명 완료`);
errors.forEach((n, message) => console.log(`  실패 ${n}건: ${message}`));
console.log("집계:", await rpc("wc_progress", {}));
console.log("끝나면 --yes --clean 으로 지우세요.");
process.exit(errors.size ? 1 : 0);
