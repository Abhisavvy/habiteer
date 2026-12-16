import type { ParseResult } from "../index";

/** Fixtures pin the parsed fields; `evidence` (the matched text) is checked separately. */
export function withoutEvidence(r: ParseResult): unknown {
  if (r && "evidence" in r) {
    const { evidence: _e, ...rest } = r;
    return rest;
  }
  return r;
}
