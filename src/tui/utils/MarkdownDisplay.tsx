import React from 'react';
import { Text, Box } from 'ink';
import { theme } from './semanticColors.js';
import { colorizeCode } from './CodeColorizer.js';
import { TableRenderer, type ColumnAlign } from './TableRenderer.js';
import { RenderInline } from './InlineMarkdownRenderer.js';

interface MarkdownDisplayProps {
  text: string;
  isPending: boolean;
  availableTerminalHeight?: number;
  contentWidth: number;
  textColor?: string;
}

const EMPTY_LINE_HEIGHT = 1;
const CODE_BLOCK_PREFIX_PADDING = 1;
const LIST_ITEM_PREFIX_PADDING = 1;

const MarkdownDisplayInternal: React.FC<MarkdownDisplayProps> = ({
  text,
  isPending,
  availableTerminalHeight,
  contentWidth,
  textColor = theme.text.primary,
}) => {
  if (!text) return <></>;

  const safeWidth = Math.max(contentWidth, 20);
  const lines = text.split(/\r?\n/);
  const headerRegex = /^ *(#{1,4}) +(.*)/;
  const codeFenceRegex = /^ *(`{3,}|~{3,}) *(\w*?) *$/;
  const ulItemRegex = /^([ \t]*)([-*+]) +(.*)/;
  const olItemRegex = /^([ \t]*)(\d+)\. +(.*)/;
  const hrRegex = /^ *([-*_] *){3,} *$/;
  const tableRowRegex = /^\s*\|(.+)\|\s*$/;
  const tableSeparatorRegex =
    /^(?=.*\|)\s*\|?\s*(:?-+:?)\s*(\|\s*(:?-+:?)\s*)*\|?\s*$/;

  const parseTableAligns = (line: string): ColumnAlign[] =>
    line
      .split(/(?<!\\)\|/)
      .map(cell => cell.trim())
      .filter(cell => cell.length > 0)
      .map((cell) => {
        const startsWithColon = cell.startsWith(':');
        const endsWithColon = cell.endsWith(':');
        if (startsWithColon && endsWithColon) return 'center';
        if (endsWithColon) return 'right';
        return 'left';
      });

  const contentBlocks: React.ReactNode[] = [];
  let inCodeBlock = false;
  let lastLineEmpty = true;
  let codeBlockContent: string[] = [];
  let codeBlockLang: string | null = null;
  let codeBlockFence = '';
  let inTable = false;
  let tableRows: string[][] = [];
  let tableHeaders: string[] = [];
  let tableAligns: ColumnAlign[] = [];

  function addBlock(block: React.ReactNode) {
    if (block) {
      contentBlocks.push(block);
      lastLineEmpty = false;
    }
  }

  lines.forEach((line, index) => {
    const key = `line-${index}`;

    if (inCodeBlock) {
      const fenceMatch = line.match(codeFenceRegex);
      if (
        fenceMatch &&
        fenceMatch[1].startsWith(codeBlockFence[0]!) &&
        fenceMatch[1].length >= codeBlockFence.length
      ) {
        addBlock(
          <RenderCodeBlock
            key={key}
            content={codeBlockContent}
            lang={codeBlockLang}
            isPending={isPending}
            availableTerminalHeight={availableTerminalHeight}
            contentWidth={safeWidth}
          />,
        );
        inCodeBlock = false;
        codeBlockContent = [];
        codeBlockLang = null;
        codeBlockFence = '';
      } else {
        codeBlockContent.push(line);
      }
      return;
    }

    const codeFenceMatch = line.match(codeFenceRegex);
    const headerMatch = line.match(headerRegex);
    const ulMatch = line.match(ulItemRegex);
    const olMatch = line.match(olItemRegex);
    const hrMatch = line.match(hrRegex);
    const tableRowMatch = line.match(tableRowRegex);
    const tableSeparatorMatch = line.match(tableSeparatorRegex);

    if (codeFenceMatch) {
      inCodeBlock = true;
      codeBlockFence = codeFenceMatch[1];
      codeBlockLang = codeFenceMatch[2] || null;
      return;
    }

    if (tableRowMatch && !inTable) {
      const potentialHeaders = tableRowMatch[1]
        .split(/(?<!\\)\|/)
        .map(cell => cell.trim().replaceAll('\\|', '|'));
      const nextLine = index + 1 < lines.length ? lines[index + 1]! : '';
      const sepMatch = nextLine.match(tableSeparatorRegex);
      const sepColCount = sepMatch
        ? nextLine.split(/(?<!\\)\|/).map(c => c.trim()).filter(c => c.length > 0).length
        : 0;

      if (sepMatch && sepColCount === potentialHeaders.length) {
        inTable = true;
        tableHeaders = potentialHeaders;
        tableRows = [];
        return;
      }
    }

    if (inTable && tableSeparatorMatch) {
      tableAligns = parseTableAligns(line);
      return;
    }

    if (inTable && tableRowMatch) {
      const cells = tableRowMatch[1]
        .split(/(?<!\\)\|/)
        .map(cell => cell.trim().replaceAll('\\|', '|'));
      while (cells.length < tableHeaders.length) cells.push('');
      if (cells.length > tableHeaders.length) cells.length = tableHeaders.length;
      tableRows.push(cells);
      return;
    }

    if (inTable && !tableRowMatch) {
      if (tableHeaders.length > 0 && tableRows.length > 0) {
        addBlock(
          <RenderTable
            key={`table-${contentBlocks.length}`}
            headers={tableHeaders}
            rows={tableRows}
            contentWidth={safeWidth}
            aligns={tableAligns}
          />,
        );
      }
      inTable = false;
      tableRows = [];
      tableHeaders = [];
      tableAligns = [];
    }

    if (hrMatch) {
      addBlock(
        <Box key={key}>
          <Text color={theme.text.secondary}>---</Text>
        </Box>,
      );
      return;
    }

    if (headerMatch) {
      const level = headerMatch[1].length;
      const headerText = headerMatch[2];
      const isItalic = level >= 4;
      addBlock(
        <Box key={key}>
          <Text bold={!isItalic} italic={isItalic} color={textColor}>
            <RenderInline text={headerText} textColor={textColor} />
          </Text>
        </Box>,
      );
      return;
    }

    if (ulMatch) {
      addBlock(
        <RenderListItem
          key={key}
          itemText={ulMatch[3]}
          type="ul"
          marker={ulMatch[2]}
          leadingWhitespace={ulMatch[1]}
          textColor={textColor}
        />,
      );
      return;
    }

    if (olMatch) {
      addBlock(
        <RenderListItem
          key={key}
          itemText={olMatch[3]}
          type="ol"
          marker={olMatch[2]}
          leadingWhitespace={olMatch[1]}
          textColor={textColor}
        />,
      );
      return;
    }

    if (line.trim().length === 0) {
      if (!lastLineEmpty) {
        contentBlocks.push(<Box key={`spacer-${index}`} height={EMPTY_LINE_HEIGHT} />);
        lastLineEmpty = true;
      }
      return;
    }

    addBlock(
      <Box key={key}>
        <Text wrap="wrap" color={textColor}>
          <RenderInline text={line} textColor={textColor} />
        </Text>
      </Box>,
    );
  });

  if (inCodeBlock) {
    addBlock(
      <RenderCodeBlock
        key="line-eof"
        content={codeBlockContent}
        lang={codeBlockLang}
        isPending={isPending}
        availableTerminalHeight={availableTerminalHeight}
        contentWidth={safeWidth}
      />,
    );
  }

  if (inTable && tableHeaders.length > 0 && tableRows.length > 0) {
    addBlock(
      <RenderTable
        key={`table-${contentBlocks.length}`}
        headers={tableHeaders}
        rows={tableRows}
        contentWidth={safeWidth}
        aligns={tableAligns}
      />,
    );
  }

  return <>{contentBlocks}</>;
};

interface RenderCodeBlockProps {
  content: string[];
  lang: string | null;
  isPending: boolean;
  availableTerminalHeight?: number;
  contentWidth: number;
}

const RenderCodeBlockInternal: React.FC<RenderCodeBlockProps> = ({
  content,
  lang,
  isPending,
  availableTerminalHeight,
  contentWidth,
}) => {
  const RESERVED_LINES = 2;
  const MIN_LINES_FOR_MESSAGE = 1;

  if (isPending && availableTerminalHeight !== undefined) {
    const maxLines = Math.max(0, availableTerminalHeight - RESERVED_LINES);
    if (content.length > maxLines) {
      if (maxLines < MIN_LINES_FOR_MESSAGE) {
        return (
          <Box paddingLeft={CODE_BLOCK_PREFIX_PADDING}>
            <Text color={theme.text.secondary}>... code is being written ...</Text>
          </Box>
        );
      }
      const truncated = content.slice(0, maxLines);
      return (
        <Box paddingLeft={CODE_BLOCK_PREFIX_PADDING} flexDirection="column">
          {colorizeCode(
            truncated.join('\n'),
            lang,
            availableTerminalHeight,
            contentWidth - CODE_BLOCK_PREFIX_PADDING,
          )}
          <Text color={theme.text.secondary}>... generating more ...</Text>
        </Box>
      );
    }
  }

  return (
    <Box
      paddingLeft={CODE_BLOCK_PREFIX_PADDING}
      flexDirection="column"
      width={contentWidth}
      flexShrink={0}
    >
      {colorizeCode(
        content.join('\n'),
        lang,
        availableTerminalHeight,
        contentWidth - CODE_BLOCK_PREFIX_PADDING,
      )}
    </Box>
  );
};

const RenderCodeBlock = React.memo(RenderCodeBlockInternal);

interface RenderListItemProps {
  itemText: string;
  type: 'ul' | 'ol';
  marker: string;
  leadingWhitespace?: string;
  textColor?: string;
}

const RenderListItemInternal: React.FC<RenderListItemProps> = ({
  itemText,
  type,
  marker,
  leadingWhitespace = '',
  textColor = theme.text.primary,
}) => {
  const prefix = type === 'ol' ? `${marker}. ` : `${marker} `;
  const indentation = leadingWhitespace.length;

  return (
    <Box paddingLeft={indentation + LIST_ITEM_PREFIX_PADDING}>
      <Text wrap="wrap" color={textColor}>
        {prefix}
        <RenderInline text={itemText} textColor={textColor} />
      </Text>
    </Box>
  );
};

const RenderListItem = React.memo(RenderListItemInternal);

interface RenderTableProps {
  headers: string[];
  rows: string[][];
  contentWidth: number;
  aligns?: ColumnAlign[];
}

const RenderTableInternal: React.FC<RenderTableProps> = ({
  headers,
  rows,
  contentWidth,
  aligns,
}) => (
  <TableRenderer
    headers={headers}
    rows={rows}
    contentWidth={contentWidth}
    aligns={aligns}
  />
);

const RenderTable = React.memo(RenderTableInternal);

export const MarkdownDisplay = React.memo(MarkdownDisplayInternal);
