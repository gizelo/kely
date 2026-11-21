// Runs inside the rendered page: auto-fits slots, then measures what the deterministic checks need.
(() => {
  const STEP = 2;
  const SAFE_INSET = 56;

  const num = (el, prop) => parseFloat(getComputedStyle(el).getPropertyValue(prop));
  const lineHeight = (el) => parseFloat(getComputedStyle(el).lineHeight);
  const lines = (el) => {
    const s = getComputedStyle(el);
    const content = el.getBoundingClientRect().height - parseFloat(s.paddingTop) - parseFloat(s.paddingBottom) - parseFloat(s.borderTopWidth) - parseFloat(s.borderBottomWidth);
    return Math.round(content / lineHeight(el));
  };
  const widthOverflow = (el) => el.scrollWidth - el.clientWidth;
  const setSize = (els, size) => els.forEach((el) => { el.style.fontSize = `${size}px`; });

  function groupsOf(slide) {
    const groups = new Map();
    for (const el of slide.querySelectorAll(".slot")) {
      const key = el.dataset.group || el.dataset.slot;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(el);
    }
    return [...groups.entries()].map(([key, els]) => ({
      key,
      els,
      max: num(els[0], "--fit-max"),
      min: num(els[0], "--fit-min"),
      size: num(els[0], "--fit-max"),
    }));
  }

  const groupBad = (g) => g.els.some((el) => lines(el) > Number(el.dataset.lines) || widthOverflow(el) > 1);
  // Compares layout boxes rather than scrollHeight: tight display line-heights let glyph ink spill past the
  // line box, which scrollHeight counts as overflow even though nothing collides.
  const regionOverflow = (slide) => {
    const body = slide.querySelector(".body").getBoundingClientRect();
    let over = 0;
    for (const el of slide.querySelectorAll(".body > *, .body .slot, .body .item, .body .frame, .body .action, .body .chart")) {
      const r = el.getBoundingClientRect();
      over = Math.max(over, r.bottom - body.bottom, body.top - r.top);
    }
    return Math.round(over);
  };

  function shrinkToFit(g) {
    g.size = g.max;
    setSize(g.els, g.size);
    while (g.size - STEP >= g.min && groupBad(g)) {
      g.size -= STEP;
      setSize(g.els, g.size);
    }
    return { size: g.size, bad: groupBad(g) };
  }

  // Text is set without automatic hyphenation whenever it fits that way: short social copy reads worse with
  // hyphens than at a slightly smaller size. Automatic hyphenation is the fallback for words wider than the column.
  function fitGroup(g) {
    g.els.forEach((el) => { el.style.hyphens = "manual"; });
    const manual = shrinkToFit(g);
    if (!manual.bad) return manual;
    g.els.forEach((el) => { el.style.hyphens = ""; });
    return shrinkToFit(g);
  }

  function fitSlide(slide) {
    const groups = groupsOf(slide);
    for (const g of groups) fitGroup(g);
    // Shrink whichever group still has the most headroom until the content region stops overflowing.
    let guard = 400;
    while (regionOverflow(slide) > 1 && guard-- > 0) {
      const candidates = groups.filter((g) => g.size - STEP >= g.min && g.max > g.min);
      if (!candidates.length) break;
      candidates.sort((a, b) => (b.size - b.min) / (b.max - b.min) - (a.size - a.min) / (a.max - a.min));
      const g = candidates[0];
      g.size -= STEP;
      setSize(g.els, g.size);
    }
    return groups;
  }

  function lastLineWords(el) {
    const words = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const re = /\S+/g;
      let m;
      while ((m = re.exec(node.textContent))) {
        const range = document.createRange();
        range.setStart(node, m.index);
        range.setEnd(node, m.index + m[0].length);
        const rects = range.getClientRects();
        if (rects.length) words.push({ text: m[0], top: Math.round(rects[rects.length - 1].top), split: rects.length > 1 });
      }
    }
    if (words.length < 2) return { count: words.length, total: words.length };
    const lastTop = words[words.length - 1].top;
    const onLast = words.filter((w) => Math.abs(w.top - lastTop) < 4);
    return { count: onLast.length, total: words.length, word: onLast.map((w) => w.text).join(" "), hyphenated: words.filter((w) => w.split).map((w) => w.text) };
  }

  // A screenshot is shown whole: its window is sized to the image's own aspect inside the frame, never cropped.
  function fitWindows(slide) {
    for (const frame of slide.querySelectorAll('.frame[data-treatment="screenshot"]')) {
      const img = frame.querySelector("img");
      const view = frame.querySelector(".window-view");
      const bar = frame.querySelector(".window-bar");
      if (!img || !view || !img.naturalWidth || !img.naturalHeight) continue;
      // Tall screenshots are phone screens: a phone body instead of a browser window.
      if (img.naturalHeight / img.naturalWidth > 1.3) frame.dataset.device = "phone";
      const s = getComputedStyle(frame);
      const win = frame.querySelector(".window");
      const ws = getComputedStyle(win);
      const border = parseFloat(ws.borderLeftWidth) + parseFloat(ws.borderRightWidth);
      const availW = frame.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight) - border;
      const availH = frame.clientHeight - parseFloat(s.paddingTop) - parseFloat(s.paddingBottom) - border - (bar ? bar.getBoundingClientRect().height : 0);
      const aspect = img.naturalWidth / img.naturalHeight;
      const width = Math.max(0, Math.min(availW, availH * aspect));
      win.style.width = `${Math.floor(width + border)}px`;
      view.style.height = `${Math.floor(width / aspect)}px`;
    }
  }

  function measure(slide) {
    const box = slide.getBoundingClientRect();
    const rel = (r) => ({ x: r.left - box.left, y: r.top - box.top, w: r.width, h: r.height });
    const groups = fitSlide(slide);
    fitWindows(slide);
    const look = [...slide.classList].find((name) => name.startsWith("look-"))?.slice(5);
    if (slide.__kelyArt && window.__kelyArt) {
      window.__kelyArt.drawChart(slide, slide.__kelyArt, look);
      window.__kelyArt.drawMotif(slide, slide.__kelyArt, look);
    }
    const slots = [...slide.querySelectorAll(".slot")].map((el) => {
      const g = groups.find((x) => x.els.includes(el));
      const tail = lastLineWords(el);
      const maxLines = Number(el.dataset.lines);
      return {
        slot: el.dataset.slot,
        size: g.size,
        min: g.min,
        max: g.max,
        atMin: g.max > g.min && g.size <= g.min,
        lines: lines(el),
        maxLines,
        overflowLines: lines(el) > maxLines,
        overflowWidthPx: Math.max(0, widthOverflow(el)),
        widow: tail.total > 3 && tail.count === 1 && [...tail.word].length <= 6 ? tail.word : null,
        hyphenated: tail.hyphenated ?? [],
      };
    });
    const safe = [...slide.querySelectorAll("[data-safe]")].flatMap((el) => {
      const r = rel(el.getBoundingClientRect());
      const bad = r.x < SAFE_INSET - 0.5 || r.y < SAFE_INSET - 0.5 || r.x + r.w > box.width - SAFE_INSET + 0.5 || r.y + r.h > box.height - SAFE_INSET + 0.5;
      return bad ? [{ element: el.dataset.slot || el.className, rect: r }] : [];
    });
    const texts = [...slide.querySelectorAll(".slot, .pager, .handle, .next, .wordmark, .marker")].map((el) => {
      const s = getComputedStyle(el);
      // Glyph line boxes, not the element box: a marker's box includes the corners outside its filled circle.
      const range = document.createRange();
      range.selectNodeContents(el);
      const rects = [...range.getClientRects()].map(rel).filter((r) => r.w > 0 && r.h > 0);
      return { element: el.dataset.slot || el.className, color: s.color, fontSize: parseFloat(s.fontSize), fontWeight: Number(s.fontWeight), rects };
    });
    // Icons are graphics: WCAG 1.4.11 asks 3:1 against what is under them, sampled from their own box.
    for (const icon of slide.querySelectorAll(".body .icon")) {
      const r = rel(icon.getBoundingClientRect());
      if (r.w > 0 && r.h > 0) texts.push({ element: "icon", color: getComputedStyle(icon).color, fontSize: 0, fontWeight: 0, graphic: true, rects: [r] });
    }
    return { slots, regionOverflowPx: regionOverflow(slide), safe, texts };
  }

  // Every model- or user-supplied string reaches the page through this function and only as textContent or an
  // attribute value, so markup in the text stays text.
  window.__kelyFill = (data) => {
    document.querySelectorAll(".slide").forEach((slide, index) => {
      const values = data.slides[index];
      for (const el of slide.querySelectorAll("[data-slot]")) el.textContent = values.slots[el.dataset.slot] ?? "";
      for (const el of slide.querySelectorAll(".pager")) el.textContent = values.pager;
      for (const el of slide.querySelectorAll(".handle")) el.textContent = data.handle;
      for (const el of slide.querySelectorAll(".wordmark")) el.textContent = data.wordmark;
      for (const el of slide.querySelectorAll(".logo img, .logo-mask")) el.setAttribute("aria-label", data.wordmark);
      slide.__kelyArt = values.art;
      const img = slide.querySelector(".frame img");
      if (img) {
        img.setAttribute("alt", values.alt ?? "");
        if (values.focus) img.style.objectPosition = values.focus;
      }
    });
  };

  window.__kelyMeasure = () => [...document.querySelectorAll(".slide")].map((slide) => ({
    ...measure(slide),
    text: Object.fromEntries([...slide.querySelectorAll("[data-slot]")].map((el) => [el.dataset.slot, el.textContent])),
    elements: slide.querySelectorAll("*").length,
  }));
  window.__kelyFontsReport = (families) =>
    Promise.all(families.map((f) => document.fonts.load(`32px "${f}"`).then((faces) => ({ family: f, loaded: faces.length > 0 }), () => ({ family: f, loaded: false }))));
})();
