import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

export interface LspConfig {
  command: string;
  args?: string[];
}

export interface Config {
  server_url: string;
  api_key?: string;
  session_token?: string;
  refresh_token?: string;
  default_model?: string;
  default_provider?: string;
  lsp?: Record<string, LspConfig>;
}

const CONFIG_DIR = path.join(os.homedir(), '.config', 'hoton');
const CONFIG_PATH = path.join(CONFIG_DIR, 'config.json');

const DEFAULTS: Config = {
  server_url: 'http://localhost:8080',
};

export class ConfigManager {
  static load(): Config {
    if (!fs.existsSync(CONFIG_PATH)) {
      return { ...DEFAULTS };
    }
    try {
      const raw = fs.readFileSync(CONFIG_PATH, 'utf-8');
      const parsed = JSON.parse(raw) as Config;
      return this.validate({ ...DEFAULTS, ...parsed });
    } catch {
      return { ...DEFAULTS };
    }
  }

  static validate(config: Config): Config {
    if (typeof config.server_url !== 'string' || !config.server_url) {
      config.server_url = DEFAULTS.server_url;
    }
    if (config.api_key !== undefined && typeof config.api_key !== 'string') {
      config.api_key = undefined;
    }
    if (config.session_token !== undefined && typeof config.session_token !== 'string') {
      config.session_token = undefined;
    }
    if (config.refresh_token !== undefined && typeof config.refresh_token !== 'string') {
      config.refresh_token = undefined;
    }
    if (config.default_model !== undefined && typeof config.default_model !== 'string') {
      config.default_model = undefined;
    }
    if (config.default_provider !== undefined && typeof config.default_provider !== 'string') {
      config.default_provider = undefined;
    }
    return config;
  }

  static save(config: Config): void {
    fs.mkdirSync(CONFIG_DIR, { recursive: true });
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2), 'utf-8');
  }
}
