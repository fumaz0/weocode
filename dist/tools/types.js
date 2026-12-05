export class ToolInputError extends Error {
}
export function requireString(input, key) {
    const value = input[key];
    if (typeof value !== "string" || value.length === 0) {
        throw new ToolInputError(`Missing required string argument: ${key}`);
    }
    return value;
}
export function optionalString(input, key) {
    const value = input[key];
    return typeof value === "string" ? value : undefined;
}
export function optionalNumber(input, key) {
    const value = input[key];
    if (typeof value === "number" && Number.isFinite(value))
        return value;
    if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) {
        return Number(value);
    }
    return undefined;
}
export function optionalBoolean(input, key) {
    const value = input[key];
    if (typeof value === "boolean")
        return value;
    if (value === "true")
        return true;
    if (value === "false")
        return false;
    return undefined;
}
export function errorResult(message) {
    return { content: `Error: ${message}`, isError: true };
}
export function schema(properties, required = []) {
    return { type: "object", properties, required, additionalProperties: false };
}
export const stringProp = (description) => ({
    type: "string",
    description,
});
export const numberProp = (description) => ({
    type: "number",
    description,
});
export const booleanProp = (description) => ({
    type: "boolean",
    description,
});
