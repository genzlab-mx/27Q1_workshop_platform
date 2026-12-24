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

  async participant_update({ db, body, rosterChanged }) {
    const patch: Row = {};
    if ("team_no" in body) patch.team_no = body.team_no === null ? null : teamNoOf(body.team_no);
    if (typeof body.name === "string" && body.name.trim()) patch.name = body.name.trim().slice(0, 30);
    if (!Object.keys(patch).length) throw new UserError("바꿀 내용이 없어요");
    await must(db.from("participants").update(patch).eq("knox_id", knoxOf(body.knox_id)));
    return rosterChanged();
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

  // ── 별자리 탐정 (js/modules/zodiac*.js) ──
  zodiac_view: (c) => zodiac(c, "view"),
  zodiac_rehearsal_start: (c) => zodiac(c, "rehearsal_start"),
  zodiac_rehearsal_stop: (c) => zodiac(c, "rehearsal_stop"),
  zodiac_wipe: (c) => zodiac(c, "wipe"),
  zodiac_results: (c) => zodiac(c, "results"),

  // ── 추가 프로그램 ──
  // "<프로그램id>_동작" 이름으로 여기에 넣습니다. 예: quiz_start
  // 공개 진행 상태는 admin_set_key(p_column: "module_state", p_key: "<프로그램id>") 로 저장합니다.
};

// 별자리 탐정: 규칙은 파일 아래쪽의 ZodiacEngine 이 계산하고, 여기서는 읽고 저장하기만 합니다.
async function zodiac({ db, body, session }: Ctx, name: string): Promise<Row> {
  // deno-lint-ignore no-explicit-any
  const E = (globalThis as any).ZodiacEngine;
  const load = async (run: string | null) => {
    const G = await must(db.rpc("admin_zodiac_load", { p_run: run }));
    G.fresh = !G.state;
    if (G.fresh) G.state = E.newState(null);
    return G;
  };
  // deno-lint-ignore no-explicit-any
  const save = async (G: any, ops: Row[], quiet = false): Promise<Row> => {
    try {
      return await must(db.rpc("admin_zodiac_save", {
        p_id: session.id, p_run: G.run, p_rev: quiet ? null : G.rev, p_ops: ops,
        p_state: quiet ? null : G.state, p_public: quiet ? null : E.publicState(G),
      }));
    } catch (e) {
      if (/zodiac_conflict/.test(String(e))) throw new UserError("다른 진행자가 방금 조작했어요. 화면을 확인하고 다시 눌러 주세요");
      throw e;
    }
  };
  try {
    if (name === "rehearsal_start") {
      const live = await load("live");
      const old = await load("rehearsal");
      const people = E.makeBots();
      const G = {
        run: "rehearsal", rev: 0, now: live.now, state: E.newState(live.state), people, answers: [], guesses: [], hints: [],
        teams: [...new Set(people.map((p: Row) => p.team_no))].map((no) => ({ team_no: no, name: no + "조", is_staff: false })),
      };
      G.state.tick = (old.state.tick ?? 0) + 1;
      if (live.fresh) await save(live, []);
      const drop = [{ op: "drop", run: "rehearsal" }, ...people.map((p: Row) => ({ op: "bot", ...p }))];
      const next = await must(db.rpc("admin_zodiac_save", { p_id: session.id, p_run: "rehearsal", p_rev: null, p_ops: drop, p_state: G.state, p_public: E.publicState(G) }));
      return { session: next, zodiac: E.adminView(G) };
    }
    if (name === "rehearsal_stop" || name === "wipe") {
      const G = await load("live");
      const test = await load("rehearsal");
      // 리허설에서 고친 문제와 설정은 실제 게임에도 남깁니다(실제 게임을 시작하기 전일 때만).
      if (!test.fresh && G.state.phase === "LOBBY") {
        const { bank, picks, settings } = test.state;
        Object.assign(G.state, { bank, picks, settings });
      }
      const ops: Row[] = [{ op: "drop", run: "rehearsal" }];
      if (name === "wipe") {
        ops.push({ op: "drop", run: "live" });
        const tick = G.state.tick;
        G.state = E.newState(G.state);
        G.state.tick = tick;
        Object.assign(G, { answers: [], guesses: [], hints: [], people: G.people.map((p: Row) => ({ pid: p.pid, name: p.name, team_no: p.team_no, m: null, d: null, joined: false, seen: null })) });
      }
      G.state.tick++;
      return { session: await save(G, ops), zodiac: E.adminView(G) };
    }
    const G = await load(null);
    if (name === "results") return { table: E.resultTable(G) };
    if (name === "view") return { session: G.fresh ? await save(G, []) : session, zodiac: E.adminView(G) };
    const { ops, quiet } = E.act(G, name, body, G.now);
    return { session: await save(G, ops, quiet), zodiac: E.adminView(G) };
  } catch (e) {
    throw e instanceof Error && e.name === "ZodiacError" ? new UserError(e.message) : e;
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
    for (const a of (globalThis as any).ZodiacEngine.ACTIONS) ACTIONS["zodiac_" + a] ??= (c) => zodiac(c, a);
    if (!Object.hasOwn(ACTIONS, name)) {
      throw new UserError("서버가 모르는 동작이에요. Edge Function(admin)을 최신 코드로 다시 배포해 주세요");
    }
    const db = createClient(Deno.env.get("SUPABASE_URL")!, serverKey(), { auth: { persistSession: false } });
    const session = await must(db.from("sessions").select("*").eq("code", String(body.code ?? "")).maybeSingle());
    if (!session) throw new UserError("세션을 찾을 수 없어요. config.js의 세션 코드와 core.sql의 첫 세션을 확인해 주세요");

    const update = (patch: Row) => must(db.from("sessions").update(patch).eq("id", session.id).select().single());
    const rosterChanged = async (next?: Row) => ({
      session: next ?? await must(db.rpc("admin_bump", { p_id: session.id })),
      ...(await loadRoster(db)),
    });
    return json({ ok: true, ...(await ACTIONS[name]({ db, body, session, update, rosterChanged })) });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, e instanceof UserError ? 400 : 500);
  }
});

// ▼ zodiac-engine (자동으로 넣은 코드입니다. js/modules/zodiac-engine.js 를 고치고 node scripts/sync-zodiac.mjs 를 실행하세요)
// zodiac-engine: 「별자리 탐정」의 규칙과 진행. 화면도 DB도 모르는 순수한 계산만 있습니다.
// 관리 서버(functions/admin/index.ts)에 같은 코드가 들어갑니다. 고친 뒤에는 꼭
//   node scripts/sync-zodiac.mjs      을 실행하고 admin 함수를 다시 배포하세요.
(function (root) {
  const SIGNS = [
    ["♈", "양자리", 321, 419], ["♉", "황소자리", 420, 520], ["♊", "쌍둥이자리", 521, 621], ["♋", "게자리", 622, 722],
    ["♌", "사자자리", 723, 822], ["♍", "처녀자리", 823, 922], ["♎", "천칭자리", 923, 1022], ["♏", "전갈자리", 1023, 1122],
    ["♐", "사수자리", 1123, 1221], ["♑", "염소자리", 1222, 119], ["♒", "물병자리", 120, 218], ["♓", "물고기자리", 219, 320],
  ].map(([icon, name, from, to]) => ({ icon, name, from, to }));
  const ELEMENTS = ["불", "흙", "바람", "물"]; // 별자리 순서대로 되풀이됩니다: 번호 % 4
  const SEASONS = { spring: "봄(3~5월)", summer: "여름(6~8월)", autumn: "가을(9~11월)", winter: "겨울(12~2월)" };
  const CARDS = [
    { id: "silence", icon: "🤐", name: "침묵의 문", text: "이번 라운드는 말 없이\n몸짓으로만 토론해요" },
    { id: "exchange", icon: "🔄", name: "교환의 문", text: "이웃 조와 답(O/X)을 맞바꿔 채점해요\n베팅은 각자 자기 것" },
    { id: "luck", icon: "🎁", name: "행운의 문", text: "조마다 익명 집계권 1장!\n이번 라운드에만 쓸 수 있어요" },
    { id: "insurance", icon: "🛡️", name: "보험의 문", text: "이번 라운드는 틀려도\n점수를 잃지 않아요" },
    { id: "storm", icon: "💥", name: "폭주의 문", text: "모든 조의 베팅이\n2배로 고정돼요" },
    { id: "recharge", icon: "🔁", name: "재충전의 문", text: "올인을 이미 쓴 조도\n한 번 더 쓸 수 있어요" },
    { id: "comeback", icon: "📈", name: "역전의 문", text: "지금 꼴찌인 조는\n이번 라운드 득점이 3배!" },
    { id: "calm", icon: "🌙", name: "고요한 문", text: "아무 일도 일어나지 않아요" },
  ];
  const PHASES = {
    LOBBY: "입장 · 생일 입력", RULES: "규칙 안내", CARD: "황금 열쇠 카드", QUESTION: "문제 · 토론", LOCKED: "제출 마감",
    ANSWER: "정답 공개", FINAL_GUESS: "최종 추리", LUCKY: "럭키 별자리", SIGN_REVEAL: "별자리 공개", RESULTS: "시상",
  };
  const AWARDS = ["팀 순위", "전체 명탐정 Top 3", "조별 명탐정", "조별 철벽상"];
  const TEMPLATES = {
    SUM: "합계", COUNT: "사람 수 세기", EXTREME: "가장 빠른/늦은 생일", PAIR_WITHIN: "생일이 가까운 두 사람",
    DUP_SIGN: "같은 별자리 두 사람", HAS_SIGN: "특정 별자리가 있다", DUP_ELEMENT_ALL: "4원소가 모두 있다",
  };

  function fail(message) { const e = new Error(message); e.name = "ZodiacError"; throw e; }

  // ── 날짜 ────────────────────────────────────────────────────────
  const DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]; // 2월 29일 허용
  const validDate = (m, d) => Number.isInteger(m) && Number.isInteger(d) && m >= 1 && m <= 12 && d >= 1 && d <= DAYS[m - 1];
  const dayOf = (m, d) => DAYS.slice(0, m - 1).reduce((a, b) => a + b, 0) + d; // 1~366
  function signOf(m, d) {
    const k = m * 100 + d;
    const i = SIGNS.findIndex((s) => k >= s.from && k <= s.to);
    return i < 0 ? 9 : i; // 염소자리만 해를 넘깁니다
  }
  const elementOf = (sign) => sign % 4;
  const seasonOf = (m) => (m >= 3 && m <= 5 ? "spring" : m >= 6 && m <= 8 ? "summer" : m >= 9 && m <= 11 ? "autumn" : "winter");

  // ── 문제 ────────────────────────────────────────────────────────
  // 조건: h1 h2 oddm evenm d15 / el:0~3 / se:spring… / sg:0~11
  function matches(cond, b) {
    const [k, v] = String(cond).split(":");
    if (k === "h1") return b.m <= 6;
    if (k === "h2") return b.m > 6;
    if (k === "oddm") return b.m % 2 === 1;
    if (k === "evenm") return b.m % 2 === 0;
    if (k === "d15") return b.d <= 15;
    if (k === "el") return elementOf(signOf(b.m, b.d)) === Number(v);
    if (k === "se") return seasonOf(b.m) === v;
    if (k === "sg") return signOf(b.m, b.d) === Number(v);
    return fail("문제의 조건이 올바르지 않아요");
  }
  function condText(cond) {
    const [k, v] = String(cond).split(":");
    const fixed = { h1: "상반기 생일", h2: "하반기 생일", oddm: "홀수 달 생일", evenm: "짝수 달 생일", d15: "생일의 '일'이 15 이하인 사람" };
    if (fixed[k]) return fixed[k];
    if (k === "el" && ELEMENTS[v]) return ELEMENTS[v] + " 원소";
    if (k === "se" && SEASONS[v]) return SEASONS[v] + " 생일";
    if (k === "sg" && SIGNS[v]) return SIGNS[v].name;
    return fail("문제의 조건이 올바르지 않아요");
  }
  const CONDITIONS = ["h1", "h2", "oddm", "evenm", "d15"].concat(ELEMENTS.map((_, i) => "el:" + i), Object.keys(SEASONS).map((s) => "se:" + s), SIGNS.map((_, i) => "sg:" + i));

  // 한 조의 생일들로 O(true) / X(false). 입력한 사람이 없으면 null
  function evaluate(q, births) {
    if (!births.length) return null;
    const p = q.params || {};
    const count = (c) => births.filter((b) => matches(c, b)).length;
    const days = births.map((b) => dayOf(b.m, b.d)).sort((a, b) => a - b);
    const signs = births.map((b) => signOf(b.m, b.d));
    switch (q.template) {
      case "SUM": {
        const sum = births.reduce((a, b) => a + (p.of === "day" ? b.d : b.m), 0);
        return p.op === "even" ? sum % 2 === 0 : p.op === "odd" ? sum % 2 === 1 : sum >= p.n;
      }
      case "COUNT": {
        const c = count(p.cond);
        if (p.op === "more") return c > count(p.vs);
        const n = p.n === "half" ? Math.ceil(births.length / 2) : p.n;
        return p.op === "lte" ? c <= n : p.op === "eq" ? c === n : c >= n;
      }
      case "EXTREME": {
        const day = p.which === "last" ? days[days.length - 1] : days[0], line = dayOf(p.m, p.d);
        return p.op === "after" ? day >= line : day <= line;
      }
      case "PAIR_WITHIN":
        return days.length > 1 && days.some((d, i) => (i + 1 < days.length ? days[i + 1] - d : days[0] + 366 - d) <= p.n);
      case "DUP_SIGN": return new Set(signs).size < signs.length;
      case "HAS_SIGN": return signs.includes(p.sign);
      case "DUP_ELEMENT_ALL": return new Set(signs.map(elementOf)).size === 4;
    }
    return fail("모르는 문제 형식이에요");
  }

  function describe(template, p) {
    switch (template) {
      case "SUM": return "우리 조 전원의 생일 '" + (p.of === "day" ? "일" : "월") + "'을 모두 더하면 " + (p.op === "even" ? "짝수다" : p.op === "odd" ? "홀수다" : p.n + " 이상이다");
      case "COUNT":
        if (p.op === "more") return condText(p.cond) + "이 " + condText(p.vs) + "보다 많다";
        return condText(p.cond) + "이 " + (p.n === "half" ? "절반" : p.n + "명") + (p.op === "lte" ? " 이하다" : p.op === "eq" ? "이다" : " 이상이다");
      case "EXTREME": return "가장 " + (p.which === "last" ? "늦은" : "빠른") + " 생일은 " + p.m + "월 " + p.d + "일 " + (p.op === "after" ? "이후다" : "이전이다");
      case "PAIR_WITHIN": return "생일이 " + p.n + "일 이내로 가까운 두 사람이 있다";
      case "DUP_SIGN": return "같은 별자리인 사람이 있다";
      case "HAS_SIGN": return SIGNS[p.sign].name + "인 사람이 있다";
      case "DUP_ELEMENT_ALL": return "4원소(불·흙·바람·물)가 모두 있다";
    }
    return fail("모르는 문제 형식이에요");
  }

  // 관리 화면에서 받은 문제를 검사하고 필요한 값만 남깁니다.
  function cleanQuestion(q) {
    const src = (q && q.params) || {}, t = q && q.template;
    const num = (v, lo, hi, what) => {
      const n = Number(v);
      if (v === "" || v == null || !Number.isInteger(n) || n < lo || n > hi) fail(what + "은(는) " + lo + "~" + hi + " 사이 숫자로 적어 주세요");
      return n;
    };
    const one = (v, list) => (list.includes(v) ? v : fail("문제의 설정을 다시 골라 주세요"));
    let p = null;
    if (t === "SUM") { p = { of: one(src.of, ["month", "day"]), op: one(src.op, ["even", "odd", "gte"]) }; if (p.op === "gte") p.n = num(src.n, 1, 999, "기준 숫자"); }
    else if (t === "COUNT") {
      p = { cond: one(src.cond, CONDITIONS), op: one(src.op, ["gte", "lte", "eq", "more"]) };
      if (p.op === "more") p.vs = one(src.vs, CONDITIONS);
      else p.n = src.n === "half" ? "half" : num(src.n, 0, 99, "사람 수");
    } else if (t === "EXTREME") {
      p = { which: one(src.which, ["first", "last"]), op: one(src.op, ["before", "after"]), m: Number(src.m), d: Number(src.d) };
      if (!validDate(p.m, p.d)) fail("날짜를 확인해 주세요");
    } else if (t === "PAIR_WITHIN") p = { n: num(src.n, 0, 182, "날짜 차이") };
    else if (t === "HAS_SIGN") p = { sign: num(src.sign, 0, 11, "별자리") };
    else if (t === "DUP_SIGN" || t === "DUP_ELEMENT_ALL") p = {};
    else fail("문제 형식을 골라 주세요");
    const id = String(q.id || "");
    if (!/^[a-z0-9_-]{1,40}$/i.test(id)) fail("문제 번호가 올바르지 않아요");
    const text = String(q.text || "").trim() || describe(t, p);
    if (text.length > 80) fail("문제는 80자까지 적어 주세요");
    return { id, stage: num(q.stage, 1, 4, "단계"), text, template: t, params: p };
  }

  const Q = (id, stage, template, params, text) => ({ id, stage, text: text || describe(template, params), template, params });
  const BANK = [
    Q("s1-month-even", 1, "SUM", { of: "month", op: "even" }),
    Q("s1-day-100", 1, "SUM", { of: "day", op: "gte", n: 100 }),
    Q("s1-month-50", 1, "SUM", { of: "month", op: "gte", n: 50 }),
    Q("s1-day-odd", 1, "SUM", { of: "day", op: "odd" }),
    Q("s2-half", 2, "COUNT", { cond: "h1", op: "gte", n: "half" }),
    Q("s2-fire", 2, "COUNT", { cond: "el:0", op: "gte", n: 2 }, "불 원소(양·사자·사수)가 2명 이상이다"),
    Q("s2-odd-more", 2, "COUNT", { cond: "oddm", op: "more", vs: "evenm" }),
    Q("s2-elements", 2, "DUP_ELEMENT_ALL", {}),
    Q("s2-d15", 2, "COUNT", { cond: "d15", op: "eq", n: 4 }, "생일의 '일'이 15 이하인 사람이 정확히 4명이다"),
    Q("s3-first", 3, "EXTREME", { which: "first", op: "before", m: 2, d: 15 }),
    Q("s3-last", 3, "EXTREME", { which: "last", op: "after", m: 11, d: 1 }),
    Q("s3-pair", 3, "PAIR_WITHIN", { n: 14 }),
    Q("s3-pair7", 3, "PAIR_WITHIN", { n: 7 }),
    Q("s4-dup", 4, "DUP_SIGN", {}),
    Q("s4-aquarius", 4, "HAS_SIGN", { sign: 10 }),
    Q("s4-winter", 4, "COUNT", { cond: "se:winter", op: "gte", n: 2 }),
  ];
  const STAGES = { 3: [1, 2, 4], 4: [1, 2, 3, 4], 5: [1, 2, 2, 3, 4], 6: [1, 2, 2, 3, 3, 4], 7: [1, 1, 2, 2, 3, 3, 4], 8: [1, 1, 2, 2, 3, 3, 4, 4] };
  function defaultPicks(bank, rounds) {
    const used = [];
    return STAGES[rounds].map((stage) => {
      const q = bank.find((x) => x.stage === stage && !used.includes(x.id)) || bank.find((x) => !used.includes(x.id));
      if (q) used.push(q.id);
      return q ? q.id : null;
    });
  }

  // ── 점수 ────────────────────────────────────────────────────────
  const WIN = { 1: 10, 2: 20, 4: 40 }, LOSE = { 1: 0, 2: -10, 4: -20 };
  // 교환의 문: 누구의 답을 받는지. 1↔2, 3↔4 …, 홀수면 마지막 세 조가 A→B→C→A
  function exchangeFrom(nos) {
    const from = {}, n = nos.length;
    const pairs = n % 2 ? n - 3 : n;
    for (let i = 0; i < pairs; i += 2) { from[nos[i]] = nos[i + 1]; from[nos[i + 1]] = nos[i]; }
    if (n % 2 && n >= 3) { const [a, b, c] = nos.slice(-3); from[b] = a; from[c] = b; from[a] = c; }
    if (n === 1) from[nos[0]] = nos[0];
    return from;
  }
  // truth {조: true/false}, subs {조: {a, chip}}, low [꼴찌 조]
  function settle({ card, truth, subs, low }) {
    const nos = Object.keys(truth).map(Number).filter((no) => truth[no] !== null).sort((a, b) => a - b);
    const from = card === "exchange" ? exchangeFrom(nos) : null;
    return nos.map((no) => {
      const own = subs[no] || null, got = from ? subs[from[no]] || null : own;
      const chip = own ? (card === "storm" ? 2 : own.chip) : null;
      const row = { no, truth: truth[no], own: own ? own.a : null, answer: own && got ? got.a : null, chip, ok: null, points: 0, allin: false };
      if (row.answer === null) return row; // 미제출이거나 바꿔 받은 답이 없음 → 0점
      row.ok = row.answer === row.truth;
      row.allin = chip === 4;
      row.points = row.ok ? WIN[chip] * (card === "comeback" && (low || []).includes(no) ? 3 : 1) : card === "insurance" ? 0 : LOSE[chip];
      return row;
    });
  }

  // ── 상태 도우미 ──────────────────────────────────────────────────
  // G = { run, now, state, teams, people, answers, guesses, hints }
  const cur = (st) => st.r[st.round] || {};
  const inGame = (G) => {
    const staff = new Set(G.teams.filter((t) => t.is_staff).map((t) => t.team_no));
    return G.people.filter((p) => p.team_no != null && (G.state.settings.staff || !staff.has(p.team_no)));
  };
  const born = (G) => inGame(G).filter((p) => p.m != null);
  const byTeam = (people) => {
    const out = {};
    people.forEach((p) => { (out[p.team_no] = out[p.team_no] || []).push(p); });
    return out;
  };
  const teamNos = (G) => Object.keys(byTeam(inGame(G))).map(Number).sort((a, b) => a - b);
  const teamName = (G, no) => { const t = G.teams.find((x) => x.team_no === no); return t ? t.name : no + "조"; };
  const label = (G, p) => (G.people.some((o) => o !== p && o.name === p.name && o.team_no === p.team_no) ? p.name + "(" + p.pid + ")" : p.name);

  function totals(G, beforeRound) {
    const sum = {};
    teamNos(G).forEach((no) => { sum[no] = 0; });
    const st = G.state;
    for (const r in st.r) if (!beforeRound || Number(r) < beforeRound) (st.r[r].results || []).forEach((x) => { if (x.no in sum) sum[x.no] += x.points; });
    st.adjust.forEach((a) => { if (a.team_no in sum) sum[a.team_no] += a.points; });
    return sum;
  }
  function ranking(G) {
    const sum = totals(G);
    const rows = Object.keys(sum).map((no) => ({ no: Number(no), name: teamName(G, Number(no)), score: sum[no] }));
    rows.sort((a, b) => b.score - a.score || a.no - b.no);
    return rows.map((r) => ({ ...r, rank: 1 + rows.filter((o) => o.score > r.score).length }));
  }
  // 이번 라운드에 올인을 쓸 수 있는지. 한 번 쓰면 끝, 재충전의 문이 나오면 다시 한 번
  function allinLeft(st, no, round) {
    let left = 1;
    for (let r = 1; r <= round; r++) {
      const R = st.r[r] || {};
      if (R.card === "recharge" && !left) left = 1;
      if (r < round && (R.results || []).some((x) => x.no === no && x.allin)) left = 0;
    }
    return left > 0;
  }
  const canAllin = (st, no) => cur(st).card !== "storm" && allinLeft(st, no, st.round);

  // 개인 점수: 별자리 2점, 원소만 맞으면 1점, 럭키 보너스
  function personal(G) {
    const people = born(G), lucky = G.state.lucky ? G.state.lucky.sign : null;
    const find = new Map(people.map((p) => [p.pid, p]));
    const rows = people.map((p) => ({ pid: p.pid, name: label(G, p), no: p.team_no, sign: signOf(p.m, p.d), score: 0, exact: 0, near: 0, hit: 0,
      mates: people.filter((o) => o !== p && o.team_no === p.team_no).length }));
    const row = new Map(rows.map((r) => [r.pid, r]));
    rows.forEach((r) => { if (r.sign === lucky) r.score += 3; });
    G.guesses.forEach((g) => {
      const a = find.get(g.pid), b = find.get(g.target);
      if (!a || !b || a === b || a.team_no !== b.team_no) return;
      const me = row.get(g.pid), you = row.get(g.target);
      if (g.sign === you.sign) { me.hit++; me.score += 2 + (you.sign === lucky ? 1 : 0); you.exact++; }
      else if (elementOf(g.sign) === elementOf(you.sign)) { me.score += 1; you.near++; }
    });
    return rows;
  }
  function awards(G) {
    const rows = personal(G), nos = teamNos(G);
    const rank = (r) => 1 + rows.filter((o) => o.score > r.score).length;
    const top = rows.filter((r) => r.score > 0 && rank(r) <= 3).map((r) => ({ name: r.name, team: teamName(G, r.no), score: r.score, rank: rank(r) }))
      .sort((a, b) => a.rank - b.rank);
    const best = (list, better) => list.filter((r) => !list.some((o) => better(o, r)));
    return {
      top,
      byTeam: nos.map((no) => {
        const win = best(rows.filter((r) => r.no === no && r.score > 0), (a, b) => a.score > b.score);
        return { team: teamName(G, no), names: win.map((r) => r.name), score: win.length ? win[0].score : 0 };
      }),
      wall: nos.map((no) => {
        const win = best(rows.filter((r) => r.no === no && r.mates > 0), (a, b) => a.exact < b.exact || (a.exact === b.exact && a.near < b.near));
        return { team: teamName(G, no), names: win.map((r) => r.name), exact: win.length ? win[0].exact : 0 };
      }),
    };
  }

  // ── 상태 만들기 ──────────────────────────────────────────────────
  function newState(old) {
    const settings = Object.assign({ rounds: 5, discuss: 120, final: 180, sound: true, staff: false }, old && old.settings);
    const bank = old && old.bank && old.bank.length ? old.bank : JSON.parse(JSON.stringify(BANK));
    const picks = old && old.picks ? old.picks : defaultPicks(bank, settings.rounds);
    return { phase: "LOBBY", round: 0, settings, bank, picks, r: {}, timer: { ends: null, left: null }, lucky: null, revealed: 0, award: 0, adjust: [], tick: 0 };
  }

  // 누구나 볼 수 있는 상태. 생일, 추리, 공개 전 정답, 카드 지정 여부는 절대 넣지 않습니다.
  function publicState(G) {
    const st = G.state, R = cur(st), nos = teamNos(G);
    const at = (...p) => p.includes(st.phase);
    const inRound = at("CARD", "QUESTION", "LOCKED", "ANSWER");
    const asked = at("QUESTION", "LOCKED", "ANSWER");
    const out = {
      run: G.run, tick: st.tick, phase: st.phase, round: st.round, rounds: st.settings.rounds, sound: st.settings.sound, staff: st.settings.staff,
      ends: st.timer.ends, left: st.timer.left,
      teams: nos.map((no) => ({ no, name: teamName(G, no) })),
      card: inRound ? R.card || null : null,
      question: asked && R.q ? R.q.text : null,
      allin: asked ? nos.filter((no) => canAllin(st, no)) : [],
      low: asked && R.card === "comeback" ? R.low || [] : [],
      at: null, results: null, ranking: null, lucky: null, revealed: 0, counts: [], award: 0, awards: null,
    };
    if (at("ANSWER") && R.results) {
      out.at = R.at;
      out.results = R.results.map(({ no, truth, own, answer, chip, ok, points }) => ({ no, truth, own, answer, chip, ok, points }));
    }
    if (at("ANSWER", "CARD")) out.ranking = ranking(G);
    if (at("LUCKY", "SIGN_REVEAL", "RESULTS")) out.lucky = st.lucky;
    if (at("SIGN_REVEAL", "RESULTS")) {
      const people = born(G);
      out.revealed = st.revealed;
      for (let i = 0; i < st.revealed; i++) out.counts.push(people.filter((p) => signOf(p.m, p.d) === i).length);
    }
    if (at("RESULTS")) {
      const A = awards(G);
      out.award = st.award;
      out.awards = { ranking: st.award > 0 ? ranking(G) : null, top: st.award > 1 ? A.top : null, byTeam: st.award > 2 ? A.byTeam : null, wall: st.award > 3 ? A.wall : null };
    }
    return out;
  }

  // 관리 화면용. 진행자에게도 생일과 별자리는 보내지 않고 '입력했는지'만 알려 줍니다.
  function adminView(G) {
    const st = G.state, teams = byTeam(born(G)), all = inGame(G), nos = teamNos(G);
    const preview = {};
    st.bank.forEach((q) => {
      preview[q.id] = { O: [], X: [] };
      nos.forEach((no) => {
        const v = evaluate(q, teams[no] || []);
        if (v !== null) preview[q.id][v ? "O" : "X"].push(no);
      });
    });
    const people = new Set(G.guesses.map((g) => g.pid));
    return {
      run: G.run, now: G.now, state: st, preview, ranking: ranking(G),
      teams: nos.map((no) => ({ no, name: teamName(G, no), allin: canAllin(st, no) })),
      people: G.people.map((p) => ({ pid: p.pid, name: p.name, team_no: p.team_no, plays: all.includes(p), born: p.m != null, joined: !!p.joined, online: p.seen != null && p.seen < 45, guessed: people.has(p.pid) })),
      answers: G.answers.filter((a) => a.round === st.round),
      hints: G.hints.filter((h) => h.round === st.round).map((h) => h.team_no),
    };
  }

  // ── 진행 ────────────────────────────────────────────────────────
  const setTimer = (st, now, sec) => { st.timer = { ends: now + sec * 1000, left: null }; };
  const noTimer = (st) => { st.timer = { ends: null, left: null }; };
  // 실수로 넘겼다가 돌아올 때는 남아 있던 시간, 적어도 30초를 줍니다.
  const keepTimer = (st, now) => { st.saved = st.timer.left != null ? st.timer.left : Math.max(0, (st.timer.ends || now) - now); noTimer(st); };
  const backTimer = (st, now) => { setTimer(st, now, Math.max(30, Math.round((st.saved || 0) / 1000))); };

  function openQuestion(G, now, ops) {
    const st = G.state, R = st.r[st.round];
    const q = st.bank.find((x) => x.id === st.picks[st.round - 1]);
    if (!q) fail("이번 라운드의 문제를 먼저 골라 주세요");
    if (R.q && R.q.id !== q.id) ops.push({ op: "clear", round: st.round });
    R.q = JSON.parse(JSON.stringify(q));
    const teams = byTeam(born(G)), before = {};
    for (const r in st.r) if (Number(r) < st.round) Object.values(st.r[r].reps || {}).forEach((pid) => { before[pid] = (before[pid] || 0) + 1; });
    R.members = born(G).map((p) => p.pid);
    const old = R.reps || {};
    R.reps = {};
    for (const no in teams) {
      const least = Math.min(...teams[no].map((p) => before[p.pid] || 0));
      const keep = teams[no].find((p) => p.pid === old[no]);
      R.reps[no] = (keep || teams[no].find((p) => (before[p.pid] || 0) === least)).pid; // 명단 순서대로 돌아갑니다
    }
    const sum = totals(G, st.round), min = Math.min(...Object.values(sum));
    R.low = Object.keys(sum).map(Number).filter((no) => sum[no] === min);
  }
  function openAnswer(G, now) {
    const st = G.state, R = st.r[st.round], truth = {}, subs = {};
    const members = new Set(R.members), teams = byTeam(born(G).filter((p) => members.has(p.pid)));
    for (const no in teams) truth[no] = evaluate(R.q, teams[no]);
    G.answers.filter((a) => a.round === st.round).forEach((a) => { subs[a.team_no] = { a: a.a, chip: a.chip === 4 && !canAllin(st, a.team_no) ? 2 : a.chip }; });
    R.results = settle({ card: R.card, truth, subs, low: R.low });
    R.at = now;
  }

  function next(G, now, ops) {
    const st = G.state;
    switch (st.phase) {
      case "LOBBY": st.phase = "RULES"; if (G.run === "rehearsal") fillBirths(G, ops, 999); return;
      case "RULES":
        if (!born(G).length) fail("생일을 입력한 사람이 아직 없어요");
        st.phase = "CARD"; st.round = 1; st.r[1] = st.r[1] || {}; return;
      case "CARD":
        if (!cur(st).card) fail("카드를 먼저 뽑아 주세요");
        openQuestion(G, now, ops); st.phase = "QUESTION"; setTimer(st, now, st.settings.discuss); return;
      case "QUESTION": st.phase = "LOCKED"; keepTimer(st, now); return;
      case "LOCKED": openAnswer(G, now); st.phase = "ANSWER"; return;
      case "ANSWER":
        if (st.round < st.settings.rounds) { st.round++; st.r[st.round] = st.r[st.round] || {}; st.phase = "CARD"; }
        else { st.phase = "FINAL_GUESS"; setTimer(st, now, st.settings.final); }
        return;
      case "FINAL_GUESS": st.phase = "LUCKY"; keepTimer(st, now); return;
      case "LUCKY": if (!st.lucky) fail("룰렛을 먼저 돌려 주세요"); st.phase = "SIGN_REVEAL"; st.revealed = 0; return;
      case "SIGN_REVEAL": if (st.revealed < 12) st.revealed++; else { st.phase = "RESULTS"; st.award = 0; } return;
      case "RESULTS": if (st.award >= 4) fail("마지막 화면이에요"); st.award++; return;
    }
  }
  function prev(G, now) {
    const st = G.state;
    switch (st.phase) {
      case "LOBBY": return fail("첫 화면이에요");
      case "RULES": st.phase = "LOBBY"; return;
      case "CARD": if (st.round > 1) { st.round--; st.phase = "ANSWER"; } else { st.phase = "RULES"; st.round = 0; } return;
      case "QUESTION": st.phase = "CARD"; noTimer(st); return;
      case "LOCKED": st.phase = "QUESTION"; backTimer(st, now); return;
      case "ANSWER": st.phase = "LOCKED"; delete cur(st).results; return;
      case "FINAL_GUESS": st.phase = "ANSWER"; noTimer(st); return;
      case "LUCKY": st.phase = "FINAL_GUESS"; st.lucky = null; backTimer(st, now); return;
      case "SIGN_REVEAL": if (st.revealed > 0) st.revealed--; else st.phase = "LUCKY"; return;
      case "RESULTS": if (st.award > 0) st.award--; else st.phase = "SIGN_REVEAL"; return;
    }
  }

  const pickOne = (list) => list[Math.floor(Math.random() * list.length)];
  const teamOf = (G, v) => { const no = Number(v); return teamNos(G).includes(no) ? no : fail("게임에 참가하는 조가 아니에요"); };
  const personOf = (G, pid) => G.people.find((p) => p.pid === String(pid)) || fail("참가자를 찾을 수 없어요");

  // 진행자 동작 하나를 처리합니다. G 를 바꾸고, DB 에 따로 적을 일(ops)을 돌려줍니다.
  // quiet: 진행 상태는 그대로이고 ops 만 저장하면 되는 동작
  function act(G, name, a, now) {
    const st = G.state, ops = [];
    let quiet = false;
    if (name === "next") next(G, now, ops);
    else if (name === "prev") prev(G, now);
    else if (name === "timer") {
      const t = st.timer, paused = t.left != null;
      if (st.phase !== "QUESTION" && st.phase !== "FINAL_GUESS") fail("지금은 타이머가 없어요");
      if (a.do === "pause" && !paused) st.timer = { ends: null, left: Math.max(0, t.ends - now) };
      else if (a.do === "resume" && paused) st.timer = { ends: now + t.left, left: null };
      else if (a.do === "add") { if (paused) t.left += 30000; else t.ends = Math.max(now, t.ends) + 30000; }
      else if (a.do === "end") st.timer = { ends: now, left: null };
    } else if (name === "draw") {
      if (st.phase !== "CARD") fail("카드 단계에서만 뽑을 수 있어요");
      const R = cur(st), used = Object.keys(st.r).filter((r) => Number(r) !== st.round).map((r) => st.r[r].card);
      const deck = CARDS.map((c) => c.id).filter((id) => !used.includes(id));
      const card = a.card ? (deck.includes(a.card) ? a.card : fail("이미 나온 카드예요")) : pickOne(deck.filter((id) => id !== R.card || deck.length === 1));
      if (R.card && R.card !== card) ops.push({ op: "clear", round: st.round }); // 조건이 달라졌으니 낸 답을 비웁니다
      R.card = card;
      R.forced = !!a.card;
    } else if (name === "pick") {
      const r = Number(a.round);
      if (!(r >= 1 && r <= st.settings.rounds)) fail("라운드를 확인해 주세요");
      if (r < st.round || (r === st.round && st.phase !== "CARD")) fail("이미 나온 문제는 바꿀 수 없어요");
      if (!st.bank.some((q) => q.id === a.id)) fail("문제를 찾을 수 없어요");
      st.picks[r - 1] = a.id;
    } else if (name === "question_save") {
      const q = cleanQuestion(a.question), i = st.bank.findIndex((x) => x.id === q.id);
      if (i < 0 && st.bank.length >= 60) fail("문제는 60개까지 만들 수 있어요");
      if (i < 0) st.bank.push(q); else st.bank[i] = q;
    } else if (name === "question_delete") {
      if (st.picks.slice(0, st.settings.rounds).includes(a.id)) fail("라운드에 넣은 문제예요. 다른 문제로 바꾼 뒤 지워 주세요");
      st.bank = st.bank.filter((q) => q.id !== a.id);
    } else if (name === "bank_set") {
      if (st.phase !== "LOBBY") fail("게임을 시작하기 전에만 바꿀 수 있어요");
      const list = a.bank === null ? JSON.parse(JSON.stringify(BANK)) : a.bank;
      if (!Array.isArray(list) || list.length < st.settings.rounds || list.length > 60) fail("문제는 라운드 수 이상, 60개까지 넣어 주세요");
      const bank = list.map(cleanQuestion);
      if (new Set(bank.map((q) => q.id)).size !== bank.length) fail("같은 문제 번호가 두 번 있어요");
      st.bank = bank;
      st.picks = defaultPicks(bank, st.settings.rounds);
    } else if (name === "settings") {
      const s = a.settings || {}, num = (v, lo, hi, what) => { const n = Number(v); return Number.isInteger(n) && n >= lo && n <= hi ? n : fail(what + "은(는) " + lo + "~" + hi + "로 적어 주세요"); };
      const rounds = num(s.rounds, 3, 8, "라운드 수");
      if (rounds !== st.settings.rounds) {
        if (rounds < st.round || ["FINAL_GUESS", "LUCKY", "SIGN_REVEAL", "RESULTS"].includes(st.phase)) fail("이미 지난 라운드라 줄이거나 늘릴 수 없어요");
        const base = defaultPicks(st.bank, rounds);
        if (st.phase === "LOBBY") st.picks = base;
        else {
          st.picks = st.picks.slice(0, rounds); // 진행 중이면 앞 라운드는 그대로 두고 모자란 만큼만 채웁니다
          while (st.picks.length < rounds) st.picks.push((st.bank.find((q) => !st.picks.includes(q.id)) || st.bank[0]).id);
        }
      }
      if (!!s.staff !== st.settings.staff && st.phase !== "LOBBY") fail("운영진 참여는 게임을 시작하기 전에만 바꿀 수 있어요");
      st.settings = { rounds, discuss: num(s.discuss, 10, 900, "토론 시간(초)"), final: num(s.final, 10, 900, "최종 추리 시간(초)"), sound: !!s.sound, staff: !!s.staff };
    } else if (name === "spin") {
      if (st.phase !== "LUCKY") fail("럭키 별자리 단계에서 돌려 주세요");
      if (st.lucky) fail("이미 뽑았어요");
      const signs = [...new Set(born(G).map((p) => signOf(p.m, p.d)))];
      st.lucky = { sign: pickOne(signs), at: now };
    } else if (name === "adjust") {
      const points = Number(a.points), reason = String(a.reason || "").trim().slice(0, 60);
      if (!Number.isInteger(points) || !points || Math.abs(points) > 500) fail("점수는 -500~500 사이 숫자로 적어 주세요");
      if (!reason) fail("사유를 적어 주세요");
      st.adjust.push({ team_no: teamOf(G, a.team_no), points, reason, at: now });
    } else if (name === "adjust_delete") st.adjust = st.adjust.filter((x) => x.at !== Number(a.at));
    else if (name === "rep") {
      if (st.phase !== "QUESTION" && st.phase !== "LOCKED") fail("문제가 나온 뒤에 바꿀 수 있어요");
      const no = teamOf(G, a.team_no), p = personOf(G, a.pid);
      if (p.team_no !== no || p.m == null) fail("그 조에서 생일을 입력한 사람만 대표가 될 수 있어요");
      cur(st).reps[no] = p.pid;
    } else if (name === "answer") {
      if (st.phase !== "QUESTION" && st.phase !== "LOCKED") fail("문제가 나온 뒤에 입력할 수 있어요");
      const no = teamOf(G, a.team_no), chip = cur(st).card === "storm" ? 2 : Number(a.chip);
      if (![1, 2, 4].includes(chip) || typeof a.answer !== "boolean") fail("답과 베팅을 골라 주세요");
      if (chip === 4 && !canAllin(st, no)) fail("이 조는 올인을 이미 썼어요");
      ops.push({ op: "answer", round: st.round, team_no: no, a: a.answer, chip, pid: null });
      quiet = true;
    } else if (name === "birth") {
      const m = Number(a.m), d = Number(a.d), p = personOf(G, a.pid);
      if (!validDate(m, d)) fail("날짜를 확인해 주세요");
      ops.push({ op: "birth", pid: p.pid, m, d });
      quiet = !["SIGN_REVEAL", "RESULTS"].includes(st.phase);
    } else if (name === "unlink") { ops.push({ op: "unlink", pid: personOf(G, a.pid).pid }); quiet = true; }
    else if (name === "restart") {
      const s = newState(st);
      s.tick = st.tick;
      G.state = s;
      ops.push({ op: "restart" });
    } else if (name === "bots") { bots(G, ops, now); quiet = true; }
    else fail("모르는 동작이에요");
    if (!quiet) G.state.tick++;
    ops.forEach((o) => apply(G, o));
    return { ops, quiet };
  }

  // 메모리 안의 G 에 반영합니다. DB 에는 supabase/modules/zodiac.sql 의 admin_zodiac_save 가 같은 일을 합니다.
  function apply(G, o) {
    const same = (x) => x.round === o.round && x.team_no === o.team_no;
    const p = o.pid != null && G.people.find((x) => x.pid === o.pid);
    if (o.op === "clear") { G.answers = G.answers.filter((x) => x.round !== o.round); G.hints = G.hints.filter((x) => x.round !== o.round); }
    else if (o.op === "restart") { G.answers = []; G.hints = []; G.guesses = []; }
    else if (o.op === "answer") { G.answers = G.answers.filter((x) => !same(x)); G.answers.push({ round: o.round, team_no: o.team_no, a: o.a, chip: o.chip, pid: o.pid }); }
    else if (o.op === "birth") { p.m = o.m; p.d = o.d; }
    else if (o.op === "unlink") { p.joined = false; p.token = null; p.seen = null; }
    else if (o.op === "guess") { G.guesses = G.guesses.filter((x) => !(x.pid === o.pid && x.target === o.target)); if (o.sign != null) G.guesses.push({ pid: o.pid, target: o.target, sign: o.sign }); }
    else if (o.op === "hint") G.hints.push({ round: o.round, team_no: o.team_no, label: o.label, count: o.count });
  }

  // ── 리허설 ──────────────────────────────────────────────────────
  function makeBots() {
    const a = "김이박최정강조윤장임한오서신권황안송류홍", b = ["민준", "서연", "도윤", "지우", "하준", "서현", "예준", "수아", "지호", "하은", "시우", "지민", "준서", "채원", "유진", "은우", "다은", "건우", "소율", "현우", "나연", "태윤", "가은"];
    return Array.from({ length: 100 }, (_, i) => ({ pid: "bot." + String(i + 1).padStart(3, "0"), name: a[(i * 7) % a.length] + b[i % b.length], team_no: (i % 13) + 1 }));
  }
  const freeBots = (G) => inGame(G).filter((p) => !p.joined); // 휴대폰으로 들어온 사람이 맡은 자리는 건드리지 않습니다
  function fillBirths(G, ops, n) {
    freeBots(G).filter((p) => p.m == null).slice(0, n).forEach((p) => {
      const m = 1 + Math.floor(Math.random() * 12), o = { op: "birth", pid: p.pid, m, d: 1 + Math.floor(Math.random() * DAYS[m - 1]) };
      ops.push(o);
      apply(G, o);
    });
  }
  function bots(G, ops, now) {
    const st = G.state;
    if (G.run !== "rehearsal") fail("리허설에서만 쓸 수 있어요");
    if (st.phase === "LOBBY") return fillBirths(G, ops, 25);
    const open = st.timer.left == null && st.timer.ends > now;
    if (!open) return;
    if (st.phase === "QUESTION") {
      const free = new Set(freeBots(G).map((p) => p.pid)), reps = cur(st).reps;
      const todo = Object.keys(reps).map(Number).filter((no) => free.has(reps[no]) && !G.answers.some((x) => x.round === st.round && x.team_no === no));
      todo.sort(() => Math.random() - 0.5).slice(0, 3).forEach((no) => {
        const chip = cur(st).card === "storm" ? 2 : pickOne(canAllin(st, no) ? [1, 2, 2, 4] : [1, 2, 2]);
        ops.push({ op: "answer", round: st.round, team_no: no, a: Math.random() < 0.5, chip, pid: reps[no] });
      });
    } else if (st.phase === "FINAL_GUESS") {
      const done = new Set(G.guesses.map((g) => g.pid)), people = born(G);
      freeBots(G).filter((p) => p.m != null && !done.has(p.pid)).slice(0, 15).forEach((p) =>
        people.filter((o) => o !== p && o.team_no === p.team_no).forEach((o) =>
          ops.push({ op: "guess", pid: p.pid, target: o.pid, sign: Math.random() < 0.35 ? signOf(o.m, o.d) : Math.floor(Math.random() * 12) })));
    }
  }

  // 결과 표 (시상 단계에서만). 생일은 넣지 않습니다.
  function resultTable(G) {
    const st = G.state;
    if (st.phase !== "RESULTS") fail("시상 단계에서 받을 수 있어요");
    const rounds = Object.keys(st.r).map(Number).filter((r) => st.r[r].results);
    const people = personal(G).sort((a, b) => b.score - a.score);
    return [["[팀 순위]"], ["순위", "조", ...rounds.map((r) => r + "라운드"), "보정", "합계"]]
      .concat(ranking(G).map((t) => [t.rank, t.name, ...rounds.map((r) => { const x = st.r[r].results.find((y) => y.no === t.no); return x ? x.points : 0; }),
        st.adjust.filter((a) => a.team_no === t.no).reduce((a, b) => a + b.points, 0), t.score]))
      .concat([[], ["[개인 결과]"], ["조", "이름", "별자리", "개인 점수", "정확히 맞힌 조원 수", "나를 정확히 맞힌 조원 수"]])
      .concat(people.map((p) => [teamName(G, p.no), p.name, SIGNS[p.sign].name, p.score, p.hit, p.exact]))
      .concat([[], ["[점수 보정]"], ["조", "점수", "사유"]]).concat(st.adjust.map((a) => [teamName(G, a.team_no), a.points, a.reason]));
  }

  const ACTIONS = ["next", "prev", "timer", "draw", "pick", "question_save", "question_delete", "bank_set", "settings", "spin", "adjust", "adjust_delete", "rep", "answer", "birth", "unlink", "restart", "bots"];
  root.ZodiacEngine = { SIGNS, ELEMENTS, SEASONS, CARDS, PHASES, AWARDS, TEMPLATES, CONDITIONS, BANK, DAYS, ACTIONS, validDate, dayOf, signOf, elementOf, seasonOf, matches, condText, describe,
    cleanQuestion, defaultPicks, evaluate, exchangeFrom, settle, allinLeft, canAllin, totals, ranking, personal, awards, newState, publicState, adminView, act, apply, makeBots, resultTable, born, inGame, label, teamName };
})(globalThis);
// ▲ zodiac-engine
