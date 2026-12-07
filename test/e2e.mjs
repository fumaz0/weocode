import http from "node:http";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { isSafeBashCommand } from "../dist/tools/safety.js";
import { editTool } from "../dist/tools/files.js";
import { loadInstructions } from "../dist/instructions.js";
import { compactMessages } from "../dist/context.js";
import { parseWheelEvents } from "../dist/tui/mouse.js";
import {
  deleteSession,
  exportSession,
  importSession,
  listSessions,
  saveSession,
} from "../dist/sessions.js";

const root = await fsp.mkdtemp(path.join(os.tmpdir(), "weocode-e2e-"));
const cli = path.resolve("dist/cli.js");
const requests = [];

function openAIChunk(delta, finish = null, usage) {
  return {
    id: "chatcmpl-mock",
    object: "chat.completion.chunk",
    created: Math.floor(Date.now() / 1000),
    model: "mock-model",
    choices: [{ index: 0, delta, finish_reason: finish }],
    ...(usage ? { usage } : {}),
  };
}

function sendOpenAI(res, body, scenario) {
  res.writeHead(200, { "content-type": "text/event-stream" });
  const user = [...body.messages].reverse().find((message) => message.role === "user");
  const userText = typeof user?.content === "string" ? user.content : JSON.stringify(user?.content ?? "");
  const lastUserIndex = body.messages.map((message) => message.role).lastIndexOf("user");
  const toolCount = body.messages
    .slice(lastUserIndex + 1)
    .filter((message) => message.role === "tool").length;
  const sse = (payload) => res.write(`data: ${JSON.stringify(payload)}\n\n`);

  if (/EDIT/i.test(userText)) {
    if (toolCount === 0) {
      sse(openAIChunk({ role: "assistant", tool_calls: [
        { index: 0, id: "call_write", type: "function", function: { name: "write", arguments: '{"filePath":"edit-me.txt","content":"alpha\\nbeta\\n"}' } },
      ] }));
    } else if (toolCount === 1) {
      sse(openAIChunk({ role: "assistant", tool_calls: [
        { index: 0, id: "call_edit", type: "function", function: { name: "edit", arguments: '{"filePath":"edit-me.txt","oldString":"beta","newString":"gamma"}' } },
      ] }));
    } else {
      sse(openAIChunk({ role: "assistant", content: "Edited edit-me.txt from beta to gamma." }));
    }
  } else if (/SEARCH/i.test(userText)) {
    if (toolCount === 0) {
      sse(openAIChunk({ role: "assistant", tool_calls: [
        { index: 0, id: "call_glob", type: "function", function: { name: "glob", arguments: '{"pattern":"**/*.ts"}' } },
        { index: 1, id: "call_grep", type: "function", function: { name: "grep", arguments: '{"pattern":"export","include":"*.ts"}' } },
        { index: 2, id: "call_list", type: "function", function: { name: "list", arguments: "{}" } },
      ] }));
    } else if (toolCount === 3) {
      sse(openAIChunk({ role: "assistant", content: "Search tools ran." }));
    } else {
      sse(openAIChunk({ role: "assistant", content: `Partial (${toolCount}).` }));
    }
  } else if (/TIMEOUT/i.test(userText)) {
    if (toolCount === 0) {
      sse(openAIChunk({ role: "assistant", tool_calls: [
        { index: 0, id: "call_slow", type: "function", function: { name: "bash", arguments: '{"command":"node -e \\"setTimeout(()=>{}, 8000)\\"","timeout":1}' } },
      ] }));
    } else {
      sse(openAIChunk({ role: "assistant", content: "Timeout noted." }));
    }
  } else if (/LOOKUP/i.test(userText)) {
    if (toolCount === 0) {
      sse(openAIChunk({ role: "assistant", tool_calls: [
        { index: 0, id: "call_search", type: "function", function: { name: "websearch", arguments: '{"query":"weocode"}' } },
      ] }));
    } else {
      sse(openAIChunk({ role: "assistant", content: "Web search done." }));
    }
  } else if (/PLANWRITE/i.test(userText)) {
    if (toolCount === 0) {
      sse(openAIChunk({ role: "assistant", tool_calls: [
        { index: 0, id: "call_plan_write", type: "function", function: { name: "write", arguments: '{"filePath":"plan-write.txt","content":"nope\\n"}' } },
      ] }));
    } else {
      const transcript = JSON.stringify(body.messages);
      sse(openAIChunk({ role: "assistant", content: transcript.includes("plan mode is active") ? "Plan mode blocked the write." : "Write was not blocked." }));
    }
  } else if (/DENY/i.test(userText)) {
    if (toolCount === 0) {
      sse(openAIChunk({ role: "assistant", tool_calls: [
        { index: 0, id: "call_deny", type: "function", function: { name: "bash", arguments: '{"command":"echo nope > denied.txt"}' } },
      ] }));
    } else {
      sse(openAIChunk({ role: "assistant", content: "Denied handled." }));
    }
  } else {
    if (toolCount === 0) {
      // Two tool calls in one assistant message, with arguments split across chunks.
      sse(openAIChunk({ role: "assistant", tool_calls: [
        { index: 0, id: "call_write", type: "function", function: { name: "write", arguments: '{"filePath":"hello.txt","content":"hel' } },
      ] }));
      res.write("data: " + JSON.stringify(openAIChunk({ choices: [] })).slice(0, 5));
      res.write(JSON.stringify(openAIChunk({ choices: [] })).slice(5) + "\n\n");
      sse(openAIChunk({ tool_calls: [
        { index: 0, function: { arguments: 'lo world\\n"}' } },
      ] }));
      sse(openAIChunk({ tool_calls: [
        { index: 1, id: "call_bash", type: "function", function: { name: "bash", arguments: '{"command":"echo bash-ok"}' } },
      ] }));
    } else if (toolCount === 2) {
      const finalText = "Created hello.txt and verified it.\n";
      for (const piece of ["Created ", "hello.txt ", "and verified it.\n"]) {
        sse(openAIChunk({ role: "assistant", content: piece }));
      }
      sse(openAIChunk({}, "stop", { prompt_tokens: 100, completion_tokens: 20 }));
    }
  }
  if (!res.writableEnded) {
    res.write("data: [DONE]\n\n");
    res.end();
  }
}

function sendAnthropic(res, body) {
  res.writeHead(200, { "content-type": "text/event-stream" });
  const hasToolResult = JSON.stringify(body.messages).includes("tool_result");
  const sse = (payload) => res.write(`event: ${payload.type}\ndata: ${JSON.stringify(payload)}\n\n`);

  sse({ type: "message_start", message: { usage: { input_tokens: 42 } } });
  if (!hasToolResult) {
    sse({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } });
    sse({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Writing the file." } });
    sse({ type: "content_block_stop", index: 0 });
    sse({ type: "content_block_start", index: 1, content_block: { type: "tool_use", id: "toolu_1", name: "write", input: {} } });
    sse({ type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: '{"filePath":"anthropic.txt",' } });
    sse({ type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: '"content":"from anthropic\\n"}' } });
    sse({ type: "content_block_stop", index: 1 });
    sse({ type: "message_delta", delta: { stop_reason: "tool_use" }, usage: { output_tokens: 20 } });
  } else {
    sse({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } });
    sse({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Anthropic done." } });
    sse({ type: "content_block_stop", index: 0 });
    sse({ type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 8 } });
  }
  sse({ type: "message_stop" });
  res.end();
}

const server = http.createServer((req, res) => {
  if (req.method === "GET" && req.url === "/v1/models") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        object: "list",
        data: [{ id: "mock-model", object: "model" }, { id: "mock-extra", object: "model" }],
      }),
    );
    return;
  }
  if (req.method === "GET" && req.url === "/update.json") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ version: "99.0.0" }));
    return;
  }
  if (req.method === "GET" && req.url.startsWith("/search")) {
    res.writeHead(200, { "content-type": "text/html" });
    res.end(
      "<html><body>" +
        '<a rel="nofollow" class="result-link" href="https://example.com/weocode">Example result</a>' +
        '<td class="result-snippet">A concise snippet about weocode.</td>' +
        "</body></html>",
    );
    return;
  }
  if (req.method === "GET" && req.url === "/_state") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(requests));
    return;
  }
  let raw = "";
  req.on("data", (chunk) => (raw += chunk));
  req.on("end", () => {
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      res.writeHead(400).end("bad json");
      return;
    }
    requests.push({ url: req.url, body });
    if (req.url === "/v1/chat/completions") sendOpenAI(res, body);
    else if (req.url === "/v1/messages") sendAnthropic(res, body);
    else res.writeHead(404).end("not found");
  });
});

await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const port = server.address().port;
console.log(`mock server on ${port}`);

function writeConfig(home, provider, model) {
  fs.mkdirSync(home, { recursive: true });
  const now = new Date().toISOString();
  const api = provider === "anthropic" ? "anthropic" : "custom";
  fs.writeFileSync(
    path.join(home, "config.json"),
    JSON.stringify(
      {
        version: 1,
        provider,
        providers: {
          [provider]: {
            apiKey: "test-key",
            baseURL: `http://127.0.0.1:${port}${api === "anthropic" ? "" : "/v1"}`,
            model,
          },
        },
        createdAt: now,
        updatedAt: now,
      },
      null,
      2,
    ),
  );
}

async function runCli(args, { home, cwd, env }) {
  return await new Promise((resolve) => {
    const child = spawn(process.execPath, [cli, ...args], {
      cwd,
      env: { ...process.env, WEOCODE_HOME: home, NO_COLOR: "1", ...env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));
    const timer = setTimeout(() => child.kill(), 30_000);
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });
}

let failures = 0;
async function check(name, fn) {
  try {
    await fn();
    console.log(`ok - ${name}`);
  } catch (error) {
    failures++;
    console.error(`FAIL - ${name}`);
    console.error(error);
  }
}

await check("create + bash via OpenAI-compatible streaming", async () => {
  const project = path.join(root, "create");
  const home = path.join(root, "home-create");
  fs.mkdirSync(project, { recursive: true });
  writeConfig(home, "custom", "mock-model");
  const result = await runCli(["run", "CREATE a file", "-y"], { home, cwd: project });
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /Created hello\.txt and verified it\./);
  assert.match(result.stderr, /✓ write/);
  assert.match(result.stderr, /✓ bash/);
  assert.match(result.stderr, /bash-ok/);
  assert.equal(fs.readFileSync(path.join(project, "hello.txt"), "utf8"), "hello world\n");
});

await check("edit tool", async () => {
  const project = path.join(root, "edit");
  const home = path.join(root, "home-edit");
  fs.mkdirSync(project, { recursive: true });
  writeConfig(home, "custom", "mock-model");
  const result = await runCli(["run", "EDIT the file", "-y"], { home, cwd: project });
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /Edited edit-me\.txt/);
  assert.equal(fs.readFileSync(path.join(project, "edit-me.txt"), "utf8"), "alpha\ngamma\n");
});

await check("edit keeps $ patterns literal and tolerates CRLF", async () => {
  const project = path.join(root, "edit-literal");
  fs.mkdirSync(project, { recursive: true });
  const ctx = { cwd: project, signal: new AbortController().signal };

  const literal = path.join(project, "literal.txt");
  fs.writeFileSync(literal, "const a = 1;\n");
  const literalResult = await editTool.execute(
    { filePath: "literal.txt", oldString: "const a = 1;", newString: "const a = '$&$1$$';" },
    ctx,
  );
  assert.match(literalResult.content, /Edited literal\.txt/);
  assert.equal(fs.readFileSync(literal, "utf8"), "const a = '$&$1$$';\n");

  const crlf = path.join(project, "crlf.txt");
  fs.writeFileSync(crlf, "alpha\nbeta\n");
  const crlfResult = await editTool.execute(
    { filePath: "crlf.txt", oldString: "alpha\r\nbeta", newString: "alpha\r\ngamma" },
    ctx,
  );
  assert.match(crlfResult.content, /Edited crlf\.txt/);
  assert.equal(fs.readFileSync(crlf, "utf8"), "alpha\ngamma\n");
});

await check("edit tolerates indentation and trailing whitespace", async () => {
  const project = path.join(root, "edit-fuzzy");
  fs.mkdirSync(project, { recursive: true });
  const ctx = { cwd: project, signal: new AbortController().signal };

  const nested = path.join(project, "nested.ts");
  fs.writeFileSync(nested, "function f() {\n    if (x) {\n        return 1;\n    }\n}\n");
  const nestedResult = await editTool.execute(
    {
      filePath: "nested.ts",
      oldString: "  if (x) {\n      return 1;\n  }",
      newString: "  if (x) {\n      return 2;\n  }",
    },
    ctx,
  );
  assert.match(nestedResult.content, /whitespace-normalized/);
  assert.equal(
    fs.readFileSync(nested, "utf8"),
    "function f() {\n    if (x) {\n        return 2;\n    }\n}\n",
  );

  const trailing = path.join(project, "trailing.ts");
  fs.writeFileSync(trailing, "const x = 1;   \n");
  const trailingResult = await editTool.execute(
    { filePath: "trailing.ts", oldString: "const x = 1;\n", newString: "const x = 2;\n" },
    ctx,
  );
  assert.match(trailingResult.content, /Edited trailing\.ts/);
  assert.equal(fs.readFileSync(trailing, "utf8"), "const x = 2;\n");
});

await check("edit rejects ambiguous normalized matches", async () => {
  const project = path.join(root, "edit-ambiguous");
  fs.mkdirSync(project, { recursive: true });
  const file = path.join(project, "dup.txt");
  fs.writeFileSync(file, "  a\n  b\n  a\n  b\n");
  const ctx = { cwd: project, signal: new AbortController().signal };
  const result = await editTool.execute(
    { filePath: "dup.txt", oldString: "a\nb", newString: "c" },
    ctx,
  );
  assert.equal(result.isError, true);
  assert.match(result.content, /multiple places/);
  assert.equal(fs.readFileSync(file, "utf8"), "  a\n  b\n  a\n  b\n");
});

await check("search tools (glob, grep, list)", async () => {
  const project = path.join(root, "search");
  const home = path.join(root, "home-search");
  fs.mkdirSync(project, { recursive: true });
  fs.writeFileSync(path.join(project, "one.ts"), "export const one = 1;\n");
  fs.writeFileSync(path.join(project, "two.ts"), "const two = 2;\n");
  writeConfig(home, "custom", "mock-model");
  const result = await runCli(["run", "SEARCH the project", "-y"], { home, cwd: project });
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /Search tools ran\./);
  assert.match(result.stderr, /one\.ts/);
  assert.match(result.stderr, /✓ glob/);
  assert.match(result.stderr, /✓ grep/);
  assert.match(result.stderr, /✓ list/);
});

await check("bash timeout kills the process tree", async () => {
  const project = path.join(root, "timeout");
  const home = path.join(root, "home-timeout");
  fs.mkdirSync(project, { recursive: true });
  writeConfig(home, "custom", "mock-model");
  const started = Date.now();
  const result = await runCli(["run", "TIMEOUT test", "-y"], { home, cwd: project });
  const elapsed = Date.now() - started;
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /Timeout noted\./);
  assert.match(result.stderr, /timed out/i);
  assert.ok(elapsed < 15_000, `timeout test took ${elapsed}ms`);
});

await check("Anthropic streaming with partial JSON tool input", async () => {
  const project = path.join(root, "anthropic");
  const home = path.join(root, "home-anthropic");
  fs.mkdirSync(project, { recursive: true });
  writeConfig(home, "anthropic", "claude-mock");
  const result = await runCli(["run", "write a file", "-y"], { home, cwd: project });
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /Writing the file\./);
  assert.match(result.stdout, /Anthropic done\./);
  assert.equal(fs.readFileSync(path.join(project, "anthropic.txt"), "utf8"), "from anthropic\n");
  const state = await (await fetch(`http://127.0.0.1:${port}/_state`)).json();
  const anthropicRequests = state.filter((entry) => entry.url === "/v1/messages");
  assert.ok(anthropicRequests.length >= 2);
  const last = anthropicRequests[anthropicRequests.length - 1];
  assert.ok(JSON.stringify(last.body.messages).includes("tool_use"));
  assert.ok(JSON.stringify(last.body.messages).includes("tool_result"));
});

await check("permission denial in non-interactive mode", async () => {
  const project = path.join(root, "denied");
  const home = path.join(root, "home-denied");
  fs.mkdirSync(project, { recursive: true });
  writeConfig(home, "custom", "mock-model");
  const result = await runCli(["run", "DENY a file"], { home, cwd: project });
  assert.equal(fs.existsSync(path.join(project, "denied.txt")), false);
  assert.match(result.stderr, /denied|deny|permission/i);
});

await check("safe shell commands skip approval", async () => {
  assert.equal(isSafeBashCommand("dir"), true);
  assert.equal(isSafeBashCommand("ls -la"), true);
  assert.equal(isSafeBashCommand("git status"), true);
  assert.equal(isSafeBashCommand("git diff --stat"), true);
  assert.equal(isSafeBashCommand("git --version"), true);
  assert.equal(isSafeBashCommand("node --version"), true);
  assert.equal(isSafeBashCommand("echo hi"), true);
  assert.equal(isSafeBashCommand("echo hi > file.txt"), false);
  assert.equal(isSafeBashCommand("dir && del file.txt"), false);
  assert.equal(isSafeBashCommand("rm -rf ."), false);
  assert.equal(isSafeBashCommand("git branch new-branch"), false);
  assert.equal(isSafeBashCommand("git diff --output=patch.txt"), false);
  assert.equal(isSafeBashCommand("npm test"), false);
  assert.equal(isSafeBashCommand("python script.py"), false);
});

await check("models command lists models from the endpoint", async () => {
  const home = path.join(root, "home-models");
  const project = path.join(root, "models");
  fs.mkdirSync(project, { recursive: true });
  writeConfig(home, "custom", "mock-model");
  const result = await runCli(["models"], { home, cwd: project });
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /mock-model/);
  assert.match(result.stdout, /mock-extra/);
  assert.match(result.stdout, /2 models/);
});

await check("update command checks for a newer version", async () => {
  const home = path.join(root, "home-update");
  const project = path.join(root, "update");
  fs.mkdirSync(project, { recursive: true });
  writeConfig(home, "custom", "mock-model");
  const result = await runCli(["update", "--check"], {
    home,
    cwd: project,
    env: { WEOCODE_UPDATE_URL: `http://127.0.0.1:${port}/update.json` },
  });
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /Update available/);
  assert.match(result.stdout, /99\.0\.0/);
  assert.match(result.stdout, /weocode update/);
});

await check("project instructions reach the system prompt", async () => {
  const project = path.join(root, "context");
  const home = path.join(root, "home-context");
  fs.mkdirSync(project, { recursive: true });
  fs.writeFileSync(path.join(project, "AGENTS.md"), "Always use tabs.\n", "utf8");
  writeConfig(home, "custom", "mock-model");

  const instructions = loadInstructions(project);
  assert.ok(instructions.some((file) => file.path.endsWith("AGENTS.md")));

  const result = await runCli(["run", "context check", "-y"], { home, cwd: project });
  assert.equal(result.code, 0, result.stderr);
  const state = await (await fetch(`http://127.0.0.1:${port}/_state`)).json();
  const request = [...state]
    .reverse()
    .find((entry) => entry.url === "/v1/chat/completions");
  assert.ok(request);
  const system = request.body.messages.find((message) => message.role === "system")?.content ?? "";
  assert.match(system, /Always use tabs/);
});

await check("web search tool", async () => {
  const project = path.join(root, "websearch");
  const home = path.join(root, "home-websearch");
  fs.mkdirSync(project, { recursive: true });
  writeConfig(home, "custom", "mock-model");
  const result = await runCli(["run", "LOOKUP web info", "-y"], {
    home,
    cwd: project,
    env: { WEOCODE_SEARCH_URL: `http://127.0.0.1:${port}/search` },
  });
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /Web search done/);
  const state = await (await fetch(`http://127.0.0.1:${port}/_state`)).json();
  const request = [...state].reverse().find((entry) => entry.url === "/v1/chat/completions");
  assert.ok(request);
  assert.match(JSON.stringify(request.body.messages), /Example result/);
});

await check("plan mode blocks writes", async () => {
  const project = path.join(root, "plan");
  const home = path.join(root, "home-plan");
  fs.mkdirSync(project, { recursive: true });
  writeConfig(home, "custom", "mock-model");
  const result = await runCli(["run", "PLANWRITE test", "--plan", "-y"], {
    home,
    cwd: project,
  });
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /Plan mode blocked the write/);
  assert.equal(fs.existsSync(path.join(project, "plan-write.txt")), false);
});

await check("context compaction summarizes old messages", async () => {
  const messages = [{ role: "system", content: "system" }];
  for (let index = 0; index < 30; index += 1) {
    messages.push({ role: "user", content: `question ${index} ` + "x".repeat(300) });
    messages.push({
      role: "assistant",
      content: `answer ${index} ` + "y".repeat(300),
      toolCalls: [],
    });
  }
  const compacted = compactMessages(messages, { limitTokens: 200, keep: 6 });
  assert.ok(compacted);
  assert.ok(compacted.removed > 0);
  assert.ok(compacted.afterTokens < compacted.beforeTokens);
  assert.match(compacted.messages[1].content, /Summary of earlier work/);
});

await check("session pin, export, and import", async () => {
  const home = path.join(root, "home-session-tools");
  const project = path.join(root, "session-tools");
  fs.mkdirSync(project, { recursive: true });
  const previousHome = process.env.WEOCODE_HOME;
  process.env.WEOCODE_HOME = home;
  try {
    const id = `ses_test_${Date.now()}`;
    const now = new Date().toISOString();
    saveSession({
      version: 1,
      id,
      title: "Export test",
      createdAt: now,
      updatedAt: now,
      providerId: "custom",
      model: "mock-model",
      cwd: project,
      messageCount: 0,
      pinned: true,
      messages: [],
      items: [],
    });
    assert.ok(listSessions().some((session) => session.id === id && session.pinned));
    const file = path.join(root, "session-export.json");
    assert.ok(exportSession(id, file));
    const imported = importSession(file);
    assert.notEqual(imported.id, id);
    assert.equal(imported.pinned, true);
    assert.ok(listSessions().some((session) => session.id === imported.id));
    deleteSession(imported.id);
    deleteSession(id);
  } finally {
    if (previousHome === undefined) delete process.env.WEOCODE_HOME;
    else process.env.WEOCODE_HOME = previousHome;
  }
});

await check("mouse wheel parser", async () => {
  assert.deepEqual(parseWheelEvents("\x1b[<64;10;5M"), ["up"]);
  assert.deepEqual(parseWheelEvents("\x1b[<65;10;5M"), ["down"]);
  assert.deepEqual(parseWheelEvents("\x1b[<64;10;5M\x1b[<65;10;5M"), ["up", "down"]);
  assert.deepEqual(parseWheelEvents("hello"), []);
});

await check("doctor reports a healthy setup", async () => {
  const project = path.join(root, "doctor");
  const home = path.join(root, "home-doctor");
  fs.mkdirSync(project, { recursive: true });
  writeConfig(home, "custom", "mock-model");
  const result = await runCli(["doctor"], { home, cwd: project });
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /weocode doctor/);
  assert.match(result.stdout, /Models/);
  assert.match(result.stdout, /All checks passed/);
});

await check("config command", async () => {
  const home = path.join(root, "home-config");
  const project = path.join(root, "config");
  fs.mkdirSync(project, { recursive: true });
  writeConfig(home, "custom", "mock-model");
  const result = await runCli(["config"], { home, cwd: project });
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /mock-model/);
});

server.close();
console.log(failures === 0 ? "\nall e2e checks passed" : `\n${failures} check(s) failed`);
process.exit(failures === 0 ? 0 : 1);
