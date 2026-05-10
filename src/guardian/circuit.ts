import type { Role } from '../roles/types.js';

const MAX_YELLOW_CARDS_PER_AGENT = 3;
const CIRCUIT_BREAKER_THRESHOLD = 3;  // Total YELLOW_CARDs across all agents triggers circuit break

/**
 * Circuit breaker monitors YELLOW_CARD accumulation.
 * If any agent hits MAX_YELLOW_CARDS_PER_AGENT, or total hits threshold → trip.
 */
export class CircuitBreaker {
  private yellowCardHistory: Map<Role, number> = new Map();
  private totalYellowCards = 0;
  private tripped = false;
  private tripReason = '';

  /**
   * Record a YELLOW_CARD and check if circuit should trip.
   */
  recordYellow(role: Role): { tripped: boolean; reason: string } {
    const current = this.yellowCardHistory.get(role) ?? 0;
    const next = current + 1;
    this.yellowCardHistory.set(role, next);
    this.totalYellowCards++;

    if (next >= MAX_YELLOW_CARDS_PER_AGENT) {
      this.tripped = true;
      this.tripReason = `Agent ${role} received ${MAX_YELLOW_CARDS_PER_AGENT} YELLOW_CARDs — maximum reached`;
      return { tripped: true, reason: this.tripReason };
    }

    if (this.totalYellowCards >= CIRCUIT_BREAKER_THRESHOLD) {
      this.tripped = true;
      this.tripReason = `Total YELLOW_CARD count (${this.totalYellowCards}) exceeded threshold (${CIRCUIT_BREAKER_THRESHOLD})`;
      return { tripped: true, reason: this.tripReason };
    }

    return { tripped: false, reason: '' };
  }

  isTripped(): boolean {
    return this.tripped;
  }

  getTripReason(): string {
    return this.tripReason;
  }

  /**
   * Reset all counters — called when a requirement passes all gates cleanly.
   */
  reset(): void {
    this.yellowCardHistory.clear();
    this.totalYellowCards = 0;
    this.tripped = false;
    this.tripReason = '';
  }
}