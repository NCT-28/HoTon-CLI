import { getSemanticTheme } from '../theme.js';

let activeThemeName = 'dark';

export function setActiveThemeName(themeName: string) {
  activeThemeName = themeName;
}

export function getActiveThemeName() {
  return activeThemeName;
}

export const theme = {
  get text() {
    return getSemanticTheme(activeThemeName).text;
  },
  get background() {
    return getSemanticTheme(activeThemeName).background;
  },
  get border() {
    return getSemanticTheme(activeThemeName).border;
  },
  get ui() {
    return getSemanticTheme(activeThemeName).ui;
  },
  get status() {
    return getSemanticTheme(activeThemeName).status;
  },
};
