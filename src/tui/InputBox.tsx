import React from "react";
import { Box, Text } from "ink";
import { MAX_INPUT_LINES, symbols } from "./theme.js";

export interface InputBoxProps {
  value: string;
  cursor: number;
  placeholder: string;
  disabled?: boolean;
}

export function InputBox({ value, cursor, placeholder, disabled = false }: InputBoxProps) {
  const lines = value.split("\n");
  const beforeCursor = value.slice(0, cursor);
  const cursorLine = beforeCursor.split("\n").length - 1;
  const lineStart = beforeCursor.lastIndexOf("\n") + 1;
  const cursorColumn = cursor - lineStart;

  let start = Math.max(0, cursorLine - (MAX_INPUT_LINES - 1));
  if (cursorLine < start + MAX_INPUT_LINES) {
    start = Math.min(start, Math.max(0, lines.length - MAX_INPUT_LINES));
  }
  const end = Math.min(lines.length, start + MAX_INPUT_LINES);
  const visible = lines.slice(start, end);

  return (
    <Box
      flexDirection="column"
      borderStyle="round"
      borderColor="gray"
      borderDimColor={!disabled}
      paddingX={1}
      width="100%"
      flexShrink={0}
    >
      {start > 0 ? (
        <Text dimColor>
          {"  "}
          {symbols.up} {start} more line{start === 1 ? "" : "s"}
        </Text>
      ) : null}
      {value.length === 0 ? (
        <Text wrap="wrap">
          <Text dimColor>{symbols.pointer} </Text>
          <Text inverse> </Text>
          <Text dimColor> {placeholder}</Text>
        </Text>
      ) : (
        visible.map((line, index) => {
          const absolute = start + index;
          const prefix = absolute === 0 ? `${symbols.pointer} ` : "  ";
          const prefixNode = (
            <Text dimColor={absolute === 0 ? false : true}>{prefix}</Text>
          );
          if (absolute !== cursorLine) {
            return (
              <Text key={absolute} wrap="wrap">
                {prefixNode}
                {line || " "}
              </Text>
            );
          }
          const atCursor = line[cursorColumn] ?? " ";
          const before = line.slice(0, cursorColumn);
          const after = line.slice(cursorColumn + 1);
          return (
            <Text key={absolute} wrap="wrap">
              {prefixNode}
              {before}
              <Text inverse>{atCursor}</Text>
              {after}
            </Text>
          );
        })
      )}
    </Box>
  );
}
