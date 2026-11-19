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
    for (const el of slide.querySelectorAll(".body > *, .body .slot, .body .item, .body .frame, .body .action")) {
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

  function measure(slide) {
    const box = slide.getBoundingClientRect();
    const rel = (r) => ({ x: r.left - box.left, y: r.top - box.top, w: r.width, h: r.height });
    const groups = fitSlide(slide);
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
      const rects = [...el.getClientRects()].map(rel).filter((r) => r.w > 0 && r.h > 0);
      return { element: el.dataset.slot || el.className, color: s.color, fontSize: parseFloat(s.fontSize), fontWeight: Number(s.fontWeight), rects };
    });
    return { slots, regionOverflowPx: regionOverflow(slide), safe, texts };
  }

  window.__kelyMeasure = () => [...document.querySelectorAll(".slide")].map(measure);
  window.__kelyFontsReport = (families) =>
    Promise.all(families.map((f) => document.fonts.load(`32px "${f}"`).then((faces) => ({ family: f, loaded: faces.length > 0 }), () => ({ family: f, loaded: false }))));
})();
