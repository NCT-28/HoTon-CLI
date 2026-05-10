import chalk from 'chalk';

export function renderMarkdown(text: string): string {
  let result = text;

  // Code blocks
  result = result.replace(/```[\w]*\n([\s\S]*?)```/g, (_m, code) => {
    return chalk.gray('  ' + code.trimEnd().split('\n').join('\n  '));
  });

  // Inline code
  result = result.replace(/`([^`]+)`/g, (_m, code) => chalk.cyan(code));

  // Bold
  result = result.replace(/\*\*([^*]+)\*\*/g, (_m, t) => chalk.bold(t));

  // Italic
  result = result.replace(/\*([^*]+)\*/g, (_m, t) => chalk.italic(t));

  // Headings
  result = result.replace(/^#{1,6}\s+(.+)$/gm, (_m, t) => chalk.bold.white(t));

  // Links
  result = result.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_m, text, url) => `${text} ${chalk.dim(`(${url})`)}`);

  // List items
  result = result.replace(/^[-*]\s+/gm, '• ');

  return result;
}
