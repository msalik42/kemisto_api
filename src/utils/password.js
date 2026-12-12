import {
  randomBytes,
  scrypt as derive,
  timingSafeEqual,
  createHash,
} from "node:crypto";
import { promisify } from "node:util";
const scrypt = promisify(derive);
const parameters = { N: 131072, r: 8, p: 1, maxmem: 256 * 1024 * 1024 };
export const dummyPasswordHash =
  "scrypt$131072$8$1$" + "0".repeat(32) + "$" + "0".repeat(128);
export async function hashPassword(password) {
  const salt = randomBytes(16).toString("hex"),
    hash = await scrypt(password, salt, 64, parameters);
  return [
    "scrypt",
    parameters.N,
    parameters.r,
    parameters.p,
    salt,
    hash.toString("hex"),
  ].join("$");
}
export async function verifyPassword(password, stored) {
  let salt, hex, options;
  if (stored.startsWith("scrypt$")) {
    const [algorithm, n, r, p, s, h] = stored.split("$");
    if (
      algorithm !== "scrypt" ||
      Number(n) !== parameters.N ||
      Number(r) !== parameters.r ||
      Number(p) !== parameters.p
    )
      return false;
    salt = s;
    hex = h;
    options = parameters;
  } else {
    [salt, hex] = stored.split(":");
    options = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
  }
  if (!/^[a-f0-9]{32}$/.test(salt || "") || !/^[a-f0-9]{128}$/.test(hex || ""))
    return false;
  const hash = await scrypt(password, salt, 64, options),
    expected = Buffer.from(hex, "hex");
  return hash.length === expected.length && timingSafeEqual(hash, expected);
}
export const digest = (token) =>
  createHash("sha256").update(token).digest("hex");
