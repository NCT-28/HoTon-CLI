import { Command } from 'commander';
import { HotonClient } from './index.js';
import { ConfigManager } from '../config.js';
import chalk from 'chalk';

export function registerConversationsCommand(program: Command): void {
  const conv = program.command('conversations').description('Manage server-side conversations');

  conv
    .command('list')
    .description('List conversations')
    .action(async () => {
      const config = ConfigManager.load();
      const client = new HotonClient(config.server_url, config);
      try {
        const res = await client.get('/api/conversations');
        const list = Array.isArray(res) ? res : res.conversations ?? [];
        if (list.length === 0) { console.log(chalk.dim('No conversations.')); return; }
        for (const c of list) {
          console.log(`${chalk.cyan(c.id)}  ${chalk.dim(c.updated_at ?? '')}`);
        }
      } catch (e: any) { console.error(chalk.red(e.message)); }
    });

  conv
    .command('show <id>')
    .description('Show a conversation')
    .action(async (id: string) => {
      const config = ConfigManager.load();
      const client = new HotonClient(config.server_url, config);
      try {
        const res = await client.get(`/api/conversations/${id}`);
        console.log(JSON.stringify(res, null, 2));
      } catch (e: any) { console.error(chalk.red(e.message)); }
    });

  conv
    .command('delete <id>')
    .description('Delete a conversation')
    .action(async (id: string) => {
      const config = ConfigManager.load();
      const client = new HotonClient(config.server_url, config);
      try {
        await client.delete(`/api/conversations/${id}`);
        console.log(chalk.green(`Conversation ${id} deleted.`));
      } catch (e: any) { console.error(chalk.red(e.message)); }
    });
}
