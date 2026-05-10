import { Tool, ToolContext, ToolResult, ToolStreamCallback, ToolRenderContext, ToolRenderOutput, ToolExecutionMode } from './index.js';
import { makePermissionId } from '../permission/index.js';
import { exec, spawn } from 'child_process';
import { promisify } from 'util';
import { Type, Static } from '@sinclair/typebox';

const execAsync = promisify(exec);

const BANNED_PATTERNS = [
  /rm[\s\xA0\u2000-\u200B]+-rf[\s\xA0\u2000-\u200B]+\//,
  /dd[\s\xA0\u2000-\u200B]+if=/,
  /mkfs/,
  /:\(\)\{.*\}/,          // fork bomb
  />\s*\/dev\/(sda|hda|nvme)/,
  /shred[\s\xA0\u2000-\u200B]+/,
  /wipefs[\s\xA0\u2000-\u200B]+/,
  /chmod[\s\xA0\u2000-\u200B]+-R[\s\xA0\u2000-\u200B]+777[\s\xA0\u2000-\u200B]+\//,
];

// TypeBox schema for bash tool input
export const BashToolSchema = Type.Object({
  command: Type.String({ description: 'The bash command to run' }),
  timeout_ms: Type.Optional(Type.Number({ description: 'Timeout in milliseconds (default 30000)' })),
});

export type BashToolInput = Static<typeof BashToolSchema>;

export class BashTool implements Tool {
  name() { return 'bash'; }
  description() {
    return 'Execute a bash command in the working directory. Timeout 30s, output truncated to 32KB.';
  }
  inputSchema() { return BashToolSchema; }
  promptSnippet() { return 'bash - execute shell commands'; }
  needsPermission() { return true; }
  executionMode(): ToolExecutionMode { return 'parallel'; }

  renderCall(args: unknown, ctx: ToolRenderContext): ToolRenderOutput | string {
    const input = args as BashToolInput;
    const cmd = input.command ?? '';
    const preview = cmd.length > 60 ? cmd.slice(0, 60) + '…' : cmd;
    return {
      content: `Run: ${preview}`,
      maxLines: 1,
      inline: true,
    };
  }

  renderResult(result: ToolResult, ctx: ToolRenderContext): ToolRenderOutput | string {
    const isShort = result.content.length < 80 && !result.content.includes('\n');
    return {
      content: result.content,
      maxLines: isShort ? 1 : 8,
      inline: isShort,
    };
  }

  async execute(ctx: ToolContext, input: unknown, onUpdate?: ToolStreamCallback, signal?: AbortSignal): Promise<ToolResult> {
    const { command, timeout_ms = 30000 } = input as BashToolInput;

    for (const pattern of BANNED_PATTERNS) {
      if (pattern.test(command)) {
        return { content: `Banned command pattern detected: ${pattern}`, isError: true };
      }
    }

    const reqId = makePermissionId();
    const granted = await ctx.permissionSvc.request({
      id: reqId,
      sessionId: ctx.sessionId,
      toolName: 'bash',
      action: 'execute',
      description: `Execute: ${command.slice(0, 80)}`,
      path: ctx.workingDir,
      paramsPreview: command,
    });

    if (!granted) {
      return { content: 'Permission denied by user.', isError: true };
    }

    // Listen for abort signal
    const aborted = { value: false };
    let abortHandler: (() => void) | undefined;
    let proc: ReturnType<typeof spawn> | undefined;
    if (signal) {
      abortHandler = () => {
        aborted.value = true;
        if (proc) proc.kill('SIGTERM');
      };
      signal.addEventListener('abort', abortHandler);
    }

    try {
      if (command.includes('find') || command.includes('grep') || command.includes('cat') || command.length > 200) {
        return this.executeStreaming(command, timeout_ms, ctx.workingDir, onUpdate, aborted, signal, abortHandler);
      }

      // non-streaming path: spawn with kill-on-abort support
      proc = spawn('bash', ['-c', command], {
        cwd: ctx.workingDir,
        stdio: ['ignore', 'pipe', 'pipe'],
      });

      let stdout = '';
      let stderr = '';
      let procFinished = false;
      let didKill = false; // true when WE killed the proc (timeout or abort)
      let exitCode = 0;
      let procError: string | undefined;

      // Separate timer refs so we can clear each independently
      let procKillTimer: ReturnType<typeof setTimeout> | undefined;
      let raceTimer: ReturnType<typeof setTimeout> | undefined;

      const done = new Promise<string>((resolve) => {
        proc!.on('close', (code) => {
          if (procFinished) return;
          procFinished = true;
          exitCode = code ?? 0;
          clearTimeout(procKillTimer);
          clearTimeout(raceTimer);
          resolve(code !== 0 ? `[exit ${code}]` : '');
        });
        proc!.on('error', (err) => {
          if (procFinished) return;
          procFinished = true;
          procError = err.message;
          clearTimeout(procKillTimer);
          clearTimeout(raceTimer);
          resolve(`[error] ${err.message}`);
        });
      });

      proc.stdout?.on('data', (data: Buffer) => { stdout += data.toString(); });
      proc.stderr?.on('data', (data: Buffer) => { stderr += data.toString(); });

      // Timer to kill proc when timeout fires
      procKillTimer = setTimeout(() => {
        if (procFinished) return;
        didKill = true;
        proc!.kill('SIGTERM');
      }, timeout_ms);

      // Race: resolve 'timeout' if our timer wins over process natural close
      const raceResult = await Promise.race([
        done,
        new Promise<string>((r) => { raceTimer = setTimeout(() => r('timeout'), timeout_ms); }),
      ]);

      // clear both timers regardless of who won the race
      clearTimeout(procKillTimer);
      clearTimeout(raceTimer);

      const out = (stdout + (stderr ? `\n[stderr] ${stderr}` : '')).slice(0, 32768);

      let result: ToolResult;
      if (didKill) {
        // We killed it — distinguish abort vs timeout
        if (aborted.value) {
          result = { content: out + '\n[aborted]', isError: true };
        } else {
          result = { content: out + '\n[timeout exceeded]', isError: true };
        }
      } else if (procFinished) {
        // Process finished naturally before we killed it — honor actual exit/code or error
        if (procError) {
          result = { content: out + '\n' + procError, isError: true };
        } else if (exitCode !== 0) {
          result = { content: out + `\n[exit ${exitCode}]`, isError: true };
        } else {
          result = { content: out || '(no output)', isError: false };
        }
      } else {
        // Shouldn't happen but handle gracefully
        result = { content: out + '\n[timeout exceeded]', isError: true };
      }

      return result;
    } catch (e: any) {
      const msg = e.stdout ? e.stdout + '\n' + (e.stderr ?? '') : e.message || 'Unknown error';
      return { content: msg.slice(0, 32768), isError: true };
    } finally {
      if (signal && abortHandler) {
        signal.removeEventListener('abort', abortHandler);
      }
    }
  }

  private async executeStreaming(
    command: string,
    timeout_ms: number,
    cwd: string,
    onUpdate: ToolStreamCallback | undefined,
    aborted: { value: boolean },
    signal?: AbortSignal,
    abortHandler?: () => void
  ): Promise<ToolResult> {
    return new Promise((resolve) => {
      let output = '';
      let timedOut = false;
      let proc: ReturnType<typeof spawn> | null = null;

      // Check if already aborted before starting
      if (aborted.value) {
        resolve({ content: '[aborted]', isError: true });
        return;
      }

      proc = spawn('bash', ['-c', command], {
        cwd,
        stdio: ['ignore', 'pipe', 'pipe'],
      });

      const timeout = setTimeout(() => {
        timedOut = true;
        proc?.kill('SIGTERM');
      }, timeout_ms);

      // Register abort listener on proc so silent commands still get killed
      // Store ref so we can remove it when process exits normally
      let abortListener: (() => void) | undefined;
      if (signal && abortHandler) {
        abortListener = () => {
          if (!aborted.value) {
            aborted.value = true;
            proc?.kill('SIGTERM');
          }
        };
        signal.addEventListener('abort', abortListener);
      }

      // Helper to clean up everything on proc close/error
      const cleanup = () => {
        clearTimeout(timeout);
        if (abortListener && signal) {
          signal.removeEventListener('abort', abortListener);
        }
      };

      proc.stdout?.on('data', (data: Buffer) => {
        if (aborted.value || timedOut) {
          proc?.kill('SIGTERM');
          return;
        }
        const chunk = data.toString();
        output += chunk;
        if (onUpdate && output.length < 32768) {
          onUpdate('bash_stream', { content: output, isError: false });
        }
      });

      proc.stderr?.on('data', (data: Buffer) => {
        output += '\n[stderr] ' + data.toString();
      });

      proc.on('close', (code) => {
        cleanup();
        const truncated = output.slice(0, 32768);
        if (aborted.value) {
          resolve({ content: truncated + '\n[aborted]', isError: true });
        } else if (timedOut) {
          resolve({ content: truncated + '\n[timeout exceeded]', isError: true });
        } else {
          resolve({ content: truncated || '(no output)', isError: code !== 0 });
        }
      });

      proc.on('error', (err) => {
        cleanup();
        resolve({ content: err.message.slice(0, 32768), isError: true });
      });
    });
  }
}