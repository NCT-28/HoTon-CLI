import { Command } from 'commander';
import { HotonClient } from './index.js';
import { ConfigManager } from '../config.js';
import chalk from 'chalk';

export function registerModelsCommand(program: Command): void {
  const models = program.command('models').description('Manage models');

  models
    .command('list')
    .description('List available models')
    .option('--provider <id>', 'Filter by provider')
    .action(async (opts) => {
      const config = ConfigManager.load();
      const client = new HotonClient(config.server_url, config);
      try {
        const path = opts.provider ? `/api/providers/${opts.provider}/models` : '/api/models';
        const res = await client.get(path);
        const list = Array.isArray(res) ? res : res.models ?? [];
        if (list.length === 0) { console.log(chalk.dim('No models.')); return; }
        for (const m of list) {
          const name = typeof m === 'string' ? m : (m.id ?? m.name ?? JSON.stringify(m));
          console.log(`  ${chalk.cyan(name)}`);
        }
      } catch (e: any) { console.error(chalk.red(e.message)); }
    });

  models
    .command('download <model>')
    .description('Download a model')
    .option('--provider <id>', 'Provider id')
    .action(async (model: string, opts) => {
      const config = ConfigManager.load();
      const client = new HotonClient(config.server_url, config);
      try {
        const path = opts.provider ? `/api/providers/${opts.provider}/models/download` : '/api/models/download';
        await client.post(path, { model });
        console.log(chalk.green(`Download started: ${model}`));
      } catch (e: any) { console.error(chalk.red(e.message)); }
    });

  models
    .command('load <model>')
    .description('Load a model into memory')
    .option('--provider <id>', 'Provider id')
    .action(async (model: string, opts) => {
      const config = ConfigManager.load();
      const client = new HotonClient(config.server_url, config);
      try {
        const path = opts.provider ? `/api/providers/${opts.provider}/models/load` : '/api/models/load';
        await client.post(path, { model });
        console.log(chalk.green(`Model loaded: ${model}`));
      } catch (e: any) { console.error(chalk.red(e.message)); }
    });

  models
    .command('unload <model>')
    .description('Unload a model')
    .option('--provider <id>', 'Provider id')
    .action(async (model: string, opts) => {
      const config = ConfigManager.load();
      const client = new HotonClient(config.server_url, config);
      try {
        const path = opts.provider ? `/api/providers/${opts.provider}/models/unload` : '/api/models/unload';
        await client.post(path, { model });
        console.log(chalk.green(`Model unloaded: ${model}`));
      } catch (e: any) { console.error(chalk.red(e.message)); }
    });
}
