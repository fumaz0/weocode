import React from "react";
import http from "node:http";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import assert from "node:assert/strict";
import { render } from "ink";
import { App } from "../dist/tui/App.js";

process.env.NO_COLOR = "1";
process.env.WEOCODE_CONNECT_TIMEOUT = "2000";
process.env.NO_PROXY = "127.0.0.1,localhost";
delete process.env.WEOCODE_API_KEY;
delete process.env.WEOCODE_MODEL;
delete process.env.WEOCODE_PROVIDER;

const root = await fsp.mkdtemp(path.join(os.tmpdir(), "weocode-tui-"));
const home = path.join(root, "home");
const project = path.join(root, "project");
fs.mkdirSync(project, { recursive: true });
process.env.WEOCODE_HOME = home;

function chunk(delta, finish = null) {
  return {
    id: "mock",
    object: "chat.completion.chunk",
    created: Date.now(),
    model: "mock-model",
    choices: [{ index: 0, delta, finish_reason: finish }],
  };
}

const server = http.createServer((req, res) => {
  if (req.method === "GET" && req.url === "/update.json") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ version: "9.9.9" }));
    return;
  }
  if (req.method === "GET" && req.url.endsWith("/models")) {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        object: "list",
        data: [
          { id: "deepseek-chat", object: "model" },
          { id: "deepseek-reasoner", object: "model" },
          { id: "mock-extra", object: "model" },
        ],
      }),
    );
    return;
  }
  let raw = "";
  req.on("data", (value) => (raw += value));
  req.on("end", () => {
    const body = JSON.parse(raw);
    const messages = body.messages ?? [];
    const user = [...messages].reverse().find((message) => message.role === "user");
    const userText = typeof user?.content === "string" ? user.content : "";
    const lastUserIndex = messages.map((message) => message.role).lastIndexOf("user");
    const toolCount = messages
      .slice(lastUserIndex + 1)
      .filter((message) => message.role === "tool").length;
    res.writeHead(200, { "content-type": "text/event-stream" });
    const sse = (value) => res.write(`data: ${JSON.stringify(value)}\n\n`);
    const finish = () => {
      sse(chunk({}, "stop"));
      res.write("data: [DONE]\n\n");
      res.end();
    };

    if (/^hello/i.test(userText)) {
      sse(chunk({ role: "assistant", content: "mock reply" }));
      finish();
      return;
    }
    if (/^WRITE/i.test(userText)) {
      if (toolCount === 0) {
        sse(
          chunk({
            role: "assistant",
            tool_calls: [
              {
                index: 0,
                id: "call_ui_write",
                type: "function",
                function: {
                  name: "write",
                  arguments: '{"filePath":"ui.txt","content":"from ui\\n"}',
                },
              },
            ],
          }),
        );
        finish();
      } else {
        sse(chunk({ role: "assistant", content: "UI write done." }));
        finish();
      }
      return;
    }
    if (/^SAFE/i.test(userText)) {
      if (toolCount === 0) {
        sse(
          chunk({
            role: "assistant",
            tool_calls: [
              {
                index: 0,
                id: "call_ui_safe",
                type: "function",
                function: {
                  name: "bash",
                  arguments: '{"command":"echo safe-command"}',
                },
              },
            ],
          }),
        );
        finish();
      } else {
        sse(chunk({ role: "assistant", content: "Safe command done." }));
        finish();
      }
      return;
    }
    if (/^ALLOW/i.test(userText)) {
      if (toolCount === 0) {
        sse(
          chunk({
            role: "assistant",
            tool_calls: [
              {
                index: 0,
                id: "call_ui_allow",
                type: "function",
                function: {
                  name: "bash",
                  arguments: '{"command":"echo allowed > allowed.txt"}',
                },
              },
            ],
          }),
        );
        finish();
      } else {
        sse(chunk({ role: "assistant", content: "Allowed handled." }));
        finish();
      }
      return;
    }
    if (/^ASK/i.test(userText)) {
      if (toolCount === 0) {
        sse(
          chunk({
            role: "assistant",
            tool_calls: [
              {
                index: 0,
                id: "call_ui_question",
                type: "function",
                function: {
                  name: "question",
                  arguments:
                    '{"question":"Which approach?","options":[{"label":"Option A","description":"First way"},{"label":"Option B","description":"Second way"}]}',
                },
              },
            ],
          }),
        );
        finish();
      } else {
        const transcript = JSON.stringify(messages);
        sse(
          chunk({
            role: "assistant",
            content: transcript.includes("User answered: Option B")
              ? "Picked B."
              : "Picked something else.",
          }),
        );
        finish();
      }
      return;
    }
    if (/^DENY/i.test(userText)) {
      if (toolCount === 0) {
        sse(
          chunk({
            role: "assistant",
            tool_calls: [
              {
                index: 0,
                id: "call_ui_deny",
                type: "function",
                function: {
                  name: "bash",
                  arguments: '{"command":"echo nope > deny.txt"}',
                },
              },
            ],
          }),
        );
        finish();
      } else {
        sse(chunk({ role: "assistant", content: "Denied handled." }));
        finish();
      }
      return;
    }
    if (/^SLOW/i.test(userText)) {
      sse(chunk({ role: "assistant", content: "partial answer " }));
      setTimeout(() => {
        sse(chunk({ role: "assistant", content: "should not finish" }));
        finish();
      }, 4000);
      return;
    }
    sse(chunk({ role: "assistant", content: "fallback reply" }));
    finish();
  });
});

await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const port = server.address().port;
process.env.WEOCODE_BASE_URL = `http://127.0.0.1:${port}/v1`;
process.env.WEOCODE_UPDATE_URL = `http://127.0.0.1:${port}/update.json`;

const input = new PassThrough();
input.isTTY = true;
input.setRawMode = () => {};
input.ref = () => {};
input.unref = () => {};
input.setEncoding = () => {};

const output = new PassThrough();
output.isTTY = true;
output.columns = 120;
output.rows = 40;
output.getColorDepth = () => 8;

let raw = "";
let cursor = 0;
output.setEncoding("utf8");
output.on("data", (value) => (raw += value));

async function waitFor(needle, timeout = 4000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (raw.slice(cursor).includes(needle)) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`timed out waiting for "${needle}"`);
}
function expectSince(label, needle) {
  assert.ok(raw.slice(cursor).includes(needle), `expected "${needle}" after ${label}`);
  console.log(`ok - ${label}`);
}
function resetCursor() {
  cursor = raw.length;
}

const instance = render(React.createElement(App, { initialConfig: null, cwd: project }), {
  stdin: input,
  stdout: output,
  stderr: output,
  interactive: true,
  alternateScreen: true,
  exitOnCtrlC: false,
  patchConsole: false,
  maxFps: 120,
});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function press(text, wait = 180) {
  raw += "";
  input.write(text);
  await sleep(wait);
}
function expect(label, needle) {
  assert.ok(raw.includes(needle), `expected "${needle}" after ${label}`);
  console.log(`ok - ${label}`);
}
async function type(text) {
  for (const char of text) {
    input.write(char);
    await sleep(12);
  }
}
async function pressMany(char, count) {
  for (let i = 0; i < count; i++) {
    input.write(char);
    await sleep(40);
  }
}

let failures = 0;
async function check(name, fn) {
  try {
    await fn();
  } catch (error) {
    failures++;
    console.error(`FAIL - ${name}`);
    console.error(error.message);
    console.error("last output:");
    console.error(raw.slice(-3000));
  }
}

await sleep(500);
await check("provider list renders", async () => {
  await waitFor("Choose a provider");
  expectSince("provider list", "DeepSeek");
  resetCursor();
});

await check("provider -> auth", async () => {
  await press("\r");
  await waitFor("Connect DeepSeek");
  expectSince("auth step", "API key");
  resetCursor();
});

await check("key entry -> model", async () => {
  await type("sk-test-key");
  await press("\r");
  await waitFor("Choose a model");
  await waitFor("mock-extra");
  expectSince("model step", "deepseek-chat");
  expectSince("models fetched from endpoint", "models from");
  resetCursor();
});

await check("model -> confirm", async () => {
  await press("\r");
  await waitFor("Ready to code");
  expectSince("confirm step", "config.json");
  resetCursor();
});

await check("save -> chat", async () => {
  await press("\r", 400);
  await waitFor("terminal coding agent");
  await waitFor("(=^");
  const config = JSON.parse(fs.readFileSync(path.join(home, "config.json"), "utf8"));
  assert.equal(config.provider, "deepseek");
  assert.equal(config.providers.deepseek.apiKey, "sk-test-key");
  assert.equal(config.providers.deepseek.model, "deepseek-chat");
  console.log("ok - save -> chat");
  resetCursor();
});

await check("send message and stream reply", async () => {
  await type("hello");
  await press("\r", 100);
  await waitFor("mock reply");
  await waitFor("↓", 5000);
  await waitFor("v9.9.9 · /update", 20000);
  expectSince("update footer", "v9.9.9");
  console.log("ok - send message and stream reply");
  resetCursor();
});

await check("ctrl+w settings switches the model", async () => {
  await press("\u0017", 200);
  await waitFor("weocode · settings");
  expectSince("settings menu", "Model");
  await press("\r", 200);
  await waitFor("Choose a model");
  await waitFor("deepseek-reasoner");
  await press("\u001b[B", 100);
  await press("\r", 200);
  await waitFor("Model set to deepseek-reasoner");
  const config = JSON.parse(fs.readFileSync(path.join(home, "config.json"), "utf8"));
  assert.equal(config.providers.deepseek.model, "deepseek-reasoner");
  await press("\u001b", 200);
  await waitFor("Ask weocode");
  console.log("ok - ctrl+w settings");
  resetCursor();
});

await check("sessions list and load", async () => {
  await press("\u0017", 200);
  await waitFor("weocode · settings");
  await press("\u001b[B", 80);
  await press("\u001b[B", 80);
  await press("\r", 200);
  await waitFor("Sessions");
  await waitFor("hello");
  await press("p", 100);
  await waitFor("★");
  await press(" ", 100);
  await waitFor("1 selected");
  await press(" ", 100);
  await press("\r", 300);
  await waitFor("Ask weocode");
  expectSince("sessions loaded", "mock reply");
  console.log("ok - sessions list and load");
  resetCursor();
});

await check("delete a session", async () => {
  await press("\u0017", 200);
  await waitFor("weocode · settings");
  await press("\u001b[B", 80);
  await press("\u001b[B", 80);
  await press("\r", 200);
  await waitFor("Sessions");
  await press(" ", 100);
  await waitFor("1 selected");
  await press("d", 100);
  await waitFor("Delete 1 session?");
  await press("d", 150);
  await waitFor("0 saved", 4000);
  await press("\u001b", 150);
  await waitFor("Model");
  await press("\u001b", 150);
  await waitFor("Ask weocode");
  console.log("ok - session delete");
  resetCursor();
});

await check("providers screen lists saved and available providers", async () => {
  await press("\u0017", 200);
  await waitFor("weocode · settings");
  await press("\u001b[B", 120);
  await press("\r", 250);
  await waitFor("Providers");
  await waitFor("DeepSeek");
  expectSince("providers list", "connected");
  for (let index = 0; index < 9; index += 1) await press("\u001b[B", 40);
  await waitFor("Custom endpoint");
  expectSince("providers list", "Custom endpoint");
  await press("\u001b", 150);
  await waitFor("Model");
  await press("\u001b", 150);
  await waitFor("Ask weocode");
  console.log("ok - providers screen");
  resetCursor();
});

await check("connect provider opens a prefilled setup", async () => {
  await press("\u0017", 200);
  await waitFor("weocode · settings");
  await press("\u001b[B", 120);
  await press("\r", 250);
  await waitFor("Providers");
  await press("\u001b[B", 100);
  await press("\r", 250);
  await waitFor("Connect OpenAI");
  await press("\u001b", 150);
  await waitFor("Choose a provider");
  await press("\u001b", 150);
  await waitFor("weocode · settings");
  await press("\u001b", 150);
  await waitFor("Ask weocode");
  console.log("ok - connect provider");
  resetCursor();
});

await check("model command lists endpoint models", async () => {
  await type("/model");
  await press("\r", 100);
  await waitFor("mock-extra");
  expectSince("model command", "Models from DeepSeek");
  resetCursor();
});

await check("write runs without a permission prompt", async () => {
  resetCursor();
  await type("WRITE a file");
  await press("\r", 100);
  await waitFor("UI write done.");
  assert.ok(
    !raw.slice(cursor).includes("Allow write?"),
    "write should not ask for permission",
  );
  assert.equal(fs.readFileSync(path.join(project, "ui.txt"), "utf8"), "from ui\n");
  console.log("ok - write auto-approve");
  resetCursor();
});

await check("safe bash command runs without a prompt", async () => {
  resetCursor();
  await type("SAFE command");
  await press("\r", 100);
  await waitFor("Safe command done.");
  const output = raw.slice(cursor);
  assert.match(output, /safe-command/);
  assert.ok(!output.includes("Allow bash?"), "safe command should not ask for permission");
  console.log("ok - safe bash auto-approve");
  resetCursor();
});

await check("question tool with choices", async () => {
  await type("ASK me");
  await press("\r", 100);
  await waitFor("Which approach?");
  await press("\u001b[B", 100);
  await press("\r", 150);
  await waitFor("Answer: Option B");
  await waitFor("Picked B.");
  console.log("ok - question tool");
  resetCursor();
});

await check("compact command", async () => {
  await type("/compact");
  await press("\r", 100);
  await waitFor("Compacted", 5000);
  console.log("ok - compact");
  resetCursor();
});

await check("permission deny", async () => {
  await type("DENY a file");
  await press("\r", 100);
  await waitFor("Allow bash?");
  await press("n", 100);
  await waitFor("Denied handled.");
  await waitFor("denied by the user");
  assert.equal(fs.existsSync(path.join(project, "deny.txt")), false);
  console.log("ok - permission deny");
  resetCursor();
});

await check("permission prompt -> always", async () => {
  await type("ALLOW a file");
  await press("\r", 100);
  await waitFor("Allow bash?");
  await press("a", 100);
  await waitFor("Allowed handled.");
  assert.match(fs.readFileSync(path.join(project, "allowed.txt"), "utf8"), /allowed/);
  console.log("ok - permission always");
  resetCursor();
});

await check("escape interrupts streaming", async () => {
  await type("SLOW");
  await press("\r", 100);
  await waitFor("partial answer");
  await press("\u001b", 100);
  await waitFor("Interrupted");
  console.log("ok - escape interrupts streaming");
  resetCursor();
});

await check("help command", async () => {
  await type("/help");
  await press("\r", 100);
  await waitFor("show this help");
  console.log("ok - help command");
  resetCursor();
});

await check("clear command", async () => {
  await type("/clear");
  await press("\r", 100);
  await waitFor("terminal coding agent");
  console.log("ok - clear command");
  resetCursor();
});

await check("doctor command", async () => {
  await type("/doctor");
  await press("\r", 100);
  await waitFor("weocode doctor", 15000);
  await waitFor("All checks passed", 15000);
  console.log("ok - doctor command");
  resetCursor();
});

await check("plan mode toggles", async () => {
  await type("/plan");
  await press("\r", 100);
  await waitFor("Plan mode on");
  await type("/plan");
  await press("\r", 100);
  await waitFor("Plan mode off");
  console.log("ok - plan mode");
  resetCursor();
});

await check("pet toggles", async () => {
  await type("/pet");
  await press("\r", 100);
  await waitFor("Pet off");
  await type("/pet");
  await press("\r", 100);
  await waitFor("Pet on");
  console.log("ok - pet toggle");
  resetCursor();
});

await check("setup command -> custom endpoint", async () => {
  await type("/setup");
  await press("\r", 100);
  await waitFor("Choose a provider");
  await pressMany("j", 9);
  await press("\r", 200);
  await waitFor("Connect Custom endpoint");
  await type(`http://127.0.0.1:${port}/v1`);
  await press("\r", 200);
  await waitFor("Choose a model");
  await waitFor("mock-extra");
  for (let i = 0; i < 3; i++) await press("\u001b[B", 80);
  await press("\r", 200);
  await waitFor("Custom model");
  await type("custom-model");
  await press("\r", 200);
  await waitFor("Ready to code");
  await press("\r", 500);
  await waitFor("terminal coding agent");
  const config = JSON.parse(fs.readFileSync(path.join(home, "config.json"), "utf8"));
  assert.equal(config.provider, "custom");
  assert.equal(config.providers.custom.model, "custom-model");
  assert.match(config.providers.custom.baseURL, /127\.0\.0\.1/);
  console.log("ok - setup command -> custom endpoint");
  resetCursor();
});

await check("chat works after reconfigure", async () => {
  await type("hello");
  await press("\r", 100);
  await waitFor("mock reply");
  console.log("ok - chat works after reconfigure");
  resetCursor();
});

await press("\u0003", 300);
await sleep(200);
instance.unmount();
await instance.waitUntilExit();
server.close();

console.log(failures === 0 ? "\nall tui checks passed" : `\n${failures} tui check(s) failed`);
process.exit(failures === 0 ? 0 : 1);
