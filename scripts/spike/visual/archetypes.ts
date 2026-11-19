import type { ArchetypeId, SlideSpec, SlotRule } from "./types";

export const archetypes: Record<ArchetypeId, Record<string, SlotRule>> = {
  cover: {
    eyebrow: { maxChars: 28, maxLines: 1, required: false },
    headline: { maxChars: 72, maxLines: 4, required: true },
    sub: { maxChars: 110, maxLines: 3, required: false },
  },
  number: {
    eyebrow: { maxChars: 28, maxLines: 1, required: false },
    value: { maxChars: 5, maxLines: 1, required: true },
    context: { maxChars: 14, maxLines: 1, required: false },
    label: { maxChars: 48, maxLines: 2, required: true },
    value2: { maxChars: 5, maxLines: 1, required: false },
    context2: { maxChars: 14, maxLines: 1, required: false },
    label2: { maxChars: 48, maxLines: 2, required: false },
    body: { maxChars: 130, maxLines: 3, required: false },
  },
  quote: {
    eyebrow: { maxChars: 28, maxLines: 1, required: false },
    quote: { maxChars: 150, maxLines: 6, required: true },
    attribution: { maxChars: 40, maxLines: 1, required: false },
  },
  list: {
    title: { maxChars: 56, maxLines: 3, required: true },
    items: { maxChars: 70, maxLines: 2, required: true, items: [3, 5] },
  },
  cta: {
    eyebrow: { maxChars: 28, maxLines: 1, required: false },
    headline: { maxChars: 70, maxLines: 4, required: true },
    body: { maxChars: 120, maxLines: 3, required: false },
    action: { maxChars: 28, maxLines: 1, required: true },
  },
  image: {
    eyebrow: { maxChars: 28, maxLines: 1, required: false },
    headline: { maxChars: 56, maxLines: 2, required: true },
    caption: { maxChars: 100, maxLines: 2, required: false },
  },
};

export interface SlotIssue {
  slot: string;
  problem: string;
}

export function validateSlots(slide: SlideSpec): SlotIssue[] {
  const rules = archetypes[slide.archetype];
  const issues: SlotIssue[] = [];
  for (const [slot, rule] of Object.entries(rules)) {
    const value = slide.slots[slot];
    if (value === undefined || value === "" || (Array.isArray(value) && value.length === 0)) {
      if (rule.required) issues.push({ slot, problem: "missing required slot" });
      continue;
    }
    const values = Array.isArray(value) ? value : [value];
    if (rule.items && (values.length < rule.items[0] || values.length > rule.items[1])) {
      issues.push({ slot, problem: `${values.length} items, allowed ${rule.items[0]}-${rule.items[1]}` });
    }
    values.forEach((text, index) => {
      const length = [...text].length;
      if (length > rule.maxChars) issues.push({ slot: values.length > 1 ? `${slot}[${index}]` : slot, problem: `${length} chars, limit ${rule.maxChars}` });
    });
  }
  for (const slot of Object.keys(slide.slots)) {
    if (!(slot in rules)) issues.push({ slot, problem: "unknown slot for this archetype" });
  }
  if (slide.archetype === "image" && !slide.image) issues.push({ slot: "image", problem: "missing image" });
  return issues;
}

const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function text(slide: SlideSpec, slot: string): string | undefined {
  const value = slide.slots[slot];
  return typeof value === "string" && value.trim() ? value : undefined;
}

function slot(slide: SlideSpec, name: string, tag = "div", group?: string, index?: number): string {
  const rule = archetypes[slide.archetype][name];
  const value = index === undefined ? text(slide, name) : (slide.slots[name] as string[])[index];
  if (!value) return "";
  const id = index === undefined ? name : `${name}[${index}]`;
  return `<${tag} class="slot s-${name}" data-slot="${id}" data-lines="${rule.maxLines}"${group ? ` data-group="${group}"` : ""} data-safe>${escape(value)}</${tag}>`;
}

export function slideBody(slide: SlideSpec, imageUrl?: string): string {
  switch (slide.archetype) {
    case "cover":
      return `${slot(slide, "eyebrow")}<div class="stack">${slot(slide, "headline", "h1")}${slot(slide, "sub", "p")}</div>`;
    case "number": {
      const stat = (suffix: "" | "2") =>
        text(slide, `value${suffix}`)
          ? `<div class="stat"><div class="figure">${slot(slide, `value${suffix}`, "div", "value")}${slot(slide, `context${suffix}`, "div", "context")}</div>${slot(slide, `label${suffix}`, "div", "label")}</div>`
          : "";
      const stats = stat("") + stat("2");
      const count = text(slide, "value2") ? 2 : 1;
      return `${slot(slide, "eyebrow")}<div class="stats" data-count="${count}">${stats}</div>${slot(slide, "body", "p")}`;
    }
    case "quote":
      return `${slot(slide, "eyebrow")}<figure class="stack">${slot(slide, "quote", "blockquote")}${slot(slide, "attribution", "figcaption")}</figure>`;
    case "list": {
      const items = (slide.slots.items as string[]) ?? [];
      const rows = items
        .map((_, index) => `<li class="item"><span class="marker" aria-hidden="true">${String(index + 1).padStart(2, "0")}</span>${slot(slide, "items", "div", "items", index)}</li>`)
        .join("");
      return `${slot(slide, "title", "h2")}<ol class="items" data-count="${items.length}">${rows}</ol>`;
    }
    case "cta":
      return `${slot(slide, "eyebrow")}<div class="stack">${slot(slide, "headline", "h2")}${slot(slide, "body", "p")}<div class="action-row"><span class="action">${slot(slide, "action", "span")}</span></div></div>`;
    case "image":
      return `${slot(slide, "eyebrow")}${slot(slide, "headline", "h2")}<div class="frame"><img src="${imageUrl ?? ""}" alt="${escape(slide.image?.alt ?? "")}" style="object-position:${slide.image?.focus ?? "center"}"></div>${slot(slide, "caption", "p")}`;
  }
}
