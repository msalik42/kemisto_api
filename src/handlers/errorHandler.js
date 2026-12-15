import { ZodError } from "zod";
import { UniqueConstraintError, ValidationError } from "sequelize";
import { logError } from "../utils/logger.js";
export default (error, req, res, next) => {
  if (error.type === "entity.parse.failed")
    return res.status(400).json({ message: "Invalid JSON request body." });
  if (error instanceof ZodError)
    return res.status(422).json({
      message: error.issues
        .map((i) => i.path.join(".") + ": " + i.message)
        .join(" "),
    });
  if (error instanceof UniqueConstraintError)
    return res.status(409).json({
      message: "That email, subdomain or medicine SKU already exists.",
    });
  if (error instanceof ValidationError)
    return res
      .status(422)
      .json({ message: "Please check the supplied values." });
  const status = error.status || 500;
  if (status >= 500) {
    logError(error?.message || "Internal server error", error, {
      status,
      method: req?.method,
      path: req?.originalUrl || req?.path,
    });
  }
  res.status(status).json({
    message:
      status >= 500
        ? "The service is temporarily unavailable. Please try again."
        : error.message,
  });
};
