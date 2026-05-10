import type { Role } from '../roles/types.js';
import type { RoleResult } from '../roles/types.js';
import type { GateResult, GuardianCard, GuardianState, CardType, CardReason } from './types.js';
import { REQUIRED_MARKERS } from './markers.js';

export const GATE_MAP: Record<number, { role: Role; name: string }> = {
  1: { role: 'pm', name: 'PM→BA Gate' },
  2: { role: 'ba', name: 'BA→Dev Gate' },
  3: { role: 'dev', name: 'Dev→QA Gate' },
  4: { role: 'qa', name: 'QA→Final Gate' },
};

export class Guardian {
  constructor(private state: GuardianState) {}

  /**
   * Evaluate a role's output at its gate.
   * Returns GateResult with pass/fail and optional card.
   */
  evaluate(role: Role, result: RoleResult, gate: 1 | 2 | 3 | 4): GateResult {
    const output = result.output;
    const requiredMarkers = REQUIRED_MARKERS[gate];
    const missingMarkers = requiredMarkers.filter(m => !this.containsMarker(output, m));

    if (missingMarkers.length === 0) {
      // Reset Grim Trigger counter for this agent on clean pass
      this.resetGrimTriggerFor(role);
      return {
        gate,
        role,
        passed: true,
      };
    }

    // Failure: missing markers
    const evidence = `Required markers missing: ${missingMarkers.join(', ')}. Output excerpt: ${output.slice(0, 200)}`;
    const card = this.issueCard(role, 'MISSING_MARKER', gate, evidence);

    return {
      gate,
      role,
      passed: false,
      missingMarkers,
      guardianCard: card,
    };
  }

  /**
   * Called by downstream role to report spec/code mismatch (ALTRUISM_DETECTED).
   * Guardian attributes to upstream and issues card there.
   */
  reportMismatch(fromRole: Role, upstreamRole: Role, description: string, gate: 1 | 2 | 3 | 4): GuardianCard {
    // The downstream role (QA reporting to Guardian) detected that upstream (BA) caused extra work
    const card = this.issueCard(upstreamRole, 'AMBIGUOUS_SPEC', gate, description);
    return card;
  }

  /**
   * Issue a card to a specific role.
   */
  private issueCard(role: Role, reason: CardReason, gate: 1 | 2 | 3 | 4, evidence: string): GuardianCard {
    const cardType = this.decideCardType(role);
    const card: GuardianCard = {
      type: cardType,
      reason,
      issuedTo: role,
      gate,
      evidence,
      timestamp: Date.now(),
    };
    this.state.cards.push(card);
    return card;
  }

  /**
   * Decide card type based on Grim Trigger state.
   * If agent already has 2 yellow cards, next issue → RED_CARD.
   */
  private decideCardType(role: Role): CardType {
    const yellowCount = this.state.yellowCardCount[role] ?? 0;
    if (yellowCount >= 2) {
      return 'red';
    }
    return 'yellow';
  }

  /**
   * Reset Grim Trigger for a role after clean output.
   */
  private resetGrimTriggerFor(role: Role): void {
    if (this.state.grimTriggerActive) {
      this.state.grimTriggerActive = false;
      this.state.yellowCardCount[role] = 0;
      this.state.triggerResetAt = Date.now();
    }
  }

  /**
   * Check if output contains a required marker.
   * Handles both [MARKER] and [MARKER] value formats.
   */
  private containsMarker(output: string, marker: string): boolean {
    // Match [MARKER] alone on a line, or [MARKER] value
    const regex = new RegExp(`\\[${marker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\](?:\\s|$|\\n)`, 'i');
    return regex.test(output);
  }

  getState(): GuardianState {
    return this.state;
  }

  shouldEscalate(): boolean {
    return this.state.escalated;
  }
}