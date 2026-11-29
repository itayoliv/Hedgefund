import type { ZodRawShape } from "zod";

export type ToolResult = {
  content: { type: "text"; text: string }[];
  isError?: boolean;
};

export type ToolModule = {
  name: string;
  config: {
    title: string;
    description: string;
    inputSchema?: ZodRawShape;
    annotations?: {
      readOnlyHint?: boolean;
      destructiveHint?: boolean;
      idempotentHint?: boolean;
      openWorldHint?: boolean;
    };
  };
  handler: (args: Record<string, unknown>) => Promise<ToolResult> | ToolResult;
};

export function ok(payload: unknown): ToolResult {
  const text = typeof payload === "string" ? payload : JSON.stringify(payload, null, 2);
  return { content: [{ type: "text", text }] };
}

export function fail(message: string, details?: Record<string, unknown>): ToolResult {
  const body = details ? `${message}\n\n${JSON.stringify(details, null, 2)}` : message;
  return { content: [{ type: "text", text: `REFUSED: ${body}` }], isError: true };
}

/** Wraps a handler so an unexpected throw becomes a readable tool error. */
export function guard(handler: ToolModule["handler"]): ToolModule["handler"] {
  return async (args) => {
    try {
      return await handler(args);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { content: [{ type: "text", text: `ERROR: ${message}` }], isError: true };
    }
  };
}
