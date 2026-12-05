import { singleLine } from "../util.js";
import { booleanProp, errorResult, optionalBoolean, requireString, schema, stringProp, } from "./types.js";
function normalizeOptions(value) {
    if (!Array.isArray(value))
        return [];
    const options = [];
    for (const entry of value) {
        if (typeof entry === "string" && entry.trim()) {
            options.push({ label: entry.trim() });
            continue;
        }
        if (entry && typeof entry === "object") {
            const record = entry;
            const label = typeof record.label === "string" ? record.label.trim() : "";
            if (!label)
                continue;
            options.push({
                label,
                description: typeof record.description === "string" && record.description.trim()
                    ? record.description.trim()
                    : undefined,
            });
        }
    }
    return options.slice(0, 6);
}
export const questionTool = {
    name: "question",
    description: "Ask the user a multiple-choice question when a decision is ambiguous, a task has several valid approaches, or you need confirmation before a large change. Use it instead of guessing when the user should choose.",
    parameters: schema({
        question: stringProp("The question to ask. Keep it short."),
        options: {
            type: "array",
            description: "Two to six choices.",
            items: {
                type: "object",
                properties: {
                    label: { type: "string", description: "Short choice label." },
                    description: { type: "string", description: "Optional explanation." },
                },
                required: ["label"],
                additionalProperties: false,
            },
        },
        allowCustom: booleanProp("Allow the user to type a custom answer (default true)."),
    }, ["question", "options"]),
    summarize: (input) => singleLine(String(input.question ?? ""), 100),
    async execute(input, ctx) {
        const question = requireString(input, "question");
        const options = normalizeOptions(input.options);
        if (options.length < 2) {
            return errorResult("The question tool needs an options array with at least two choices.");
        }
        if (!ctx.askQuestion) {
            return errorResult("No interactive user is available to answer this question. Choose a reasonable default and continue.");
        }
        const answer = await ctx.askQuestion({
            question,
            options,
            allowCustom: optionalBoolean(input, "allowCustom") ?? true,
        });
        return {
            content: `User answered: ${answer}`,
            display: answer,
        };
    },
};
