import React from 'react';
import { Box, Text } from 'ink';
import { common, createLowlight } from 'lowlight';
import type { Root, Element, Text as HastText, RootContent, ElementContent } from 'hast';
import { getCodeTheme } from '../theme.js';
import { getActiveThemeName } from './semanticColors.js';
import { MaxSizedBox, MINIMUM_MAX_HEIGHT } from './MaxSizedBox.js';

const lowlight = createLowlight(common);

function getClassColor(className: string, codeTheme: ReturnType<typeof getCodeTheme>): string | undefined {
  const c = className.replace(/^hljs-/, '');
  if (['keyword', 'selector-tag'].includes(c)) return codeTheme.keyword;
  if (['string', 'doctag'].includes(c)) return codeTheme.string;
  if (['number', 'literal'].includes(c)) return codeTheme.number;
  if (['comment', 'quote'].includes(c)) return codeTheme.comment;
  if (['type', 'class', 'title', 'section'].includes(c)) return codeTheme.type;
  if (['function', 'title.function'].includes(c)) return codeTheme.functionName;
  if (['built_in', 'builtin-name'].includes(c)) return codeTheme.builtIn;
  if (['attr', 'attribute'].includes(c)) return codeTheme.attribute;
  if (['variable', 'template-variable'].includes(c)) return codeTheme.variable;
  if (['regexp', 'link'].includes(c)) return codeTheme.regexp;
  return undefined;
}

function renderHastNode(
  node: Root | Element | HastText | RootContent,
  codeTheme: ReturnType<typeof getCodeTheme>,
  inheritedColor?: string,
): React.ReactNode {
  if (node.type === 'text') {
    return <Text color={inheritedColor || codeTheme.defaultColor}>{node.value}</Text>;
  }

  if (node.type === 'element') {
    const classes = ((node.properties?.className as string[]) ?? []);
    let color = inheritedColor;
    for (let i = classes.length - 1; i >= 0; i--) {
      const candidate = getClassColor(classes[i]!, codeTheme);
      if (candidate) {
        color = candidate;
        break;
      }
    }
    return (
      <>
        {node.children?.map((child: ElementContent, idx: number) => (
          <React.Fragment key={idx}>{renderHastNode(child, codeTheme, color)}</React.Fragment>
        ))}
      </>
    );
  }

  if (node.type === 'root') {
    return (
      <>
        {node.children?.map((child: RootContent, idx: number) => (
          <React.Fragment key={idx}>{renderHastNode(child, codeTheme, inheritedColor)}</React.Fragment>
        ))}
      </>
    );
  }

  return null;
}

function highlightLine(line: string, language: string | null): Root {
  try {
    if (language) {
      return lowlight.highlight(language, line);
    }
  } catch {
    // fallback to auto below
  }
  return lowlight.highlightAuto(line);
}

export function colorizeLine(
  line: string,
  language: string | null,
  themeName?: string,
): React.ReactNode {
  const codeTheme = getCodeTheme(themeName ?? getActiveThemeName());
  try {
    return renderHastNode(highlightLine(line, language), codeTheme, undefined);
  } catch {
    return <Text color={codeTheme.defaultColor}>{line}</Text>;
  }
}

export function colorizeCode(
  code: string,
  language: string | null,
  availableHeight?: number,
  maxWidth?: number,
  themeName?: string,
  showLineNumbers = true,
  tabWidth = 2,
): React.ReactNode {
  const codeTheme = getCodeTheme(themeName ?? getActiveThemeName());
  const codeText = code.replace(/\n$/, '').replace(/\t/g, ' '.repeat(tabWidth));
  let lines = codeText.split('\n');
  const padWidth = String(lines.length).length;
  let hiddenLinesCount = 0;

  if (availableHeight !== undefined) {
    const safeHeight = Math.max(availableHeight, MINIMUM_MAX_HEIGHT);
    if (lines.length > safeHeight) {
      hiddenLinesCount = lines.length - safeHeight;
      lines = lines.slice(hiddenLinesCount);
    }
  }

  return (
    <MaxSizedBox
      maxHeight={availableHeight}
      maxWidth={maxWidth}
      additionalHiddenLinesCount={hiddenLinesCount}
      overflowDirection="top"
    >
      {lines.map((line, index) => (
        <Box key={index}>
          {showLineNumbers && (
            <Text color={codeTheme.lineNumber}>
              {`${String(index + 1 + hiddenLinesCount).padStart(padWidth, ' ')} `}
            </Text>
          )}
          <Box>
            {line.length === 0
              ? <Text color={codeTheme.defaultColor}> </Text>
              : colorizeLine(line, language, themeName)}
          </Box>
        </Box>
      ))}
    </MaxSizedBox>
  );
}
