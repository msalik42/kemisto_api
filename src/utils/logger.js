/**
 * Emit a single-line JSON error log so container log viewers (e.g. Dozzle)
 * classify the entry as level "error" and keep stack traces in one event.
 */
export function logError(message, error, meta = {}) {
  const entry = {
    level: "error",
    timestamp: new Date().toISOString(),
    message,
    ...meta,
  };
  if (error instanceof Error) {
    entry.error = error.name;
    entry.errorMessage = error.message;
    if (error.code !== undefined && entry.code === undefined)
      entry.code = error.code;
    if (error.stack) entry.stack = error.stack;
  } else if (error !== undefined) {
    entry.error = String(error);
  }
  console.error(JSON.stringify(entry));
}
