/** A numbered definition or market metric is not a source instruction. */
export function isDescriptiveActionHeading(text:string):boolean {
  return /^(?:open\s+interest\b|[a-z]+\s+(?:is|are|was|were|means)\b)/i.test(text);
}
