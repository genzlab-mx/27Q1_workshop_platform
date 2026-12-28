// admin-theme: 관리 화면의 '화면 꾸미기' 탭 (색, 배경, 문구)
window.WSAdminTheme = (function () {
  const { h, demo, db, texts, mascot } = window.WS;
  const T = window.WSTheme;
  const ui = {};
  let ctx = null;
  let draft = null;            // 저장하기 전의 배경
  let files = {};              // 아직 올리지 않은 이미지 {image, imagePortrait}: Blob
  let dirty = false, textDirty = false, saving = false, ticket = 0;

  const saved = () => T.clean(ctx.session.settings && ctx.session.settings.theme);

  // ── 미리보기: 다른 화면에는 영향을 주지 않습니다 ───────────────────────
  async function preview() {
    const mine = ++ticket;
    const t = await T.withTone(draft).catch(() => draft);
    if (mine !== ticket) return;
    draft.tone = t.tone;
    draft.tonePortrait = t.tonePortrait;
    T.paint(ui.phone, draft, true);
    T.paint(ui.wide, draft, false);
    const w = ui.welcome.value;
    ui.phoneTitle.textContent = ui.wideTitle.textContent = w;
  }
  function change(patch) {
    Object.assign(draft, patch);
    dirty = true;
    draw();
  }
  function draw() {
    const seg = (box, value) => box.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.v === value)));
    seg(ui.mode, draft.mode);
    seg(ui.fit, draft.portraitFit);
    seg(ui.text, draft.text);
    ui.imageBox.hidden = draft.mode !== "image";
    ui.color2Box.hidden = draft.mode !== "gradient";
    ui.colorLabel.textContent = draft.mode === "image" ? "이미지가 뜨기 전 색" : draft.mode === "gradient" ? "색 1" : "배경색";
    ui.fitBox.hidden = !!draft.imagePortrait;
    ui.clearPortrait.hidden = !draft.imagePortrait;
    ui.dropLabel.textContent = draft.image ? "이미지 바꾸기" : "이미지 고르기";
    ui.dropPLabel.textContent = draft.imagePortrait ? "휴대폰용 이미지 바꾸기" : "휴대폰용 이미지 고르기 (선택)";
    for (const k of ["main", "point", "color", "color2"]) {
      ui[k].value = draft[k];
      if (document.activeElement !== ui[k + "Hex"]) { ui[k + "Hex"].value = draft[k].toUpperCase(); ui[k + "Hex"].classList.remove("bad"); }
    }
    const ink = T.inkOf(draft.main);
    ui.mainNote.hidden = ink === draft.main.toUpperCase();
    ui.mainNote.textContent = "고른 색이 밝아서, 글자가 읽히도록 조금 진한 " + ink + "(으)로 보여 줍니다.";
    ui.colorReset.disabled = draft.main === T.DEFAULT.main && draft.point === T.DEFAULT.point;
    ui.overlay.value = draft.overlay;
    ui.overlayNote.textContent = draft.overlay + "%";
    ui.save.disabled = saving || !dirty;
    ui.save.textContent = saving ? "저장하는 중…" : "저장";
    ui.state.textContent = dirty ? "아직 저장하지 않았어요." : "지금 적용된 모습이에요.";
    preview();
  }

  const segment = (label, items, key) => {
    const box = h("div.seg", { role: "group", "aria-label": label }, ...items.map(([v, name]) => {
      const b = h("button", { type: "button", onclick: () => change({ [key]: v }) }, name);
      b.dataset.v = v;
      return b;
    }));
    return box;
  };
  function colorField(key, name = "") {
    ui[key] = h("input.swatch", { type: "color", "aria-label": name + " 색 고르기", oninput: (e) => change({ [key]: e.target.value.toUpperCase() }) });
    ui[key + "Hex"] = h("input.sel.hex", { maxLength: 7, spellcheck: false, "aria-label": name + " 색 코드 (#RRGGBB)", oninput: (e) => {
      let v = e.target.value.trim();
      if (/^[0-9A-Fa-f]{6}$/.test(v)) v = "#" + v;
      const ok = T.HEX.test(v);
      e.target.classList.toggle("bad", !ok);
      if (ok) change({ [key]: v.toUpperCase() });
    }, onblur: () => draw() });
    return h("div.color-row", ui[key], ui[key + "Hex"]);
  }

  // ── 이미지 고르기: 누르거나 끌어다 놓기 ────────────────────────────────
  async function pick(key, file) {
    if (!file) return;
    if (!/^image\//.test(file.type) && !/\.(jpe?g|png|webp)$/i.test(file.name)) return ctx.toast("JPG, PNG, WebP 이미지를 올려 주세요");
    try {
      const blob = await T.shrink(file);
      files[key] = blob;
      change({ [key]: URL.createObjectURL(blob), mode: "image" });
    } catch (e) { ctx.toast(e.message); }
  }
  function dropZone(key, labelKey) {
    const input = h("input", { type: "file", accept: "image/jpeg,image/png,image/webp", hidden: true, onchange: (e) => { pick(key, e.target.files[0]); e.target.value = ""; } });
    const zone = h("button.drop", { type: "button", onclick: () => input.click(),
      ondragover: (e) => { e.preventDefault(); zone.classList.add("over"); },
      ondragleave: () => zone.classList.remove("over"),
      ondrop: (e) => { e.preventDefault(); zone.classList.remove("over"); pick(key, e.dataTransfer.files[0]); },
    }, (ui[labelKey] = h("b")), h("span", "누르거나 파일을 끌어다 놓기 · JPG, PNG, WebP"));
    return h("div", zone, input);
  }

  async function upload(blob) {
    const slot = await ctx.request("theme_upload_url");
    const { error } = await db.storage.from("branding").uploadToSignedUrl(slot.path, slot.token, blob, { contentType: "image/jpeg" });
    if (error) throw new Error("이미지를 올리지 못했어요. " + error.message);
    return slot.url;
  }
  async function save() {
    if (saving) return;
    if (draft.mode === "image" && !draft.image) return ctx.toast("배경 이미지를 골라 주세요");
    saving = true;
    draw();
    try {
      const work = Object.assign({}, await T.withTone(draft));
      if (!demo) {
        for (const k of ["image", "imagePortrait"]) {
          if (!files[k] || !/^blob:/.test(work[k] || "")) continue;
          work[k] = draft[k] = await upload(files[k]);
          delete files[k];
        }
      }
      const out = await ctx.request("theme_save", { theme: work });
      draft = T.clean(out.session.settings.theme);
      dirty = false;
      files = {};
      ctx.toast("모든 화면에 적용했어요");
    } catch (e) { ctx.toast(e.message); }
    saving = false;
    ctx.rerender();
  }
  async function reset(button) {
    if (!(await ctx.ask("색과 배경을 모두 기본값으로 되돌릴까요?\n모든 화면에 바로 적용됩니다.", "되돌리기"))) return;
    if (!(await ctx.api("theme_save", { theme: null }, button))) return;
    files = {};
    dirty = false;
    ctx.toast("기본값으로 되돌렸어요");
    ctx.rerender();
  }

  // ── 문구 ────────────────────────────────────────────────────────
  const textField = (key, label, max, rows) => {
    ui[key] = h("textarea", { id: "tx-" + key, rows, maxLength: max, oninput: () => { textDirty = true; ui.textSave.disabled = false; if (key === "welcome") preview(); } });
    return h("div.field-group", h("label.h", { htmlFor: "tx-" + key }, label), ui[key]);
  };
  async function saveTexts(button) {
    const value = { welcome: ui.welcome.value, endTitle: ui.endTitle.value, endBody: ui.endBody.value };
    const out = await ctx.api("texts_save", { texts: value }, button);
    if (!out) return;
    textDirty = false;
    ctx.toast("문구를 저장했어요");
    ctx.rerender();
  }

  const stageOf = (cls, title) => h("div.pv." + cls, h("div.bg", h("i")),
    h("div.pv-in", h("img.logo", { src: "assets/logo-navy.png", alt: "" }), title, h("div.pv-card.glass", mascot(), h("span", "카드 안의 글자"), h("i.dark", "기본 버튼"), h("i", "포인트 버튼"))));

  return {
    mount(el, c) {
      ctx = c;
      draft = saved();
      ui.phoneTitle = h("div.pv-title.lines");
      ui.wideTitle = h("div.pv-title.lines");
      ui.phone = stageOf("phone", ui.phoneTitle);
      ui.wide = stageOf("wide", ui.wideTitle);
      ui.mode = segment("배경 종류", [["image", "이미지"], ["color", "단색"], ["gradient", "그라데이션"]], "mode");
      ui.fit = segment("휴대폰에서 이미지 처리", [["cover", "가운데 맞춰 자르기"], ["rotate", "90도 돌리기"]], "portraitFit");
      ui.text = segment("글자색", [["auto", "자동"], ["dark", "어두운 글자"], ["light", "밝은 글자"]], "text");
      ui.clearPortrait = h("button.btn.ghost.small", { type: "button", onclick: () => { delete files.imagePortrait; change({ imagePortrait: null }); } }, "휴대폰용 이미지 빼기");
      ui.fitBox = h("div.field-group", h("div.h", "휴대폰에서 이미지 처리"), ui.fit, h("div.sub", "사진은 자르기, 방향이 없는 추상 배경은 돌리기가 좋아요."));
      ui.imageBox = h("div.field-group", dropZone("image", "dropLabel"), dropZone("imagePortrait", "dropPLabel"), ui.clearPortrait, ui.fitBox);
      ui.color2Box = h("div.field-group", h("div.h", "색 2"), colorField("color2"));
      ui.colorLabel = h("div.h");
      ui.overlay = h("input", { type: "range", min: 0, max: 60, step: 5, id: "overlay", oninput: (e) => change({ overlay: Number(e.target.value) }) });
      ui.overlayNote = h("span.sub");
      ui.mainNote = h("div.sub", { hidden: true });
      ui.colorReset = h("button.btn.ghost.small", { type: "button", onclick: () => change({ main: T.DEFAULT.main, point: T.DEFAULT.point }) }, "기본 · 포인트 색만 처음 값으로");
      ui.state = h("span.sub");
      ui.save = h("button.btn.coral", { type: "button", onclick: save }, "저장");
      ui.textSave = h("button.btn", { type: "button", disabled: true, onclick: (e) => saveTexts(e.currentTarget) }, "문구 저장");
      el.append(h("div.cols",
        h("div.left",
          h("section.glass", h("h2", "색상"),
            h("div.sub", "기본 색은 글자와 진한 버튼, 포인트 색은 주요 버튼과 강조에 쓰입니다."),
            h("div.color-cols", h("div.field-group", h("div.h", "기본 색"), colorField("main", "기본")), h("div.field-group", h("div.h", "포인트 색"), colorField("point", "포인트"))),
            ui.mainNote, ui.colorReset,
            h("h2", "배경"), ui.mode, ui.imageBox,
            h("div.color-cols", h("div.field-group", ui.colorLabel, colorField("color")), ui.color2Box),
            h("div.field-group", h("div.h", "배경 위 글자색"), ui.text),
            h("div.field-group", h("label.h", { htmlFor: "overlay" }, "덮개 (글자가 잘 안 보일 때)"), h("div.range", ui.overlay, ui.overlayNote)),
            ui.state,
            h("div.between", h("button.btn.ghost", { type: "button", onclick: (e) => reset(e.currentTarget) }, "모두 기본값으로"), ui.save))),
        h("div.right.stack.gap",
          h("section.glass", h("h2", "미리보기"), h("div.sub", "저장을 눌러야 다른 화면에 적용됩니다."), h("div.pv-row", ui.phone, ui.wide)),
          h("section.glass", h("h2", "문구"), textField("welcome", "첫 화면 문구", 120, 3), textField("endTitle", "마무리 제목", 60, 2), textField("endBody", "마무리 본문", 200, 2),
            h("div.between", h("span.sub", "줄바꿈도 그대로 나옵니다."), ui.textSave)))));
    },
    update(c) {
      ctx = c;
      if (!textDirty) {
        const t = texts(ctx.session);
        ["welcome", "endTitle", "endBody"].forEach((k) => { if (ui[k].value !== t[k]) ui[k].value = t[k]; });
        ui.textSave.disabled = true;
      }
      if (!dirty && !saving) draft = saved();
      draw();
    },
  };
})();
