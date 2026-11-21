import type { Angle, AngleForm } from "../../../shared/studio";

export const VARIANT_COUNT = 3;

// Greedy spread: each slot takes the candidate that adds the most new ground to the set so far.
// A new material item matters most (it is what keeps three bodies apart), then a new form (how the post is
// built), then a new purpose (the kind of answer, or a site fact), then interview material over site facts.
// An angle on an item already used, built in a form already used, would be a near copy and is never taken.
// Ties go to the earlier angle, keeping the model's order as the last word.
export const SPREAD_WEIGHTS = { newItem: 4, newForm: 3, newPurpose: 2, interview: 1 } as const;

type Slot = { angle: Angle; score: number; reasons: string[] };

function bestNext(candidates: Angle[], chosen: Angle[], purposeOf: (refId: string) => string): Slot | null {
  const items = new Set(chosen.map(angle => angle.ref_id));
  const purposes = new Set(chosen.map(angle => purposeOf(angle.ref_id)));
  const forms = new Set(chosen.map(angle => angle.form));
  let best: Slot | null = null;
  for (const angle of candidates) {
    if (chosen.some(other => other.ref_id === angle.ref_id && other.form === angle.form)) continue;
    const purpose = purposeOf(angle.ref_id);
    const reasons: string[] = [];
    let score = 0;
    if (!items.has(angle.ref_id)) { score += SPREAD_WEIGHTS.newItem; reasons.push(`new item ${angle.ref_id}`); } else reasons.push(`shares ${angle.ref_id}`);
    if (angle.form && !forms.has(angle.form)) { score += SPREAD_WEIGHTS.newForm; reasons.push(`new form ${angle.form}`); } else reasons.push(`repeats form ${angle.form ?? "none"}`);
    if (!purposes.has(purpose)) { score += SPREAD_WEIGHTS.newPurpose; reasons.push(`new purpose ${purpose}`); } else reasons.push(`repeats purpose ${purpose}`);
    if (angle.ref_id.startsWith("I")) { score += SPREAD_WEIGHTS.interview; reasons.push("founder answer"); }
    if (!best || score > best.score) best = { angle, score, reasons };
  }
  return best;
}

/**
 * Marks up to three angles as kept, spread across material items and purposes. Angles that passed all
 * three checks are preferred; if fewer than three passed, grounded non-duplicates that failed only the
 * specificity check fill the remaining slots and say so in keep_note.
 */
export function selectAngles(angles: Angle[], purposeOf: (refId: string) => string, count = VARIANT_COUNT): { angles: Angle[]; kept: Angle[] } {
  const chosen: Angle[] = [];
  const notes = new Map<string, string>();
  const pools: [Angle[], string][] = [
    [angles.filter(angle => angle.passed), "passed"],
    [angles.filter(angle => !angle.passed && angle.check && angle.check.grounded && !angle.check.duplicate), "FAILED the specificity check; kept only to reach three variants"],
  ];
  for (const [pool, label] of pools) {
    const remaining = [...pool];
    while (chosen.length < count && remaining.length) {
      const slot = bestNext(remaining, chosen, purposeOf);
      if (!slot) break;
      remaining.splice(remaining.indexOf(slot.angle), 1);
      chosen.push(slot.angle);
      notes.set(slot.angle.id, `slot ${chosen.length}: ${label}; ${slot.reasons.join(", ")}; score ${slot.score} of ${remaining.length + 1} candidate(s)`.slice(0, 300));
    }
  }
  const marked = angles.map(angle => notes.has(angle.id) ? { ...angle, kept: true, keep_note: notes.get(angle.id)! } : { ...angle, kept: false });
  return { angles: marked, kept: chosen.map(angle => marked.find(item => item.id === angle.id)!) };
}

const STEP_LINE = /^\s*(?:\d+[.)]|[-•–—]\s|(?:step|schritt|шаг)\s*\d)/iu;

/**
 * The form a finished post may be labelled with: `steps` needs at least three step lines in the text, any other form
 * the writer's own report that it built the post that way. Otherwise the post loses the label.
 */
export function formHeld(form: AngleForm | undefined, text: string, builtAs: string): AngleForm | undefined {
  if (!form) return undefined;
  if (form === "steps") return text.split("\n").filter(line => STEP_LINE.test(line)).length >= 3 ? form : undefined;
  return builtAs === form ? form : undefined;
}
