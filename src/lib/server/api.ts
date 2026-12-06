import { AppError } from "@/lib/server/errors";

export function jsonError(err: unknown) {
  if (err instanceof AppError) {
    return Response.json({ error: err.message, code: err.code }, { status: err.status });
  }
  console.error(err);
  return Response.json(
    { error: "Something went wrong on our side. Please try again.", code: "internal" },
    { status: 500 },
  );
}
