/**
 * Required output markers per gate.
 * Each gate's role agent must produce these in its output.
 */
export const REQUIRED_MARKERS: Record<1 | 2 | 3 | 4, string[]> = {
  // Gate 1: PM → BA (PM outputs these)
  1: ['SUMMARY', 'SCOPE', 'OPEN'],
  // Gate 2: BA → Dev (BA outputs these)
  2: ['SUMMARY', 'SPEC', 'ACCEPTANCE', 'EDGE_CASES'],
  // Gate 3: Dev → QA (Dev outputs these)
  3: ['DONE', 'SUMMARY', 'CHANGES', 'VERIFICATION'],
  // Gate 4: QA → Final (QA outputs these)
  4: ['DONE', 'SUMMARY', 'RESULTS', 'EDGE_CASES_FOUND'],
};

/**
 * Human-readable gate names.
 */
export const GATE_NAMES: Record<1 | 2 | 3 | 4, string> = {
  1: 'PM Spec Gate',
  2: 'BA Spec Gate',
  3: 'Dev Code Gate',
  4: 'QA Test Gate',
};