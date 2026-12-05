import React from "react";
import { Box, Text } from "ink";

// A small three-row "w" mark next to the wordmark. The old five-row block
// letters filled the whole launch screen; this keeps the landing compact.
const MARK = ["█     █", "█  █  █", " ██ ██ "];

export function Logo({ compact = false, width = 80 }: { compact?: boolean; width?: number }) {
  if (compact || width < 44) {
    return (
      <Box>
        <Text bold>weocode</Text>
        {!compact && <Text dimColor> — terminal coding agent</Text>}
      </Box>
    );
  }
  return (
    <Box flexDirection="row" alignItems="center">
      <Box flexDirection="column" marginRight={2}>
        {MARK.map((line, index) => (
          <Text key={index} bold>
            {line}
          </Text>
        ))}
      </Box>
      <Text bold>weocode</Text>
    </Box>
  );
}
