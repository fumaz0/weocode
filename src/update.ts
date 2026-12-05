import { spawn } from "node:child_process";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { httpFetch } from "./http.js";
import { VERSION } from "./version.js";

export const DEFAULT_UPDATE_REPO = "fumaz0/weocode";
export const DEFAULT_UPDATE_REF = "main";

export interface UpdateInfo {
  current: string;
  latest: string;
  available: boolean;
}

export interface UpdateResult {
  ok: boolean;
  version?: string;
  message: string;
}

export function updateRepo(): string {
  const value = process.env.WEOCODE_REPO?.trim();
  return value && value.includes("/") ? value : DEFAULT_UPDATE_REPO;
}

export function updateRef(): string {
  return process.env.WEOCODE_REF?.trim() || DEFAULT_UPDATE_REF;
}

function versionParts(version: string): number[] {
  return version
    .replace(/^v/i, "")
    .split(/[.+-]/)
    .slice(0, 3)
    .map((part) => {
      const value = Number.parseInt(part, 10);
      return Number.isFinite(value) ? value : 0;
    });
}

export function compareVersions(a: string, b: string): number {
  const left = versionParts(a);
  const right = versionParts(b);
  for (let index = 0; index < 3; index += 1) {
    const diff = (left[index] ?? 0) - (right[index] ?? 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}

export async function fetchLatestVersion(timeoutMs = 15_000): Promise<string | null> {
  const repo = updateRepo();
  const ref = updateRef();
  const override = process.env.WEOCODE_UPDATE_URL?.trim();
  const sources: Array<{ url: string; parse: (text: string) => string | null }> = [];

  const fromPackage = (text: string): string | null => {
    try {
      const data = JSON.parse(text) as { version?: unknown };
      return typeof data.version === "string" && data.version.trim()
        ? data.version.trim()
        : null;
    } catch {
      return null;
    }
  };
  const fromGitHubContents = (text: string): string | null => {
    try {
      const data = JSON.parse(text) as { content?: unknown; encoding?: unknown };
      if (typeof data.content !== "string") return null;
      const decoded =
        data.encoding === "base64"
          ? Buffer.from(data.content, "base64").toString("utf8")
          : data.content;
      return fromPackage(decoded);
    } catch {
      return null;
    }
  };

  if (override) {
    sources.push({ url: override, parse: fromPackage });
  } else {
    sources.push({
      url: `https://raw.githubusercontent.com/${repo}/${ref}/package.json`,
      parse: fromPackage,
    });
    sources.push({
      url: `https://cdn.jsdelivr.net/gh/${repo}@${ref}/package.json`,
      parse: fromPackage,
    });
    sources.push({
      url: `https://api.github.com/repos/${repo}/contents/package.json?ref=${encodeURIComponent(ref)}`,
      parse: fromGitHubContents,
    });
  }

  for (const source of sources) {
    try {
      const response = await httpFetch(source.url, {
        headers: {
          accept: "application/json",
          "user-agent": "weocode-update-check",
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) continue;
      const version = source.parse(await response.text());
      if (version) return version;
    } catch {
      // Try the next mirror.
    }
  }
  return null;
}

export async function checkForUpdate(timeoutMs = 15_000): Promise<UpdateInfo | null> {
  const latest = await fetchLatestVersion(timeoutMs);
  if (!latest) return null;
  return {
    current: VERSION,
    latest,
    available: compareVersions(latest, VERSION) > 0,
  };
}

function shellQuote(value: string): string {
  if (process.platform === "win32") {
    if (!/[\s"]/.test(value)) return value;
    return `"${value.replace(/"/g, '\\"')}"`;
  }
  if (/^[\w@%+=:,./-]+$/.test(value)) return value;
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

function npmLine(args: string[]): string {
  const npm = process.platform === "win32" ? "npm.cmd" : "npm";
  return [npm, ...args.map(shellQuote)].join(" ");
}

interface CommandResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

function runCommand(
  line: string,
  options: { cwd: string; signal?: AbortSignal },
): Promise<CommandResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(line, {
      cwd: options.cwd,
      shell: true,
      windowsHide: true,
      env: { ...process.env, NO_COLOR: "1" },
    });
    let stdout = "";
    let stderr = "";
    child.stdout?.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
    child.stderr?.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
    const onAbort = (): void => {
      child.kill();
    };
    options.signal?.addEventListener("abort", onAbort, { once: true });
    child.once("error", (error) => {
      options.signal?.removeEventListener("abort", onAbort);
      reject(error);
    });
    child.once("close", (code) => {
      options.signal?.removeEventListener("abort", onAbort);
      resolve({ code, stdout, stderr });
    });
  });
}

function tail(text: string, limit = 1_500): string {
  const clean = text.trim();
  return clean.length > limit ? `…${clean.slice(-limit)}` : clean;
}

export async function runSelfUpdate(
  onProgress?: (message: string) => void,
  signal?: AbortSignal,
): Promise<UpdateResult> {
  const repo = updateRepo();
  const ref = updateRef();
  const temp = await fsp.mkdtemp(path.join(os.tmpdir(), "weocode-update-"));
  try {
    onProgress?.("Downloading the latest release…");
    const pack = await runCommand(
      npmLine([
        "pack",
        `github:${repo}#${ref}`,
        "--pack-destination",
        temp,
        "--silent",
      ]),
      { cwd: temp, signal },
    );
    if (pack.code !== 0) {
      return {
        ok: false,
        message: `Could not download the update.\n${tail(pack.stderr || pack.stdout)}`,
      };
    }
    const tarball =
      pack.stdout
        .trim()
        .split(/\r?\n/)
        .filter(Boolean)
        .pop() ?? "";
    if (!tarball) {
      return { ok: false, message: "The update package was empty." };
    }

    onProgress?.("Installing the update…");
    const install = await runCommand(npmLine(["install", "-g", path.join(temp, tarball)]), {
      cwd: temp,
      signal,
    });
    if (install.code !== 0) {
      return {
        ok: false,
        message: `Could not install the update.\n${tail(install.stderr || install.stdout)}`,
      };
    }

    const version = tarball.match(/weocode-(.+)\.tgz$/)?.[1] ?? "latest";
    return {
      ok: true,
      version,
      message: `Updated to v${version}. Restart weocode to use it.`,
    };
  } catch (error) {
    return { ok: false, message: (error as Error).message || String(error) };
  } finally {
    await fsp.rm(temp, { recursive: true, force: true }).catch(() => {});
  }
}
