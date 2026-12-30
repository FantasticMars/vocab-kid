/* Alex 12.29–12.30 听写错题专项复习
 * Standalone from the regular 语文 units. Stroke quiz via Hanzi Writer.
 * Progress: profile.hanzi.dictationReview
 */
(function () {
  "use strict";
  const V = window.__vocabKid;
  if (!V) return;
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = V.escapeHtml;
  const shuffle = V.shuffle;

  const DATA_URL = "data/alex-dictation-review.json";
  const HASHES = {
    "#dictation-review": "all",
    "#alex-review": "all",
    "#review-1229": "1229",
    "#review-1230": "1230",
  };
  const WRITE_OK = 3;
  const LENIENCY = 1.4;
  const LEARN_N = 6;
  const WRITE_N = 4;
  const DICT_N = 4;
  const QUIZ_N = 8;

  let DATA = null;
  let filter = "all"; // 1229 | 1230 | all | poem
  let hashLock = false;
  let S = null;
  let advGen = 0;
  let activeWriter = null;
  const charCache = {};

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function hashFilter() {
    return HASHES[String(location.hash || "").toLowerCase()] || "";
  }
  function wantsHash() {
    return !!hashFilter();
  }

  // ---------- storage ----------
  function store() {
    const p = V.profileStore();
    const h = (p.hanzi && p.hanzi.dictationReview) || {};
    return { items: h.items || {}, history: h.history || [], filter: h.filter || "all" };
  }
  function update(fn) {
    V.updateProfile((p) => {
      p.hanzi = p.hanzi || {};
      p.hanzi.dictationReview = p.hanzi.dictationReview || { items: {}, history: [] };
      p.hanzi.dictationReview.items = p.hanzi.dictationReview.items || {};
      p.hanzi.dictationReview.history = p.hanzi.dictationReview.history || [];
      fn(p.hanzi.dictationReview);
    });
  }
  function recOf(id) {
    return store().items[id] || { seen: 0, right: 0, wrong: 0, lastOk: null, mastered: false };
  }
  function mark(id, ok) {
    update((h) => {
      const r = h.items[id] || { seen: 0, right: 0, wrong: 0 };
      r.seen++;
      if (ok) r.right++;
      else r.wrong++;
      r.lastOk = !!ok;
      r.last = Date.now();
      r.mastered = r.right >= 2 && r.lastOk && r.right >= r.wrong;
      h.items[id] = r;
    });
  }
  function needScore(id) {
    const r = recOf(id);
    if (!r.seen) return 3;
    if (r.mastered) return 0;
    return 2 + (r.wrong || 0) - (r.right || 0) + (r.lastOk === false ? 2 : 0);
  }

  // ---------- TTS ----------
  function speakZh(texts) {
    const list = (Array.isArray(texts) ? texts : [texts]).map((t) => String(t || "").trim()).filter(Boolean);
    return new Promise((resolve) => {
      if (!list.length || typeof speechSynthesis === "undefined") return resolve();
      let done = false;
      const finish = () => { if (!done) { done = true; resolve(); } };
      try {
        speechSynthesis.cancel();
        const voices = speechSynthesis.getVoices();
        const zh =
          voices.find((v) => /^zh(-|_)CN/i.test(v.lang)) ||
          voices.find((v) => /^zh/i.test(v.lang) && !/HK|TW/i.test(v.lang)) ||
          voices.find((v) => /^zh/i.test(v.lang));
        const hard = setTimeout(finish, 30000);
        let i = 0;
        const next = () => {
          if (i >= list.length) { clearTimeout(hard); setTimeout(finish, 40); return; }
          const u = new SpeechSynthesisUtterance(list[i++]);
          u.lang = "zh-CN";
          u.rate = 0.78;
          if (zh) u.voice = zh;
          u.onend = next;
          u.onerror = next;
          speechSynthesis.speak(u);
        };
        setTimeout(next, 60);
      } catch (e) { finish(); }
    });
  }

  // ---------- Hanzi Writer ----------
  function charDataLoader(ch, onLoad, onError) {
    if (charCache[ch]) return onLoad(charCache[ch]);
    fetch("data/hanzi/" + encodeURIComponent(ch) + ".json")
      .then((r) => { if (!r.ok) throw new Error("no stroke data " + ch); return r.json(); })
      .then((j) => { charCache[ch] = j; onLoad(j); })
      .catch((e) => { console.warn(e); if (onError) onError(e); });
  }
  function gridSvg(size) {
    const m = size / 2;
    return (
      `<svg class="tzg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true">` +
      `<rect x="1" y="1" width="${size - 2}" height="${size - 2}" fill="#fffdf8" stroke="#e17055" stroke-width="2" rx="6"/>` +
      `<line x1="0" y1="${m}" x2="${size}" y2="${m}" stroke="#f5b7a5" stroke-dasharray="6 6"/>` +
      `<line x1="${m}" y1="0" x2="${m}" y2="${size}" stroke="#f5b7a5" stroke-dasharray="6 6"/>` +
      `<line x1="0" y1="0" x2="${size}" y2="${size}" stroke="#fbd9cf" stroke-dasharray="4 8"/>` +
      `<line x1="${size}" y1="0" x2="0" y2="${size}" stroke="#fbd9cf" stroke-dasharray="4 8"/></svg>`
    );
  }
  function makePad(host, size) {
    const wrap = document.createElement("div");
    wrap.className = "zh-pad";
    wrap.style.width = size + "px";
    wrap.style.height = size + "px";
    wrap.innerHTML = gridSvg(size);
    const target = document.createElement("div");
    target.className = "zh-pad-target";
    wrap.appendChild(target);
    const stop = (e) => { if (e.cancelable) e.preventDefault(); };
    wrap.addEventListener("touchstart", stop, { passive: false });
    wrap.addEventListener("touchmove", stop, { passive: false });
    wrap.addEventListener("gesturestart", stop, { passive: false });
    host.appendChild(wrap);
    return target;
  }
  function padSize() {
    const w = Math.min(window.innerWidth || 360, 720) - 90;
    return Math.max(220, Math.min(300, w));
  }
  function createWriter(target, ch, size, opts) {
    if (typeof HanziWriter === "undefined") return null;
    return HanziWriter.create(target, ch, Object.assign({
      width: size, height: size, padding: Math.round(size * 0.06),
      showCharacter: false, showOutline: true,
      strokeColor: "#2d3436", outlineColor: "#e3e6ea",
      highlightColor: "#00b894", drawingColor: "#6c5ce7",
      drawingWidth: Math.max(8, Math.round(size / 22)),
      strokeAnimationSpeed: 1, delayBetweenStrokes: 220,
      charDataLoader,
    }, opts || {}));
  }

  // ---------- data helpers ----------
  function load() {
    if (DATA) return Promise.resolve(DATA);
    return fetch(DATA_URL).then((r) => {
      if (!r.ok) throw new Error("review data failed");
      return r.json();
    }).then((d) => { DATA = d; return d; });
  }
  function wordsOf(f) {
    if (!DATA) return [];
    if (f === "1229" || f === "1230") return DATA.words.filter((w) => w.day === f);
    if (f === "poem") return [];
    return DATA.words.slice();
  }
  function poemsOf(f) {
    if (!DATA) return [];
    if (f === "1229" || f === "1230") return DATA.poems.filter((p) => p.day === f);
    return DATA.poems.slice();
  }
  function poemItems() {
    const out = [];
    poemsOf(filter === "all" ? "poem" : filter).forEach((p) => {
      p.lines.forEach((ln, i) => {
        if (!ln.blanks || !ln.blanks.length) return;
        out.push({
          id: p.id + "-L" + i,
          poem: p,
          line: ln,
          index: i,
        });
      });
    });
    return out;
  }
  function masteryStats(ids) {
    let mastered = 0, weak = 0;
    ids.forEach((id) => {
      const r = recOf(id);
      if (r.mastered) mastered++;
      else if (r.seen) weak++;
    });
    return { mastered, weak, total: ids.length, fresh: ids.length - mastered - weak };
  }
  function pickIds(ids, n) {
    const scored = shuffle(ids).map((id) => ({ id, s: needScore(id) + Math.random() }));
    scored.sort((a, b) => b.s - a.s);
    return scored.slice(0, Math.min(n, scored.length)).map((x) => x.id);
  }
  function wordById(id) { return DATA.words.find((w) => w.id === id); }

  function highlightWord(word, wrongChars) {
    const set = {};
    (wrongChars || []).forEach((c) => { set[c] = 1; });
    return Array.from(word).map((ch) => set[ch] ? `<b class="rv-miss">${esc(ch)}</b>` : esc(ch)).join("");
  }

  // ---------- screens ----------
  function showReview() {
    V.showScreen("dictation-review");
    const zn = $("#zh-nav");
    if (zn) zn.hidden = false;
    window.scrollTo(0, 0);
  }
  function setStatus(t) {
    const s = $("#app-status");
    if (s) s.textContent = t;
  }

  function renderHub() {
    S = null;
    advGen++;
    activeWriter = null;
    showReview();
    const host = $("#rv-root");
    host.innerHTML = "";
    if (!hashLock) {
      const saved = store().filter;
      if (saved === "1229" || saved === "1230" || saved === "all" || saved === "poem") filter = saved;
    }
    hashLock = false;

    const head = el("div", "card rv-hero");
    head.appendChild(el("h2", "", "12.29–12.30 听写错题专项复习"));
    head.appendChild(el("p", "muted small", "只练这两天听写里写错过的词语和古诗。一次一小关，写对了会记下来。"));
    host.appendChild(head);

    const filt = el("div", "card");
    filt.appendChild(el("h3", "", "先选要练的内容"));
    const chips = el("div", "rv-filters");
    [
      ["1229", "12月29日错题"],
      ["1230", "12月30日错题"],
      ["all", "全部错题合集"],
      ["poem", "两首古诗默写专项"],
    ].forEach(([id, label]) => {
      const b = el("button", "rv-chip" + (filter === id ? " selected" : ""), label);
      b.type = "button";
      b.addEventListener("click", () => {
        filter = id;
        update((h) => { h.filter = id; });
        renderHub();
      });
      chips.appendChild(b);
    });
    filt.appendChild(chips);

    const ids = filter === "poem" ? poemItems().map((x) => x.id) : wordsOf(filter).map((w) => w.id);
    const st = masteryStats(ids);
    const sum = el("p", "rv-sum");
    sum.innerHTML = `一共 <strong>${st.total}</strong> 项 · 已掌握 <strong>${st.mastered}</strong> · 还要再练 <strong>${st.total - st.mastered}</strong>`;
    filt.appendChild(sum);
    host.appendChild(filt);

    const modes = el("div", "card");
    modes.appendChild(el("h3", "", "选一种练法"));
    const grid = el("div", "mode-grid rv-modes");
    const addMode = (mode, emoji, label, desc, wide) => {
      const b = el("button", "mode-btn" + (wide ? " wide" : ""));
      b.type = "button";
      b.dataset.rvmode = mode;
      b.innerHTML = `<span class="emoji">${emoji}</span><span class="label">${label}</span><span class="desc">${desc}</span>`;
      b.addEventListener("click", () => startMode(mode));
      grid.appendChild(b);
    };
    if (filter === "poem") {
      addMode("poem", "📜", "古诗填空 / 默写", "专练上次空着或写错的字", true);
      addMode("quiz", "🏅", "专项小测验", "古诗填空小测 · 记下掌握情况", true);
    } else {
      addMode("learn", "👀", "认读与错字对比", "听读音 · 看易错字 · 轻轻对比", false);
      addMode("write", "✏️", "笔顺手写练习", "写出易错字 · 写错先给提示", false);
      addMode("dict", "🎧", "听写默写", "听词语，把字写在格子里", false);
      addMode("quiz", "🏅", "专项小测验", "还没掌握的优先出现", true);
      addMode("poem", "📜", "两首古诗", "《望天门山》《早发白帝城》", true);
    }
    modes.appendChild(grid);
    host.appendChild(modes);

    const list = el("div", "card");
    if (filter === "poem") {
      list.appendChild(el("h3", "", "古诗里要练的句子"));
      poemsOf("poem").forEach((p) => {
        const box = el("div", "rv-poem-card");
        box.appendChild(el("div", "rv-poem-title", p.title + " · " + p.author));
        p.lines.forEach((ln, i) => {
          const row = el("div", "rv-poem-line" + (ln.blanks && ln.blanks.length ? " need" : " ok"));
          const id = p.id + "-L" + i;
          const r = recOf(id);
          row.innerHTML = `<span>${esc(ln.text)}</span>` +
            (r.mastered ? '<span class="rv-badge ok">已掌握</span>' : (ln.blanks && ln.blanks.length ? '<span class="rv-badge">要练</span>' : '<span class="rv-badge ok">上次写对</span>'));
          box.appendChild(row);
        });
        list.appendChild(box);
      });
    } else {
      list.appendChild(el("h3", "", "错题清单"));
      list.appendChild(el("p", "muted small", "橙色的字是上次写错、要特别看住的字。点词语可以听读音。"));
      const wrap = el("div", "rv-word-list");
      wordsOf(filter).forEach((w) => {
        const r = recOf(w.id);
        const b = el("button", "rv-word" + (r.mastered ? " mastered" : r.lastOk === false ? " weak" : ""));
        b.type = "button";
        b.innerHTML =
          `<span class="rv-word-py">${esc(w.day === "1229" ? "12月29日" : "12月30日")} · 第${esc(String(w.n))}题 · ${esc(w.py)}</span>` +
          `<span class="rv-word-w">${highlightWord(w.w, w.wrongChars)}</span>` +
          `<span class="rv-badge">${r.mastered ? "已掌握" : r.seen ? "再练练" : "还没练"}</span>`;
        b.addEventListener("click", () => speakZh(w.w));
        wrap.appendChild(b);
      });
      list.appendChild(wrap);
    }
    host.appendChild(list);

    const back = el("div", "action-row");
    const b1 = el("button", "secondary", "← 回语文首页");
    b1.type = "button";
    b1.addEventListener("click", () => { leave(); if (window.__zh) window.__zh.enter(V.PROFILE_DEFS.find((p) => p.id === "alex")); });
    back.appendChild(b1);
    host.appendChild(back);
    setStatus("Alex · 听写错题专项复习");
  }

  // ---------- session ----------
  function startMode(mode) {
    if (mode === "poem" && filter !== "poem") filter = "poem";
    let items = [];
    if (mode === "learn") {
      items = pickIds(wordsOf(filter === "poem" ? "all" : filter).map((w) => w.id), LEARN_N).map((id) => ({ type: "learn", id }));
    } else if (mode === "write") {
      items = pickIds(wordsOf(filter === "poem" ? "all" : filter).map((w) => w.id), WRITE_N).map((id) => ({ type: "write", id }));
    } else if (mode === "dict") {
      items = pickIds(wordsOf(filter === "poem" ? "all" : filter).map((w) => w.id), DICT_N).map((id) => ({ type: "dict", id }));
    } else if (mode === "poem") {
      items = poemItems().map((p) => ({ type: "poem", id: p.id, poem: p }));
    } else if (mode === "quiz") {
      items = buildQuiz();
    }
    if (!items.length) return;
    S = { mode, items, index: 0, correct: 0, answered: 0, startedAt: Date.now(), locked: false };
    renderQ();
  }

  function buildQuiz() {
    const items = [];
    if (filter === "poem") {
      poemItems().forEach((p) => items.push({ type: "poem", id: p.id, poem: p, quiz: true }));
      return shuffle(items).slice(0, Math.min(QUIZ_N, items.length));
    }
    const ids = pickIds(wordsOf(filter).map((w) => w.id), QUIZ_N);
    ids.forEach((id, i) => {
      const w = wordById(id);
      if (i % 3 === 0) items.push({ type: "choice", id });
      else if (i % 3 === 1) items.push({ type: "write", id, quiz: true });
      else items.push({ type: "dict", id, quiz: true });
      if (!w) return;
    });
    return items;
  }

  function chrome() {
    const total = S.items.length;
    $("#rv-count").textContent = `${Math.min(S.index + 1, total)} / ${total}`;
    $("#rv-score").textContent = `★ ${S.correct}`;
    $("#rv-progress").style.width = Math.round((S.index / total) * 100) + "%";
    const names = { learn: "认读对比", write: "手写练习", dict: "听写默写", poem: "古诗专项", quiz: "专项小测验" };
    $("#rv-mode").textContent = names[S.mode] || "专项复习";
  }
  function fb(text, kind) {
    const f = $("#rv-feedback");
    f.textContent = text || "";
    f.className = "feedback" + (kind ? " " + kind : "");
  }

  function renderQ() {
    advGen++;
    activeWriter = null;
    showReview();
    const host = $("#rv-root");
    host.innerHTML = "";
    if (!S) return renderHub();
    if (S.index >= S.items.length) return finish();
    S.locked = false;
    const card = el("div", "card");
    const stats = el("div", "stats-row");
    stats.innerHTML = `<span id="rv-mode"></span><span id="rv-count"></span><span id="rv-score" class="stars"></span>`;
    card.appendChild(stats);
    const bar = el("div", "progress-bar");
    bar.innerHTML = `<span id="rv-progress"></span>`;
    card.appendChild(bar);
    const area = el("div", "rv-area");
    card.appendChild(area);
    const feedback = el("div", "feedback");
    feedback.id = "rv-feedback";
    card.appendChild(feedback);
    const quit = el("div", "action-row");
    const qb = el("button", "ghost", "结束本关");
    qb.type = "button";
    qb.addEventListener("click", () => {
      if (S && S.answered > 0) finish();
      else renderHub();
    });
    quit.appendChild(qb);
    card.appendChild(quit);
    host.appendChild(card);
    chrome();
    fb("");
    const it = S.items[S.index];
    if (it.type === "learn") renderLearn(area, it);
    else if (it.type === "write") renderWrite(area, it);
    else if (it.type === "dict") renderDict(area, it);
    else if (it.type === "poem") renderPoem(area, it);
    else if (it.type === "choice") renderChoice(area, it);
  }

  function next() {
    if (!S) return;
    advGen++;
    try { speechSynthesis.cancel(); } catch (e) {}
    S.index++;
    renderQ();
  }

  function afterOk(texts) {
    const gen = ++advGen;
    speakZh(texts).then(() => {
      if (gen !== advGen) return;
      setTimeout(() => { if (gen === advGen) next(); }, 450);
    });
    setTimeout(() => { if (gen === advGen) next(); }, 2800);
  }

  function renderLearn(host, it) {
    const w = wordById(it.id);
    host.appendChild(el("p", "hint", "先认一认。橙色的字是上次写错的字。"));
    const py = el("div", "zh-cc-py", w.py);
    host.appendChild(py);
    const big = el("div", "rv-big");
    big.innerHTML = highlightWord(w.w, w.wrongChars);
    host.appendChild(big);
    const cmp = el("div", "rv-compare");
    cmp.innerHTML = `<div><span class="muted small">上次写成</span><strong>${esc(w.wrote)}</strong></div>` +
      `<div><span class="muted small">正确写法</span><strong>${esc(w.w)}</strong></div>`;
    host.appendChild(cmp);
    host.appendChild(el("p", "rv-tip", w.tip));
    const row = el("div", "action-row");
    const hear = el("button", "speak", "🔊 听一听");
    hear.type = "button";
    hear.addEventListener("click", () => speakZh(w.w));
    row.appendChild(hear);
    host.appendChild(row);

    const pads = el("div", "rv-mini-row");
    w.wrongChars.forEach((ch) => {
      const box = el("div", "rv-mini");
      const t = makePad(box, 120);
      const wr = createWriter(t, ch, 120, { showCharacter: true, showOutline: true });
      box.appendChild(el("div", "small muted", ch));
      const anim = el("button", "secondary", "看笔顺");
      anim.type = "button";
      anim.addEventListener("click", () => { if (wr) wr.animateCharacter(); });
      box.appendChild(anim);
      pads.appendChild(box);
      if (wr) setTimeout(() => { try { wr.animateCharacter(); } catch (e) {} }, 500);
    });
    host.appendChild(pads);
    speakZh([w.w, w.tip]);

    const act = el("div", "action-row");
    const again = el("button", "secondary", "还不太熟");
    const ok = el("button", "", "我记住了");
    again.type = ok.type = "button";
    const done = (good) => {
      if (!S || S.locked) return;
      S.locked = true;
      S.answered++;
      if (good) S.correct++;
      mark(w.id, good);
      fb(good ? "记住啦，真棒！" : "没关系，下次再看一眼～", good ? "good" : "gentle");
      setTimeout(next, 700);
    };
    again.addEventListener("click", () => done(false));
    ok.addEventListener("click", () => done(true));
    act.appendChild(again);
    act.appendChild(ok);
    host.appendChild(act);
  }

  function quizChar(host, ch, onDone) {
    const size = padSize();
    const target = makePad(host, size);
    let mistakes = 0;
    const w = createWriter(target, ch, size, { showOutline: false });
    activeWriter = w;
    const tools = el("div", "action-row zh-write-tools");
    const hint = el("button", "secondary", "💡 提示一下");
    const redo = el("button", "ghost", "↺ 重写");
    hint.type = redo.type = "button";
    tools.appendChild(hint);
    tools.appendChild(redo);
    host.appendChild(tools);
    const gen = advGen;
    const start = () => {
      if (!w) return;
      w.quiz({
        leniency: LENIENCY,
        showHintAfterMisses: 3,
        markStrokeCorrectAfterMisses: 5,
        highlightOnComplete: true,
        onMistake: () => {
          mistakes++;
          if (mistakes === 3) fb("慢慢来～格子里会闪出提示笔画", "gentle");
        },
        onComplete: (sum) => {
          if (gen !== advGen) return;
          const m = sum && sum.totalMistakes != null ? sum.totalMistakes : mistakes;
          onDone(m);
        },
      });
    };
    hint.addEventListener("click", () => {
      if (!w) return;
      w.showOutline();
      setTimeout(() => { if (gen === advGen) w.hideOutline(); }, 1600);
    });
    redo.addEventListener("click", () => { mistakes = 0; start(); });
    start();
    if (!w) fb("写字板加载失败", "gentle");
    return w;
  }

  function renderWrite(host, it) {
    const w = wordById(it.id);
    host.appendChild(el("p", "hint", "请写出橙色的易错字。写的时候可以看拼音。"));
    host.appendChild(el("div", "zh-cc-py", w.py));
    const big = el("div", "rv-big");
    big.innerHTML = highlightWord(w.w, w.wrongChars);
    host.appendChild(big);
    host.appendChild(el("p", "rv-tip", w.tip));
    const hear = el("button", "speak", "🔊 听词语");
    hear.type = "button";
    hear.addEventListener("click", () => speakZh(w.w));
    host.appendChild(hear);
    const label = el("p", "hint", "");
    host.appendChild(label);
    const padHost = el("div", "");
    host.appendChild(padHost);
    const chars = w.wrongChars.slice();
    let i = 0;
    let bad = 0;
    const step = () => {
      if (i >= chars.length) {
        if (!S || S.locked) return;
        S.locked = true;
        S.answered++;
        const ok = bad === 0;
        if (ok) S.correct++;
        mark(w.id, ok);
        fb(ok ? "易错字写好啦！" : "写完啦，有的字还要再练练～", ok ? "good" : "gentle");
        if (ok) afterOk(w.w);
        else setTimeout(next, 1100);
        return;
      }
      label.textContent = `请写：「${chars[i]}」`;
      padHost.innerHTML = "";
      quizChar(padHost, chars[i], (m) => {
        if (m > WRITE_OK) bad++;
        i++;
        setTimeout(step, 350);
      });
    };
    speakZh(w.w);
    step();
  }

  function renderDict(host, it) {
    const w = wordById(it.id);
    host.appendChild(el("p", "hint", "听写：听词语，把每个字写在格子里。"));
    const row = el("div", "dictation-hint-row");
    const hear = el("button", "speak", "🔊 再听一遍");
    hear.type = "button";
    hear.addEventListener("click", () => speakZh([w.w, w.w]));
    row.appendChild(hear);
    host.appendChild(row);
    const cells = el("div", "zh-tx-row");
    const chars = Array.from(w.w);
    const cellEls = chars.map(() => {
      const c = el("div", "zh-tx-cell", "");
      cells.appendChild(c);
      return c;
    });
    host.appendChild(cells);
    const padHost = el("div", "");
    host.appendChild(padHost);
    let i = 0;
    let bad = 0;
    const step = () => {
      cellEls.forEach((c, k) => c.classList.toggle("current", k === i));
      if (i >= chars.length) {
        if (!S || S.locked) return;
        S.locked = true;
        S.answered++;
        const ok = bad === 0;
        if (ok) S.correct++;
        mark(w.id, ok);
        fb(ok ? `「${w.w}」写好啦！` : `「${w.w}」写完啦，再看一眼易错字～`, ok ? "good" : "gentle");
        host.appendChild(el("p", "rv-tip", w.tip));
        if (ok) afterOk(w.w);
        else setTimeout(next, 1200);
        return;
      }
      padHost.innerHTML = "";
      quizChar(padHost, chars[i], (m) => {
        cellEls[i].textContent = chars[i];
        cellEls[i].classList.add(m <= WRITE_OK ? "ok" : "soft");
        if (m > WRITE_OK) bad++;
        i++;
        setTimeout(step, 300);
      });
    };
    speakZh([w.w, w.w]);
    step();
  }

  function renderChoice(host, it) {
    const w = wordById(it.id);
    const target = w.wrongChars[0];
    host.appendChild(el("p", "hint", "听一听，选出词语里写对的那个字。"));
    host.appendChild(el("div", "zh-cc-py", w.py));
    const blanked = Array.from(w.w).map((ch) => ch === target ? "？" : ch).join("");
    host.appendChild(el("div", "rv-big", blanked));
    const hear = el("button", "speak", "🔊 再听一遍");
    hear.type = "button";
    hear.addEventListener("click", () => speakZh(w.w));
    host.appendChild(hear);
    const pool = [];
    const add = (ch) => { if (ch && ch !== target && pool.indexOf(ch) < 0 && pool.length < 3) pool.push(ch); };
    // confusion chars from the tip / wrote text
    Array.from(w.wrote || "").forEach((ch) => { if (/[\u4e00-\u9fff]/.test(ch)) add(ch); });
    DATA.words.forEach((x) => Array.from(x.w).forEach(add));
    const opts = shuffle([target].concat(pool.slice(0, 3)));
    const g = el("div", "choices zh-choices char-choices");
    opts.forEach((o) => {
      const b = el("button", "choice", o);
      b.type = "button";
      b.addEventListener("click", () => {
        if (!S || S.locked) return;
        S.locked = true;
        S.answered++;
        const ok = o === target;
        Array.from(g.children).forEach((x) => {
          x.disabled = true;
          if (x.textContent === target) x.classList.add("correct");
        });
        if (ok) {
          S.correct++;
          b.classList.add("correct");
          mark(w.id, true);
          fb("选对啦！", "good");
          afterOk(w.w);
        } else {
          b.classList.add("wrong-soft");
          mark(w.id, false);
          fb("再看一看：正确的是「" + target + "」", "gentle");
          host.appendChild(el("p", "rv-tip", w.tip));
          setTimeout(next, 1400);
        }
      });
      g.appendChild(b);
    });
    host.appendChild(g);
    speakZh(w.w);
  }

  function renderPoem(host, it) {
    const p = it.poem;
    const ln = p.line;
    host.appendChild(el("p", "hint", p.poem.title + " · 把空着的字写出来"));
    host.appendChild(el("div", "rv-poem-title", p.poem.author));
    const line = el("div", "rv-poem-big");
    const blanks = ln.blanks.slice();
    let html = "";
    Array.from(ln.text).forEach((ch) => {
      const isHan = /[\u4e00-\u9fff]/.test(ch);
      if (ln.whole && isHan) html += `<span class="rv-blank">＿</span>`;
      else if (!ln.whole && blanks.indexOf(ch) >= 0) html += `<span class="rv-blank">＿</span>`;
      else html += esc(ch);
    });
    line.innerHTML = html;
    host.appendChild(line);
    if (ln.wrote) host.appendChild(el("p", "muted small", "上次：" + ln.wrote));
    host.appendChild(el("p", "rv-tip", ln.tip));
    const hear = el("button", "speak", "🔊 听这一句");
    hear.type = "button";
    hear.addEventListener("click", () => speakZh(ln.text));
    host.appendChild(hear);

    const targets = ln.whole ? Array.from(ln.text).filter((ch) => /[\u4e00-\u9fff]/.test(ch)) : blanks.slice();
    const label = el("p", "hint", "");
    host.appendChild(label);
    const padHost = el("div", "");
    host.appendChild(padHost);
    let i = 0;
    let bad = 0;
    const blankEls = Array.from(line.querySelectorAll(".rv-blank"));
    const step = () => {
      if (i >= targets.length) {
        if (!S || S.locked) return;
        S.locked = true;
        S.answered++;
        const ok = bad === 0;
        if (ok) S.correct++;
        mark(p.id, ok);
        fb(ok ? "这句写好啦！" : "写完啦，看看正确的句子～", ok ? "good" : "gentle");
        line.textContent = ln.text;
        if (ok) afterOk(ln.text);
        else setTimeout(next, 1200);
        return;
      }
      label.textContent = "请写出这个字";
      padHost.innerHTML = "";
      quizChar(padHost, targets[i], (m) => {
        if (blankEls[i]) blankEls[i].textContent = targets[i];
        if (m > WRITE_OK) bad++;
        i++;
        setTimeout(step, 300);
      });
    };
    speakZh(ln.text.replace(/[，。]/g, ""));
    step();
  }

  function finish() {
    const total = S.items.length;
    const correct = S.correct;
    const answered = S.answered || total;
    update((h) => {
      h.history = [{ at: Date.now(), mode: S.mode, filter, correct, total: answered }].concat(h.history || []).slice(0, 30);
    });
    const host = $("#rv-root");
    host.innerHTML = "";
    const card = el("div", "card score-card");
    card.style.textAlign = "center";
    card.appendChild(el("div", "cele", correct === answered ? "🎊" : "🌱"));
    card.appendChild(el("h2", "", "这一小关练完啦！"));
    card.appendChild(el("div", "score-big", `${correct} / ${answered}`));
    card.appendChild(el("p", "muted", "掌握的题目会标成「已掌握」。还没掌握的，下次会先出现。"));
    const row = el("div", "action-row");
    const again = el("button", "", "再练一关");
    const hub = el("button", "secondary", "回专项首页");
    again.type = hub.type = "button";
    const mode = S.mode;
    again.addEventListener("click", () => startMode(mode));
    hub.addEventListener("click", renderHub);
    row.appendChild(again);
    row.appendChild(hub);
    card.appendChild(row);
    host.appendChild(card);
    S = null;
    setStatus("Alex · 专项复习完成");
  }

  function leave() {
    advGen++;
    S = null;
    activeWriter = null;
    try { speechSynthesis.cancel(); } catch (e) {}
  }

  function openHub() {
    const def = V.PROFILE_DEFS.find((p) => p.id === "alex");
    if (!def) return;
    if (V.getActiveProfileId() !== "alex") {
      // select Alex first
      const chip = $("#btn-profile-chip");
      V.setSubjectUI("zh");
    }
    load().then(() => {
      V.setSubjectUI("zh");
      renderHub();
    }).catch((e) => {
      console.error(e);
      setStatus("专项复习加载失败");
    });
  }

  function openDirect() {
    // hash route: Alex → 语文 → 专项复习
    const fromHash = hashFilter();
    if (fromHash) {
      filter = fromHash;
      hashLock = true;
    }
    if (typeof V.selectProfile === "function" && V.getActiveProfileId() !== "alex") {
      V.selectProfile("alex");
    }
    if (fromHash) update((h) => { h.filter = fromHash; });
    const def = V.PROFILE_DEFS.find((p) => p.id === "alex");
    V.setSubjectUI("zh");
    const chip = $("#btn-profile-chip");
    if (chip && def) {
      chip.hidden = false;
      chip.innerHTML = def.avatar
        ? `<img class="profile-chip-av" src="${def.avatar}" alt=""/>${esc(def.name)} ▾`
        : `${esc(def.name)} ▾`;
    }
    const after = () => load().then(() => renderHub()).catch((e) => {
      console.error(e);
      setStatus("专项复习加载失败");
    });
    if (window.__zh && window.__zh.enter && def) {
      Promise.resolve(window.__zh.enter(def)).then(after);
    } else after();
  }

  function bindEntries() {
    const go = (e) => {
      if (e) e.preventDefault();
      openFromUi();
    };
    ["btn-zh-dictation-review", "btn-subject-review"].forEach((id) => {
      const b = $("#" + id);
      if (b) b.addEventListener("click", go);
    });
  }
  function openFromUi() {
    if (V.getActiveProfileId() !== "alex") return;
    load().then(() => {
      if (window.__zh && window.__zh.leave) window.__zh.leave();
      V.setSubjectUI("zh");
      renderHub();
    });
  }

  function syncSubjectEntry() {
    const alex = V.getActiveProfileId() === "alex";
    ["btn-subject-review", "btn-zh-dictation-review"].forEach((id) => {
      const b = $("#" + id);
      if (b) b.hidden = !alex;
    });
  }

  let booted = false;
  function bootReview() {
    if (booted) return;
    booted = true;
    bindEntries();
    syncSubjectEntry();
    if (wantsHash()) openDirect();
  }
  document.addEventListener("DOMContentLoaded", bootReview);
  if (document.readyState !== "loading") bootReview();
  window.addEventListener("hashchange", () => {
    if (wantsHash()) openDirect();
  });

  window.__dictationReview = {
    wantsHash,
    openDirect,
    openHub: openFromUi,
    leave,
    syncSubjectEntry,
    renderHub,
    _store: store,
    _data: () => DATA,
    _state: () => S,
    _writer: () => activeWriter,
    _mark: mark,
    _filter: (f) => { filter = f; },
  };
})();
