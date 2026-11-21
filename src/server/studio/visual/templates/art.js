// Runs inside the rendered page before page.js: draws the code-made graphics. Every value here is a number or a
// fixed token chosen by code; no model or user text reaches these SVG strings.
(() => {
  const r1 = (value) => Math.round(value * 10) / 10;

  function random(seed) {
    let state = seed >>> 0;
    return () => {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const svg = (w, h, body) => `<svg viewBox="0 0 ${r1(w)} ${r1(h)}" width="${r1(w)}" height="${r1(h)}" xmlns="http://www.w3.org/2000/svg">${body}</svg>`;
  const rect = (x, y, w, h, cls, rx = 0) => `<rect class="${cls}" x="${r1(x)}" y="${r1(y)}" width="${r1(Math.max(0, w))}" height="${r1(Math.max(0, h))}"${rx ? ` rx="${r1(rx)}"` : ""}/>`;
  const circle = (cx, cy, r, cls) => `<circle class="${cls}" cx="${r1(cx)}" cy="${r1(cy)}" r="${r1(r)}"/>`;
  const line = (x1, y1, x2, y2, cls) => `<line class="${cls}" x1="${r1(x1)}" y1="${r1(y1)}" x2="${r1(x2)}" y2="${r1(y2)}"/>`;
  const path = (d, cls) => `<path class="${cls}" d="${d}"/>`;

  // ---------- Editorial: hairlines, one accent ----------
  const editorial = {
    rise(w, h, rand) {
      const n = 7 + Math.floor(rand() * 5);
      const curve = 1.2 + rand() * 0.7;
      const step = w / (n - 1);
      let out = "";
      for (let i = 0; i < n; i++) {
        const top = h - h * (0.16 + 0.84 * Math.pow(i / (n - 1), curve));
        out += line(i * step || 1.5, h, i * step || 1.5, top, i === n - 1 ? "s-accent hair-bold" : "s-rule hair");
      }
      return out + circle(w - 1.5, h - h * 1 + 14, 14, "f-accent");
    },
    flow(w, h, rand) {
      let out = "";
      const n = 8;
      const lift = h * (0.25 + rand() * 0.2);
      for (let i = 0; i < n; i++) {
        const y = h * 0.12 + (i * (h * 0.76)) / (n - 1);
        out += path(`M0 ${r1(y + lift)} C ${r1(w * 0.35)} ${r1(y + lift)}, ${r1(w * 0.55)} ${r1(y - lift)}, ${r1(w)} ${r1(y - lift)}`, i === 3 ? "s-accent hair-bold" : "s-rule hair");
      }
      return out;
    },
    grid(w, h, rand) {
      const gap = 40;
      const cols = Math.floor(w / gap);
      const rows = Math.floor(h / gap);
      const ox = (w - (cols - 1) * gap) / 2;
      const oy = (h - (rows - 1) * gap) / 2;
      let out = "";
      for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) out += circle(ox + c * gap, oy + r * gap, 2.5, "f-rule");
      const c = Math.floor(cols * (0.55 + rand() * 0.35));
      const r = Math.floor(rows * (0.2 + rand() * 0.6));
      return out + circle(ox + c * gap, oy + r * gap, Math.min(110, h * 0.32), "s-accent hair") + circle(ox + c * gap, oy + r * gap, 16, "f-accent");
    },
    orbit(w, h, rand) {
      const R = Math.min(w * 0.5, h * 0.62);
      const cx = w - R * 0.62;
      const cy = h / 2;
      let out = "";
      for (let k = 1; k <= 5; k++) out += circle(cx, cy, (R * k) / 5, "s-rule hair");
      const angle = Math.PI * (0.85 + rand() * 0.4);
      return out + circle(cx + Math.cos(angle) * R * 0.8, cy + Math.sin(angle) * R * 0.8, 16, "f-accent");
    },
    spark(w, h, rand) {
      const cx = w * (0.7 + rand() * 0.12);
      const cy = h * 0.55;
      const L = Math.min(w * 0.45, h * 0.48);
      let out = "";
      const n = 24;
      for (let i = 0; i < n; i++) {
        const a = (Math.PI * 2 * i) / n;
        const inner = L * 0.18;
        const outer = i % 2 ? L * 0.62 : L;
        out += line(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner, cx + Math.cos(a) * outer, cy + Math.sin(a) * outer, i % 6 === 0 ? "s-accent hair-bold" : "s-rule hair");
      }
      return out + circle(cx, cy, 12, "f-accent");
    },
  };

  // ---------- Index: a modular grid of cells ----------
  function cells(w, h, size) {
    const gap = Math.round(size * 0.16);
    const cols = Math.max(1, Math.floor((w + gap) / (size + gap)));
    const rows = Math.max(1, Math.floor((h + gap) / (size + gap)));
    const ox = w - cols * (size + gap) + gap;
    const oy = (h - (rows * (size + gap) - gap)) / 2;
    return { cols, rows, at: (c, r, cls) => rect(ox + c * (size + gap), oy + r * (size + gap), size, size, cls) };
  }
  const index = {
    rise(w, h) {
      const g = cells(w, h, 52);
      let out = "";
      for (let c = 0; c < g.cols; c++) {
        const filled = Math.max(1, Math.round(((c + 1) / g.cols) * g.rows));
        for (let r = 0; r < g.rows; r++) {
          const fromBottom = g.rows - 1 - r;
          out += g.at(c, r, fromBottom === filled - 1 ? "f-fill" : fromBottom < filled ? "f-tint" : "s-rule cell");
        }
      }
      return out;
    },
    flow(w, h) {
      const g = cells(w, h, 52);
      let out = "";
      for (let c = 0; c < g.cols; c++) for (let r = 0; r < g.rows; r++) {
        const d = c - r * 1.6 - (g.cols - g.rows * 1.6) / 2;
        out += g.at(c, r, Math.abs(d) < 0.9 ? "f-fill" : Math.abs(d) < 2.2 ? "f-tint" : "s-rule cell");
      }
      return out;
    },
    grid(w, h, rand) {
      const g = cells(w, h, 52);
      let out = "";
      const ink = Math.floor(rand() * g.cols * g.rows);
      for (let i = 0; i < g.cols * g.rows; i++) {
        const roll = rand();
        out += g.at(i % g.cols, Math.floor(i / g.cols), i === ink ? "f-ink" : roll < 0.14 ? "f-fill" : "s-rule cell");
      }
      return out;
    },
    orbit(w, h) {
      const g = cells(w, h, 40);
      const cx = g.cols - Math.min(g.cols, g.rows) / 2 - 0.5;
      const cy = (g.rows - 1) / 2;
      const R = Math.min(g.cols, g.rows) / 2 - 0.2;
      let out = "";
      for (let c = 0; c < g.cols; c++) for (let r = 0; r < g.rows; r++) {
        const d = Math.hypot(c - cx, r - cy);
        out += g.at(c, r, d <= 0.8 ? "f-ink" : Math.abs(d - R) < 0.62 ? "f-fill" : d < R ? "s-rule cell" : "none");
      }
      return out;
    },
    spark(w, h) {
      const g = cells(w, h, 40);
      const cx = g.cols - Math.min(g.cols, g.rows) / 2 - 0.5;
      const cy = (g.rows - 1) / 2;
      const R = Math.min(g.cols, g.rows) / 2;
      let out = "";
      for (let c = 0; c < g.cols; c++) for (let r = 0; r < g.rows; r++) {
        const dx = c - cx;
        const dy = r - cy;
        const ray = Math.abs(dx) < 0.6 || Math.abs(dy) < 0.6 || Math.abs(Math.abs(dx) - Math.abs(dy)) < 0.6;
        const d = Math.hypot(dx, dy);
        out += g.at(c, r, d < 0.8 ? "f-ink" : ray && d < R ? "f-fill" : "none");
      }
      return out;
    },
  };

  // ---------- Block: big rounded shapes that bleed off the right edge ----------
  const block = {
    rise(w, h, rand) {
      const n = 3 + Math.floor(rand() * 3);
      const bw = Math.min(150, w / 6.2);
      const gap = bw * 0.32;
      const x0 = w - n * (bw + gap) + gap * 0.2;
      let out = "";
      for (let i = 0; i < n; i++) {
        const bh = h * (0.34 + (0.66 * i) / (n - 1));
        out += rect(x0 + i * (bw + gap), h - bh, bw, bh + bw, i === n - 1 ? "f-fill" : "f-tint", bw / 2);
      }
      return out;
    },
    flow(w, h, rand) {
      const sw = Math.min(150, h * 0.3);
      const y = h / 2;
      const a = (h * 0.5 - sw / 2) * (rand() < 0.5 ? 1 : -1);
      return path(`M${r1(w * 0.18)} ${r1(y + a)} C ${r1(w * 0.42)} ${r1(y + a)}, ${r1(w * 0.46)} ${r1(y - a)}, ${r1(w * 0.7)} ${r1(y - a)} S ${r1(w * 0.98)} ${r1(y + a)}, ${r1(w + sw * 2)} ${r1(y + a)}`, "s-fill-thick") .replace("/>", ` style="stroke-width:${r1(sw)}px"/>`);
    },
    grid(w, h, rand) {
      const size = Math.min(h / 2.15, w / 2.8);
      const gap = size * 0.14;
      const cols = Math.ceil(w / (size + gap)) + 1;
      const rows = 2;
      const x0 = w - Math.floor(w / (size + gap)) * (size + gap) - size * 0.4;
      const y0 = (h - (rows * size + gap)) / 2;
      const pick = Math.floor(rand() * 3);
      let out = "";
      for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) out += rect(x0 + c * (size + gap), y0 + r * (size + gap), size, size, c === cols - 3 + (pick % 2) && r === (pick > 1 ? 1 : 0) ? "f-fill" : "f-tint", size * 0.22);
      return out;
    },
    orbit(w, h, rand) {
      const R = Math.min(h * 0.5, w * 0.42);
      const cx = w - R * 0.55;
      const cy = h / 2;
      const dy = (rand() - 0.5) * R * 0.5;
      return circle(cx, cy, R, "f-tint") + `<circle class="s-fill-ring" cx="${r1(cx - R * 0.9)}" cy="${r1(cy + dy)}" r="${r1(R * 0.62)}" style="stroke-width:${r1(R * 0.13)}px"/>` + circle(cx - R * 0.9, cy + dy, R * 0.16, "f-fill");
    },
    spark(w, h, rand) {
      const R = Math.min(h * 0.5, w * 0.36);
      const cx = w - R * (1.05 + rand() * 0.6);
      const cy = h / 2;
      const k = 0.2;
      const star = `M${r1(cx)} ${r1(cy - R)} Q ${r1(cx + R * k)} ${r1(cy - R * k)} ${r1(cx + R)} ${r1(cy)} Q ${r1(cx + R * k)} ${r1(cy + R * k)} ${r1(cx)} ${r1(cy + R)} Q ${r1(cx - R * k)} ${r1(cy + R * k)} ${r1(cx - R)} ${r1(cy)} Q ${r1(cx - R * k)} ${r1(cy - R * k)} ${r1(cx)} ${r1(cy - R)} Z`;
      return path(star, "f-fill") + circle(cx + R * 0.95, cy - R * 0.62, R * 0.2, "f-tint") + circle(cx - R * 0.9, cy + R * 0.7, R * 0.11, "f-tint");
    },
  };

  const MOTIFS = { editorial, index, block };

  /** Draws the post's motif into the largest empty band of the slide body; hides it when no band is large enough. */
  function drawMotif(slide, art, look) {
    const layer = slide.querySelector(".art");
    if (!layer || getComputedStyle(layer).display === "none") return;
    const box = slide.getBoundingClientRect();
    const body = slide.querySelector(".body").getBoundingClientRect();
    const style = getComputedStyle(layer);
    const gap = parseFloat(style.getPropertyValue("--art-gap")) || 48;
    const minHeight = parseFloat(style.getPropertyValue("--art-min")) || 200;
    const maxHeight = parseFloat(style.getPropertyValue("--art-max")) || 640;
    const spans = [...slide.querySelectorAll(".body .slot, .body .action, .body .frame, .body .chart, .body .item")]
      .map((el) => el.getBoundingClientRect())
      .filter((r) => r.height > 0)
      .map((r) => [r.top - gap, r.bottom + gap])
      .sort((a, b) => a[0] - b[0]);
    let best = null;
    let cursor = body.top;
    const consider = (top, bottom) => { if (bottom - top > (best ? best[1] - best[0] : 0)) best = [top, bottom]; };
    for (const [top, bottom] of spans) {
      if (top > cursor) consider(cursor, top);
      cursor = Math.max(cursor, bottom);
    }
    consider(cursor, body.bottom);
    if (!best || best[1] - best[0] < minHeight) { layer.style.display = "none"; return; }
    const height = Math.min(maxHeight, best[1] - best[0]);
    const top = best[0] + (best[1] - best[0] - height) / 2 - box.top;
    const pad = parseFloat(getComputedStyle(slide).paddingLeft);
    const left = pad;
    const right = style.getPropertyValue("--art-bleed").trim() === "right" ? box.width : box.width - pad;
    layer.style.left = `${left}px`;
    layer.style.top = `${top}px`;
    layer.style.width = `${right - left}px`;
    layer.style.height = `${height}px`;
    const draw = (MOTIFS[look] || editorial)[art.motif] || editorial.grid;
    const w = right - left;
    const drawn = draw(w, height, random(art.seed));
    // The closing slide echoes the cover's motif smaller and further in, so the two bookends never match exactly.
    const echo = slide.dataset.archetype === "cta" && slide.dataset.total !== "1";
    layer.innerHTML = svg(w, height, echo ? `<g transform="translate(${r1(w * 0.08)} ${r1(height * 0.16)}) scale(0.72)">${drawn}</g>` : drawn);
  }

  /** Fills the in-flow chart box under the figures; hides the chart when the box is too small to read. */
  function drawChart(slide, art, look) {
    const holder = slide.querySelector(".chart");
    if (!holder || !art.chart) return;
    const box = holder.getBoundingClientRect();
    const minHeight = parseFloat(getComputedStyle(holder).getPropertyValue("--chart-min")) || 96;
    if (box.height < minHeight || box.width < 200) { holder.style.visibility = "hidden"; return; }
    const w = box.width;
    const h = Math.min(box.height, parseFloat(getComputedStyle(holder).getPropertyValue("--chart-max")) || 420);
    const y0 = art.chart.type === "compare" ? box.height - h : (box.height - h) / 2;
    const { type, values } = art.chart;
    let out = "";
    if (type === "share") {
      const p = Math.max(0, Math.min(100, values[0])) / 100;
      if (look === "index") {
        const c = Math.min(h / 10.6, w / 16, 40);
        const g = c * 0.18;
        for (let i = 0; i < 100; i++) out += rect((i % 10) * (c + g), y0 + Math.floor(i / 10) * (c + g), c, c, i < Math.round(p * 100) ? "f-fill" : "s-rule cell");
      } else if (look === "block") {
        const d = Math.min(h, w * 0.55, 440);
        const sw = d * 0.17;
        const r = (d - sw) / 2;
        const cx = d / 2;
        const cy = y0 + h / 2;
        const a = Math.PI * 2 * Math.min(p, 0.9999) - Math.PI / 2;
        const large = p > 0.5 ? 1 : 0;
        out += `<circle class="s-tint-thick" cx="${r1(cx)}" cy="${r1(cy)}" r="${r1(r)}" style="stroke-width:${r1(sw)}px"/>`;
        out += `<path class="s-fill-thick" d="M${r1(cx)} ${r1(cy - r)} A ${r1(r)} ${r1(r)} 0 ${large} 1 ${r1(cx + Math.cos(a) * r)} ${r1(cy + Math.sin(a) * r)}" style="stroke-width:${r1(sw)}px"/>`;
      } else {
        const y = y0 + h / 2;
        out += line(0, y, w, y, "s-rule hair");
        for (let i = 0; i <= 10; i++) out += line((w * i) / 10 || 1, y - (i % 5 ? 10 : 22), (w * i) / 10 || 1, y + (i % 5 ? 10 : 22), "s-rule hair");
        out += rect(0, y - 12, w * p, 24, "f-accent");
      }
    } else {
      const [a, b] = values;
      const max = art.chart.max;
      const stats = [...slide.querySelectorAll(".stat")].map((el) => el.getBoundingClientRect());
      if (look === "index" || stats.length < 2) {
        const bh = Math.min(64, h / 2 - 18);
        const top = y0 + (h - 2 * bh - 28) / 2;
        out += rect(0, top, (w * a) / max, bh, "f-fill") + rect(1.5, top + bh + 28, Math.max(3, (w * b) / max - 3), bh - 3, "s-ink-box");
      } else {
        [a, b].forEach((value, i) => {
          const col = stats[i];
          const bw = Math.min(col.width * 0.5, look === "block" ? 220 : 120);
          const bh = Math.max(6, ((h - 12) * value) / max);
          const x = col.left - box.left;
          out += rect(x, y0 + h - bh, bw, bh + (look === "block" ? bw / 2 : 0), i === 0 ? (look === "block" ? "f-fill" : "f-accent") : look === "block" ? "f-tint" : "f-rule-strong", look === "block" ? bw / 2 : 0);
        });
        out += line(0, y0 + h - 1, w, y0 + h - 1, look === "block" ? "s-rule hair-bold" : "s-rule hair");
      }
    }
    holder.innerHTML = svg(w, box.height, out);
  }

  window.__kelyArt = { drawMotif, drawChart };
})();
