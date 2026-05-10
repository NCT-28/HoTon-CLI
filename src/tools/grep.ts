import { Tool, ToolContext, ToolResult } from './index.js';
import { exec } from 'child_process';
import { promisify } from 'util';
import * as nodePath from 'path';
import { Type, Static } from '@sinclair/typebox';

const execAsync = promisify(exec);

// TypeBox schema for grep tool input
export const GrepToolSchema = Type.Object({
  pattern: Type.String({ description: 'Regex pattern to search for' }),
  path: Type.Optional(Type.String({ description: 'Directory or file to search in' })),
  include: Type.Optional(Type.String({ description: 'Glob pattern to filter files (e.g. "*.ts")' })),
  output_mode: Type.Optional(Type.Union([
    Type.Literal('content'),
    Type.Literal('files_with_matches'),
    Type.Literal('count'),
  ], { description: 'Output format' })),
  '-i': Type.Optional(Type.Boolean({ description: 'Case insensitive' })),
  '-n': Type.Optional(Type.Boolean({ description: 'Show line numbers' })),
  '-A': Type.Optional(Type.Number({ description: 'Lines of context after match' })),
  '-B': Type.Optional(Type.Number({ description: 'Lines of context before match' })),
  '-C': Type.Optional(Type.Number({ description: 'Lines of context before and after' })),
  head_limit: Type.Optional(Type.Number({ description: 'Limit output to first N results' })),
});

export type GrepToolInput = Static<typeof GrepToolSchema>;

export class GrepTool implements Tool {
  name() { return 'grep'; }
  description() { return 'Search file contents using ripgrep (rg) or grep. Supports regex patterns.'; }
  inputSchema() { return GrepToolSchema; }
  promptSnippet() { return 'grep - search file contents with regex'; }
  needsPermission() { return false; }

  async execute(ctx: ToolContext, input: unknown): Promise<ToolResult> {
    const opts = input as GrepToolInput;
    const searchPath = opts.path
      ? (nodePath.isAbsolute(opts.path) ? opts.path : nodePath.join(ctx.workingDir, opts.path))
      : ctx.workingDir;

    const hasRg = await execAsync('which rg').then(() => true).catch(() => false);
    let cmd: string;

    if (hasRg) {
      const args = ['rg', '--no-heading'];
      if (opts['-i']) args.push('-i');
      if (opts['-n'] !== false) args.push('-n');
      if (opts['-A']) args.push(`-A${opts['-A']}`);
      if (opts['-B']) args.push(`-B${opts['-B']}`);
      if (opts['-C']) args.push(`-C${opts['-C']}`);
      if (opts.include) {
        // Reject globs containing shell metacharacters that could enable injection
        if (/[;$&|`#<>]/.test(opts.include)) {
          return { content: 'Invalid glob pattern: contains shell metacharacters', isError: true };
        }
        const escaped = opts.include.replace(/"/g, '\\"');
        args.push(`-g "${escaped}"`);
      }
      if (opts.output_mode === 'files_with_matches') args.push('-l');
      else if (opts.output_mode === 'count') args.push('-c');
      args.push(`"${opts.pattern.replace(/"/g, '\\"')}"`, `"${searchPath}"`);
      cmd = args.join(' ');
    } else {
      const args = ['grep', '-r'];
      if (opts['-i']) args.push('-i');
      if (opts['-n'] !== false) args.push('-n');
      if (opts['-A']) args.push(`-A${opts['-A']}`);
      if (opts['-B']) args.push(`-B${opts['-B']}`);
      if (opts['-C']) args.push(`-C${opts['-C']}`);
      if (opts.include) {
        if (/[;$&|`#<>]/.test(opts.include)) {
          return { content: 'Invalid glob pattern: contains shell metacharacters', isError: true };
        }
        args.push('--include=' + opts.include);
      }
      if (opts.output_mode === 'files_with_matches') args.push('-l');
      else if (opts.output_mode === 'count') args.push('-c');
      args.push(`"${opts.pattern.replace(/"/g, '\\"')}"`, `"${searchPath}"`);
      cmd = args.join(' ');
    }

    try {
      const { stdout } = await execAsync(cmd, { cwd: ctx.workingDir, maxBuffer: 512 * 1024 });
      let result = stdout;
      if (opts.head_limit) {
        result = result.split('\n').slice(0, opts.head_limit).join('\n');
      }
      return { content: result || '(no matches)', isError: false };
    } catch (e: any) {
      if (e.code === 1) return { content: '(no matches)', isError: false };
      return { content: `grep failed: ${e.message}`, isError: true };
    }
  }
}
