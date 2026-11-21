import type { z } from "zod";
import { AppError } from "../errors";

/**
 * Validates a request body or query. Only input from the request goes through here: a ZodError anywhere else is a
 * server fault and must surface as a 500, not as a message asking the user to fix their input.
 */
export function parseRequest<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const checked = schema.safeParse(input);
  if (checked.success) return checked.data;
  const fields = [...new Set(checked.error.issues.map(issue => issue.path.join(".")).filter(Boolean))].slice(0, 5);
  throw new AppError("invalid_input", `Check the required fields and their allowed lengths${fields.length ? ` (${fields.join(", ")})` : ""}.`, 400);
}
