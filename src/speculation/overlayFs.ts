/**
 * Copy-on-Write Overlay Filesystem
 *
 * Provides file isolation for speculative execution. Writes go to a temporary
 * overlay directory while reads resolve to overlay (if previously written)
 * or the real filesystem.
 */

import { mkdir, copyFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, dirname, relative, isAbsolute } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';

export class OverlayFs {
  private readonly overlayDir: string;
  private readonly writtenFiles = new Map<string, string>(); // relPath -> overlayPath

  constructor(private readonly realCwd: string) {
    const id = randomUUID().slice(0, 8);
    this.overlayDir = join(
      tmpdir(),
      'hoton-speculation',
      String(process.pid),
      id,
    );
  }

  getOverlayDir(): string {
    return this.overlayDir;
  }

  /**
   * Resolve a read path: return overlay path if the file was previously
   * written there, otherwise return the real path.
   */
  resolveReadPath(realPath: string): string {
    const rel = this.toRelative(realPath);
    if (rel && this.writtenFiles.has(rel)) {
      return this.writtenFiles.get(rel)!;
    }
    return realPath;
  }

  /**
   * Redirect a write to the overlay. Copy-on-write: if the real file exists,
   * copy it to the overlay dir first. Returns the overlay path to write to.
   */
  async redirectWrite(realPath: string): Promise<string> {
    const rel = this.toRelative(realPath);
    if (!rel) {
      throw new Error(`Cannot redirect write outside cwd: ${realPath}`);
    }

    if (this.writtenFiles.has(rel)) {
      return this.writtenFiles.get(rel)!;
    }

    const overlayPath = join(this.overlayDir, rel);
    await mkdir(dirname(overlayPath), { recursive: true });

    const originalPath = join(this.realCwd, rel);
    if (existsSync(originalPath)) {
      try {
        await copyFile(originalPath, overlayPath);
      } catch {
        // Original may be a directory or unreadable — proceed without copy
      }
    }

    this.writtenFiles.set(rel, overlayPath);
    return overlayPath;
  }

  getWrittenFiles(): Map<string, string> {
    return new Map(this.writtenFiles);
  }

  /**
   * Copy all overlay files back to the real filesystem.
   * Returns the list of real paths updated.
   */
  async applyToReal(): Promise<string[]> {
    const applied: string[] = [];
    for (const [rel, overlayPath] of this.writtenFiles) {
      const realPath = join(this.realCwd, rel);
      try {
        await mkdir(dirname(realPath), { recursive: true });
        await copyFile(overlayPath, realPath);
        applied.push(realPath);
      } catch {
        // Best-effort
      }
    }
    return applied;
  }

  async cleanup(): Promise<void> {
    try {
      await rm(this.overlayDir, { recursive: true, force: true });
    } catch {
      // Best-effort
    }
  }

  private toRelative(inputPath: string): string | null {
    const abs = isAbsolute(inputPath)
      ? inputPath
      : join(this.realCwd, inputPath);
    const rel = relative(this.realCwd, abs);
    if (isAbsolute(rel) || rel.startsWith('..')) {
      return null;
    }
    return rel;
  }
}
