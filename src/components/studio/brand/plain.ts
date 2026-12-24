/** Model text sometimes carries its internal fact ids ("(F1)", "[F2, F3]") or a leading "Inferred:"; the owner never sees those. */
export const plain = (text: string) => text.replace(/\s*[([]F\d+(?:\s*[,;]\s*F\d+)*[)\]]/gu, "").replace(/^\s*(Inferred|Guess)\s*:\s*/iu, "").trim();
