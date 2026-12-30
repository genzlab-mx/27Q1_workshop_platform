// Gen Z Lab. 워크샵 플랫폼 — 관리 서버 (Edge Function "admin")
//
// 관리 화면의 모든 동작을 이 함수 하나로 처리합니다.
// 필요한 secret (대시보드 > Edge Functions > Secrets):
//   ADMIN_PASSWORD   관리자 비밀번호
// SUPABASE_URL 과 서버용 키는 Supabase 가 자동으로 넣어 줍니다.
// 배포할 때 "Verify JWT" 를 끕니다. 비밀번호로 직접 확인합니다.

import { createClient } from "npm:@supabase/supabase-js@2";

type Row = Record<string, unknown>;

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json; charset=utf-8" },
  });
}

// 진행자에게 그대로 보여 줄 오류
class UserError extends Error {}

// 새 방식의 서버 키(SUPABASE_SECRET_KEYS)를 먼저 쓰고, 없으면 예전 키를 씁니다.
function serverKey(): string {
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
    if (typeof keys.default === "string" && keys.default) return keys.default;
  } catch { /* 예전 키로 넘어감 */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
}

async function sha256(text: string) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
}

async function passwordOk(given: unknown) {
  const expected = Deno.env.get("ADMIN_PASSWORD") ?? "";
  if (!expected || typeof given !== "string") return false;
  const [a, b] = await Promise.all([sha256(given), sha256(expected)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

// ── 입력 검사 ─────────────────────────────────────────────────────────

const knoxOf = (v: unknown) => String(v ?? "").trim().toLowerCase();

function teamNoOf(v: unknown): number {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > 99) throw new UserError("조 번호는 1부터 99까지예요");
  return n;
}

function cleanRows(input: unknown) {
  const list = Array.isArray(input) ? input : [];
  if (!list.length) throw new UserError("올릴 사람이 없어요. 'Knox ID, 이름, 조 번호' 형식인지 확인해 주세요");
  if (list.length > 500) throw new UserError("한 번에 500명까지 올릴 수 있어요");
  const seen = new Set<string>();
  return list.map((r: Row, i) => {
    const where = `${Number(r?.line) || i + 1}번째 줄: `;
    const knox_id = knoxOf(r?.knox_id);
    const name = String(r?.name ?? "").trim();
    if (!knox_id || knox_id.length > 40 || /\s/.test(knox_id)) throw new UserError(where + "Knox ID를 확인해 주세요");
    if (!name || name.length > 30) throw new UserError(where + "이름을 확인해 주세요");
    if (seen.has(knox_id)) throw new UserError(where + knox_id + " 이(가) 두 번 있어요");
    seen.add(knox_id);
    const blank = r?.team_no === null || r?.team_no === undefined || r?.team_no === "";
    return { knox_id, name, team_no: blank ? null : teamNoOf(r.team_no) };
  });
}

const HEX = /^#[0-9A-Fa-f]{6}$/;
const FILE = /^bg-[0-9a-f-]{36}\.jpg$/;
const publicBase = () => Deno.env.get("SUPABASE_URL") + "/storage/v1/object/public/branding/";

// 배경 이미지는 이 프로젝트의 branding 저장소나 assets 폴더의 파일만 허용합니다.
function imageOf(v: unknown): string | null {
  if (v === null || v === undefined || v === "") return null;
  const s = String(v);
  if (/^assets\/[\w.-]+$/.test(s)) return s;
  if (s.startsWith(publicBase()) && FILE.test(s.slice(publicBase().length))) return s;
  throw new UserError("배경 이미지 주소가 올바르지 않아요");
}

function cleanTheme(t: Row) {
  const pick = (v: unknown, allowed: string[], what: string) => {
    if (!allowed.includes(String(v))) throw new UserError(what + " 값이 올바르지 않아요");
    return String(v);
  };
  const color = (v: unknown) => {
    if (!HEX.test(String(v))) throw new UserError("색은 #B9C6E4 같은 형식으로 적어 주세요");
    return String(v).toUpperCase();
  };
  const theme = {
    mode: pick(t.mode, ["image", "color", "gradient"], "배경 종류"),
    image: imageOf(t.image),
    imagePortrait: imageOf(t.imagePortrait),
    portraitFit: pick(t.portraitFit, ["cover", "rotate"], "휴대폰 처리"),
    // 기본 색과 포인트 색. 없으면 화면이 js/defaults.js 의 값을 씁니다.
    main: t.main == null ? null : color(t.main),
    point: t.point == null ? null : color(t.point),
    color: color(t.color),
    color2: color(t.color2),
    text: pick(t.text, ["auto", "dark", "light"], "글자색"),
    tone: pick(t.tone, ["dark", "light"], "글자색"),
    tonePortrait: pick(t.tonePortrait ?? t.tone, ["dark", "light"], "글자색"),
    overlay: Math.min(60, Math.max(0, Math.round(Number(t.overlay) || 0))),
  };
  if (theme.mode === "image" && !theme.image) throw new UserError("배경 이미지를 골라 주세요");
  return theme;
}

// 저장소 안의 파일 이름. 우리가 올린 파일이 아니면 null
const uploaded = (url: unknown) => {
  const s = String(url ?? "");
  const name = s.startsWith(publicBase()) ? s.slice(publicBase().length) : "";
  return FILE.test(name) ? name : null;
};

function cleanTexts(t: Row) {
  const text = (v: unknown, max: number, what: string) => {
    const s = String(v ?? "").replace(/\r/g, "").trim();
    if (!s || s.length > max) throw new UserError(`${what}은(는) 1~${max}자로 적어 주세요`);
    return s;
  };
  return {
    welcome: text(t.welcome, 120, "첫 화면 문구"),
    endTitle: text(t.endTitle, 60, "마무리 제목"),
    endBody: text(t.endBody, 200, "마무리 본문"),
  };
}

// ── DB 도우미 ─────────────────────────────────────────────────────────

// deno-lint-ignore no-explicit-any
type Db = any;

// deno-lint-ignore no-explicit-any
async function must(query: any) {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data;
}

async function loadRoster(db: Db) {
  const [teams, people, dinner, votes] = await Promise.all([
    must(db.from("teams").select("*").order("team_no")),
    must(db.from("participants").select("*").order("name")),
    must(db.from("dinner_rsvp").select("knox_id,choice")),
    must(db.from("team_votes").select("knox_id,team_no")),
  ]);
  const choice = new Map(dinner.map((d: Row) => [d.knox_id, d.choice]));
  const vote = new Map(votes.map((d: Row) => [d.knox_id, d.team_no]));
  return {
    teams,
    participants: people.map((p: Row) => ({ ...p, dinner: choice.get(p.knox_id) ?? null, vote: vote.get(p.knox_id) ?? null })),
  };
}

// ── 동작 ─────────────────────────────────────────────────────────────

type Ctx = {
  db: Db;
  body: Row;
  session: Row;
  update: (patch: Row) => Promise<Row>;
  rosterChanged: (session?: Row) => Promise<Row>;
};

const ACTIONS: Record<string, (c: Ctx) => Promise<Row>> = {
  verify: ({ session }) => Promise.resolve({ session }),

  // 모든 화면을 이 프로그램으로 보냅니다. 형식만 확인합니다(목록은 js/programs.js).
  async set_program({ body, update }) {
    const program = String(body.program ?? "");
    if (!/^[a-z][a-z0-9_]{0,29}$/.test(program)) throw new UserError("프로그램 이름이 올바르지 않아요");
    return { session: await update({ program }) };
  },

  async set_notice({ body, update }) {
    return { session: await update({ notice: String(body.notice ?? "").trim().slice(0, 120) || null }) };
  },

  // ── 명단 · 조 ──
  roster: async ({ db, session }) => ({ session, ...(await loadRoster(db)) }),

  async roster_import({ db, body, session, rosterChanged }) {
    const rows = cleanRows(body.rows);
    const next = await must(db.rpc("admin_roster_import", { p_id: session.id, p_rows: rows, p_replace: body.replace === true }));
    return { imported: rows.length, ...(await rosterChanged(next)) };
  },

  async participant_update({ db, body, session, rosterChanged }) {
    const patch: Row = {};
    if ("team_no" in body) patch.team_no = body.team_no === null ? null : teamNoOf(body.team_no);
    if (typeof body.name === "string" && body.name.trim()) patch.name = body.name.trim().slice(0, 30);
    // 지각 예정: null 이면 해제, 0 이면 몇 분인지 모름
    if ("late_min" in body) {
      const n = body.late_min;
      if (n !== null && !(Number.isInteger(n) && (n as number) >= 0 && (n as number) <= 999)) throw new UserError("지각 예정 시간은 0~999분으로 적어 주세요");
      patch.late_min = n;
    }
    const keys = Object.keys(patch);
    if (!keys.length) throw new UserError("바꿀 내용이 없어요");
    await must(db.from("participants").update(patch).eq("knox_id", knoxOf(body.knox_id)));
    // 지각 표시는 관리 화면에만 나오므로 휴대폰을 새로 읽게 하지 않습니다.
    return rosterChanged(keys.join() === "late_min" ? session : undefined);
  },

  // knox_id 하나, 또는 knox_ids 여러 개
  async participant_delete({ db, body, rosterChanged }) {
    const ids = (Array.isArray(body.knox_ids) ? body.knox_ids : [body.knox_id]).map(knoxOf).filter(Boolean).slice(0, 100);
    if (!ids.length) throw new UserError("지울 사람을 확인해 주세요");
    await must(db.from("participants").delete().in("knox_id", ids));
    return rosterChanged();
  },

  async team_update({ db, body, rosterChanged }) {
    const patch: Row = {};
    if (typeof body.name === "string") {
      patch.name = body.name.trim().slice(0, 20);
      if (!patch.name) throw new UserError("조 이름을 적어 주세요");
    }
    if (typeof body.cc_name === "string") patch.cc_name = body.cc_name.trim().slice(0, 20) || null;
    if (typeof body.is_staff === "boolean") patch.is_staff = body.is_staff;
    if (!Object.keys(patch).length) throw new UserError("바꿀 내용이 없어요");
    await must(db.from("teams").update(patch).eq("team_no", teamNoOf(body.team_no)));
    return rosterChanged();
  },

  // 조원은 외래 키 규칙으로 미배정이 되고, 그 조가 받은 표는 지워집니다.
  async team_delete({ db, body, rosterChanged }) {
    await must(db.from("teams").delete().eq("team_no", teamNoOf(body.team_no)));
    return rosterChanged();
  },

  async attendance_reset({ db, session, rosterChanged }) {
    return rosterChanged(await must(db.rpc("admin_attendance_reset", { p_id: session.id })));
  },

  // ── 석식 투표 ──
  async dinner_reset({ db, rosterChanged }) {
    await must(db.from("dinner_rsvp").delete().neq("knox_id", ""));
    return rosterChanged();
  },

  // ── 우수팀 투표 ──
  async teamvote_reset({ db, update, rosterChanged }) {
    await must(db.from("team_votes").delete().neq("knox_id", ""));
    await update({ teamvote_reveal: "hidden" });
    return rosterChanged();
  },

  async team_votable({ db, body, rosterChanged }) {
    await must(db.from("teams").update({ votable: body.votable === true }).eq("team_no", teamNoOf(body.team_no)));
    return rosterChanged();
  },

  // 공개하는 순간 투표가 마감됩니다(wc_teamvote 가 이 값을 봅니다).
  async teamvote_reveal({ db, body, update }) {
    const mode = String(body.mode ?? "");
    if (!["hidden", "top", "all"].includes(mode)) throw new UserError("공개 방식을 확인해 주세요");
    if (mode !== "hidden") {
      const votes = await must(db.from("team_votes").select("knox_id").limit(1));
      if (!votes.length) throw new UserError("아직 표가 없어서 공개할 수 없어요");
    }
    return { session: await update({ teamvote_reveal: mode }) };
  },

  // ── 화면 꾸미기 ──
  async theme_upload_url({ db }) {
    const path = `bg-${crypto.randomUUID()}.jpg`;
    const out = await must(db.storage.from("branding").createSignedUploadUrl(path));
    return { path, token: out.token, url: publicBase() + path };
  },

  // theme 이 null 이면 기본 배경으로 되돌립니다.
  async theme_save({ db, body, session }) {
    const theme = body.theme === null ? null : cleanTheme((body.theme ?? {}) as Row);
    const next = await must(db.rpc("admin_set_key", { p_id: session.id, p_column: "settings", p_key: "theme", p_value: theme }));
    // 저장이 끝난 뒤, 더는 쓰지 않는 예전 이미지를 지웁니다. 실패해도 배경 저장에는 영향이 없습니다.
    const old = ((session.settings as Row)?.theme ?? {}) as Row;
    const keep = [uploaded(theme?.image), uploaded(theme?.imagePortrait)];
    const gone = [uploaded(old.image), uploaded(old.imagePortrait)].filter((f): f is string => !!f && !keep.includes(f));
    if (gone.length) await db.storage.from("branding").remove(gone).catch(() => {});
    return { session: next };
  },

  async texts_save({ db, body, session }) {
    const texts = body.texts === null ? null : cleanTexts((body.texts ?? {}) as Row);
    return { session: await must(db.rpc("admin_set_key", { p_id: session.id, p_column: "settings", p_key: "texts", p_value: texts })) };
  },

  // ── 별자리 원정대 (js/modules/starcrew*.js) ──
  starcrew_view: (c) => starcrew(c, "view"),
  starcrew_rehearsal_start: (c) => starcrew(c, "rehearsal_start"),
  starcrew_rehearsal_stop: (c) => starcrew(c, "rehearsal_stop"),
  starcrew_wipe: (c) => starcrew(c, "wipe"),
  starcrew_results: (c) => starcrew(c, "results"),

  // ── 추가 프로그램 ──
  // "<프로그램id>_동작" 이름으로 여기에 넣습니다. 예: quiz_start
  // 공개 진행 상태는 admin_set_key(p_column: "module_state", p_key: "<프로그램id>") 로 저장합니다.
};

// 별자리 원정대: 규칙은 파일 아래쪽의 StarcrewEngine 이 계산하고, 여기서는 읽고 저장하기만 합니다.
async function starcrew({ db, body, session }: Ctx, name: string): Promise<Row> {
  // deno-lint-ignore no-explicit-any
  const E = (globalThis as any).StarcrewEngine;
  const load = async (run: string | null) => {
    const G = await must(db.rpc("admin_starcrew_load", { p_run: run }));
    G.fresh = !G.state;
    if (G.fresh) G.state = E.newState(null);
    return G;
  };
  // deno-lint-ignore no-explicit-any
  const save = async (G: any, ops: Row[], quiet = false): Promise<Row> => {
    try {
      return await must(db.rpc("admin_starcrew_save", {
        p_id: session.id, p_run: G.run, p_rev: quiet ? null : G.rev, p_ops: ops,
        p_state: quiet ? null : G.state, p_public: quiet ? null : E.publicState(G),
      }));
    } catch (e) {
      if (/starcrew_conflict/.test(String(e))) throw new UserError("다른 진행자가 방금 조작했어요. 화면을 확인하고 다시 눌러 주세요");
      throw e;
    }
  };
  try {
    if (name === "rehearsal_start") {
      const live = await load("live");
      const old = await load("rehearsal");
      const G = E.rehearse(live, old.fresh ? live.state : old.state); // 다시 시작할 때는 리허설에서 고친 설정을 이어 씁니다
      G.state.tick = (old.state.tick ?? 0) + 1;
      if (live.fresh) await save(live, []);
      const drop = [{ op: "drop", run: "rehearsal" }, ...G.people.map((p: Row) => ({ op: "bot", ...p }))];
      const next = await must(db.rpc("admin_starcrew_save", { p_id: session.id, p_run: "rehearsal", p_rev: null, p_ops: drop, p_state: G.state, p_public: E.publicState(G) }));
      return { session: next, starcrew: E.adminView(G) };
    }
    if (name === "rehearsal_stop" || name === "wipe") {
      const G = await load("live");
      const test = await load("rehearsal");
      const ops: Row[] = [{ op: "drop", run: "rehearsal" }];
      // 리허설에서 고친 미션과 설정은 실제 게임에도 남깁니다(실제 게임을 시작하기 전일 때만).
      if (!test.fresh && G.state.phase === "LOBBY") {
        const { plan, content, settings, skills } = test.state;
        if (JSON.stringify(content.hundred.questions) !== JSON.stringify(G.state.content.hundred.questions)) ops.push({ op: "resurvey" });
        Object.assign(G.state, { plan, content, settings, skills });
      }
      if (name === "wipe") {
        ops.push({ op: "drop", run: "live" });
        const tick = G.state.tick;
        G.state = E.newState(G.state);
        G.state.tick = tick;
        Object.assign(G, { caps: [], answers: [], votes: [], people: G.people.map((p: Row) => ({ pid: p.pid, name: p.name, team_no: p.team_no, sign: null, survey: null, joined: false, seen: null })) });
      }
      G.state.tick++;
      return { session: await save(G, ops), starcrew: E.adminView(G) };
    }
    // 명단에서 읽은 별자리는 리허설 중에도 실제 참가자에게 넣습니다
    const G = await load(name === "signs" ? "live" : null);
    if (name === "results") return { table: E.resultTable(G) };
    if (name === "view") return { session: G.fresh ? await save(G, []) : session, starcrew: E.adminView(G) };
    const before = name === "next" && ["SKILL", "VOTE"].includes(G.state.phase) ? structuredClone(G.state) : null;
    const { ops, quiet } = E.act(G, name, body, G.now);
    if (before) {
      // 결과를 계산하는 사이에 받은 제출·투표가 빠지지 않게, 마감한 뒤 다시 읽어 달라졌으면 다시 계산합니다
      const entries = (g: Row) => JSON.stringify([
        g.answers.filter((a: Row) => a.round === before.round).sort((a: Row, b: Row) => a.team_no - b.team_no).map((a: Row) => [a.team_no, a.data?.v, a.alt?.v, a.rank, a.aim, a.pid]),
        g.votes.filter((v: Row) => v.round === before.round).map((v: Row) => v.pid + ":" + v.team_no).sort(),
      ]);
      const first = await save(G, ops);
      const late = await load(G.run);
      // 저장은 끝났으니, 그 사이에 진행자가 또 넘겼다면 그대로 둡니다
      if (late.rev !== G.rev + 1 || entries(late) === entries(G)) return { session: first, starcrew: E.adminView(G), saved: ops.length };
      late.state = { ...before, tick: late.state.tick };
      const again = E.act(late, name, body, late.now);
      return { session: await save(late, again.ops), starcrew: E.adminView(late), saved: again.ops.length };
    }
    return { session: await save(G, ops, quiet), starcrew: E.adminView(name === "signs" ? await load(null) : G), saved: ops.length };
  } catch (e) {
    throw e instanceof Error && e.name === "StarcrewError" ? new UserError(e.message) : e;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST만 지원해요" }, 405);

  let body: Row;
  try {
    body = await req.json();
  } catch {
    return json({ error: "요청 형식이 올바르지 않아요" }, 400);
  }
  if (!Deno.env.get("ADMIN_PASSWORD")) return json({ error: "Supabase Secrets에 ADMIN_PASSWORD를 넣어 주세요" }, 500);
  if (!(await passwordOk(body?.password))) {
    await new Promise((r) => setTimeout(r, 1000)); // 무작위 대입을 느리게
    return json({ error: "비밀번호가 올바르지 않아요" }, 401);
  }

  try {
    const name = String(body.action ?? "");
    // deno-lint-ignore no-explicit-any
    for (const a of (globalThis as any).StarcrewEngine.ACTIONS) ACTIONS["starcrew_" + a] ??= (c) => starcrew(c, a);
    if (!Object.hasOwn(ACTIONS, name)) {
      throw new UserError("서버가 모르는 동작이에요. Edge Function(admin)을 최신 코드로 다시 배포해 주세요");
    }
    const db = createClient(Deno.env.get("SUPABASE_URL")!, serverKey(), { auth: { persistSession: false } });
    const session = await must(db.from("sessions").select("*").eq("code", String(body.code ?? "")).maybeSingle());
    if (!session) throw new UserError("세션을 찾을 수 없어요. config.js의 세션 코드와 core.sql의 첫 세션을 확인해 주세요");

    const update = (patch: Row) => must(db.from("sessions").update(patch).eq("id", session.id).select().single());
    const rosterChanged = async (next?: Row) => {
      const [bumped, roster] = await Promise.all([next ?? must(db.rpc("admin_bump", { p_id: session.id })), loadRoster(db)]);
      return { session: bumped, ...roster };
    };
    return json({ ok: true, ...(await ACTIONS[name]({ db, body, session, update, rosterChanged })) });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, e instanceof UserError ? 400 : 500);
  }
});

// ▼ starcrew-engine (자동으로 넣은 코드입니다. js/modules/starcrew-engine.js 를 고치고 node scripts/sync-starcrew.mjs 를 실행하세요)
// starcrew-engine: 「별자리 원정대」의 규칙과 진행. 화면도 DB도 모르는 순수한 계산만 있습니다.
// 관리 서버(functions/admin/index.ts)에 같은 코드가 들어갑니다. 고친 뒤에는 꼭
//   node scripts/sync-starcrew.mjs      을 실행하고 admin 함수를 다시 배포하세요.
(function (root) {
  // 마지막 두 칸은 처음에 끼워 둔 능력(FX)과 점수. 진행자가 관리 화면에서 바꿀 수 있습니다.
  const SIGNS = [
    ["aries", "♈", "양자리", 321, 419, "앞장서는 행동파", "돌격", "duel", 10],
    ["taurus", "♉", "황소자리", 420, 520, "흔들리지 않는 뚝심왕", "철벽", "shield", 10],
    ["gemini", "♊", "쌍둥이자리", 521, 621, "소식 빠른 수다쟁이", "정보통", "spy", null],
    ["cancer", "♋", "게자리", 622, 722, "따뜻한 집게 친구", "보살핌", "ally", 10],
    ["leo", "♌", "사자자리", 723, 822, "박수를 부르는 스타", "무대 체질", "top", 15],
    ["virgo", "♍", "처녀자리", 823, 922, "빈틈없는 준비왕", "완벽 준비", "floor", 20],
    ["libra", "♎", "천칭자리", 923, 1022, "균형 잡힌 중재자", "저울질", "share", null],
    ["scorpio", "♏", "전갈자리", 1023, 1122, "비밀을 꿰뚫는 눈", "꿰뚫어 보기", "bet", 20],
    ["sagittarius", "♐", "사수자리", 1123, 1221, "한 방을 노리는 모험가", "운명의 화살", "swap", null],
    ["capricorn", "♑", "염소자리", 1222, 119, "멀리 보는 전략가", "큰 그림", "baton", 15],
    ["aquarius", "♒", "물병자리", 120, 218, "엉뚱한 발명가", "엉뚱한 발상", "alt", null],
    ["pisces", "♓", "물고기자리", 219, 320, "마음을 읽는 몽상가", "공감", "copy", null],
  ].map(([id, icon, name, from, to, title, skill, fx, v]) => ({ id, icon, name, from, to, title, skill, fx, v }));
  // 자기소개에 쓰는 성격 키워드. '나와 맞다, 아니다'를 이야기하기 좋게 장점과 애교 있는 약점을 섞었습니다.
  const TRAITS = [["추진력", "솔직함", "급한 성격"], ["꾸준함", "느긋함", "황소고집"], ["말솜씨", "호기심", "변덕"], ["다정함", "깊은 정", "걱정 많음"], ["자신감", "의리", "칭찬에 약함"], ["꼼꼼함", "계획적", "완벽주의"],
    ["공평함", "사교성", "결정이 어려움"], ["집중력", "예리한 직감", "비밀이 많음"], ["긍정적", "자유로움", "즉흥적"], ["책임감", "현실적", "일 욕심"], ["독창성", "독립심", "엉뚱함"], ["공감 잘함", "상상력", "눈물 많음"]];
  // 능력 목록. gain: 점수가 어떻게 바뀌는지 짧게 / aim: 다른 조 하나를 지목(능력 시간에) / info: 다른 조와 겨루는 미션(info)의 능력 시간에만 / 나머지는 저절로
  //   foe: 상대가 점수를 잃을 때 철벽에 막힙니다   v: 점수를 정할 수 있는 능력의 처음 값
  const FX = {
    duel: { name: "결투", gain: (v) => "±" + v + "점", aim: true, foe: true, v: 10, text: (v) => "지목한 조와 점수 대결! 이기면 " + v + "점을 빼앗고, 지면 " + v + "점을 내줘요" },
    steal: { name: "가로채기", gain: (v) => "최대 +" + v + "점", aim: true, foe: true, v: 10, text: (v) => "지목한 조의 이번 라운드 점수에서 " + v + "점까지 빼앗아요" },
    swap: { name: "맞바꾸기", gain: () => "점수 맞바꾸기", aim: true, foe: true, text: () => "지목한 조와 이번 라운드 점수를 통째로 맞바꿔요. 손해가 될 수도!" },
    share: { name: "반씩 나누기", gain: () => "점수 반씩", aim: true, foe: true, text: () => "지목한 조와 이번 라운드 점수를 합쳐 똑같이 나눠요" },
    ally: { name: "동맹", gain: (v) => "두 조 +" + v + "점", aim: true, v: 10, text: (v) => "지목한 조와 우리 조가 모두 문제 점수를 얻으면 두 조 다 +" + v },
    copy: { name: "따라 받기", gain: () => "상대 점수까지", aim: true, text: () => "지목한 조의 이번 라운드 점수가 더 높으면 우리도 그만큼 받아요" },
    bet: { name: "1등 예언", gain: (v) => "+" + v + "점", aim: true, v: 20, text: (v) => "지목한 조가 이번 라운드 문제 점수 1등이면 +" + v },
    spy: { name: "훔쳐보기", gain: () => "힌트", info: true, text: () => "다른 조 한 곳의 선택을 훔쳐봐요" },
    scale: { name: "견주어 보기", gain: () => "힌트", info: true, text: () => "선택지 2개 중 더 몰린 쪽을 봐요" },
    danger: { name: "위험 감지", gain: () => "힌트", info: true, text: () => "지금 가장 위험한 선택을 봐요" },
    alt: { name: "답 두 개", gain: () => "답 2개", info: true, text: () => "답을 2개 내고 높은 점수를 받아요" },
    shield: { name: "철벽", gain: (v) => "방어 · 최소 " + v + "점", v: 10, text: (v) => "우리 점수를 깎는 능력을 모두 막고, 문제에서 0점이어도 " + v + "점을 받아요" },
    floor: { name: "최소 보장", gain: (v) => "최소 " + v + "점", v: 20, text: (v) => "우리 조 이번 라운드 점수가 " + v + "점보다 낮으면 " + v + "점까지 채워 줘요" },
    baton: { name: "다음 출전자 응원", gain: (v) => "다음 라운드 +" + v + "점", v: 15, text: (v) => "다음 라운드에 우리 조가 문제 점수를 얻으면 +" + v },
    top: { name: "1등 보너스", gain: (v) => "+" + v + "점", v: 15, text: (v) => "우리 조가 이번 라운드 문제 점수 1등이면 +" + v },
    comfort: { name: "다시 일어나기", gain: (v) => "+" + v + "점", v: 20, text: (v) => "지난 라운드 문제 점수가 0점이었으면 +" + v },
    neighbor: { name: "옆 조 응원", gain: (v) => "+" + v + "점", v: 10, text: (v) => "옆 조가 문제 점수를 얻으면 +" + v },
    plus: { name: "추가 점수", gain: (v) => "+" + v + "점", v: 10, text: (v) => "문제 점수를 얻으면 +" + v },
    gamble: { name: "한 방", gain: (v) => "+" + v + " / −" + Math.round(v / 2) + "점", v: 20, text: (v) => "문제 점수를 얻으면 +" + v + ", 0점이면 −" + Math.round(v / 2) },
    custom: { name: "직접 쓰기", own: true, text: () => "" },
  };
  const SKILLS = SIGNS.map((s) => ({ fx: s.fx, name: s.skill, v: s.v, text: null }));
  // 별자리의 지금 능력 {fx, name, v, text, aim, info}
  function skillOf(skills, sign) {
    const mine = (skills || SKILLS)[sign], k = FX[mine.fx] ? mine : SKILLS[sign], f = FX[k.fx]; // 없어진 효과가 저장돼 있으면 처음 능력으로
    const v = f.v ? k.v || f.v : null;
    return { fx: k.fx, name: k.name, v, text: f.own ? k.text : f.text(v), aim: !!f.aim, info: !!f.info, own: !!f.own, gain: f.gain ? f.gain(v) : "" };
  }

  const MISSIONS = [
    { id: "hundred", icon: "🔢", name: "우리 100명", info: true, extra: 0, ask: "오늘 이곳에 모인 사람들의 답을 예측하세요", rule: "실제 인원에 가까울수록 높은 점수! 최대 50점", captain: "의견을 모아 숫자를 제출해요" },
    { id: "lava", icon: "🌋", name: "용암 다리", info: true, extra: 0, ask: "어느 다리로 건널까요?", rule: "다리에 적힌 점수를 받아요. 단, 한 다리에 너무 많이 몰리면 무너져 0점!", captain: "의견을 모아 다리를 골라요" },
    { id: "values", icon: "💎", name: "출전자의 가치관 순위", info: false, extra: 0, ask: "우리 출전자에게 중요한 순서를 맞혀 보세요", rule: "순위가 맞은 것 하나에 10점, 최대 50점. 출전자의 힌트는 금지!", captain: "내 순위를 몰래 정하고, 힌트 없이 지켜봐요" },
    { id: "island", icon: "🏝️", name: "이상한 무인도", info: true, extra: 0, ask: "무인도에 가져갈 물건 3개를 고르세요", rule: "다른 조도 많이 고른 물건일수록 높은 점수! 최대 50점", captain: "의견을 모아 물건을 골라요" },
    { id: "excuse", icon: "🦆", name: "황당 변명 대회", info: false, extra: 0, ask: "두 단어를 모두 넣어 한 문장으로 변명하세요", rule: "다른 조에게 받은 표가 많을수록 높은 점수! 최대 50점", captain: "우리 조의 변명을 적어 제출해요" },
    { id: "cave", icon: "🕳️", name: "욕심쟁이 동굴", info: true, extra: 0, ask: "몇 층까지 내려갈까요?", rule: "한 층에 10점, 가장 깊이 내려간 조들은 0점! 단, 5층에 간 조가 3곳 이하면 그 조들만 50점, 나머지는 모두 0점", captain: "의견을 모아 층을 골라요" },
    { id: "case", icon: "🔎", name: "간식 실종 사건", info: false, extra: 120, ask: "단서를 말로 모아 범인과 장소를 찾으세요", rule: "범인 30점 + 장소 20점. 휴대폰은 보여 주지 말고 말로만!", captain: "추리를 정리해 범인을 지목해요" },
    { id: "nego", icon: "👀", name: "보물 눈치싸움", info: false, extra: 0, ask: "상대 조와 보물을 나눌까요, 독차지할까요?", rule: "모두 나누기 30점씩 · 혼자 독차지 50점 · 둘 이상 독차지면 0점", captain: "자리에서 상대 조의 속마음을 짐작하고, 조원과 정해요" },
  ];
  const mission = (id) => (id === "quiz" ? PRACTICE : MISSIONS.find((m) => m.id === id));
  // 본게임 전의 연습 문제. 우리 100명과 같은 방식으로 풀고, 끝나면 답과 점수를 모두 지웁니다.
  // 연습 문제(타워와 층 맞히기). 답은 타워 × 100 + 층으로 묶은 숫자 하나입니다: A 14층 = 14, B 14층 = 114.
  // DB 에는 숫자를 받는 미션(hundred)으로 알려서 SQL 을 고치지 않아도 됩니다.
  const PRACTICE = { id: "quiz", icon: "✏️", name: "연습 문제", info: true, extra: 0, ask: "모두 함께 한 번 해 봐요!", rule: "타워와 층 가운데 하나만 맞으면 25점, 둘 다 맞으면 50점!", captain: "의견을 모아 타워와 층을 제출해요" };
  const TOWERS = ["A", "B"], QUIZ_MAX = 199;
  const quizSplit = (v) => [Math.floor(v / 100), v % 100];
  const quizJoin = ([tower, floor]) => (intIn(tower, 0, 1) && intIn(floor, 1, 99) ? tower * 100 + floor : null);
  const quizHits = (v, truth) => { const a = quizSplit(v), b = quizSplit(truth); return (a[0] === b[0] ? 1 : 0) + (a[1] === b[1] ? 1 : 0); };
  const LAVA = [10, 20, 30, 40, 50];
  const PHASES = { LOBBY: "입장 · 캐릭터 확인", INTRO: "별자리 자기소개", GUIDE: "별자리 능력 설명", RULES: "규칙 · 작전 짜기", BRIEF: "미션 소개 · 출전자 뽑기", MEET: "작전 회의", SKILL: "능력 사용 · 마지막 수정", VOTE: "변명 투표", REVEAL: "결과 공개", RESULTS: "시상" };

  // ── 간식 실종 사건 ───────────────────────────────────────────────
  // p0~p4 = 사람, i0~i4 = 물건. 다섯 층에 한 명씩, 물건도 하나씩.
  // crime [층 차이, 기준]: 기준이 있던 층에서 그만큼 떨어진 층이 범행 장소입니다.
  // 모든 단서가 꼭 필요하고 답이 하나뿐인지는 tests/starcrew.test.mjs 가 확인합니다.
  const CASES = [
    { title: "사라진 한정판 초콜릿", snack: "초콜릿", people: ["양 대리", "황소 과장", "게 사원", "전갈 인턴", "물병 팀장"], items: ["우산", "텀블러", "담요", "이어폰", "노트북"], floors: ["휴게실", "탕비실", "회의실", "자료실", "옥상"],
      clues: [["gap2", "i4", "p1"], ["far", "i0", "p1"], ["next", "p1", "p2"], ["up", "i3", "p0"], ["nohold", "p3", "i2"], ["up", "p0", "i2"], ["nohold", "p4", "i2"]], crime: [-1, "i2"] },
    { title: "마지막 붕어빵 실종", snack: "붕어빵", people: ["사자 부장", "처녀 주임", "사수 대리", "염소 과장", "물고기 사원"], items: ["손난로", "다이어리", "카메라", "슬리퍼", "리모컨"], floors: ["로비", "편의점", "사무실", "강당", "하늘정원"],
      clues: [["gap2", "i1", "p1"], ["up", "i2", "p2"], ["gap2", "i1", "i3"], ["up", "i3", "p3"], ["nohold", "p3", "i2"], ["up", "p3", "p0"], ["far", "i2", "p0"]], crime: [1, "i2"] },
    { title: "냉장고 속 푸딩의 최후", snack: "푸딩", people: ["쌍둥이 사원", "천칭 팀장", "양 주임", "황소 인턴", "게 대리"], items: ["안경", "모자", "열쇠", "부채", "가방"], floors: ["주차장", "식당", "서고", "상담실", "전망대"],
      clues: [["far", "i4", "p2"], ["up", "p1", "i4"], ["next", "i1", "p3"], ["up", "p0", "p4"], ["not", "p1", 4], ["far", "p1", "p2"], ["up", "p4", "i3"]], crime: [1, "i4"] },
  ];
  const josa = (w, a, b) => { const c = w.charCodeAt(w.length - 1) - 0xac00; return w + (c >= 0 && c % 28 ? a : b); };
  function clueTexts(c) {
    const who = (x) => (x[0] === "p" ? c.people[x[1]] : josa(c.items[x[1]], "을", "를") + " 든 사람");
    const text = c.clues.map(([t, a, b]) => {
      if (t === "up") return josa(who(a), "은", "는") + " " + who(b) + "보다 위층에 있었다";
      if (t === "next") return josa(who(a), "과", "와") + " " + josa(who(b), "은", "는") + " 바로 붙은 층에 있었다";
      if (t === "far") return josa(who(a), "과", "와") + " " + josa(who(b), "은", "는") + " 두 층 이상 떨어져 있었다";
      if (t === "gap2") return josa(who(a), "과", "와") + " " + josa(who(b), "은", "는") + " 정확히 두 층 차이 나는 곳에 있었다";
      if (t === "not") return josa(who(a), "은", "는") + " " + (b + 1) + "층(" + c.floors[b] + ")에 없었다";
      return josa(who(a), "은", "는") + " " + josa(c.items[b[1]], "을", "를") + " 들고 있지 않았다";
    });
    // 결정적 단서는 가장 뒤에 두지 않고 섞이도록 가운데에 넣습니다
    text.splice(3, 0, josa(c.snack, "은", "는") + " " + who(c.crime[1]) + "의 바로 " + (c.crime[0] > 0 ? "위층" : "아래층") + "에서 사라졌다");
    return text;
  }
  // 단서에 맞는 (범인, 층)을 모두 찾습니다. skip: 빼고 볼 단서 번호(-1 이면 결정적 단서)
  function solveCase(c, skip) {
    const orders = (a) => (a.length ? a.flatMap((x, i) => orders([...a.slice(0, i), ...a.slice(i + 1)]).map((p) => [x, ...p])) : [[]]);
    const all = orders([0, 1, 2, 3, 4]), out = new Set();
    all.forEach((F) => all.forEach((at) => { // F[사람] = 층, at[물건] = 층
      const pos = (x) => (x[0] === "p" ? F : at)[Number(x[1])];
      const fits = c.clues.every(([t, a, b], i) => {
        if (i === skip) return true;
        if (t === "not") return pos(a) !== b;
        const d = pos(a) - pos(b);
        return t === "up" ? d > 0 : t === "next" ? Math.abs(d) === 1 : t === "far" ? Math.abs(d) > 1 : t === "gap2" ? Math.abs(d) === 2 : d !== 0;
      });
      if (!fits) return;
      if (skip === -1) { for (let f = 0; f < 5; f++) out.add(F.indexOf(f) + ":" + f); return; }
      const floor = pos(c.crime[1]) + c.crime[0];
      if (floor >= 0 && floor <= 4) out.add(F.indexOf(floor) + ":" + floor);
    }));
    return [...out].map((x) => { const [who, where] = x.split(":").map(Number); return { who, where }; });
  }
  const answers = {}; // 한 번 푼 답은 기억합니다
  const caseAnswer = (i) => (answers[i] = answers[i] || solveCase(CASES[i])[0]);

  const CONTENT = {
    hundred: { questions: ["오늘 아침을 먹었다", "알람을 3개 이상 맞춘다", "민트초코를 좋아한다"], pick: 0 },
    values: { items: ["칼퇴", "연봉", "좋은 동료", "재택근무", "맛있는 점심"] },
    island: { items: ["노래방 마이크", "고장 난 우산", "사무실 의자", "오리 튜브", "김장 비닐", "짝 안 맞는 장갑"] },
    excuse: { situation: "중요한 회의에 2시간 늦었다", words: ["오리", "엘리베이터"] },
    case: { pick: 0 },
    practice: { question: "Gen Z Lab사무국 클럽룸은 무슨 타워 몇 층에 있을까요?", tower: 0, floor: 14 },
  };

  function fail(message) { const e = new Error(message); e.name = "StarcrewError"; throw e; }
  const copy = (v) => JSON.parse(JSON.stringify(v));

  // ── 별자리 읽기: "사자자리", "사자", "♌", "8/1", "8월 1일", "2000-08-01" ──
  function signOf(m, d) {
    const k = m * 100 + d, i = SIGNS.findIndex((s) => k >= s.from && k <= s.to);
    return i < 0 ? 9 : i; // 염소자리만 해를 넘깁니다
  }
  function parseSign(text) {
    const t = String(text == null ? "" : text).replace(/[\s\uFE0E\uFE0F]/g, "");
    if (!t) return null;
    const i = SIGNS.findIndex((s) => t === s.icon || t.replace(/^[♈-♓]/, "").replace(/자리$/, "") === s.name.replace(/자리$/, "") || t.toLowerCase() === s.id);
    if (i >= 0) return i;
    // "사자자리(Leo)", "궁수자리"처럼 적은 것. 한 별자리만 가리킬 때만 받습니다.
    const low = t.toLowerCase().replace(/궁수/g, "사수").replace(/산양/g, "염소").replace(/저울/g, "천칭").replace(/쌍동이/g, "쌍둥이");
    const hit = SIGNS.map((s, k) => (low.includes(s.name.length > 3 ? s.name.replace(/자리$/, "") : s.name) || low.includes(s.id) ? k : -1)).filter((k) => k >= 0);
    if (hit.length === 1) return hit[0];
    // 생일: 8/1, 1995-08-01, 95.8.1, 19950801, 950801, 0801
    const d = t.match(/^(?:(?:\d{4}|\d{2})[-./년])?(\d{1,2})[-./월](\d{1,2})일?\.?$/) || t.match(/^(?:\d{4}|\d{2})?(\d{2})(\d{2})$/);
    if (!d) return null;
    const m = Number(d[1]), day = Number(d[2]);
    return m >= 1 && m <= 12 && day >= 1 && day <= [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1] ? signOf(m, day) : null;
  }

  // ── 답 검사와 표시 ────────────────────────────────────────────────
  const intIn = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  function validAnswer(id, a, content, n) {
    if (!a || typeof a !== "object") return false;
    if (id === "hundred") return intIn(a.v, 0, n == null ? 500 : n);
    if (id === "quiz") return intIn(a.v, 1, QUIZ_MAX) && a.v % 100 > 0;
    if (id === "lava" || id === "cave") return intIn(a.v, 1, 5);
    if (id === "values") return Array.isArray(a.v) && a.v.length === 5 && new Set(a.v).size === 5 && a.v.every((x) => intIn(x, 0, 4));
    if (id === "island") return Array.isArray(a.v) && a.v.length === 3 && new Set(a.v).size === 3 && a.v.every((x) => intIn(x, 0, 5));
    if (id === "excuse") return typeof a.v === "string" && a.v.trim().length >= 1 && a.v.length <= 80 && content.excuse.words.every((w) => a.v.includes(w));
    if (id === "case") return Array.isArray(a.v) && a.v.length === 2 && a.v.every((x) => intIn(x, 0, 4));
    if (id === "nego") return a.v === "share" || a.v === "steal";
    return false;
  }
  function answerText(id, a, content) {
    if (!a) return "미제출";
    const c = content;
    if (id === "hundred") return a.v + "명";
    if (id === "quiz") { const [tower, floor] = quizSplit(a.v); return TOWERS[tower] + "타워 " + floor + "층"; }
    if (id === "lava") return LAVA[a.v - 1] + "점 다리";
    if (id === "cave") return a.v + "층";
    if (id === "values") return a.v.map((i) => c.values.items[i]).join(" > ");
    if (id === "island") return a.v.map((i) => c.island.items[i]).join(", ");
    if (id === "excuse") return a.v;
    if (id === "case") { const k = CASES[c.case.pick]; return k.people[a.v[0]] + ", " + (a.v[1] + 1) + "층 " + k.floors[a.v[1]]; }
    return a.v === "share" ? "나누기" : "독차지";
  }
  // 진행자가 대신 적는 답
  function readAnswer(id, text, content, n) {
    const t = String(text || "").trim(), nums = (t.match(/\d+/g) || []).map(Number);
    let v = null;
    if (id === "hundred" || id === "cave") v = nums[0];
    else if (id === "quiz") { const w = t.match(/[ab]/i); v = w ? quizJoin([w[0].toLowerCase() === "a" ? 0 : 1, nums[0]]) : null; }
    else if (id === "lava") v = nums[0] > 5 ? LAVA.indexOf(nums[0]) + 1 : nums[0];
    else if (id === "values" || id === "island" || id === "case") v = nums.map((x) => x - 1);
    else if (id === "excuse") v = t;
    else v = /나누|나눔/.test(t) ? "share" : /독차지|독점/.test(t) ? "steal" : null;
    return validAnswer(id, { v }, content, n) ? { v } : fail(id === "excuse" ? "'" + content.excuse.words.join("', '") + "'을(를) 모두 넣어 80자까지 적어 주세요" : "답의 형식을 확인해 주세요");
  }
  const PROXY = { quiz: "타워와 층을 적어 주세요. 예: A 14", hundred: "예상 인원을 숫자로 적어 주세요", lava: "다리 점수를 적어 주세요 (10~50)", cave: "층을 적어 주세요 (1~5)", values: "1위부터 번호로 적어 주세요. 예: 3 1 5 2 4", island: "물건 번호 3개를 적어 주세요. 예: 1 3 6", excuse: "변명을 한 문장으로 적어 주세요", case: "범인 번호와 층을 적어 주세요. 예: 2 4", nego: "나누기 또는 독차지" };

  // ── 문제 점수 ─────────────────────────────────────────────────────
  const five = (x) => Math.max(0, Math.min(50, Math.round(x / 5) * 5));
  const lavaLimit = (n) => Math.max(2, Math.ceil(n * 0.3)); // 18개 조면 6개 조
  // 옆 조: 1↔2, 3↔4 …, 홀수면 마지막 세 조가 한 모둠
  function groupsOf(nos) {
    const out = [], odd = nos.length % 2 && nos.length > 1, end = odd ? nos.length - 3 : nos.length;
    for (let i = 0; i < end; i += 2) out.push(nos.slice(i, i + 2));
    if (odd) out.push(nos.slice(-3));
    return out;
  }
  const mates = (nos, no) => (groupsOf(nos).find((g) => g.includes(no)) || []).filter((x) => x !== no);
  function neighbor(nos, no) { const g = groupsOf(nos).find((x) => x.includes(no)) || [no]; return g.length > 1 ? g[(g.indexOf(no) + 1) % g.length] : null; }

  // 동굴: 5층에 간 조가 1~3곳이면 그 조들만 50점이고 나머지는 모두 0점
  const caveWin = (n) => n >= 1 && n <= 3;
  // subs {조: {v}}, x = { nos, truth, n, ranks {조: [순위]}, votes {조: 받은 표}, lines 투표에 나온 변명 수, answer {who, where} }
  function decide(id, no, a, subs, x) {
    if (!a) return 0;
    const others = x.nos.filter((k) => k !== no && subs[k]).map((k) => subs[k].v);
    if (id === "quiz") return quizHits(a.v, x.truth) * 25;
    if (id === "hundred") {
      const off = (Math.abs(a.v - x.truth) / Math.max(1, x.n)) * 100;
      return off <= 3 ? 50 : off <= 6 ? 40 : off <= 10 ? 30 : off <= 15 ? 20 : off <= 25 ? 10 : 0;
    }
    if (id === "lava") return others.filter((v) => v === a.v).length + 1 >= lavaLimit(x.nos.length) ? 0 : LAVA[a.v - 1];
    if (id === "cave" && caveWin(x.nos.filter((k) => (subs[k] && subs[k].v === 5) || (k === no && a.v === 5)).length)) return a.v === 5 ? 50 : 0;
    if (id === "cave") return a.v >= Math.max(a.v, ...others) ? 0 : a.v * 10;
    if (id === "island") {
      if (!others.length) return 0;
      const share = a.v.reduce((s, i) => s + others.filter((o) => o.includes(i)).length / others.length, 0) / 3;
      return five(share * 60);
    }
    if (id === "values") { const r = x.ranks[no]; return r ? r.filter((v, i) => v === a.v[i]).length * 10 : 0; }
    if (id === "excuse") { // 평균만큼 받으면 25점, 평균의 두 배부터 50점. 표가 같으면 점수도 같습니다
      const mean = Object.values(x.votes).reduce((s, n) => s + n, 0) / x.lines;
      return Math.max(10, mean ? five((x.votes[no] || 0) / mean * 25) : 10);
    }
    if (id === "case") return (a.v[0] === x.answer.who ? 30 : 0) + (a.v[1] === x.answer.where ? 20 : 0);
    const group = mates(x.nos, no).map((k) => (subs[k] ? subs[k].v : "share"));
    const greedy = group.filter((v) => v === "steal").length;
    return a.v === "steal" ? (greedy ? 0 : 50) : greedy ? 0 : 30;
  }

  // 능력을 적용하는 차례. 우리 조 점수를 올리는 것 → 뺏고 겨루는 것 → 점수가 통째로 움직이는 것
  const ORDER = ["baton", "comfort", "neighbor", "plus", "gamble", "shield", "floor", "top", "bet", "ally", "steal", "duel", "copy", "share", "swap"];
  // caps {조: {pid, sign}}, last {조: 지난 라운드 결과}, aims {조: 지목한 조}, name(조) → 조 이름
  // 능력은 ORDER 차례로 하나씩 적용하고, 바뀐 점수(now)가 다음 능력으로 이어집니다. 발표 화면도 같은 차례로 보여 줍니다.
  // 같은 종류끼리는 turn(라운드)마다 한 조씩 밀린 순서라 늘 같은 조가 먼저 하지 않습니다.
  function settle({ id, nos, caps, subs, alts, last, x, skills, aims, name, turn }) {
    const M = mission(id), ctx = Object.assign({ nos }, x), raw = {}, used = {}, K = {}, notes = {}, now = {}, acts = {}, call = name || ((no) => no + "조");
    nos.forEach((no) => {
      const k = (K[no] = caps[no] ? skillOf(skills, caps[no].sign) : { fx: null });
      raw[no] = decide(id, no, subs[no], subs, ctx);
      const alt = k.fx === "alt" && M.info && alts[no];
      if (alt) { const v = decide(id, no, alt, subs, ctx); if (v > raw[no]) { raw[no] = v; used[no] = true; } }
      notes[no] = [];
      acts[no] = [];
      now[no] = raw[no];
    });
    const best = Math.max(0, ...nos.map((no) => raw[no]));
    let act = null, count = 0; // 지금 계산하는 능력. ch: [[조, 점수 변화]]
    const begin = (no, fx, sign, sk, to) => { act = { fx, sign, sk, to: to == null ? null : to, t: "", ch: [], i: count++ }; acts[no].push(act); act.no = no; };
    const add = (no, p, t) => { notes[no].push({ p: p || 0, t }); now[no] += p || 0; if (p) act.ch.push([no, p]); if (no === act.no && !act.t) act.t = t; };
    const lose = (no, p, t) => { const cut = Math.min(p, Math.max(0, now[no])); if (cut) add(no, -cut, t); }; // 가진 만큼만 잃습니다
    const place = (no) => (nos.indexOf(no) - (turn || 0) % nos.length + nos.length) % nos.length;
    const line = nos.slice().sort((a, b) => place(a) - place(b));
    line.forEach((no) => { const prev = (last || {})[no]; if (prev && prev.fx === "baton" && raw[no] > 0) { begin(no, "baton", prev.sign, prev.sk, null); add(no, prev.v || 0, "지난 출전자의 응원"); } });
    line.slice().sort((a, b) => ORDER.indexOf(K[a].fx) - ORDER.indexOf(K[b].fx)).forEach((no) => {
      const { fx, v } = K[no], prev = (last || {})[no], dec = raw[no], near = neighbor(nos, no), to = (aims || {})[no];
      if (!fx) return;
      begin(no, fx, caps[no].sign, K[no].name, FX[fx].aim ? to : fx === "neighbor" ? near : null);
      if (fx === "shield" && dec === 0) add(no, v, "0점이어도 버텨 냈어요");
      if (fx === "floor" && now[no] < v) add(no, v - now[no], v + "점까지 채움");
      if (fx === "top" && best && dec === best) add(no, v, "이번 라운드 1등!");
      if (fx === "comfort" && prev && prev.dec === 0) add(no, v, "지난 라운드의 아쉬움을 딛고");
      if (fx === "neighbor" && near != null && raw[near] > 0) add(no, v, call(near) + "도 점수를 얻었어요");
      if (fx === "plus" && dec > 0) add(no, v, "문제 점수 획득");
      if (fx === "gamble") add(no, dec > 0 ? v : -Math.round(v / 2), dec > 0 ? "한 방 성공" : "한 방 실패");
      if (!FX[fx].aim || to === no || !nos.includes(to)) return;
      const me = call(no), you = call(to), meW = josa(me, "과", "와"), youW = josa(you, "과", "와"), gap = now[to] - now[no];
      // 철벽은 지목당한 조가 점수를 잃을 때만 막습니다. 점수가 오르거나 그대로면 능력이 그대로 통합니다.
      const hurt = fx === "duel" ? gap < 0 && now[to] > 0 : fx === "steal" ? now[to] > 0 : fx === "swap" ? gap > 0 : fx === "share" && Math.trunc(gap / 2) > 0;
      if (hurt && K[to].fx === "shield") { add(no, 0, you + "의 철벽에 막혔어요"); add(to, 0, me + "의 능력을 막아 냈어요"); act.stop = true; return; }
      if (fx === "duel") {
        if (gap < 0) { add(no, v, youW + "의 결투 승리"); lose(to, v, me + "에게 결투 패배"); }
        else if (gap > 0) { lose(no, v, youW + "의 결투 패배"); act.t = youW + "의 결투 패배"; add(to, v, me + "의 결투를 물리침"); }
        else add(no, 0, youW + "의 결투 무승부");
      } else if (fx === "steal") { const p = Math.min(v, Math.max(0, now[to])); add(no, p, p ? you + "의 점수를 가로챔" : you + "에는 가져올 점수가 없었어요"); lose(to, p, me + "에게 빼앗김"); }
      else if (fx === "swap" || fx === "share") {
        const p = fx === "swap" ? gap : Math.trunc(gap / 2), how = fx === "swap" ? "점수를 맞바꿈" : "점수를 똑같이 나눔";
        add(no, p, youW + " " + how);
        add(to, -p, meW + " " + how);
      } else if (fx === "ally") { if (dec > 0 && raw[to] > 0) { add(no, v, youW + " 동맹 성공"); add(to, v, meW + " 동맹 성공"); } else add(no, 0, youW + "의 동맹 실패"); }
      else if (fx === "copy") add(no, Math.max(0, gap), gap > 0 ? you + "의 점수를 따라 받음" : you + "보다 이미 높거나 같았어요");
      else if (fx === "bet") { const hit = best && raw[to] === best; add(no, hit ? v : 0, hit ? you + "의 1등을 맞힘" : josa(you, "은", "는") + " 1등이 아니었어요"); }
    });
    return nos.map((no) => {
      const cap = caps[no], sign = cap ? cap.sign : null, dec = raw[no], k = K[no];
      const skill = now[no] - dec;
      return { no, pid: cap ? cap.pid : null, sign, fx: k.fx, v: k.v || null, sk: k.name || null, dec, skill, total: dec + skill, alt: !!used[no], notes: notes[no],
        acts: acts[no].filter((a) => a.stop || a.ch.length).map(({ no: _, ...a }) => a) };
    });
  }
  // 결과 발표의 시간표(ms). 답 900 → 문제 점수 2800 → 능력 하나에 each 씩 → end 에 순위
  // pace: 능력 하나를 보여 주는 시간(초). 능력이 몇 개든 하나의 빠르기는 같습니다.
  const PACE = 3;
  // at: 결과를 띄운 때, fire: 진행자가 '능력 사용하기'를 누른 때. 아직 누르지 않았으면(null) 문제 점수에서 멈춰 기다립니다.
  function revealPlan(results, pace, at, fire) {
    const acts = results.flatMap((r) => (r.acts || []).map((a) => ({ ...a, no: r.no }))).sort((a, b) => a.i - b.i);
    const each = acts.length ? Math.round((Number(pace) || PACE) * 1000) : 0;
    const begin = !acts.length || fire === undefined ? 4600 : fire === null ? Infinity : Math.max(fire - at, 2800) + 600;
    return { acts, each, begin, end: begin + acts.length * each };
  }

  // ── 상태 도우미 ──────────────────────────────────────────────────
  // G = { run, now, state, teams, people, caps, answers, votes }
  //   people {pid, uid, name, team_no, sign, survey, joined, seen}   caps {round, team_no, pid, pos}
  //   answers {round, team_no, data, alt, rank, info, aim, pid}           votes {round, pid, team_no}
  const cur = (st) => st.r[st.round] || {};
  // 연습은 라운드 1 자리를 잠시 빌려 씁니다. played: 본게임에서 시작한 라운드 수
  const missionNow = (st) => (st.practice ? PRACTICE : mission(st.plan[st.round - 1]));
  const played = (st) => (st.practice ? 0 : st.round);
  const practiceOf = (st) => (st.content.practice && st.content.practice.floor ? st.content.practice : CONTENT.practice); // 예전 숫자 문제가 저장돼 있으면 새 문제로
  const inGame = (G) => {
    const staff = new Set(G.teams.filter((t) => t.is_staff).map((t) => t.team_no));
    return G.people.filter((p) => p.team_no != null && (G.state.settings.staff || !staff.has(p.team_no)));
  };
  const active = (G) => inGame(G).filter((p) => p.sign != null && (p.joined || G.run === "rehearsal"));
  const teamNos = (G) => [...new Set(inGame(G).map((p) => p.team_no))].sort((a, b) => a - b);
  const teamName = (G, no) => { const t = G.teams.find((x) => x.team_no === no); return t ? t.name : no + "조"; };
  const outings = (G, pid, before) => G.caps.filter((c) => c.pid === pid && c.round < before).length;
  const label = (G, p) => (G.people.some((o) => o !== p && o.name === p.name && o.team_no === p.team_no) ? p.name + "(" + p.pid + ")" : p.name);
  const capOf = (G, round, no, pos) => G.caps.find((c) => c.round === round && c.team_no === no && c.pos === (pos || 1));
  const answerOf = (G, round, no) => G.answers.find((a) => a.round === round && a.team_no === no);
  // 이번에 나갈 수 있는 사람: 조에서 가장 적게 나간 사람들
  function eligible(G, no) {
    const team = active(G).filter((p) => p.team_no === no), n = G.state.round;
    const least = Math.min(...team.map((p) => outings(G, p.pid, n)));
    return team.filter((p) => outings(G, p.pid, n) === least);
  }

  // 남은 라운드보다 아직 안 나간 사람이 많으면 한 명이 공동 출전자로 함께 나갑니다(능력은 출전자 것만 씁니다)
  function coList(G, no) {
    const st = G.state, team = active(G).filter((p) => p.team_no === no);
    if (!capOf(G, st.round, no) || capOf(G, st.round, no, 2)) return [];
    const fresh = team.filter((p) => !G.caps.some((c) => c.pid === p.pid && c.round <= st.round));
    return fresh.length > st.plan.length - st.round ? fresh : [];
  }

  function totals(G) {
    const sum = {}, st = G.state;
    teamNos(G).forEach((no) => { sum[no] = 0; });
    for (const r in st.r) (st.r[r].results || []).forEach((x) => { if (x.no in sum) sum[x.no] += x.total; });
    st.adjust.forEach((a) => { if (a.team_no in sum) sum[a.team_no] += a.points; });
    return sum;
  }
  function ranking(G) {
    const sum = totals(G), rows = Object.keys(sum).map((no) => ({ no: Number(no), name: teamName(G, Number(no)), score: sum[no] }));
    rows.sort((a, b) => b.score - a.score || a.no - b.no);
    return rows.map((r) => ({ ...r, rank: 1 + rows.filter((o) => o.score > r.score).length }));
  }

  // ── 시상 ─────────────────────────────────────────────────────────
  function awardList(st) { return ["captain"].concat(st.r && Object.values(st.r).some((r) => r.id === "excuse" && r.results) ? ["excuse"] : [], ["team"]); }
  const AWARD_NAMES = { captain: "최고의 출전자 Top 3", excuse: "최고의 변명", team: "최종 팀 순위" };
  function awards(G) {
    const st = G.state, plays = [];
    for (const r in st.r) (st.r[r].results || []).forEach((x) => {
      const p = G.people.find((y) => y.pid === x.pid);
      const co = x.co && G.people.find((y) => y.pid === x.co);
      if (p) plays.push({ name: label(G, p) + (co ? " · " + label(G, co) : ""), team: teamName(G, x.no), sign: x.sign, mission: mission(st.r[r].id).name, score: x.total });
    });
    const rank = (p) => 1 + plays.filter((o) => o.score > p.score).length;
    const round = Object.values(st.r).find((r) => r.id === "excuse" && r.results);
    return { captain: plays.filter((p) => p.score > 0 && rank(p) <= 3).map((p) => ({ ...p, rank: rank(p) })).sort((a, b) => a.rank - b.rank),
      excuse: round && round.show ? round.show.lines.slice(0, 1) : [], team: ranking(G) };
  }

  // ── 상태 만들기 ──────────────────────────────────────────────────
  function newState(old) {
    return { phase: "LOBBY", round: 0, r: {}, timer: { ends: null, left: null }, award: 0, adjust: [], tick: 0,
      settings: Object.assign({ meet: 120, skill: 30, read: 120, pace: PACE, sound: true, staff: false, auto: true, practice: true }, old && old.settings),
      plan: old && old.plan ? old.plan : MISSIONS.map((m) => m.id), content: old && old.content ? old.content : copy(CONTENT), skills: old && old.skills ? old.skills : copy(SKILLS) };
  }
  // 우리 100명이 아직 남아 있으면 설문을 받습니다
  const surveyOpen = (st) => { const at = st.plan.indexOf("hundred") + 1; return at > 0 && (at > played(st) || (at === played(st) && st.phase === "BRIEF")); };
  const surveyed = (G) => inGame(G).filter((p) => Array.isArray(p.survey) && p.survey.length === 3);

  // 미션 문제 가운데 모두에게 보여도 되는 것
  function brief(G) {
    const st = G.state, R = cur(st), c = st.content, id = missionNow(st).id, nos = R.nos || teamNos(G);
    if (st.practice) return { quiz: true, question: practiceOf(st).question, n: QUIZ_MAX };
    if (id === "hundred") return { question: c.hundred.questions[c.hundred.pick], n: R.n != null ? R.n : surveyed(G).length };
    if (id === "lava") return { limit: lavaLimit(nos.length) };
    if (id === "values") return { items: c.values.items };
    if (id === "island") return { items: c.island.items };
    if (id === "excuse") return { situation: c.excuse.situation, words: c.excuse.words };
    if (id === "case") {
      const k = CASES[c.case.pick], a = R.hint ? caseAnswer(c.case.pick) : null;
      return { title: k.title, snack: k.snack, people: k.people, items: k.items, floors: k.floors, hint: a ? "범인은 " + k.people.filter((_, i) => i !== a.who).slice(0, 2).join("도, ") + "도 아니다" : null };
    }
    if (id === "nego") return { groups: groupsOf(nos) };
    return {};
  }

  // 누구나 볼 수 있는 상태. 정답, 단서, 출전자의 순위, 다른 조의 답은 넣지 않습니다.
  function publicState(G) {
    const st = G.state, R = cur(st), nos = teamNos(G), inRound = ["BRIEF", "MEET", "SKILL", "VOTE", "REVEAL"].includes(st.phase);
    const out = {
      run: G.run, tick: st.tick, phase: st.phase, round: st.round, rounds: st.plan.length, plan: st.plan, sound: st.settings.sound, staff: st.settings.staff, skills: (inRound && R.skills) || st.skills || SKILLS,
      ends: st.timer.ends, left: st.timer.left, teams: nos.map((no) => ({ no, name: teamName(G, no) })),
      survey: surveyOpen(st) ? st.content.hundred.questions : null, mission: inRound ? (st.practice ? "hundred" : missionNow(st).id) : null, data: inRound ? brief(G) : null,
      practice: !!st.practice, split: true /* 모든 미션에 능력 시간이 따로 있음 */, playing: inRound && R.nos ? R.nos : null, autoOn: autoOn(st), auto: ["SKILL", "VOTE"].includes(st.phase) ? (R.nos || []).filter((no) => isAuto(answerOf(G, st.round, no))) : [], at: null, results: null, show: null, ranking: null, awardList: null, award: 0, awards: null,
    };
    if (st.phase === "REVEAL" && R.results) {
      out.at = R.at;
      out.pace = R.pace;
      out.fire = R.fire;
      out.results = R.results.map(({ no, sign, sk, dec, skill, total, alt, auto, text, notes, acts }) => ({ no, sign, sk, dec, skill, total, alt, auto: !!auto, text, notes: notes || [], acts: acts || [] }));
      out.show = R.show;
    }
    if (["REVEAL", "BRIEF"].includes(st.phase)) out.ranking = ranking(G);
    if (st.phase === "RESULTS") {
      const A = awards(G);
      out.awardList = awardList(st);
      out.award = st.award;
      out.awards = {};
      out.awardList.slice(0, st.award).forEach((k) => { out.awards[k] = A[k]; });
    }
    return out;
  }

  function adminView(G) {
    const st = G.state, all = new Set(inGame(G)), on = new Set(active(G)), lines = {};
    if (st.round && missionNow(st).id === "excuse") G.votes.filter((v) => v.round === st.round).forEach((v) => { lines[v.team_no] = (lines[v.team_no] || 0) + 1; });
    return {
      run: G.run, now: G.now, state: st, ranking: ranking(G), votes: lines, voted: G.votes.filter((v) => v.round === st.round).length, surveyed: surveyed(G).length,
      teams: teamNos(G).map((no) => ({ no, name: teamName(G, no), eligible: st.round ? eligible(G, no).map((p) => p.pid) : [] })),
      people: G.people.map((p) => ({ pid: p.pid, name: p.name, team_no: p.team_no, sign: p.sign, plays: all.has(p), active: on.has(p), joined: !!p.joined, online: p.seen != null && p.seen < 45, outs: G.caps.filter((c) => c.pid === p.pid).length })),
      caps: G.caps.filter((c) => c.round === st.round),
      answers: G.answers.filter((a) => a.round === st.round).map((a) => ({ team_no: a.team_no, sent: !!a.data, text: a.data ? answerText(missionNow(st).id, a.data, st.content) : null, ranked: !!a.rank, aim: a.aim == null ? null : teamName(G, a.aim), proxy: !!a.data && !a.pid, auto: isAuto(a) })),
      caseAnswer: st.round && missionNow(st).id === "case" ? answerText("case", { v: [caseAnswer(st.content.case.pick).who, caseAnswer(st.content.case.pick).where] }, st.content) : null,
    };
  }

  // ── 진행 ────────────────────────────────────────────────────────
  const setTimer = (st, now, sec) => { st.timer = { ends: now + sec * 1000, left: null }; };
  const noTimer = (st) => { st.timer = { ends: null, left: null }; };
  const keepTimer = (st, now) => { st.saved = st.timer.left != null ? st.timer.left : Math.max(0, (st.timer.ends || now) - now); noTimer(st); };
  const backTimer = (st, now) => { setTimer(st, now, Math.max(30, Math.round((st.saved || 0) / 1000))); };
  const pickOne = (list) => list[Math.floor(Math.random() * list.length)];
  const doing = (G, ops, o) => { ops.push(o); apply(G, o); };

  // 단서를 지금 있는 사람에게 나눕니다. 접속한 사람이 있으면 그 사람들끼리만 나눕니다.
  function dealClues(G, R, only) {
    const texts = clueTexts(CASES[G.state.content.case.pick]);
    R.clues = R.clues || {};
    R.nos.filter((no) => only == null || no === only).forEach((no) => {
      const team = active(G).filter((p) => p.team_no === no), online = team.filter((p) => p.seen != null && p.seen < 90);
      const list = online.length ? online : team;
      team.forEach((p) => { delete R.clues[p.pid]; });
      for (let i = 0; i < Math.max(texts.length, list.length); i++) { const p = list[i % list.length]; (R.clues[p.pid] = R.clues[p.pid] || []).push(texts[i % texts.length]); }
    });
  }
  function openMeet(G, now, ops) {
    const st = G.state, M = missionNow(st), R = st.r[st.round];
    R.id = M.id;
    R.nos = [...new Set(active(G).map((p) => p.team_no))].sort((a, b) => a - b);
    if (!R.nos.length) fail("입장한 참가자가 아직 없어요");
    R.nos.forEach((no) => { // 출전자를 정하지 못한 조는 자동으로 정합니다
      const pick = (list) => list.find((x) => x.seen != null && x.seen < 90) || list[0];
      if (!capOf(G, st.round, no)) doing(G, ops, { op: "captain", round: st.round, team_no: no, pid: pick(eligible(G, no)).pid });
      const co = pick(coList(G, no));
      if (co) doing(G, ops, { op: "cocaptain", round: st.round, team_no: no, pid: co.pid });
    });
    R.skills = copy(st.skills || SKILLS); // 이 라운드 동안은 진행자가 능력을 바꿔도 그대로입니다
    if (st.practice) { R.n = QUIZ_MAX; R.truth = quizJoin([practiceOf(st).tower, practiceOf(st).floor]); }
    else if (M.id === "hundred") {
      const done = surveyed(G);
      if (!done.length) fail("설문에 답한 사람이 없어요. '미션' 탭에서 우리 100명을 빼 주세요");
      R.n = done.length;
      R.truth = done.filter((p) => p.survey[st.content.hundred.pick]).length;
    }
    if (M.id === "case") { R.clues = {}; dealClues(G, R); }
    setTimer(st, now, st.practice ? Math.min(st.settings.meet, 60) : st.settings.meet + M.extra);
  }
  // 회의가 끝난 순간의 답으로, 조마다 능력으로 볼 수 있는 것을 미리 만들어 둡니다(서버에만 있습니다)
  function openSkill(G, now) {
    const st = G.state, R = cur(st), id = R.id, c = st.content, subs = {};
    R.nos.forEach((no) => { const a = answerOf(G, st.round, no); if (a && a.data) subs[no] = a.data.v; });
    const name = (i) => (id === "lava" ? LAVA[i] + "점 다리" : id === "cave" ? i + 1 + "층" : c.island.items[i]);
    R.peek = {};
    setTimer(st, now, st.settings.skill);
    if (!mission(id).info) return; // 정보 능력은 숫자·선택을 겨루는 미션에서만 씁니다
    R.nos.forEach((no) => {
      const mine = subs[no], others = R.nos.filter((k) => k !== no && subs[k] != null).map((k) => subs[k]);
      const high = (v) => (id === "quiz" ? v % 100 : v);
      const counts = id === "quiz" || id === "hundred" ? [mine == null ? 0 : others.filter((v) => high(v) > high(mine)).length, mine == null ? 0 : others.filter((v) => high(v) < high(mine)).length]
        : id === "island" ? c.island.items.map((_, i) => others.filter((v) => v.includes(i)).length) : LAVA.map((_, i) => others.filter((v) => v === i + 1).length);
      let danger = "아직 다른 조의 답이 없어요";
      if (id === "quiz") danger = mine == null ? "우리 조 답이 아직 없어요" : ["타워와 층이 모두 달라요", "타워와 층 가운데 하나만 맞았어요", "지금 답이 정확해요!"][quizHits(mine, R.truth)];
      else if (id === "hundred") danger = mine == null ? "우리 조 답이 아직 없어요" : mine === R.truth ? "지금 답이 정확해요!" : mine > R.truth ? "실제는 우리 답보다 적어요" : "실제는 우리 답보다 많아요";
      else if (others.length) danger = id === "lava" ? "가장 붐비는 곳: " + name(counts.indexOf(Math.max(...counts))) : id === "cave" ? "가장 깊이 간 조: " + name(Math.max(...others) - 1) : "가장 인기 없는 물건: " + name(counts.indexOf(Math.min(...counts)));
      R.peek[no] = { spy: answerText(id, subs[no] == null ? null : { v: subs[no] }, c), counts, danger };
    });
  }
  // 견주어 보기에서 고를 수 있는 선택지
  function options(id, c) { return id === "quiz" || id === "hundred" ? ["우리보다 많이 적은 조", "우리보다 적게 적은 조"] : id === "lava" ? LAVA.map((x) => x + "점 다리") : id === "cave" ? [1, 2, 3, 4, 5].map((x) => x + "층") : c; }
  // 훔쳐보기 {team} · 견주어 보기 {a, b} · 위험 감지 {} → 화면에 보일 문장
  function useSkill(G, no, sign, q) {
    const fx = skillOf(cur(G.state).skills, sign).fx;
    const st = G.state, R = cur(st), peek = R.peek[no], opts = options(R.id, st.content.island.items);
    if (!peek) fail("이번 미션에서는 쓸 수 없는 능력이에요");
    if (fx === "spy") return q.team !== no && R.peek[q.team] ? teamName(G, q.team) + "의 선택: " + R.peek[q.team].spy : fail("다른 조를 골라 주세요");
    if (fx === "scale") {
      if (q.a === q.b || !intIn(q.a, 0, opts.length - 1) || !intIn(q.b, 0, opts.length - 1)) fail("서로 다른 선택지 2개를 골라 주세요");
      const d = peek.counts[q.a] - peek.counts[q.b];
      return d ? "더 몰린 쪽: " + opts[d > 0 ? q.a : q.b] : opts[q.a] + " = " + opts[q.b] + " (똑같아요)";
    }
    return fx === "danger" ? peek.danger : fail("지금 쓸 수 있는 능력이 아니에요");
  }
  // 변명 투표: 자기 조를 뺀 모든 변명을 읽고 하나를 고릅니다. 뒤에 나온 변명이 불리하지 않게 사람마다 차례를 섞습니다.
  // 자기소개 시간. 예전 기본값(intro 300)이 저장돼 있으면 새 기본값 10분을 씁니다
  const introSec = ({ settings: s }) => s.hello || (s.intro && s.intro !== 300 ? s.intro : 600);
  const voteSec = (st) => st.settings.read || 120;
  function openVote(G, now) {
    const st = G.state, R = cur(st), hidden = R.hidden || [];
    const list = R.nos.filter((no) => { const a = answerOf(G, st.round, no); return a && a.data && !hidden.includes(no); });
    R.ballots = {};
    active(G).filter((p) => R.nos.includes(p.team_no)).forEach((p) => { R.ballots[p.pid] = shuffle(list.filter((no) => no !== p.team_no)); });
    R.lines = {};
    list.forEach((no) => { R.lines[no] = answerOf(G, st.round, no).data.v.trim(); });
    setTimer(st, now, voteSec(st));
  }
  // 답을 내지 않은 조는 무작위로 고릅니다(설정에서 끌 수 있음). pid "auto" 는 사람이 낸 답을 덮지 않습니다.
  const AUTO = "auto", autoOn = (st) => st.settings.auto !== false;
  function randomAnswer(G) {
    const st = G.state, R = cur(st), id = R.id, any = (n) => Math.floor(Math.random() * n);
    if (id === "hundred") return { v: any(R.n + 1) };
    if (id === "quiz") return { v: quizJoin([any(2), 1 + any(30)]) };
    if (id === "lava" || id === "cave") return { v: 1 + any(5) };
    if (id === "island") return { v: shuffle([0, 1, 2, 3, 4, 5]).slice(0, 3) };
    if (id === "values") return { v: shuffle([0, 1, 2, 3, 4]) };
    if (id === "case") return { v: [any(5), any(5)] };
    if (id === "nego") return { v: pickOne(["share", "steal"]) };
    const [x, y] = st.content.excuse.words;
    return { v: pickOne([x + " 떼가 " + josa(y, "을", "를") + " 점령해서 협상하고 왔습니다", y + " 버튼을 " + josa(x, "이", "가") + " 전부 눌러 놓았습니다", josa(x, "이", "가") + " 길을 물어봐서 " + y + "까지 데려다줬습니다", y + "에서 " + josa(x, "과", "와") + " 눈이 마주쳐 움직일 수 없었습니다"]) };
  }
  function fillAnswers(G, ops) {
    const st = G.state, R = cur(st);
    if (!autoOn(st)) return;
    R.nos.forEach((no) => {
      const a = answerOf(G, st.round, no) || {};
      if (R.id === "values" && !a.rank) doing(G, ops, { op: "rank", round: st.round, team_no: no, rank: shuffle([0, 1, 2, 3, 4]) });
      if (!a.data) doing(G, ops, { op: "answer", round: st.round, team_no: no, data: randomAnswer(G), pid: AUTO });
    });
  }
  const isAuto = (a) => !!a && !!a.data && a.pid === AUTO;
  function openReveal(G, now) {
    const st = G.state, R = cur(st), id = R.id, caps = {}, subs = {}, alts = {}, aims = {}, ranks = {}, votes = {}, last = {};
    R.nos.forEach((no) => {
      const c = capOf(G, st.round, no), p = c && G.people.find((x) => x.pid === c.pid), a = answerOf(G, st.round, no);
      if (p && p.sign != null) caps[no] = { pid: p.pid, sign: p.sign };
      if (a) { if (a.data) subs[no] = a.data; if (a.alt) alts[no] = a.alt; if (a.aim != null) aims[no] = a.aim; if (a.rank) ranks[no] = a.rank; }
    });
    ((st.r[st.round - 1] || {}).results || []).forEach((x) => { last[x.no] = x; });
    if (id === "excuse") G.votes.filter((v) => v.round === st.round).forEach((v) => {
      if (!(R.hidden || []).includes(v.team_no)) votes[v.team_no] = (votes[v.team_no] || 0) + 1;
    });
    const answer = id === "case" ? caseAnswer(st.content.case.pick) : null;
    R.results = settle({ id, nos: R.nos, caps, subs, alts, last, skills: R.skills, aims, turn: st.round - 1, name: (no) => teamName(G, no), x: { truth: R.truth, n: R.n, ranks, votes, lines: Object.keys(R.lines || {}).filter((no) => !(R.hidden || []).includes(Number(no))).length, answer } })
      .map((x) => ({ ...x, auto: isAuto(answerOf(G, st.round, x.no)), co: (capOf(G, st.round, x.no, 2) || {}).pid || null, text: id === "excuse" ? (subs[x.no] ? (votes[x.no] || 0) + "표" : "미제출") : id === "values" ? (subs[x.no] && ranks[x.no] ? x.dec / 10 + "개 일치" : ranks[x.no] ? "미제출" : "순위 없음") : answerText(id, x.alt ? alts[x.no] : subs[x.no], st.content) }));
    const count = (v) => Object.values(subs).filter((s) => (Array.isArray(s.v) ? s.v.includes(v) : s.v === v)).length;
    const hits = (n) => Object.values(subs).filter((s) => quizHits(s.v, R.truth) === n).length;
    R.show = id === "quiz" ? { answer: answerText("quiz", { v: R.truth }), truth: R.truth, both: hits(2), one: hits(1) } : id === "hundred" ? { truth: R.truth, n: R.n } : id === "lava" ? { counts: LAVA.map((_, i) => count(i + 1)), limit: lavaLimit(R.nos.length) }
      : id === "cave" ? { counts: [1, 2, 3, 4, 5].map(count), win: caveWin(count(5)) } : id === "island" ? { counts: st.content.island.items.map((_, i) => count(i)) }
      : id === "case" ? { answer: answerText("case", { v: [answer.who, answer.where] }, st.content), right: Object.values(subs).filter((s) => s.v[0] === answer.who && s.v[1] === answer.where).length }
      : id === "nego" ? { steal: count("steal"), share: count("share") }
      : id === "excuse" ? { lines: Object.keys(R.lines || {}).map(Number).filter((no) => !(R.hidden || []).includes(no)).map((no) => ({ team: teamName(G, no), text: R.lines[no], votes: votes[no] || 0, score: R.results.find((x) => x.no === no).dec })).sort((a, b) => b.score - a.score || b.votes - a.votes).slice(0, 3) } : {};
    R.at = now;
    R.fire = null; // 진행자가 누르면 그때부터 능력을 보여 줍니다
    R.pace = st.settings.pace || PACE; // 발표 도중에 설정을 바꿔도 시간표가 흔들리지 않게 합니다
    noTimer(st);
  }

  // 연습을 끝냅니다. 연습에서 낸 답 · 출전 기록 · 점수를 모두 지우고 본게임은 0점부터 시작합니다.
  function endPractice(G, ops, phase) {
    const st = G.state;
    doing(G, ops, { op: "restart" });
    Object.assign(st, { practice: false, phase, round: 0, r: {} });
    noTimer(st);
  }
  // 결과를 띄웠고, 보여 줄 능력이 있는데 진행자가 아직 누르지 않았나
  const waiting = (st) => { const R = cur(st); return st.phase === "REVEAL" && !!R.results && R.fire === null && revealPlan(R.results).acts.length > 0; };
  function next(G, now, ops) {
    const st = G.state, M = st.round ? missionNow(st) : null;
    const round = () => { st.phase = "BRIEF"; st.r[st.round] = st.r[st.round] || {}; };
    switch (st.phase) {
      case "LOBBY": st.phase = "INTRO"; setTimer(st, now, introSec(st)); return;
      case "INTRO": st.phase = "GUIDE"; noTimer(st); return;
      case "GUIDE": if (st.settings.practice === false) st.phase = "RULES"; else { st.practice = true; st.r = {}; st.round = 1; round(); } return;
      case "RULES": if (!active(G).length) fail("입장한 참가자가 아직 없어요"); st.round = 1; round(); return;
      case "BRIEF": openMeet(G, now, ops); st.phase = "MEET"; return;
      case "MEET":
        fillAnswers(G, ops);
        openSkill(G, now);
        st.phase = "SKILL";
        return;
      case "SKILL":
        fillAnswers(G, ops);
        if (M.id === "excuse" && G.answers.some((a) => a.round === st.round && a.data)) { openVote(G, now); st.phase = "VOTE"; }
        else { openReveal(G, now); st.phase = "REVEAL"; }
        return;
      case "VOTE": openReveal(G, now); st.phase = "REVEAL"; return;
      case "REVEAL": if (waiting(st)) cur(st).fire = now; else if (st.practice) endPractice(G, ops, "RULES"); else if (st.round < st.plan.length) { st.round++; round(); } else { st.phase = "RESULTS"; st.award = 0; } return;
      case "RESULTS": if (st.award >= awardList(st).length) fail("마지막 화면이에요"); st.award++; return;
    }
  }
  function prev(G, now, ops) {
    const st = G.state, R = cur(st), M = st.round ? missionNow(st) : null;
    switch (st.phase) {
      case "LOBBY": return fail("첫 화면이에요");
      case "INTRO": st.phase = "LOBBY"; noTimer(st); return;
      case "GUIDE": st.phase = "INTRO"; setTimer(st, now, 60); return;
      case "RULES": st.phase = "GUIDE"; return;
      case "BRIEF": if (st.practice) endPractice(G, ops, "GUIDE"); else if (st.round > 1) { st.round--; st.phase = "REVEAL"; } else { st.phase = "RULES"; st.round = 0; } return;
      case "MEET": st.phase = "BRIEF"; doing(G, ops, { op: "clear", round: st.round }); st.r[st.round] = {}; noTimer(st); return;
      case "SKILL": st.phase = "MEET"; setTimer(st, now, 30); return;
      case "VOTE": st.phase = "SKILL"; doing(G, ops, { op: "unvote", round: st.round }); setTimer(st, now, 30); return;
      case "REVEAL":
        if (R.fire && revealPlan(R.results).acts.length) { R.fire = null; return; } // 능력을 보여 주기 전으로
        delete R.results; delete R.show; st.phase = M.id === "excuse" && R.ballots ? "VOTE" : "SKILL"; setTimer(st, now, 30); return;
      case "RESULTS": if (st.award > 0) st.award--; else st.phase = "REVEAL"; return;
    }
  }

  const personOf = (G, pid) => G.people.find((p) => p.pid === String(pid)) || fail("참가자를 찾을 수 없어요");
  const roundTeam = (G, v) => { const no = Number(v), R = cur(G.state); return (R.nos || teamNos(G)).includes(no) ? no : fail("이번 라운드에 참가하는 조가 아니에요"); };

  // 진행자 동작 하나. G 를 바꾸고, DB 에 따로 적을 일(ops)을 돌려줍니다. quiet: ops 만 저장하면 되는 동작
  function act(G, name, a, now) {
    const st = G.state, ops = [], R = cur(st);
    let quiet = false;
    const line = (v, max, what) => { const s = String(v == null ? "" : v).replace(/\s+/g, " ").trim(); return s && s.length <= max ? s : fail(what + "은(는) 1~" + max + "자로 적어 주세요"); };
    if (name === "next") next(G, now, ops);
    else if (name === "prev") prev(G, now, ops);
    else if (name === "skip") { if (!st.practice) fail("지금은 연습 중이 아니에요"); endPractice(G, ops, "RULES"); }
    else if (name === "timer") {
      const t = st.timer, paused = t.left != null;
      if (!["INTRO", "MEET", "SKILL", "VOTE"].includes(st.phase)) fail("지금은 타이머가 없어요");
      if (a.do === "pause" && !paused) st.timer = { ends: null, left: Math.max(0, t.ends - now) };
      else if (a.do === "resume" && paused) st.timer = { ends: now + t.left, left: null };
      else if (a.do === "add") { if (paused) t.left += 30000; else t.ends = Math.max(now, t.ends) + 30000; }
      else if (a.do === "end") st.timer = { ends: now, left: null };
    } else if (name === "captain") {
      if (!["BRIEF", "MEET", "SKILL"].includes(st.phase)) fail("미션 소개부터 결과 공개 전까지 바꿀 수 있어요");
      const no = roundTeam(G, a.team_no), p = personOf(G, a.pid);
      if (p.team_no !== no || p.sign == null) fail("그 조에서 별자리가 있는 사람만 출전자가 될 수 있어요");
      doing(G, ops, { op: "captain", round: st.round, team_no: no, pid: p.pid, wipe: R.id === "values" });
    } else if (name === "answer") {
      if (!["MEET", "SKILL"].includes(st.phase)) fail("회의 시간에 입력할 수 있어요");
      const no = roundTeam(G, a.team_no);
      doing(G, ops, { op: "answer", round: st.round, team_no: no, data: readAnswer(R.id, a.text, st.content, R.n), pid: null });
      quiet = true;
    } else if (name === "hide") {
      if (R.id !== "excuse") fail("변명 대회에서만 쓸 수 있어요");
      const no = roundTeam(G, a.team_no);
      R.hidden = (R.hidden || []).filter((x) => x !== no).concat(a.on ? [no] : []);
      if (R.show && R.show.lines && a.on) R.show.lines = R.show.lines.filter((x) => x.team !== teamName(G, no));
    } else if (name === "redeal") {
      if (R.id !== "case" || st.phase !== "MEET") fail("간식 실종 사건의 회의 시간에 쓸 수 있어요");
      dealClues(G, R, roundTeam(G, a.team_no));
    } else if (name === "hint") {
      if (R.id !== "case" || st.phase !== "MEET") fail("간식 실종 사건의 회의 시간에 쓸 수 있어요");
      R.hint = !R.hint;
    } else if (name === "sign") {
      const p = personOf(G, a.pid), sign = Number(a.sign);
      if (!intIn(sign, 0, 11)) fail("별자리를 골라 주세요");
      doing(G, ops, { op: "sign", pid: p.pid, sign });
    } else if (name === "signs") {
      if (!Array.isArray(a.rows) || a.rows.length > 500) fail("별자리는 한 번에 500명까지 넣을 수 있어요");
      a.rows.forEach((r) => { const p = G.people.find((x) => x.pid === r.pid); if (p && intIn(r.sign, 0, 11)) doing(G, ops, { op: "sign", pid: p.pid, sign: r.sign }); });
      quiet = true;
    } else if (name === "unlink") { doing(G, ops, { op: "unlink", pid: personOf(G, a.pid).pid }); quiet = true; }
    else if (name === "plan") {
      const plan = Array.isArray(a.plan) ? a.plan : [], begun = played(st);
      if (!plan.length || new Set(plan).size !== plan.length || plan.some((id) => id === "quiz" || !mission(id))) fail("미션을 하나 이상 골라 주세요");
      if (st.phase === "RESULTS") fail("게임이 끝난 뒤에는 바꿀 수 없어요");
      if (plan.length < begun || st.plan.slice(0, begun).some((id, i) => plan[i] !== id)) fail("이미 시작한 미션은 바꿀 수 없어요");
      if (begun && plan.indexOf("hundred") >= begun && !st.plan.includes("hundred")) fail("우리 100명은 시작 전에 설문이 필요해서 지금은 넣을 수 없어요");
      st.plan = plan;
    } else if (name === "content") {
      const id = a.id, c = a.content || {}, at = st.plan.indexOf(id);
      if (at >= 0 && (at < played(st) - 1 || (at === played(st) - 1 && st.phase !== "BRIEF"))) fail("이미 진행한 미션은 고칠 수 없어요");
      if (id === "hundred") {
        const questions = [0, 1, 2].map((i) => line((c.questions || [])[i], 40, "질문"));
        if (st.phase !== "LOBBY" && questions.join() !== st.content.hundred.questions.join()) fail("질문은 입장 단계에서만 고칠 수 있어요");
        if (questions.join() !== st.content.hundred.questions.join() && surveyed(G).length) doing(G, ops, { op: "resurvey" }); // 질문이 바뀌면 다시 답해야 합니다
        st.content.hundred = { questions, pick: intIn(Number(c.pick), 0, 2) ? Number(c.pick) : 0 };
      } else if (id === "values" || id === "island") {
        const n = id === "values" ? 5 : 6, items = Array.from({ length: n }, (_, i) => line((c.items || [])[i], 14, "보기"));
        if (new Set(items).size !== n) fail("같은 보기가 두 번 있어요");
        st.content[id] = { items };
      } else if (id === "excuse") st.content.excuse = { situation: line(c.situation, 50, "상황"), words: [0, 1].map((i) => line((c.words || [])[i], 10, "단어")) };
      else if (id === "case") st.content.case = { pick: intIn(Number(c.pick), 0, CASES.length - 1) ? Number(c.pick) : 0 };
      else if (id === "practice") {
        if (st.practice && st.phase !== "BRIEF") fail("연습이 끝난 뒤에 고칠 수 있어요");
        const tower = Number(c.tower), floor = Number(c.floor);
        if (c.tower == null || quizJoin([tower, floor]) == null) fail("정답은 A 또는 B 타워와 1~99층으로 적어 주세요");
        st.content.practice = { question: line(c.question, 60, "연습 질문"), tower, floor };
      } else fail("고칠 내용이 없는 미션이에요");
    } else if (name === "settings") {
      const s = a.settings || {}, num = (v, lo, hi, what) => { const n = Number(v); return intIn(n, lo, hi) ? n : fail(what + "은(는) " + lo + "~" + hi + "초로 적어 주세요"); };
      if (!!s.staff !== st.settings.staff && st.phase !== "LOBBY") fail("운영진 참여는 게임을 시작하기 전에만 바꿀 수 있어요");
      const pace = s.pace == null ? st.settings.pace || PACE : Number(s.pace);
      if (!(pace >= 2 && pace <= 6)) fail("능력 하나를 보여 주는 시간은 2~6초로 적어 주세요");
      st.settings = { pace, practice: s.practice == null ? st.settings.practice !== false : !!s.practice, hello: s.hello != null ? num(s.hello, 30, 1800, "자기소개 시간") : s.intro != null && Number(s.intro) !== 300 ? num(s.intro, 30, 1800, "자기소개 시간") : introSec(st), meet: num(s.meet, 10, 900, "회의 시간"), skill: num(s.skill, 5, 300, "능력 시간"), read: s.read == null ? voteSec(st) : num(s.read, 10, 600, "투표 시간"), sound: !!s.sound, staff: !!s.staff, auto: s.auto !== false };
    } else if (name === "skills") {
      const list = a.reset ? copy(SKILLS) : Array.isArray(a.skills) ? a.skills : [];
      if (list.length !== 12) fail("능력 12개를 모두 정해 주세요");
      st.skills = list.map((k, i) => {
        const f = Object.prototype.hasOwnProperty.call(FX, (k || {}).fx) ? FX[k.fx] : fail(SIGNS[i].name + "의 효과를 골라 주세요"), v = Number(k.v);
        if (f.v && !intIn(v, 1, 50)) fail(SIGNS[i].name + "의 점수는 1~50 사이로 적어 주세요");
        return { fx: k.fx, name: line(k.name, 10, SIGNS[i].name + "의 능력 이름"), v: f.v ? v : null, text: f.own ? line(k.text, 60, SIGNS[i].name + "의 설명") : null };
      });
    } else if (name === "adjust") {
      const points = Number(a.points), no = Number(a.team_no);
      if (!Number.isInteger(points) || !points || Math.abs(points) > 500) fail("점수는 -500~500 사이 숫자로 적어 주세요");
      if (!teamNos(G).includes(no)) fail("조를 골라 주세요");
      st.adjust.push({ team_no: no, points, reason: line(a.reason, 60, "사유"), at: now });
    } else if (name === "adjust_delete") st.adjust = st.adjust.filter((x) => x.at !== Number(a.at));
    else if (name === "restart") { const s = newState(st); s.tick = st.tick; G.state = s; doing(G, ops, { op: "restart" }); }
    else if (name === "bots") { bots(G, ops, now); quiet = true; }
    else fail("모르는 동작이에요");
    if (!quiet) G.state.tick++;
    return { ops, quiet };
  }

  // 메모리 안의 G 에 반영합니다. DB 에는 supabase/modules/starcrew.sql 의 admin_starcrew_save 가 같은 일을 합니다.
  function apply(G, o) {
    const at = (x) => x.round === o.round && x.team_no === o.team_no;
    const row = () => { let a = G.answers.find(at); if (!a) G.answers.push((a = { round: o.round, team_no: o.team_no, data: null, alt: null, rank: null, info: null, aim: null, pid: null })); return a; };
    const p = o.pid != null && G.people.find((x) => x.pid === o.pid);
    if (o.op === "clear") { G.answers = G.answers.filter((x) => x.round !== o.round); G.votes = G.votes.filter((x) => x.round !== o.round); }
    else if (o.op === "unvote") G.votes = G.votes.filter((x) => x.round !== o.round);
    else if (o.op === "restart") { G.answers = []; G.votes = []; G.caps = []; }
    else if (o.op === "resurvey") G.people.forEach((x) => { x.survey = null; });
    else if (o.op === "captain") {
      const old = G.caps.find((c) => at(c) && c.pos === 1);
      G.caps = G.caps.filter((c) => !(at(c) && (c.pos === 1 || c.pid === o.pid)));
      G.caps.push({ round: o.round, team_no: o.team_no, pid: o.pid, pos: 1 });
      const a = G.answers.find(at);
      if (a && (!old || old.pid !== o.pid)) { a.alt = null; a.rank = null; a.info = null; a.aim = null; if (o.wipe) a.data = null; }
    } else if (o.op === "cocaptain") G.caps.push({ round: o.round, team_no: o.team_no, pid: o.pid, pos: 2 });
    else if (o.op === "giveup") G.caps = G.caps.filter((c) => !(c.round === o.round && c.pid === o.pid)); if (o.op === "answer") Object.assign(row(), o.alt ? { alt: o.data } : { data: o.data, pid: o.pid });
    else if (o.op === "info") row().info = o.info;
    else if (o.op === "aim") row().aim = o.aim;
    else if (o.op === "rank") row().rank = o.rank;
    else if (o.op === "sign") p.sign = o.sign;
    else if (o.op === "survey") p.survey = o.survey;
    else if (o.op === "unlink") { p.joined = false; p.token = null; p.seen = null; }
    else if (o.op === "vote") { G.votes = G.votes.filter((v) => !(v.round === o.round && v.pid === o.pid)); G.votes.push({ round: o.round, pid: o.pid, team_no: o.team_no }); }
  }

  // ── 리허설 ───────────────────────────────────────────
  function makeBots() {
    const a = "김이박최정강조윤장임한오서신권황안송류홍", b = ["민준", "서연", "도윤", "지우", "하준", "서현", "예준", "수아", "지호", "하은", "시우", "지민", "준서", "채원", "유진", "은우", "다은", "건우", "소율", "현우", "나연", "태윤", "가은"];
    return Array.from({ length: 108 }, (_, i) => ({ pid: "bot." + String(i + 1).padStart(3, "0"), name: a[(i * 7) % a.length] + b[i % b.length], team_no: (i % 18) + 1, sign: Math.floor(Math.random() * 12), survey: null }));
  }
  // 리허설 한 판을 만듭니다. 실제 명단의 사람이 모두 입장한 것으로 하고, 별자리가 없는 사람은 리허설에서만 무작위로 정합니다.
  // 명단에 조가 2개보다 적으면 가짜 참가자 108명(18개 조)으로 합니다. old: 이어 쓸 미션과 설정이 든 상태
  function rehearse(live, old) {
    const state = newState(old);
    const list = inGame({ ...live, state }).map((p) => ({ pid: p.pid, name: p.name, team_no: p.team_no, sign: p.sign == null ? Math.floor(Math.random() * 12) : p.sign, survey: null }));
    const real = new Set(list.map((p) => p.team_no)).size > 1, people = real ? list : makeBots();
    return { run: "rehearsal", rev: 0, now: live.now, state, people, caps: [], answers: [], votes: [],
      teams: [...new Set(people.map((p) => p.team_no))].sort((a, b) => a - b).map((no) => ({ team_no: no, name: real ? teamName(live, no) : no + "조", is_staff: false })) };
  }
  const shuffle = (list) => list.map((x) => [Math.random(), x]).sort((x, y) => x[0] - y[0]).map((x) => x[1]);
  function botAnswer(G, no) {
    const st = G.state, R = cur(st), id = R.id, a = answerOf(G, st.round, no);
    if (id === "quiz") { const [w, f] = quizSplit(R.truth); return { v: quizJoin([Math.random() < 0.6 ? w : 1 - w, Math.random() < 0.4 ? f : 1 + Math.floor(Math.random() * 30)]) }; }
    if (id === "hundred") return { v: Math.max(0, Math.min(R.n, Math.round(R.truth + (Math.random() - 0.5) * R.n * 0.5))) };
    if (id === "lava" || id === "cave") return { v: 1 + Math.floor(Math.random() * 5) };
    if (id === "island") return { v: shuffle([0, 0, 1, 2, 3, 3, 4, 5]).filter((x, i, l) => l.indexOf(x) === i).slice(0, 3) };
    if (id === "values") { const r = a && a.rank; if (!r) return null; const v = r.slice(), i = Math.floor(Math.random() * 5), j = Math.floor(Math.random() * 5); [v[i], v[j]] = [v[j], v[i]]; return { v }; }
    if (id === "excuse") { const [x, y] = st.content.excuse.words; return { v: pickOne([x + " 떼가 " + y + "를 점령해서 협상하고 왔습니다", y + " 버튼을 " + x + "가 전부 눌러 놓았습니다", x + "가 길을 물어봐서 " + y + "까지 데려다줬습니다", y + "에서 " + x + "와 눈이 마주쳐 움직일 수 없었습니다"]) }; }
    if (id === "case") { const c = caseAnswer(st.content.case.pick); return { v: Math.random() < 0.5 ? [c.who, c.where] : [Math.floor(Math.random() * 5), Math.floor(Math.random() * 5)] }; }
    return { v: Math.random() < 0.6 ? "share" : "steal" };
  }
  function bots(G, ops, now) {
    const st = G.state, R = cur(st), some = (list, n) => shuffle(list).slice(0, n);
    if (G.run !== "rehearsal") fail("리허설에서만 쓸 수 있어요");
    const people = active(G), human = (no) => people.some((p) => p.team_no === no && p.joined);
    // 지목할 수 있는데 아직 하지 않은 조
    const aims = (no) => { const c = capOf(G, st.round, no), p = c && people.find((x) => x.pid === c.pid), a = answerOf(G, st.round, no); return !!p && R.nos.length > 1 && skillOf(R.skills, p.sign).aim && !(a && a.aim != null); };
    if (["LOBBY", "INTRO", "GUIDE", "RULES"].includes(st.phase)) some(people.filter((p) => !p.joined && !p.survey), 40).forEach((p) => doing(G, ops, { op: "survey", pid: p.pid, survey: [Math.random() < 0.6, Math.random() < 0.4, Math.random() < 0.5] }));
    else if (st.phase === "BRIEF") some(teamNos(G).filter((no) => !capOf(G, st.round, no) && !human(no)), 4).forEach((no) => {
      const list = eligible(G, no);
      if (list.length) doing(G, ops, { op: "captain", round: st.round, team_no: no, pid: pickOne(list).pid });
    });
    else if (st.phase === "MEET" && st.timer.left == null && st.timer.ends > now) some(R.nos, 6).forEach((no) => {
      const c = capOf(G, st.round, no), cap = c && people.find((p) => p.pid === c.pid), a = answerOf(G, st.round, no);
      if (!cap) return;
      if (R.id === "values") {
        if (!cap.joined && !(a && a.rank)) return doing(G, ops, { op: "rank", round: st.round, team_no: no, rank: shuffle([0, 1, 2, 3, 4]) });
        if (people.some((p) => p.team_no === no && p.joined && p !== cap)) return; // 사람이 맡은 조원이 답합니다
      } else if (cap.joined) return;
      const data = a && a.data ? null : botAnswer(G, no);
      if (data) doing(G, ops, { op: "answer", round: st.round, team_no: no, data, pid: cap.pid });
    });
    else if (st.phase === "SKILL" && st.timer.left == null && st.timer.ends > now) some(R.nos.filter((no) => aims(no) && !people.some((p) => p.joined && p.pid === capOf(G, st.round, no).pid)), 6).forEach((no) =>
      doing(G, ops, { op: "aim", round: st.round, team_no: no, aim: pickOne(R.nos.filter((x) => x !== no)) }));
    else if (st.phase === "VOTE") some(people.filter((p) => !p.joined && (R.ballots[p.pid] || []).length && !G.votes.some((v) => v.round === st.round && v.pid === p.pid)), 30).forEach((p) => doing(G, ops, { op: "vote", round: st.round, pid: p.pid, team_no: pickOne(R.ballots[p.pid]) }));
  }

  function resultTable(G) {
    const st = G.state;
    if (st.phase !== "RESULTS") fail("시상 단계에서 받을 수 있어요");
    const rounds = Object.keys(st.r).map(Number).filter((r) => st.r[r].results), who = (x) => [x.pid, x.co].map((id) => (G.people.find((y) => id && y.pid === id) || {}).name).filter(Boolean).join(" · ");
    return [["[팀 순위]"], ["순위", "조", ...rounds.map((r) => mission(st.r[r].id).name), "보정", "합계"]]
      .concat(ranking(G).map((t) => [t.rank, t.name, ...rounds.map((r) => { const x = st.r[r].results.find((y) => y.no === t.no); return x ? x.total : 0; }), st.adjust.filter((a) => a.team_no === t.no).reduce((a, b) => a + b.points, 0), t.score]))
      .concat([[], ["[라운드 기록]"], ["라운드", "미션", "조", "출전자", "별자리", "답", "문제 점수", "능력 점수", "합계", "능력 내용"]])
      .concat(rounds.flatMap((r) => st.r[r].results.map((x) => [r, mission(st.r[r].id).name, teamName(G, x.no), who(x), x.sign == null ? "" : SIGNS[x.sign].name, x.text, x.dec, x.skill, x.total, (x.sk ? x.sk + ": " : "") + ((x.notes || []).map((n) => n.t + (n.p ? " " + (n.p > 0 ? "+" : "") + n.p : "")).join(" / ") || "-")])))
      .concat([[], ["[점수 보정]"], ["조", "점수", "사유"]]).concat(st.adjust.map((a) => [teamName(G, a.team_no), a.points, a.reason]));
  }

  const ACTIONS = ["next", "prev", "skip", "timer", "captain", "answer", "hide", "redeal", "hint", "sign", "signs", "unlink", "plan", "content", "settings", "skills", "adjust", "adjust_delete", "restart", "bots"];
  root.StarcrewEngine = { SIGNS, TRAITS, FX, SKILLS, skillOf, MISSIONS, PRACTICE, TOWERS, quizSplit, quizJoin, PACE, LAVA, PHASES, CASES, CONTENT, AWARD_NAMES, PROXY, ACTIONS, mission, signOf, parseSign, clueTexts, solveCase, caseAnswer, validAnswer, answerText, readAnswer,
    introSec, voteSec, lavaLimit, groupsOf, neighbor, decide, settle, revealPlan, eligible, coList, options, useSkill, outings, active, inGame, teamNos, teamName, label, josa, capOf, answerOf, missionNow, waiting, played, practiceOf, totals, ranking, awards, awardList, newState, publicState, adminView, act, apply, makeBots, rehearse, resultTable, surveyOpen };
})(globalThis);
// ▲ starcrew-engine
