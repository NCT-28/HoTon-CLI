import React from 'react';
import { Text } from 'ink';
import stringWidth from 'string-width';
import { theme } from './semanticColors.js';

interface RenderInlineProps {
  text: string;
  textColor?: string;
}

export function renderInlineToAnsi(text: string): string {
  const inlineRegex =
    /(\*\*.*?\*\*|\*.*?\*|_.*?_|~~.*?~~|\[.*?\]\(.*?\)|`+.+?`+|<u>.*?<\/u>|https?:\/\/\S+)/g;

  const ansiFmt = {
    bold: (t: string) => `\x1b[1m${t}\x1b[22m`,
    italic: (t: string) => `\x1b[3m${t}\x1b[23m`,
    underline: (t: string) => `\x1b[4m${t}\x1b[24m`,
    strikethrough: (t: string) => `\x1b[9m${t}\x1b[29m`,
  };

  const color = (t: string, c: string) => `\x1b[38;2;${hexToRgb(c).join(';')}m${t}\x1b[39m`;

  let result = '';
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = inlineRegex.exec(text)) !== null) {
    result += text.slice(lastIndex, match.index);
    const fullMatch = match[0]!;
    let rendered: string | null = null;

    if (fullMatch.startsWith('**') && fullMatch.endsWith('**') && fullMatch.length > 4) {
      rendered = ansiFmt.bold(fullMatch.slice(2, -2));
    } else if (
      fullMatch.length > 2 &&
      ((fullMatch.startsWith('*') && fullMatch.endsWith('*')) ||
        (fullMatch.startsWith('_') && fullMatch.endsWith('_'))) &&
      !/\w/.test(text.substring(match.index - 1, match.index)) &&
      !/\w/.test(text.substring(inlineRegex.lastIndex, inlineRegex.lastIndex + 1)) &&
      !/\S[./\\]/.test(text.substring(match.index - 2, match.index)) &&
      !/[./\\]\S/.test(text.substring(inlineRegex.lastIndex, inlineRegex.lastIndex + 2))
    ) {
      rendered = ansiFmt.italic(fullMatch.slice(1, -1));
    } else if (fullMatch.startsWith('~~') && fullMatch.endsWith('~~') && fullMatch.length > 4) {
      rendered = ansiFmt.strikethrough(fullMatch.slice(2, -2));
    } else if (fullMatch.startsWith('`') && fullMatch.endsWith('`') && fullMatch.length > 1) {
      const codeMatch = fullMatch.match(/^(`+)(.+?)\1$/s);
      if (codeMatch?.[2]) rendered = color(codeMatch[2], theme.text.code);
    } else if (
      fullMatch.startsWith('[') &&
      fullMatch.includes('](') &&
      fullMatch.endsWith(')')
    ) {
      const linkMatch = fullMatch.match(/\[(.*?)\]\((.*?)\)/);
      if (linkMatch) rendered = `${linkMatch[1]} ${color(`(${linkMatch[2]})`, theme.text.link)}`;
    } else if (fullMatch.startsWith('<u>') && fullMatch.endsWith('</u>') && fullMatch.length > 7) {
      rendered = ansiFmt.underline(fullMatch.slice(3, -4));
    } else if (/^https?:\/\//.test(fullMatch)) {
      rendered = color(fullMatch, theme.text.link);
    }

    result += rendered ?? fullMatch;
    lastIndex = inlineRegex.lastIndex;
  }

  result += text.slice(lastIndex);
  return result;
}

function hexToRgb(color: string): [number, number, number] {
  const fallback: [number, number, number] = [255, 255, 255];
  const m = color.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!m) return fallback;
  const hex = m[1]!.length === 3
    ? m[1]!.split('').map(x => x + x).join('')
    : m[1]!;
  return [
    parseInt(hex.slice(0, 2), 16),
    parseInt(hex.slice(2, 4), 16),
    parseInt(hex.slice(4, 6), 16),
  ];
}

const RenderInlineInternal: React.FC<RenderInlineProps> = ({
  text,
  textColor = theme.text.primary,
}) => {
  if (!/[*_~`<[https?:]/.test(text)) {
    return <Text color={textColor}>{text}</Text>;
  }

  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  const inlineRegex =
    /(\*\*.*?\*\*|\*.*?\*|_.*?_|~~.*?~~|\[.*?\]\(.*?\)|`+.+?`+|<u>.*?<\/u>|https?:\/\/\S+)/g;
  let match: RegExpExecArray | null;

  while ((match = inlineRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(<Text key={`t-${lastIndex}`}>{text.slice(lastIndex, match.index)}</Text>);
    }

    const fullMatch = match[0]!;
    const key = `m-${match.index}`;
    let node: React.ReactNode | null = null;

    if (fullMatch.startsWith('**') && fullMatch.endsWith('**') && fullMatch.length > 4) {
      node = <Text key={key} bold>{fullMatch.slice(2, -2)}</Text>;
    } else if (
      fullMatch.length > 2 &&
      ((fullMatch.startsWith('*') && fullMatch.endsWith('*')) ||
        (fullMatch.startsWith('_') && fullMatch.endsWith('_'))) &&
      !/\w/.test(text.substring(match.index - 1, match.index)) &&
      !/\w/.test(text.substring(inlineRegex.lastIndex, inlineRegex.lastIndex + 1)) &&
      !/\S[./\\]/.test(text.substring(match.index - 2, match.index)) &&
      !/[./\\]\S/.test(text.substring(inlineRegex.lastIndex, inlineRegex.lastIndex + 2))
    ) {
      node = <Text key={key} italic>{fullMatch.slice(1, -1)}</Text>;
    } else if (fullMatch.startsWith('~~') && fullMatch.endsWith('~~') && fullMatch.length > 4) {
      node = <Text key={key} strikethrough>{fullMatch.slice(2, -2)}</Text>;
    } else if (fullMatch.startsWith('`') && fullMatch.endsWith('`') && fullMatch.length > 1) {
      const codeMatch = fullMatch.match(/^(`+)(.+?)\1$/s);
      if (codeMatch?.[2]) node = <Text key={key} color={theme.text.code}>{codeMatch[2]}</Text>;
    } else if (
      fullMatch.startsWith('[') &&
      fullMatch.includes('](') &&
      fullMatch.endsWith(')')
    ) {
      const linkMatch = fullMatch.match(/\[(.*?)\]\((.*?)\)/);
      if (linkMatch) {
        node = (
          <Text key={key}>
            {linkMatch[1]}
            <Text color={theme.text.link}> ({linkMatch[2]})</Text>
          </Text>
        );
      }
    } else if (fullMatch.startsWith('<u>') && fullMatch.endsWith('</u>') && fullMatch.length > 7) {
      node = <Text key={key} underline>{fullMatch.slice(3, -4)}</Text>;
    } else if (/^https?:\/\//.test(fullMatch)) {
      node = <Text key={key} color={theme.text.link}>{fullMatch}</Text>;
    }

    nodes.push(node ?? <Text key={key}>{fullMatch}</Text>);
    lastIndex = inlineRegex.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(<Text key={`t-${lastIndex}`}>{text.slice(lastIndex)}</Text>);
  }

  return <>{nodes}</>;
};

export const RenderInline = React.memo(RenderInlineInternal);

export function getPlainTextLength(text: string): number {
  const cleanText = text
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/\*(.*?)\*/g, '$1')
    .replace(/_(.*?)_/g, '$1')
    .replace(/~~(.*?)~~/g, '$1')
    .replace(/`(.*?)`/g, '$1')
    .replace(/<u>(.*?)<\/u>/g, '$1')
    .replace(/\[(.*?)\]\((.*?)\)/g, '$1');
  return stringWidth(cleanText);
}
