/**
 * Shared types for role-based agent architecture.
 * Roles: PM (requirements analysis), BA (functional specs), Dev (code), QA (verification).
 */

export type Role = 'pm' | 'ba' | 'dev' | 'qa';

export type RequirementType = 'feature' | 'bugfix' | 'refactor' | 'docs' | 'test' | 'unknown';

export type Priority = 'critical' | 'high' | 'medium' | 'low';

export interface Requirement {
  id: string;
  description: string;
  type: RequirementType;
  priority: Priority;
  originalInput: string;
}

export interface Deliverable {
  type: 'spec' | 'code' | 'test' | 'report' | 'frozen' | 'clarification_needed';
  content: string;
  files?: string[];
}

export interface RoleResult {
  role: Role;
  output: string;
  deliverable: Deliverable;
  timestamp: number;
  escalationReason?: string;
  guardianCards?: import('../guardian/types.js').GuardianCard[];
}

export interface HandoffEvent {
  from: Role;
  to: Role;
  requirement: Requirement;
  result: RoleResult;
}

export interface RouteResult {
  requirement: Requirement;
  role: Role;
  result: RoleResult;
}