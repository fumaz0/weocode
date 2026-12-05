import React from "react";
import { Box, renderToString } from "ink";
import { HomeView, ItemView } from "../src/tui/Message.js";
import { InputBox } from "../src/tui/InputBox.js";
import { Onboarding } from "../src/tui/Onboarding.js";
import { App } from "../src/tui/App.js";
import { Markdown } from "../src/tui/Markdown.js";
import type { Config } from "../src/config.js";

const home = {
  id: 0,
  kind: "home" as const,
  version: "0.1.0",
  cwd: "D:\\projects\\demo",
  provider: "DeepSeek",
  model: "deepseek-chat",
  width: 90,
};

const config: Config = {
  version: 1,
  provider: "deepseek",
  providers: {
    deepseek: {
      apiKey: "sk-test",
      baseURL: "https://api.deepseek.com/v1",
      model: "deepseek-chat",
    },
  },
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

const cases: Array<[string, React.ReactElement]> = [
  [
    "landing",
    <App initialConfig={config} cwd="D:\\projects\\demo" />,
  ],
  [
    "home",
    <Box paddingX={1}>
      <HomeView item={home} />
    </Box>,
  ],
  [
    "markdown",
    <Box paddingX={1} flexDirection="column">
      <Markdown
        text={
          "## Summary\n\nI added **error handling** and a `retry` helper.\n\n- Reads the config\n- Falls back to defaults\n\n```ts\nexport function retry() {\n  return 1;\n}\n```\n\n> Note: tests pass.\n\n[Link](https://example.com)"
        }
      />
    </Box>,
  ],
  [
    "messages",
    <Box paddingX={1} flexDirection="column">
      <ItemView item={{ id: 1, kind: "user", text: "Add retry logic to the client" }} />
      <ItemView
        item={{
          id: 2,
          kind: "assistant",
          text: "I'll look at the client first.\n\n- reading files\n- editing",
        }}
      />
      <ItemView
        item={{
          id: 3,
          kind: "tool",
          name: "bash",
          title: "npm test",
          output: "PASS src/client.test.ts\nTests: 3 passed",
          isError: false,
          durationMs: 1240,
        }}
      />
      <ItemView
        item={{
          id: 4,
          kind: "tool",
          name: "edit",
          title: "src/client.ts",
          output: "- const retries = 0;\n+ const retries = 3;",
          isError: false,
          durationMs: 12,
        }}
      />
      <ItemView item={{ id: 5, kind: "notice", text: "Interrupted." }} />
      <ItemView
        item={{
          id: 6,
          kind: "error",
          message: "Provider returned HTTP 401: invalid key",
          hint: "Check your API key. Run `weocode setup` to update it.",
        }}
      />
    </Box>,
  ],
  [
    "input",
    <Box paddingX={1} flexDirection="column">
      <InputBox value={""} cursor={0} placeholder="Ask weocode to build something…" />
      <InputBox
        value={"Fix the failing test in src/client.test.ts"}
        cursor={12}
        placeholder=""
      />
    </Box>,
  ],
];

for (const [name, element] of cases) {
  console.log(`\n===== ${name} =====`);
  console.log(await renderToString(element, { columns: 90 }));
}

console.log("\n===== onboarding =====");
try {
  console.log(
    await renderToString(
      <Onboarding
        initialConfig={null}
        onComplete={() => {}}
      />,
      { columns: 90 },
    ),
  );
} catch (error) {
  console.error("onboarding render failed:", error);
}
