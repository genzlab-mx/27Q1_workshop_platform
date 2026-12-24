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

  // ── 추가 프로그램 ──
  // "<프로그램id>_동작" 이름으로 여기에 넣습니다. 예: quiz_start
  // 공개 진행 상태는 admin_set_key(p_column: "module_state", p_key: "<프로그램id>") 로 저장합니다.
};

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
