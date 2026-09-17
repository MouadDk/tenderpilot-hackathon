import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";

/**
 * Computes the SHA-256 hex digest of a buffer.
 * @param {Buffer | Uint8Array} buffer
 * @returns {string}
 */
export function calculateSha256(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

/**
 * Computes the SHA-256 hex digest of a file at the given path.
 * @param {string} filePath
 * @returns {Promise<string>}
 */
export async function calculateFileSha256(filePath) {
  const hash = createHash("sha256");

  for await (const chunk of createReadStream(filePath)) {
    hash.update(chunk);
  }

  return hash.digest("hex");
}
