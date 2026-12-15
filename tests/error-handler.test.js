import test from "node:test";
import assert from "node:assert/strict";
import errorHandler from "../src/handlers/errorHandler.js";
import { logError } from "../src/utils/logger.js";

test("logError emits single-line JSON with level=error and stack", (t) => {
  const calls = [];
  t.mock.method(console, "error", (...args) => calls.push(args));

  const err = new Error("Unknown column 'store_limit' in 'field list'");
  err.name = "SequelizeDatabaseError";
  logError(err.message, err, { status: 500, method: "GET", path: "/api/test" });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].length, 1);
  const parsed = JSON.parse(calls[0][0]);
  assert.equal(parsed.level, "error");
  assert.equal(parsed.message, "Unknown column 'store_limit' in 'field list'");
  assert.equal(parsed.error, "SequelizeDatabaseError");
  assert.equal(parsed.status, 500);
  assert.equal(parsed.method, "GET");
  assert.equal(parsed.path, "/api/test");
  assert.match(parsed.stack, /SequelizeDatabaseError/);
  assert.ok(!Number.isNaN(Date.parse(parsed.timestamp)));
});

test("errorHandler logs 500+ errors as JSON error entries without leaking details", (t) => {
  const calls = [];
  t.mock.method(console, "error", (...args) => calls.push(args));

  const err = new Error("Unknown column 'store_limit' in 'field list'");
  err.name = "SequelizeDatabaseError";
  let responseStatus;
  let responseBody;
  const res = {
    status(code) {
      responseStatus = code;
      return this;
    },
    json(body) {
      responseBody = body;
      return this;
    },
  };

  errorHandler(err, { method: "GET", originalUrl: "/platform/businesses" }, res, () => {});

  assert.equal(responseStatus, 500);
  assert.equal(
    responseBody.message,
    "The service is temporarily unavailable. Please try again.",
  );
  assert.equal(calls.length, 1);
  const parsed = JSON.parse(calls[0][0]);
  assert.equal(parsed.level, "error");
  assert.equal(parsed.error, "SequelizeDatabaseError");
  assert.equal(parsed.path, "/platform/businesses");
});
