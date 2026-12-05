import React from "react";
import { Box, Text } from "ink";
import { Markdown } from "./Markdown.js";
import { Logo } from "./Logo.js";
import { formatDuration, sanitizeTerminalText, singleLine } from "../util.js";
import { symbols } from "./theme.js";
import type { ChatItem } from "./types.js";

function ToolOutput({
  text,
  isError,
  isDiff,
}: {
  text: string;
  isError: boolean;
  isDiff: boolean;
}) {
  const lines = sanitizeTerminalText(text).split("\n");
  const max = 24;
  const visible = lines.slice(0, max);
  return (
    <Box flexDirection="column" marginLeft={2} marginTop={0}>
      {visible.map((line, index) => {
        const added = isDiff && line.startsWith("+ ");
        const removed = isDiff && line.startsWith("- ");
        return (
          <Text
            key={index}
            wrap="wrap"
            dimColor={!isError && !added}
            bold={added}
            strikethrough={removed}
          >
            {line || " "}
          </Text>
        );
      })}
      {lines.length > max && (
        <Text dimColor>
          {symbols.ellipsis} {lines.length - max} more lines
        </Text>
      )}
    </Box>
  );
}

export function HomeView({ item }: { item: Extract<ChatItem, { kind: "home" }> }) {
  return (
    <Box flexDirection="column" marginBottom={1}>
      <Logo width={item.width} />
      <Box marginTop={1}>
        <Text dimColor>terminal coding agent · v{item.version}</Text>
      </Box>
      <Box marginTop={1} flexDirection="column">
        <Text>
          <Text dimColor>model  </Text>
          {sanitizeTerminalText(item.provider)} · {sanitizeTerminalText(item.model)}
        </Text>
        <Text>
          <Text dimColor>cwd    </Text>
          {sanitizeTerminalText(item.cwd)}
        </Text>
      </Box>
      <Box marginTop={1}>
        <Text dimColor>Describe a task, or type /help for commands.</Text>
      </Box>
    </Box>
  );
}

export function ItemView({ item }: { item: Exclude<ChatItem, { kind: "home" }> }) {
  if (item.kind === "user") {
    return (
      <Box marginTop={1} flexDirection="column">
        <Text bold>
          <Text dimColor>{symbols.pointer} </Text>
          {sanitizeTerminalText(item.text)}
        </Text>
      </Box>
    );
  }

  if (item.kind === "assistant") {
    return (
      <Box marginTop={1} flexDirection="column">
        <Text bold>weocode</Text>
        <Markdown text={item.text} />
      </Box>
    );
  }

  if (item.kind === "tool") {
    return (
      <Box marginTop={1} flexDirection="column">
        <Text wrap="wrap">
          <Text dimColor>{item.isError ? symbols.fail : symbols.ok} </Text>
          <Text bold>{item.name}</Text>
          {item.title ? (
            <Text dimColor> {sanitizeTerminalText(item.title)}</Text>
          ) : null}
          <Text dimColor> {symbols.dot} {formatDuration(item.durationMs)}</Text>
        </Text>
        {item.output ? (
          <ToolOutput
            text={item.output}
            isError={item.isError}
            isDiff={item.name === "edit"}
          />
        ) : null}
      </Box>
    );
  }

  if (item.kind === "error") {
    return (
      <Box marginTop={1} flexDirection="column">
        <Text bold>
          {symbols.fail} error: {singleLine(sanitizeTerminalText(item.message), 400)}
        </Text>
        {item.hint ? <Text dimColor>{sanitizeTerminalText(item.hint)}</Text> : null}
      </Box>
    );
  }

  if (item.kind === "info") {
    return (
      <Box marginTop={1}>
        <Markdown text={item.text} />
      </Box>
    );
  }

  return (
    <Box marginTop={1}>
      <Text dimColor>
        {symbols.dot} {sanitizeTerminalText(item.text)}
      </Text>
    </Box>
  );
}

export function StaticItem({ item }: { item: ChatItem }) {
  if (item.kind === "home") return <HomeView item={item} />;
  return <ItemView item={item} />;
}
