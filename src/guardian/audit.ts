import type { GuardianCard } from './types.js';
import type { Role } from '../roles/types.js';
import { GATE_NAMES } from './markers.js';

export interface AuditEntry {
  requirementId: string;
  timestamp: number;
  event: 'GATE_PASSED' | 'YELLOW_CARD' | 'RED_CARD' | 'ESCALATED' | 'RESET';
  gate?: 1 | 2 | 3 | 4;
  role?: Role;
  details: string;
}

/**
 * Audit log for a requirement.
 * Immutable append-only log of all Guardian events.
 */
export class GuardianAudit {
  private entries: AuditEntry[] = [];

  constructor(requirementId: string) {
    this.entries.push({
      requirementId,
      timestamp: Date.now(),
      event: 'RESET',
      details: 'Guardian audit initialized for requirement',
    });
  }

  logGatePassed(gate: 1 | 2 | 3 | 4, role: Role): void {
    this.entries.push({
      requirementId: '',
      timestamp: Date.now(),
      event: 'GATE_PASSED',
      gate,
      role,
      details: `${GATE_NAMES[gate]} passed cleanly`,
    });
  }

  logYellowCard(card: GuardianCard): void {
    this.entries.push({
      requirementId: '',
      timestamp: Date.now(),
      event: 'YELLOW_CARD',
      gate: card.gate,
      role: card.issuedTo,
      details: `[${card.reason}] ${card.evidence.slice(0, 100)}`,
    });
  }

  logRedCard(card: GuardianCard): void {
    this.entries.push({
      requirementId: '',
      timestamp: Date.now(),
      event: 'RED_CARD',
      gate: card.gate,
      role: card.issuedTo,
      details: `[${card.reason}] ${card.evidence.slice(0, 100)} — requirement frozen`,
    });
  }

  logEscalated(role: Role, reason: string): void {
    this.entries.push({
      requirementId: '',
      timestamp: Date.now(),
      event: 'ESCALATED',
      role,
      details: `Human escalation triggered: ${reason}`,
    });
  }

  toJSON(): AuditEntry[] {
    return [...this.entries];
  }
}