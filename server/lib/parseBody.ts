import { ZodSchema } from "zod";

/**
 * Type-safe request body parser.
 *
 * Wraps Zod's `safeParse` and returns a discriminated union so routes can do:
 *
 *   const parsed = parseBody(schema, req.body);
 *   if (!parsed.ok) return res.status(400).json({ error: parsed.error });
 *   const { field } = parsed.data;
 *
 * Unknown keys are stripped (Zod default for object schemas), not rejected,
 * so minor client drift doesn't break the API. Required-field and type
 * errors produce a clear message listing every failing path and reason.
 */
export function parseBody<T>(
  schema: ZodSchema<T>,
  body: unknown,
): { ok: true; data: T } | { ok: false; error: string } {
  const result = schema.safeParse(body);
  if (result.success) return { ok: true, data: result.data };

  const messages = result.error.errors
    .map((e) => {
      const path = e.path.length ? e.path.join(".") : "body";
      return `${path}: ${e.message}`;
    })
    .join("; ");

  return { ok: false, error: messages };
}
