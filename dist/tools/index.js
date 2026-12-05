import { bashTool } from "./bash.js";
import { editTool, globTool, listTool, readTool, writeTool } from "./files.js";
import { grepTool } from "./search.js";
import { fetchTool } from "./fetch.js";
import { websearchTool } from "./websearch.js";
import { questionTool } from "./question.js";
import { errorResult, ToolInputError, } from "./types.js";
export const tools = [
    bashTool,
    readTool,
    writeTool,
    editTool,
    listTool,
    globTool,
    grepTool,
    fetchTool,
    websearchTool,
    questionTool,
];
const toolMap = new Map(tools.map((tool) => [tool.name, tool]));
const READ_ONLY_TOOLS = new Set([
    "read",
    "list",
    "glob",
    "grep",
    "fetch",
    "websearch",
    "question",
]);
export function isReadOnlyTool(name) {
    return READ_ONLY_TOOLS.has(name);
}
export function getTool(name) {
    return toolMap.get(name);
}
export function toolDefinitions(options = {}) {
    return tools
        .filter((tool) => !options.planMode || isReadOnlyTool(tool.name))
        .map((tool) => ({
        name: tool.name,
        description: tool.description,
        parameters: tool.parameters,
    }));
}
export async function executeTool(name, input, ctx) {
    const tool = toolMap.get(name);
    if (!tool) {
        return errorResult(`Unknown tool "${name}". Available tools: ${tools.map((t) => t.name).join(", ")}.`);
    }
    if (ctx.signal.aborted) {
        const error = new Error("Operation aborted");
        error.name = "AbortError";
        throw error;
    }
    try {
        return await tool.execute(input, ctx);
    }
    catch (error) {
        if (error.name === "AbortError" || ctx.signal.aborted)
            throw error;
        if (error instanceof ToolInputError)
            return errorResult(error.message);
        return errorResult(error.message || String(error));
    }
}
