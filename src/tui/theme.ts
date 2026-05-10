export interface Theme {
  name: string;
  user: string;
  assistant: string;
  info: string;
  error: string;
  thinking: string;
  toolCall: string;
  toolResult: string;
  sidebar: string;
  statusBar: string;
  border: string;
  input: string;
  heading: string;
  code: string;
  dim: string;
}

export interface SemanticColors {
  text: {
    primary: string;
    secondary: string;
    link: string;
    accent: string;
    code: string;
  };
  background: {
    primary: string;
    diff: {
      added: string;
      removed: string;
    };
  };
  border: {
    default: string;
    focused: string;
  };
  ui: {
    comment: string;
    symbol: string;
    gradient?: string[];
  };
  status: {
    error: string;
    success: string;
    warning: string;
    errorDim: string;
    warningDim: string;
  };
}

export interface CodeTheme {
  defaultColor: string;
  lineNumber: string;
  keyword: string;
  string: string;
  number: string;
  comment: string;
  type: string;
  functionName: string;
  variable: string;
  builtIn: string;
  attribute: string;
  title: string;
  literal: string;
  regexp: string;
}

export const darkTheme: Theme = {
  name: 'dark',
  user: '#56B6C2',
  assistant: '#ABB2BF',
  info: '#5C6370',
  error: '#E06C75',
  thinking: '#C678DD',
  toolCall: '#E5C07B',
  toolResult: '#98C379',
  sidebar: '#2C313A',
  statusBar: '#21252B',
  border: '#3E4452',
  input: '#E5C07B',
  heading: '#E5C07B',
  code: '#98C379',
  dim: '#5C6370',
};

export const lightTheme: Theme = {
  name: 'light',
  user: '#0066CC',
  assistant: '#333333',
  info: '#888888',
  error: '#CC0000',
  thinking: '#7700CC',
  toolCall: '#AA6600',
  toolResult: '#006600',
  sidebar: '#F5F5F5',
  statusBar: '#E8E8E8',
  border: '#CCCCCC',
  input: '#AA6600',
  heading: '#AA6600',
  code: '#006600',
  dim: '#888888',
};

/** Dracula — adapted from qwen-cli (Apache-2.0) */
export const draculaTheme: Theme = {
  name: 'dracula',
  user: '#8BE9FD',
  assistant: '#F8F8F2',
  info: '#6272A4',
  error: '#FF5555',
  thinking: '#BD93F9',
  toolCall: '#FFB86C',
  toolResult: '#50FA7B',
  sidebar: '#282A36',
  statusBar: '#21222C',
  border: '#44475A',
  input: '#FFB86C',
  heading: '#FF79C6',
  code: '#50FA7B',
  dim: '#6272A4',
};

/** Ayu Dark — adapted from qwen-cli (Apache-2.0) */
export const ayuTheme: Theme = {
  name: 'ayu',
  user: '#39BAE6',
  assistant: '#BFBDB6',
  info: '#5C6773',
  error: '#FF3333',
  thinking: '#D2A6FF',
  toolCall: '#FFB454',
  toolResult: '#7FD962',
  sidebar: '#0D1017',
  statusBar: '#0A0E14',
  border: '#1A2030',
  input: '#FFB454',
  heading: '#FFB454',
  code: '#7FD962',
  dim: '#5C6773',
};

/** GitHub Dark — adapted from qwen-cli (Apache-2.0) */
export const githubDarkTheme: Theme = {
  name: 'github-dark',
  user: '#58A6FF',
  assistant: '#C9D1D9',
  info: '#8B949E',
  error: '#F85149',
  thinking: '#D2A8FF',
  toolCall: '#E3B341',
  toolResult: '#3FB950',
  sidebar: '#161B22',
  statusBar: '#0D1117',
  border: '#30363D',
  input: '#E3B341',
  heading: '#58A6FF',
  code: '#3FB950',
  dim: '#484F58',
};

export const themes: Theme[] = [darkTheme, lightTheme, draculaTheme, ayuTheme, githubDarkTheme];
export type ThemeName = 'dark' | 'light' | 'dracula' | 'ayu' | 'github-dark';

export function getTheme(name: string): Theme {
  return themes.find(t => t.name === name) ?? darkTheme;
}

export function listThemeNames(): string[] {
  return themes.map(t => t.name);
}

export function getSemanticTheme(name: string): SemanticColors {
  const t = getTheme(name);
  return {
    text: {
      primary: t.assistant,
      secondary: t.dim,
      link: t.user,
      accent: t.heading,
      code: t.code,
    },
    background: {
      primary: t.statusBar,
      diff: {
        added: '#144620',
        removed: '#86181D',
      },
    },
    border: {
      default: t.border,
      focused: t.user,
    },
    ui: {
      comment: t.dim,
      symbol: t.dim,
      gradient: [t.user, t.assistant, t.heading],
    },
    status: {
      error: t.error,
      success: t.toolResult,
      warning: t.toolCall,
      errorDim: t.error,
      warningDim: t.dim,
    },
  };
}

function makeCodeTheme(t: Theme): CodeTheme {
  return {
    defaultColor: t.assistant,
    lineNumber: t.dim,
    keyword: t.error,
    string: t.toolResult,
    number: t.user,
    comment: t.dim,
    type: t.heading,
    functionName: t.user,
    variable: t.assistant,
    builtIn: t.heading,
    attribute: t.user,
    title: t.heading,
    literal: t.user,
    regexp: t.toolCall,
  };
}

const codeThemes: Record<ThemeName, CodeTheme> = {
  dark: makeCodeTheme(darkTheme),
  light: makeCodeTheme(lightTheme),
  dracula: makeCodeTheme(draculaTheme),
  ayu: makeCodeTheme(ayuTheme),
  'github-dark': {
    defaultColor: '#c9d1d9',
    lineNumber: '#6e7681',
    keyword: '#ff7b72',
    string: '#a5d6ff',
    number: '#79c0ff',
    comment: '#8b949e',
    type: '#ffa657',
    functionName: '#d2a8ff',
    variable: '#c9d1d9',
    builtIn: '#79c0ff',
    attribute: '#79c0ff',
    title: '#d2a8ff',
    literal: '#79c0ff',
    regexp: '#a5d6ff',
  },
};

export function getCodeTheme(name: string): CodeTheme {
  const safeName = listThemeNames().includes(name) ? (name as ThemeName) : 'dark';
  return codeThemes[safeName];
}
