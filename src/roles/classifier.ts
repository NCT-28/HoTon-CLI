/**
 * Keyword-based requirement classifier.
 * Maps free-text input to RequirementType and Priority.
 */

import type { RequirementType, Priority } from './types.js';

const TYPE_PATTERNS: Array<{ pattern: RegExp; type: RequirementType }> = [
  { pattern: /\b(bug|fix|defect|crash|error|fail)\b/i, type: 'bugfix' },
  { pattern: /\b(test|verify|validation|boundary)\b/i, type: 'test' },
  { pattern: /\b(doc|readme|comment|changelog)\b/i, type: 'docs' },
  { pattern: /\b(refactor|cleanup|optimize|performance)\b/i, type: 'refactor' },
  { pattern: /\b(feature|add|implement|new|create)\b/i, type: 'feature' },
];

const PRIORITY_PATTERNS: Array<{ pattern: RegExp; priority: Priority }> = [
  { pattern: /\b(critical|urgent|p0|must|blocker)\b/i, priority: 'critical' },
  { pattern: /\b(high|important|p1|soon)\b/i, priority: 'high' },
  { pattern: /\b(low|p3|nice|later)\b/i, priority: 'low' },
];

export interface ClassificationResult {
  type: RequirementType;
  priority: Priority;
}

export function classifyRequirement(input: string): ClassificationResult {
  let type: RequirementType = 'unknown';
  for (const { pattern, type: t } of TYPE_PATTERNS) {
    if (pattern.test(input)) {
      type = t;
      break;
    }
  }

  let priority: Priority = 'medium';
  for (const { pattern, priority: p } of PRIORITY_PATTERNS) {
    if (pattern.test(input)) {
      priority = p;
      break;
    }
  }

  return { type, priority };
}