import type { Role } from '../roles/types.js';

export type CardType = 'none' | 'yellow' | 'red';

export type CardReason =
  | 'MISSING_MARKER'        // Output missing required output markers
  | 'AMBIGUOUS_SPEC'        // Spec has unresolved ambiguity flagged by downstream
  | 'SCOPE_DRIFT'           // Implementation diverged from spec without flagging
  | 'ALTRUISM_DETECTED'     // Downstream agent did unprompted work to fix upstream error
  | 'WILFUL_DEFECTION';     // Agent misrepresented output quality or hid a known issue

export interface GuardianCard {
  type: CardType;
  reason: CardReason;
  issuedTo: Role;
  gate: 1 | 2 | 3 | 4;        // Which gate (1=PM, 2=BA, 3=Dev, 4=QA)
  evidence: string;           // Specific quote from output showing the issue
  timestamp: number;
}

export interface GateResult {
  gate: 1 | 2 | 3 | 4;
  passed: boolean;
  role: Role;
  missingMarkers?: string[];    // Which required markers are absent
  guardianCard?: GuardianCard;
  notes?: string;
}

export interface GuardianState {
  requirementId: string;
  cards: GuardianCard[];
  gateResults: GateResult[];
  yellowCardCount: Record<Role, number>;   // Per-agent consecutive yellow count
  grimTriggerActive: boolean;            // Whether Grim Trigger is in effect for this requirement
  triggerResetAt?: number;               // Timestamp of last clean output (for reset after 3x)
  escalated: boolean;                     // Whether human escalation has been triggered
}