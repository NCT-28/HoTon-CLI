import { Command } from 'commander';
import { getDb, listSessions, getMessages, deleteSession } from './db.js';
import chalk from 'chalk';

export function registerSessionsCommand(program: Command): void {
  const sessions = program.command('sessions').description('Manage local chat sessions');

  sessions
    .command('list')
    .description('List all sessions')
    .action(() => {
      const db = getDb();
      const all = listSessions(db);
      if (all.length === 0) {
        console.log(chalk.dim('No sessions found.'));
        return;
      }
      for (const s of all) {
        const date = new Date(s.updated_at).toLocaleString();
        const summary = s.summary ? chalk.dim(` — ${s.summary}`) : '';
        console.log(`${chalk.cyan(s.id.slice(0, 8))}  ${chalk.dim(date)}${summary}`);
      }
    });

  sessions
    .command('show <id>')
    .description('Show messages in a session')
    .action((id: string) => {
      const db = getDb();
      const msgs = getMessages(db, id);
      if (msgs.length === 0) {
        console.log(chalk.dim('No messages found.'));
        return;
      }
      for (const m of msgs) {
        const prefix = m.role === 'user' ? chalk.cyan('User:') : chalk.white('Assistant:');
        let content: string;
        try {
          const parsed = JSON.parse(m.content);
          if (Array.isArray(parsed)) {
            content = parsed.map((b: any) => (b.text ?? JSON.stringify(b))).join('');
          } else {
            content = String(parsed);
          }
        } catch {
          content = m.content;
        }
        console.log(`${prefix} ${content}\n`);
      }
    });

  sessions
    .command('delete <id>')
    .description('Delete a session')
    .action((id: string) => {
      const db = getDb();
      deleteSession(db, id);
      console.log(chalk.green(`Session ${id} deleted.`));
    });
}
