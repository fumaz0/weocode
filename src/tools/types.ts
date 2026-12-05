import type { JsonSchema, ToolDefinition } from "../providers/types.js";

export interface PermissionRequest {
  key: string;
  title: string;
  detail?: string;
}

export interface QuestionOption {
  label: string;
  description?: string;
}

export interface QuestionRequest {
  question: string;
  options: QuestionOption[];
  allowCustom?: boolean;
}

export interface ToolContext {
  cwd: string;
  signal: AbortSignal;
  askQuestion?: (request: QuestionRequest) => Promise<string>;
}

export interface ToolResult {
  content: string;
  isError?: boolean;
  display?: string;
}

export interface Tool extends ToolDefinition {
  approval?: (input: Record<string, unknown>, ctx: ToolContext) => PermissionRequest | null;
  execute: (input: Record<string, unknown>, ctx: ToolContext) => Promise<ToolResult>;
  summarize?: (input: Record<string, unknown>) => string;
}

export class ToolInputError extends Error {}

export function requireString(input: Record<string, unknown>, key: string): string {
  const value = input[key];
  if (typeof value !== "string" || value.length === 0) {
    throw new ToolInputError(`Missing required string argument: ${key}`);
  }
  return value;
}

export function optionalString(input: Record<string, unknown>, key: string): string | undefined {
  const value = input[key];
  return typeof value === "string" ? value : undefined;
}

export function optionalNumber(input: Record<string, unknown>, key: string): number | undefined {
  const value = input[key];
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) {
    return Number(value);
  }
  return undefined;
}

export function optionalBoolean(input: Record<string, unknown>, key: string): boolean | undefined {
  const value = input[key];
  if (typeof value === "boolean") return value;
  if (value === "true") return true;
  if (value === "false") return false;
  return undefined;
}

export function errorResult(message: string): ToolResult {
  return { content: `Error: ${message}`, isError: true };
}

export function schema(
  properties: Record<string, unknown>,
  required: string[] = [],
): JsonSchema {
  return { type: "object", properties, required, additionalProperties: false };
}

export const stringProp = (description: string): Record<string, unknown> => ({
  type: "string",
  description,
});

export const numberProp = (description: string): Record<string, unknown> => ({
  type: "number",
  description,
});

export const booleanProp = (description: string): Record<string, unknown> => ({
  type: "boolean",
  description,
});
