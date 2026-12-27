const NUMBER = /\d+(?:[.,:\u00a0\u202f ]\d+)*/gu;

/** One spelling per number: "1 299,00", "1,299" and "1299" are the same, and so are "05" and "5". */
export function numbersIn(text: string): Set<string> {
  return new Set((text.match(NUMBER) ?? []).flatMap(found => {
    const whole = found.replace(/[.,]0{1,2}$/u, "").replace(/[.,\u00a0\u202f ](?=\d{3}(?!\d))/gu, "");
    return whole.split(/[\u00a0\u202f ]/u).map(part => part.replace(/,/gu, ".").replace(/^0+(?=\d)/u, ""));
  }));
}

/** Numbers a change took out of a text that still stand in `elsewhere`: a price or date is never right in only one of two places. */
export function staleNumbers(before: string, after: string, elsewhere: string[]): string[] {
  const kept = numbersIn(after);
  const there = numbersIn(elsewhere.join("\n"));
  return [...numbersIn(before)].filter(number => !kept.has(number) && there.has(number));
}
