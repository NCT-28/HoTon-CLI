import { EventEmitter } from 'events';
import { v4 as uuidv4 } from 'uuid';
import path from 'path';
import type { DiffLine } from '../utils/diffUtils.js';

export type PermissionAction = 'execute' | 'modify' | 'create' | 'delete' | 'fetch';

export interface PermissionRequest {
  id: string;
  sessionId: string;
  toolName: string;
  action: PermissionAction;
  description: string;
  path: string;
  paramsPreview: string;
  /** Pre-computed diff lines to show in the permission dialog. */
  diffLines?: DiffLine[];
}

const PERMISSION_TIMEOUT_MS = 30_000; // 30 seconds

export class PermissionService extends EventEmitter {
  private pending = new Map<string, (granted: boolean) => void>();
  private sessionGrants = new Set<string>();

  async request(req: PermissionRequest): Promise<boolean> {
    if (this.isSessionGranted(req)) return true;

    return new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => {
        if (this.pending.has(req.id)) {
          this.pending.delete(req.id);
          this.emit('timeout', req.id);
          resolve(false);
        }
      }, PERMISSION_TIMEOUT_MS);

      const cleanup = () => {
        clearTimeout(timer);
        this.pending.delete(req.id);
      };

      this.pending.set(req.id, (granted: boolean) => {
        cleanup();
        resolve(granted);
      });
      this.emit('request', req);
    });
  }

  grantOnce(id: string): void {
    const cb = this.pending.get(id);
    if (cb) { this.pending.delete(id); cb(true); }
  }

  grantSession(id: string, req: PermissionRequest): void {
    const key = `${req.sessionId}:${req.toolName}:${parentDir(req.path)}`;
    this.sessionGrants.add(key);
    this.grantOnce(id);
  }

  deny(id: string): void {
    const cb = this.pending.get(id);
    if (cb) { this.pending.delete(id); cb(false); this.emit('decided', { id, granted: false }); }
  }

  private isSessionGranted(req: PermissionRequest): boolean {
    const key = `${req.sessionId}:${req.toolName}:${parentDir(req.path)}`;
    return this.sessionGrants.has(key);
  }
}

function parentDir(p: string): string {
  const normalized = path.normalize(p);
  const parts = normalized.split(path.sep);
  return parts.slice(0, -1).join(path.sep) || path.sep;
}

export function makePermissionId(): string {
  return uuidv4();
}
