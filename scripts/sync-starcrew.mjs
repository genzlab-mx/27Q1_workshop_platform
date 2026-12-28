// 별자리 원정대의 규칙(js/modules/starcrew-engine.js)을 관리 서버 파일 안에 넣습니다.
//   node scripts/sync-starcrew.mjs           넣기
//   node scripts/sync-starcrew.mjs --check   같은지 확인만
import fs from "node:fs";
const at = (p) => new URL("../" + p, import.meta.url);
const read = (p) => fs.readFileSync(at(p), "utf8").replace(/\r\n/g, "\n");
const engine = read("js/modules/starcrew-engine.js");
new Function(engine)();

const file = "supabase/functions/admin/index.ts";
const begin = "// ▼ starcrew-engine (자동으로 넣은 코드입니다. js/modules/starcrew-engine.js 를 고치고 node scripts/sync-starcrew.mjs 를 실행하세요)\n";
const end = "// ▲ starcrew-engine\n";
const old = read(file);
const i = old.indexOf(begin), j = old.indexOf(end);
if (i < 0 || j < 0) throw new Error(file + " 에서 넣을 자리를 찾지 못했어요");
const next = old.slice(0, i) + begin + engine + old.slice(j);

if (process.argv.includes("--check")) {
  console.log(next === old ? "서버 코드와 규칙이 같아요." : "서버 코드가 옛 규칙이에요. node scripts/sync-starcrew.mjs 를 실행하세요.");
  process.exit(next === old ? 0 : 1);
}
fs.writeFileSync(at(file), next);
console.log("넣었어요. Supabase 에서 admin 함수를 다시 배포해야 적용됩니다.");
