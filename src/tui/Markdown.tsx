import React, { type ReactNode } from "react";
import { Box, Text } from "ink";
import { sanitizeTerminalText } from "../util.js";

function renderInline(text: string): ReactNode[] {
  const parts = text.split(
    /(`[^`\n]+`|\*\*[^*\n]+\*\*|\*[^*\n]+\*|\[[^\]\n]+\]\([^)\n]+\))/g,
  );
  const nodes: ReactNode[] = [];
  for (const [index, part] of parts.entries()) {
    if (!part) continue;
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      nodes.push(
        <Text key={index} inverse>
          {part.slice(1, -1)}
        </Text>,
      );
    } else if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      nodes.push(
        <Text key={index} bold>
          {part.slice(2, -2)}
        </Text>,
      );
    } else if (
      part.startsWith("*") &&
      part.endsWith("*") &&
      part.length > 2 &&
      !part.startsWith("**")
    ) {
      nodes.push(
        <Text key={index} italic>
          {part.slice(1, -1)}
        </Text>,
      );
    } else if (part.startsWith("[")) {
      const match = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part);
      if (match) {
        nodes.push(
          <Text key={`${index}-label`} underline>
            {match[1]}
          </Text>,
        );
        if (match[1] !== match[2]) {
          nodes.push(
            <Text key={`${index}-url`} dimColor>
              {" "}
              ({match[2]})
            </Text>,
          );
        }
      } else {
        nodes.push(<Text key={index}>{part}</Text>);
      }
    } else {
      nodes.push(<Text key={index}>{part}</Text>);
    }
  }
  return nodes;
}

function CodeBlock({ language, lines }: { language: string; lines: string[] }) {
  const max = 60;
  const visible = lines.slice(0, max);
  return (
    <Box flexDirection="column" marginY={0}>
      <Text dimColor>{`  ╭─${language ? ` ${language}` : ""}`}</Text>
      {visible.map((line, index) => (
        <Text key={index} dimColor wrap="wrap">
          {`  │ ${line}`}
        </Text>
      ))}
      {lines.length > max && <Text dimColor>{`  │ … ${lines.length - max} more lines`}</Text>}
      <Text dimColor>  ╰─</Text>
    </Box>
  );
}

function proseLine(line: string, index: number): ReactNode {
  if (line.trim() === "") {
    return <Text key={index}> </Text>;
  }
  if (/^(\s*)([-*_])(\s*\2){2,}\s*$/.test(line)) {
    return (
      <Text key={index} dimColor>
        {"─".repeat(44)}
      </Text>
    );
  }
  const heading = /^(#{1,6})\s+(.*)$/.exec(line);
  if (heading) {
    return (
      <Text key={index} bold>
        {renderInline(heading[2]!)}
      </Text>
    );
  }
  const quote = /^>\s?(.*)$/.exec(line);
  if (quote) {
    return (
      <Text key={index} dimColor>
        {"│ "}
        {renderInline(quote[1]!)}
      </Text>
    );
  }
  const bullet = /^(\s*)[-*+]\s+(.*)$/.exec(line);
  if (bullet) {
    return (
      <Text key={index} wrap="wrap">
        {`${bullet[1]}• `}
        {renderInline(bullet[2]!)}
      </Text>
    );
  }
  const numbered = /^(\s*)(\d+[.)])\s+(.*)$/.exec(line);
  if (numbered) {
    return (
      <Text key={index} wrap="wrap">
        {`${numbered[1]}${numbered[2]} `}
        {renderInline(numbered[3]!)}
      </Text>
    );
  }
  return (
    <Text key={index} wrap="wrap">
      {renderInline(line)}
    </Text>
  );
}

export function Markdown({ text }: { text: string }) {
  const lines = sanitizeTerminalText(text).split("\n");
  const blocks: ReactNode[] = [];
  let code: { language: string; lines: string[] } | null = null;

  for (const [index, line] of lines.entries()) {
    const fence = /^```(.*)$/.exec(line);
    if (fence) {
      if (code) {
        blocks.push(
          <CodeBlock key={`code-${index}`} language={code.language} lines={code.lines} />,
        );
        code = null;
      } else {
        code = { language: fence[1]!.trim(), lines: [] };
      }
      continue;
    }
    if (code) {
      code.lines.push(line);
    } else {
      blocks.push(proseLine(line, index));
    }
  }
  if (code) {
    blocks.push(<CodeBlock key="code-end" language={code.language} lines={code.lines} />);
  }

  return <Box flexDirection="column">{blocks}</Box>;
}
