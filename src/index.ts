#!/usr/bin/env node
import { program, Command } from 'commander';
import { render } from 'ink';
import React from 'react';
import { AppWithProviders as App } from './tui/App.js';
import { installTerminalRedrawOptimizer } from './tui/utils/terminalRedrawOptimizer.js';
import {
  hideCursor,
  showCursor,
  enableBracketedPaste,
  disableBracketedPaste,
  clearScreen,
  beginSyncOutput,
  endSyncOutput,
} from './tui/utils/terminalSync.js';
import { ConfigManager } from './config.js';
import { registerAuthCommand } from './client/auth.js';
import { registerProvidersCommand } from './client/providers.js';
import { registerModelsCommand } from './client/models.js';
import { registerConversationsCommand } from './client/conversations.js';
import { registerSessionsCommand } from './sessions.js';

program
  .name('hoton')
  .description('HoTon CLI — AI coding assistant')
  .version('0.1.0');

// Model context size mapping (approximate)
const MODEL_CONTEXT_SIZES: Record<string, number> = {
  // Large context models (128k+)
  'claude-3-5-sonnet-20241022': 131072,
  'claude-3-5-sonnet': 131072,
  'claude-3-opus-20240229': 131072,
  'claude-3-opus': 131072,
  'claude-3-sonnet-20240229': 131072,
  'claude-3-sonnet': 131072,
  'claude-2.1': 131072,
  'claude-2': 131072,
  'gpt-4o': 131072,
  'gpt-4-turbo': 131072,
  'gpt-4': 8192,
  'gpt-3.5-turbo': 16384,
  'MiniMax-Text-01': 131072,
  'MiniMax-M2.7': 131072,
  'Qwen/Qwen3.6-35B-A3B': 262144,
  // Default for unknown models
};

function getDefaultMaxTokens(model?: string): number {
  if (!model) return 8096;
  const upperModel = model.toLowerCase();
  // Check exact match first
  if (MODEL_CONTEXT_SIZES[model]) return MODEL_CONTEXT_SIZES[model];
  // Check partial match
  for (const [key, value] of Object.entries(MODEL_CONTEXT_SIZES)) {
    if (upperModel.includes(key.toLowerCase())) return value;
  }
  // Default for unknown models
  return 8096;
}

registerAuthCommand(program);
registerProvidersCommand(program);
registerModelsCommand(program);
registerConversationsCommand(program);
registerSessionsCommand(program);

program
  .command('chat')
  .description('Start an interactive TUI chat session')
  .option('--session <id>', 'Resume a session by ID')
  .option('--provider <id>', 'Use a specific LMR provider')
  .option('--model <name>', 'Model name to use')
  .option('--max-tokens <n>', 'Max tokens per response', parseInt)
  .option('--no-tui', 'Print responses to stdout (no TUI)')
  .action(async (opts) => {
    if (opts.tui === false) {
      // Non-interactive mode: use ask-style single-prompt flow
      const config = ConfigManager.load();
      const { HotonClient } = await import('./client/index.js');
      const { AgentLoop } = await import('./agent/index.js');
      const { PermissionService } = await import('./permission/index.js');
      const { ToolRegistry } = await import('./tools/index.js');
      const { BashTool } = await import('./tools/bash.js');
      const { WriteTool } = await import('./tools/write.js');
      const { EditTool } = await import('./tools/edit.js');
      const { ViewTool } = await import('./tools/view.js');
      const { GrepTool } = await import('./tools/grep.js');
      const { GlobTool } = await import('./tools/glob.js');
      const { LsTool } = await import('./tools/ls.js');
      const { FetchTool } = await import('./tools/fetch.js');
      const { DiagnosticsTool } = await import('./tools/diagnostics.js');
      const { AgentTool } = await import('./tools/agent.js');
      const { SubagentManager } = await import('./subagents/manager.js');
      const { v4: uuidv4 } = await import('uuid');

      const client = new HotonClient(config.server_url, config);
      const permissionSvc = new PermissionService();
      const subagentManager = new SubagentManager();
      const model = opts.model ?? config.default_model ?? 'claude-3-5-sonnet-20241022';
      const cwd = process.cwd();
      const registry = new ToolRegistry();
      [new BashTool(), new WriteTool(), new EditTool(), new ViewTool(),
       new GrepTool(), new GlobTool(), new LsTool(), new FetchTool(), new DiagnosticsTool(),
       new AgentTool(client, model, opts.provider, 8096, registry, subagentManager, cwd)]
        .forEach(t => registry.register(t));

      permissionSvc.on('request', (req: any) => permissionSvc.grantOnce(req.id));

      const readline = await import('readline');
      let rlClosed = false;
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: false });
      const prompt = () => new Promise<string | null>(res => {
        if (rlClosed) { res(null); return; }
        rl.question('> ', answer => {
          if (rlClosed) { res(null); return; }
          if (!answer.trim()) { res(prompt()); return; }
          res(answer);
        });
      });

      rl.on('close', () => { rlClosed = true; });

      const agent = new AgentLoop({
        client, model, maxTokens: getDefaultMaxTokens(model),
        tools: registry, permissionSvc, workingDir: cwd,
        providerId: opts.provider,
      });

      while (true) {
        const input = await prompt();
        if (input === null) { console.log('Goodbye!'); break; }
        if (input.trim() === '/exit') break;
        const messages = [{ role: 'user' as const, content: input }];
        for await (const event of agent.run(uuidv4(), messages)) {
          if (event.type === 'token') process.stdout.write(event.text);
          else if (event.type === 'tool_call') console.error(`\n[${event.toolName}]`);
          else if (event.type === 'tool_result') console.error(`  → ${event.content.slice(0, 80)}`);
          else if (event.type === 'done') { console.log(); break; }
          else if (event.type === 'error') { console.error(`Error: ${event.message}`); break; }
        }
      }
      if (!rlClosed) rl.close();
      return;
    }
    // Fall back to non-TUI if stdin is not a TTY (e.g., running in CI, piped, or non-interactive)
    if (!process.stdin.isTTY) {
      console.error('stdin is not a TTY — falling back to --no-tui mode. Use `hoton chat --no-tui` or `hoton ask` instead.');
      const config = ConfigManager.load();
      const { HotonClient } = await import('./client/index.js');
      const { AgentLoop } = await import('./agent/index.js');
      const { PermissionService } = await import('./permission/index.js');
      const { ToolRegistry } = await import('./tools/index.js');
      const { BashTool } = await import('./tools/bash.js');
      const { WriteTool } = await import('./tools/write.js');
      const { EditTool } = await import('./tools/edit.js');
      const { ViewTool } = await import('./tools/view.js');
      const { GrepTool } = await import('./tools/grep.js');
      const { GlobTool } = await import('./tools/glob.js');
      const { LsTool } = await import('./tools/ls.js');
      const { FetchTool } = await import('./tools/fetch.js');
      const { DiagnosticsTool } = await import('./tools/diagnostics.js');
      const { AgentTool } = await import('./tools/agent.js');
      const { SubagentManager } = await import('./subagents/manager.js');
      const { v4: uuidv4 } = await import('uuid');

      const client = new HotonClient(config.server_url, config);
      const permissionSvc = new PermissionService();
      const subagentManager = new SubagentManager();
      const model = opts.model ?? config.default_model ?? 'claude-3-5-sonnet-20241022';
      const cwd = process.cwd();
      const registry = new ToolRegistry();
      [new BashTool(), new WriteTool(), new EditTool(), new ViewTool(),
       new GrepTool(), new GlobTool(), new LsTool(), new FetchTool(), new DiagnosticsTool(),
       new AgentTool(client, model, opts.provider, 8096, registry, subagentManager, cwd)]
        .forEach(t => registry.register(t));

      permissionSvc.on('request', (req: any) => permissionSvc.grantOnce(req.id));

      const readline = await import('readline');
      let rlClosed = false;
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: false });
      rl.on('close', () => { rlClosed = true; });
      const prompt = () => new Promise<string | null>(res => {
        if (rlClosed) { res(null); return; }
        rl.question('> ', answer => {
          if (rlClosed) { res(null); return; }
          if (!answer.trim()) { res(prompt()); return; }
          res(answer);
        });
      });

      const agent = new AgentLoop({
        client, model, maxTokens: getDefaultMaxTokens(model),
        tools: registry, permissionSvc, workingDir: cwd,
        providerId: opts.provider,
      });

      while (true) {
        const input = await prompt();
        if (input === null) { console.log('Goodbye!'); break; }
        if (input.trim() === '/exit') break;
        const messages = [{ role: 'user' as const, content: input }];
        for await (const event of agent.run(uuidv4(), messages)) {
          if (event.type === 'token') process.stdout.write(event.text);
          else if (event.type === 'tool_call') console.error(`\n[${event.toolName}]`);
          else if (event.type === 'tool_result') console.error(`  → ${event.content.slice(0, 80)}`);
          else if (event.type === 'done') { console.log(); break; }
          else if (event.type === 'error') { console.error(`Error: ${event.message}`); break; }
        }
      }
      if (!rlClosed) rl.close();
      return;
    }
    const config = ConfigManager.load();
    const model = opts.model ?? config.default_model;
    const maxTokens = opts.maxTokens ?? getDefaultMaxTokens(model);
    let restoreTerminalOptimizer: (() => void) | null = null;
    let cleanedUp = false;
    const cleanupTerminal = () => {
      if (cleanedUp) return;
      cleanedUp = true;
      restoreTerminalOptimizer?.();
      restoreTerminalOptimizer = null;
      // Restore cursor and disable bracketed paste mode
      if (process.stdout.isTTY) {
        process.stdout.write(showCursor());
        process.stdout.write(disableBracketedPaste());
      }
    };
    if (process.stdout.isTTY) {
      // Enable bracketed paste mode and hide cursor before initial render
      process.stdout.write(enableBracketedPaste());
      process.stdout.write(hideCursor());
      process.stdout.write(clearScreen());
      const restoreRedrawOptimizer = installTerminalRedrawOptimizer(process.stdout);
      // Wrap stdout.write with synchronized output (CSI 2026) to prevent flicker
      // iTerm2 supports synchronized output since v3.1
      const originalWrite = process.stdout.write.bind(process.stdout);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (process.stdout as any).write = (chunk: unknown, encoding?: unknown, cb?: unknown) => {
        const content = typeof chunk === 'string' ? chunk
          : chunk instanceof Uint8Array ? Buffer.from(chunk).toString()
          : String(chunk);
        const sync = beginSyncOutput() + content + endSyncOutput();
        if (typeof encoding === 'function') return originalWrite(sync, encoding as (err?: Error | null) => void);
        if (cb) return originalWrite(sync, encoding as BufferEncoding, cb as (err?: Error | null) => void);
        return originalWrite(sync, encoding as BufferEncoding);
      };
      restoreTerminalOptimizer = () => {
        process.stdout.write = originalWrite;
        restoreRedrawOptimizer();
      };
    }
    process.once('exit', cleanupTerminal);
    process.once('SIGINT', cleanupTerminal);
    process.once('SIGTERM', cleanupTerminal);
    const { waitUntilExit } = render(
      React.createElement(App, {
        initialSessionId: opts.session,
        providerId: opts.provider,
        model,
        maxTokens,
      }),
      {
        exitOnCtrlC: false,
        patchConsole: false,
      } as any
    );
    try {
      await waitUntilExit();
    } finally {
      cleanupTerminal();
      process.off('exit', cleanupTerminal);
      process.off('SIGINT', cleanupTerminal);
      process.off('SIGTERM', cleanupTerminal);
      // Explicitly show cursor on exit (cleanupTerminal may not fire in some cases)
      if (process.stdout.isTTY) {
        process.stdout.write(showCursor());
      }
    }
  });

program
  .command('ask <prompt>')
  .description('Ask a single question (non-interactive)')
  .option('--system <s>', 'System prompt')
  .option('--provider <id>', 'Provider id')
  .option('--model <name>', 'Model name')
  .action(async (prompt: string, opts) => {
    const config = ConfigManager.load();
    const { HotonClient } = await import('./client/index.js');
    const { AgentLoop } = await import('./agent/index.js');
    const { PermissionService } = await import('./permission/index.js');
    const { ToolRegistry } = await import('./tools/index.js');
    const { BashTool } = await import('./tools/bash.js');
    const { WriteTool } = await import('./tools/write.js');
    const { EditTool } = await import('./tools/edit.js');
    const { ViewTool } = await import('./tools/view.js');
    const { GrepTool } = await import('./tools/grep.js');
    const { GlobTool } = await import('./tools/glob.js');
    const { LsTool } = await import('./tools/ls.js');
    const { FetchTool } = await import('./tools/fetch.js');
    const { DiagnosticsTool } = await import('./tools/diagnostics.js');
    const { AgentTool } = await import('./tools/agent.js');
    const { SubagentManager } = await import('./subagents/manager.js');
    const { v4: uuidv4 } = await import('uuid');

    const client = new HotonClient(config.server_url, config);
    const permissionSvc = new PermissionService();
    const subagentManager = new SubagentManager();
    const model = opts.model ?? config.default_model ?? 'claude-3-5-sonnet-20241022';
    const cwd = process.cwd();
    const registry = new ToolRegistry();
    [new BashTool(), new WriteTool(), new EditTool(), new ViewTool(),
     new GrepTool(), new GlobTool(), new LsTool(), new FetchTool(), new DiagnosticsTool(),
     new AgentTool(client, model, opts.provider, 8096, registry, subagentManager, cwd)]
      .forEach(t => registry.register(t));

    permissionSvc.on('request', (req: any) => permissionSvc.grantOnce(req.id));

    const agent = new AgentLoop({
      client, model, maxTokens: getDefaultMaxTokens(model),
      systemPrompt: opts.system,
      tools: registry, permissionSvc, workingDir: process.cwd(),
      providerId: opts.provider,
    });

    const messages = [{ role: 'user' as const, content: prompt }];
    for await (const event of agent.run(uuidv4(), messages)) {
      if (event.type === 'token') process.stdout.write(event.text);
      else if (event.type === 'tool_call') console.error(`\n[tool: ${event.toolName}]`);
      else if (event.type === 'tool_result') console.error(`[result: ${event.content.slice(0, 80)}]`);
      else if (event.type === 'done') { console.log(); process.exit(0); }
      else if (event.type === 'error') { console.error(`\nError: ${event.message}`); process.exit(1); }
    }
  });

const configCmd = program
  .command('config')
  .description('Show or set configuration');

configCmd
  .addCommand(
    new Command('show')
      .description('Show current config')
      .action(() => {
        const config = ConfigManager.load();
        console.log(JSON.stringify(config, null, 2));
      })
  )
  .addCommand(
    new Command('set')
      .description('Set a config value')
      .argument('<key>', 'Config key')
      .argument('<value>', 'Config value')
      .action((key: string, value: string) => {
        const config = ConfigManager.load() as any;
        config[key] = value;
        ConfigManager.save(config);
        console.log(`Set ${key} = ${value}`);
      })
  );

if (process.argv.length === 2) {
  process.argv.push('chat');
}

program.parse(process.argv);
