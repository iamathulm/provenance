/**
 * Patterns for secrets that must never reach the browser bundle or the server build output.
 * `findSecrets` returns the names of what matched, never the matched text, so a scan log cannot
 * leak what it found.
 */
const PATTERNS = [
  ["groq-key", /gsk_[A-Za-z0-9]{16,}/],
  ["sk-key", /\bsk-[A-Za-z0-9_-]{20,}/],
  ["github-token", /\bgh[pousr]_[A-Za-z0-9]{20,}/],
  ["aws-access-key", /\bAKIA[0-9A-Z]{16}\b/],
  ["bearer-token", /\bBearer\s+[A-Za-z0-9._~+/-]{24,}/],
  ["private-key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["database-url", /\bpostgres(?:ql)?(?:\+\w+)?:\/\/[^\s:/@]+:[^\s@/]+@/],
];

// Shorter values (a port, "dev") match too much ordinary text to say anything.
const MIN_LITERAL_LENGTH = 8;

/**
 * @param {string} text the contents of one built file
 * @param {readonly string[]} extra literal secrets from the environment
 * @returns {string[]} names of the patterns found
 */
export function findSecrets(text, extra) {
  const found = PATTERNS.filter(([, pattern]) => pattern.test(text)).map(([name]) => name);
  if (extra.some((literal) => literal.length >= MIN_LITERAL_LENGTH && text.includes(literal))) {
    found.push("environment-secret");
  }
  return found;
}
