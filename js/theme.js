// theme: 배경과 글자색. 세 화면이 함께 씁니다. <head> 에서 불러 첫 화면을 그리기 전에 적용합니다.
// 배경은 CSS 변수로만 바꿉니다. 이미지 경로를 CSS 나 모듈에 직접 적지 마세요.
//   --bg-color  --bg-image  --bg-veil  --on-bg(배경 위에 바로 놓이는 글자색)
//   --main(기본 색: 글자·진한 버튼)  --point(포인트 색: 주요 버튼)  --on-point  --point-text
window.WSTheme = (function () {
  const cfg = window.WORKSHOP_CONFIG || {};
  const demo = new URLSearchParams(location.search).get("demo") === "1";
  const KEY = cfg.sessionCode + ":theme";
  const HEX = /^#[0-9A-Fa-f]{6}$/;
  const DEFAULT = window.WS_DEFAULTS.theme;
  const portrait = matchMedia("(orientation: portrait)");

  function safeImage(v) {
    if (typeof v !== "string" || !v) return null;
    if (/^assets\/[\w.-]+$/.test(v)) return v;
    const base = (cfg.supabaseUrl || "-") + "/storage/v1/object/public/branding/";
    if (v.startsWith(base) && /^[\w.-]+$/.test(v.slice(base.length))) return v;
    // 관리 화면의 미리보기에서만 쓰는, 이 브라우저 안의 이미지
    return v.startsWith("blob:" + location.origin) || (demo && v.startsWith("blob:")) ? v : null;
  }

  // 서버에서 온 값도 다시 검사하고, 빠진 값은 기본값으로 채웁니다.
  function clean(t) {
    t = t && typeof t === "object" ? t : DEFAULT;
    const one = (v, list, d) => (list.includes(v) ? v : d);
    const out = {
      mode: one(t.mode, ["image", "color", "gradient"], "color"),
      image: safeImage(t.image),
      imagePortrait: safeImage(t.imagePortrait),
      portraitFit: one(t.portraitFit, ["cover", "rotate"], "cover"),
      main: HEX.test(t.main) ? t.main : DEFAULT.main,
      point: HEX.test(t.point) ? t.point : DEFAULT.point,
      color: HEX.test(t.color) ? t.color : DEFAULT.color,
      color2: HEX.test(t.color2) ? t.color2 : DEFAULT.color2,
      text: one(t.text, ["auto", "dark", "light"], "auto"),
      tone: one(t.tone, ["dark", "light"], "dark"),
      overlay: Math.min(60, Math.max(0, Number(t.overlay) || 0)),
    };
    out.tonePortrait = one(t.tonePortrait, ["dark", "light"], out.tone);
    return out;
  }

  // ── 색 계산 ──
  const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  const luma = (r, g, b) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  const rgbOf = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const hexLuma = (hex) => luma(...rgbOf(hex));
  const onWhite = (hex) => 1.05 / (hexLuma(hex) + 0.05); // 흰 바탕과의 명암비
  // 흰 카드 위에서 읽힐 만큼만 어둡게 합니다. 이미 충분히 진하면 고른 색 그대로입니다.
  function deepen(hex, ratio) {
    let out = hex.toUpperCase();
    for (let k = 0.97; onWhite(out) < ratio; k -= 0.03) out = "#" + rgbOf(hex).map((c) => Math.round(c * k).toString(16).padStart(2, "0")).join("").toUpperCase();
    return out;
  }
  const inkOf = (hex) => deepen(hex, 7);
  // 바탕 밝기 l 위에서 기본 색 글자와 흰 글자 중 더 잘 보이는 쪽
  const toneOf = (l, main) => ((l + 0.05) / (hexLuma(inkOf(main)) + 0.05) >= 1.05 / (l + 0.05) ? "dark" : "light");

  function paintColors(el, t) {
    const main = inkOf(t.main);
    const set = (k, v) => el.style.setProperty(k, v);
    set("--main", main);
    set("--main-rgb", rgbOf(main).join(" "));
    set("--point", t.point);
    set("--point-rgb", rgbOf(t.point).join(" "));
    set("--on-point", toneOf(hexLuma(t.point), t.main) === "dark" ? main : "#FFFFFF");
    set("--point-text", deepen(t.point, 6.5));
    // 로고 원본은 남색입니다. 기본 색이 남색이 아니면 검은 로고로 씁니다.
    set("--logo-dark", main === "#1F2540" ? "none" : "brightness(0)");
  }

  // el 에 배경 변수를 넣습니다. 전체 화면(<html>)과 미리보기 상자가 같은 방법을 씁니다.
  function paint(el, theme, isPortrait) {
    const t = clean(theme);
    const own = isPortrait && t.imagePortrait;
    const tone = own ? t.tonePortrait : t.tone;
    const image = t.mode === "image" ? own || t.image : null;
    paintColors(el, t);
    el.style.setProperty("--bg-color", t.color);
    el.style.setProperty("--bg-image",
      image ? 'url("' + new URL(image, location.href).href + '")'
        : t.mode === "gradient" ? "linear-gradient(135deg, " + t.color + ", " + t.color2 + ")" : "none");
    // 덮개는 글자가 더 잘 보이는 쪽으로: 어두운 글자면 흰색, 밝은 글자면 어두운 색
    el.style.setProperty("--bg-veil", (tone === "light" ? "rgba(16,19,36," : "rgba(255,255,255,") + t.overlay / 100 + ")");
    el.dataset.tone = tone;
    el.dataset.fit = image && isPortrait && !own && t.portraitFit === "rotate" ? "rotate" : "cover";
  }

  let current = null;
  let ticket = 0;
  // 발표 화면은 언제나 가로로 봅니다.
  const isPortrait = () => portrait.matches && !document.documentElement.classList.contains("is-screen");
  const repaint = () => current && paint(document.documentElement, current, isPortrait());
  portrait.addEventListener("change", repaint);

  // 새 이미지는 다 받은 다음에 바꿉니다(깜빡임 방지).
  function apply(theme) {
    const next = clean(theme);
    if (current && JSON.stringify(next) === JSON.stringify(current)) return;
    const mine = ++ticket;
    const done = () => {
      if (mine !== ticket) return;
      current = next;
      repaint();
      if (!demo) try { localStorage.setItem(KEY, JSON.stringify(next)); } catch (e) { /* 무시 */ }
    };
    const src = next.mode === "image" && ((isPortrait() && next.imagePortrait) || next.image);
    if (!src) return done();
    const img = new Image();
    img.onload = img.onerror = done; // 못 받아도 배경색은 보입니다
    img.src = src;
  }

  let cached = null;
  if (!demo) try { cached = JSON.parse(localStorage.getItem(KEY)); } catch (e) { /* 무시 */ }
  current = clean(cached);
  repaint();

  // ── 자동 글자색: 배경의 평균 밝기로 정합니다 ──────────────────────────────
  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      if (!/^blob:/.test(src)) img.crossOrigin = "anonymous";
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("이미지를 읽지 못했어요"));
      img.src = src;
    });
  }
  async function imageLuma(src) {
    const img = await loadImage(src);
    const c = document.createElement("canvas");
    c.width = c.height = 32;
    const g = c.getContext("2d", { willReadFrequently: true });
    g.drawImage(img, 0, 0, 32, 32);
    const d = g.getImageData(0, 0, 32, 32).data;
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) sum += luma(d[i], d[i + 1], d[i + 2]);
    return sum / (d.length / 4);
  }
  // 저장하기 전에 실제 글자색(tone)을 정합니다.
  async function withTone(theme) {
    const t = Object.assign({}, theme);
    if (t.text !== "auto") { t.tone = t.tonePortrait = t.text; return t; }
    if (t.mode === "color") t.tone = toneOf(hexLuma(t.color), t.main);
    else if (t.mode === "gradient") t.tone = toneOf((hexLuma(t.color) + hexLuma(t.color2)) / 2, t.main);
    else if (t.image) t.tone = toneOf(await imageLuma(t.image), t.main);
    t.tonePortrait = t.mode === "image" && t.imagePortrait ? toneOf(await imageLuma(t.imagePortrait), t.main) : t.tone;
    return t;
  }

  // 올리기 전에 긴 변 2560px 이하의 JPEG 로 줄입니다.
  async function shrink(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = await loadImage(url).catch(() => { throw new Error("이 파일은 읽을 수 없어요. JPG나 PNG로 바꿔서 올려 주세요"); });
      const k = Math.min(1, 2560 / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(img.naturalWidth * k));
      c.height = Math.max(1, Math.round(img.naturalHeight * k));
      const g = c.getContext("2d");
      g.fillStyle = "#fff"; // 투명한 PNG 는 흰 바탕으로
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(img, 0, 0, c.width, c.height);
      for (const q of [0.86, 0.7, 0.5]) {
        const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", q));
        if (blob && blob.size <= 4.5 * 1024 * 1024) return blob;
      }
      throw new Error("이미지가 너무 커요. 더 작은 이미지로 올려 주세요");
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  return { DEFAULT, HEX, clean, paint, apply, withTone, shrink, inkOf };
})();
