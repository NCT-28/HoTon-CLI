import { Command } from 'commander';
import { HotonClient } from './index.js';
import { ConfigManager } from '../config.js';
import chalk from 'chalk';

export function registerProvidersCommand(program: Command): void {
  const providers = program.command('providers').description('Manage LMR providers');

  providers
    .command('list')
    .description('List all providers')
    .action(async () => {
      const config = ConfigManager.load();
      const client = new HotonClient(config.server_url, config);
      try {
        const res = await client.get('/api/providers');
        const list = Array.isArray(res) ? res : res.providers ?? [];
        if (list.length === 0) { console.log(chalk.dim('No providers.')); return; }
        for (const p of list) {
          console.log(`${chalk.cyan(p.id)}  ${p.display_name ?? p.provider_type ?? ''}`);
        }
      } catch (e: any) { console.error(chalk.red(e.message)); }
    });

  providers
    .command('add')
    .description('Add a provider')
    .requiredOption('--type <type>', 'Provider type (e.g. openai, anthropic)')
    .requiredOption('--name <name>', 'Display name')
    .option('--api-key <key>', 'API key')
    .option('--url <url>', 'Custom base URL')
    .action(async (opts) => {
      const config = ConfigManager.load();
      const client = new HotonClient(config.server_url, config);
      try {
        const p = await client.post('/api/providers', {
          provider_type: opts.type,
          display_name: opts.name,
          api_key: opts.apiKey,
          base_url: opts.url,
        });
        console.log(chalk.green(`Provider added: ${p.id}`));
      } catch (e: any) { console.error(chalk.red(e.message)); }
    });

  providers
    .command('remove <id>')
    .description('Remove a provider')
    .action(async (id: string) => {
      const config = ConfigManager.load();
      const client = new HotonClient(config.server_url, config);
      try {
        await client.delete(`/api/providers/${id}`);
        console.log(chalk.green(`Provider ${id} removed.`));
      } catch (e: any) { console.error(chalk.red(e.message)); }
    });

  providers
    .command('test <id>')
    .description('Test a provider connection')
    .action(async (id: string) => {
      const config = ConfigManager.load();
      const client = new HotonClient(config.server_url, config);
      try {
        const res = await client.post(`/api/providers/${id}/test`, {});
        console.log(chalk.green(`Provider ${id}: ${JSON.stringify(res)}`));
      } catch (e: any) { console.error(chalk.red(e.message)); }
    });
}
