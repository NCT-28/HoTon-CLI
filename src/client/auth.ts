import { Command } from 'commander';
import { ConfigManager } from '../config.js';
import { HotonClient } from './index.js';
import chalk from 'chalk';
import * as readline from 'readline';
import * as tty from 'tty';

function askPassword(): Promise<string> {
  return new Promise((resolve) => {
    const { stdin, stdout } = process;
    if (!tty.isatty(stdin.fd)) {
      // Not a TTY — fall back to visible input (CI environments etc.)
      const rl = readline.createInterface({ input: stdin, output: stdout });
      rl.question('Password: ', (password) => {
        stdout.write('\r\n');
        rl.close();
        resolve(password);
      });
      return;
    }

    // Enable raw mode to prevent terminal echo
    const setRaw = () => { try { (stdin as any).setRawMode?.(true); } catch { /* ignore */ } };
    const unsetRaw = () => { try { (stdin as any).setRawMode?.(false); } catch { /* ignore */ } };
    setRaw();

    stdout.write('Password: ');
    const chunks: string[] = [];

    const onData = (chunk: Buffer) => {
      const str = chunk.toString();
      if (str.includes('\r') || str.includes('\n')) {
        stdin.removeListener('data', onData);
        unsetRaw();
        stdout.write('\r\n');
        resolve(chunks.join(''));
      } else if (str === '\x03') {
        // Ctrl-C
        stdin.removeListener('data', onData);
        unsetRaw();
        stdout.write('^C');
        resolve('');
      } else {
        chunks.push(str);
        stdout.write('*');
      }
    };

    stdin.on('data', onData);
    stdin.resume();
  });
}

export function registerAuthCommand(program: Command): void {
  const auth = program.command('auth').description('Authentication commands');

  auth
    .command('login')
    .description('Login to HoTon cloud')
    .option('-u, --username <username>', 'Username')
    .option('-p, --password <password>', 'Password (not recommended for security)')
    .option('--token <token>', 'Use an existing access token')
    .action(async (opts) => {
      const config = ConfigManager.load();

      try {
        let sessionToken: string;

        // Token-based login (SSO or pre-generated token)
        if (opts.token) {
          // Clear stale refresh token to avoid refreshing wrong session
          config.refresh_token = undefined;
          sessionToken = opts.token;
        } else {
          // Interactive login with username/password
          const username = opts.username ?? await new Promise<string>((resolve) => {
            const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
            rl.question('Username: ', (answer) => {
              rl.close();
              resolve(answer);
            });
          });
          if (!username.trim()) {
            console.log(chalk.red('Username is required'));
            return;
          }

          const password = opts.password ?? await askPassword();
          if (!password) {
            console.log(chalk.red('Password is required'));
            return;
          }

          // Attempt login
          console.log(chalk.dim('\nAuthenticating...'));

          const response = await fetch(`${config.server_url}/api/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, password }),
          });

          if (!response.ok) {
            const error = await response.text().catch(() => 'Unknown error');
            console.log(chalk.red(`\nLogin failed: ${response.status} ${error}`));
            return;
          }

          const data = await response.json();
          sessionToken = data.token ?? data.access_token ?? data.session_token ?? data.sessionToken;

          if (!sessionToken) {
            console.log(chalk.red('\nLogin failed: No token received from server'));
            return;
          }

          // Store access token
          config.session_token = sessionToken;

          // Store refresh token if returned (LMR rotates on every refresh)
          if (data.refresh_token) {
            config.refresh_token = data.refresh_token;
          }
        }

        // Save session token
        config.session_token = sessionToken;
        ConfigManager.save(config);

        console.log(chalk.green('\n✓ Logged in successfully!'));

        // Verify token via /api/auth/status (public endpoint, no /me needed)
        try {
          const verifyClient = new HotonClient(config.server_url, sessionToken);
          const status = await verifyClient.get('/api/auth/status');
          if (status && status.user) {
            const displayName = status.user.name ?? status.user.username ?? status.user.email ?? 'User';
            console.log(chalk.dim(`  Welcome, ${displayName}!`));
          }
        } catch {
          // Token might work for API calls even if status fails
        }

      } catch (e: any) {
        console.log(chalk.red(`\nLogin error: ${e.message}`));
      }
    });

  auth
    .command('logout')
    .description('Logout and clear saved session')
    .action(() => {
      const config = ConfigManager.load();
      const hadSession = !!(config.session_token || config.api_key);

      delete config.session_token;
      delete config.refresh_token;
      delete config.api_key;
      ConfigManager.save(config);

      if (hadSession) {
        console.log(chalk.green('Logged out successfully.'));
      } else {
        console.log(chalk.dim('No active session to logout from.'));
      }
    });

  auth
    .command('set-key <key>')
    .description('Set API key for authentication (alternative to login)')
    .action((key: string) => {
      const config = ConfigManager.load();
      config.api_key = key;
      ConfigManager.save(config);
      console.log(chalk.green('API key saved.'));
    });

  auth
    .command('clear')
    .description('Remove saved credentials (api key and session)')
    .action(() => {
      const config = ConfigManager.load();
      delete config.api_key;
      delete config.session_token;
      delete config.refresh_token;
      ConfigManager.save(config);
      console.log(chalk.green('Credentials cleared.'));
    });

  auth
    .command('status')
    .description('Show auth status and user info')
    .action(async () => {
      const config = ConfigManager.load();

      if (config.session_token) {
        console.log(chalk.green('✓ Authenticated (Session)'));
        const masked = config.session_token.slice(0, 8) + '****';
        console.log(chalk.dim(`  Token: ${masked}`));
        if (config.refresh_token) {
          console.log(chalk.dim('  (Refresh token available)'));
        }

        // Fetch user info via /api/auth/status
        try {
          const client = new HotonClient(config.server_url, config.session_token);
          const status = await client.get('/api/auth/status');
          if (status && status.user) {
            const displayName = status.user.name ?? status.user.username ?? status.user.email;
            if (displayName) {
              console.log(chalk.dim(`  User: ${displayName}`));
            }
          }
        } catch {
          console.log(chalk.dim('  (Could not fetch user info)'));
        }

        console.log(`Server: ${config.server_url}`);
      } else if (config.api_key) {
        const masked = config.api_key.slice(0, 8) + '****';
        console.log(chalk.green('✓ Authenticated (API Key)'));
        console.log(chalk.dim(`  Key: ${masked}`));
        console.log(`Server: ${config.server_url}`);
      } else {
        console.log(chalk.yellow('⚠ Not authenticated.'));
        console.log(chalk.dim('  Run: hoton auth login'));
        console.log(chalk.dim('  Or:  hoton auth set-key <key>'));
      }
    });

  auth
    .command('token')
    .description('Show or refresh auth token')
    .action(async () => {
      const config = ConfigManager.load();

      if (config.session_token) {
        console.log(`Current token: ${config.session_token.slice(0, 20)}...`);

        // Refresh token if available
        if (config.refresh_token) {
          try {
            const client = new HotonClient(config.server_url, config.session_token);
            const result = await client.post('/api/auth/refresh', { refresh_token: config.refresh_token });
            if (result?.access_token) {
              config.session_token = result.access_token;
              if (result.refresh_token) {
                config.refresh_token = result.refresh_token;
              }
              ConfigManager.save(config);
              console.log(chalk.green('✓ Token refreshed'));
              return;
            }
          } catch (e: any) {
            console.log(chalk.dim(`Token refresh failed: ${e.message}`));
          }
        } else {
          console.log(chalk.dim('(No refresh token stored — cannot refresh)'));
        }
      } else {
        console.log(chalk.yellow('No session token found. Login first: hoton auth login'));
      }
    });
}