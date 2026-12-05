/**
 * Commands that weocode runs without asking. Keep this list read-only:
 * anything that writes, deletes, installs, or executes project code must
 * still go through the permission prompt.
 */
const SAFE_COMMANDS = new Set([
    // Windows shell
    "dir",
    "type",
    "where",
    "findstr",
    "ver",
    "cls",
    "tree",
    "more",
    "fc",
    "comp",
    // Unix / Git Bash
    "ls",
    "pwd",
    "cd",
    "echo",
    "cat",
    "head",
    "tail",
    "wc",
    "stat",
    "file",
    "du",
    "df",
    "grep",
    "rg",
    "which",
    "whoami",
    "hostname",
    "uname",
    "id",
    "date",
    "tree",
    // Version probes
    "git",
    "node",
    "npm",
    "pnpm",
    "yarn",
    "python",
    "python3",
    "py",
    "go",
    "cargo",
    "rustc",
    "dotnet",
    "java",
]);
const VERSION_COMMANDS = new Set([
    "node",
    "npm",
    "pnpm",
    "yarn",
    "python",
    "python3",
    "py",
    "go",
    "cargo",
    "rustc",
    "dotnet",
    "java",
]);
const VERSION_FLAGS = new Set([
    "--version",
    "-v",
    "-V",
    "version",
    "--help",
    "-h",
    "-help",
]);
const SAFE_GIT = new Set([
    "status",
    "diff",
    "log",
    "show",
    "rev-parse",
    "ls-files",
    "blame",
    "grep",
    "describe",
    "help",
    "version",
]);
const SAFE_BRANCH_FLAGS = new Set([
    "-a",
    "-r",
    "-v",
    "-vv",
    "--all",
    "--remotes",
    "--list",
    "--show-current",
]);
const UNSAFE_GIT_FLAGS = ["--output", "--ext-diff", "--textconv", "--no-textconv"];
const SHELL_META = /[;&|<>`\n\r]|\$\(/;
function firstWord(command) {
    const match = /^\s*("([^"]*)"|'([^']*)'|(\S+))/.exec(command);
    return (match?.[2] ?? match?.[3] ?? match?.[4] ?? "").toLowerCase();
}
function words(command) {
    return command
        .trim()
        .split(/\s+/)
        .map((word) => word.replace(/^["']|["']$/g, ""))
        .filter(Boolean);
}
function safeGit(args) {
    if (args.some((arg) => UNSAFE_GIT_FLAGS.some((flag) => arg.startsWith(flag)))) {
        return false;
    }
    if (args.length > 0 && args.every((arg) => VERSION_FLAGS.has(arg)))
        return true;
    const sub = (args[0] ?? "").toLowerCase();
    if (!sub)
        return true;
    if (SAFE_GIT.has(sub))
        return true;
    if (sub === "branch") {
        return args.slice(1).every((arg) => SAFE_BRANCH_FLAGS.has(arg));
    }
    if (sub === "remote") {
        return args.slice(1).every((arg) => ["-v", "--verbose"].includes(arg));
    }
    if (sub === "stash") {
        return (args[1] ?? "").toLowerCase() === "list";
    }
    return false;
}
/**
 * True when a bash tool command is read-only and can run without approval.
 * Redirects, pipes, command chaining, and substitutions always require approval.
 */
export function isSafeBashCommand(command) {
    const trimmed = command.trim();
    if (!trimmed || SHELL_META.test(trimmed))
        return false;
    const name = firstWord(trimmed);
    if (!SAFE_COMMANDS.has(name))
        return false;
    const args = words(trimmed).slice(1);
    if (name === "git")
        return safeGit(args);
    if (VERSION_COMMANDS.has(name)) {
        if (args.length === 0)
            return false;
        return args.every((arg) => VERSION_FLAGS.has(arg));
    }
    // `grep`/`rg`/`findstr` and directory listings are read-only. Block flags
    // that turn them into file writers or command runners.
    if (["grep", "rg", "findstr", "tree"].includes(name)) {
        return !args.some((arg) => ["--exec", "-exec", "--pre", "-pre", "--output", "-o", "-fprint"].some((flag) => arg.startsWith(flag)));
    }
    return true;
}
