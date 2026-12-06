import { describe, expect, it } from "vitest";

import { findSecrets } from "./bundle-secrets.mjs";

// Fake values. The key-shaped ones are built from pieces so this file never holds a string a
// scanner would flag.
const groq = "gsk_" + "a1B2c3D4e5F6g7H8i9J0";
const openai = "sk-" + "proj_a1B2c3D4e5F6g7H8i9J0k1";
const github = "ghp_" + "a1B2c3D4e5F6g7H8i9J0k1L2";
const aws = "AKIA" + "ABCDEFGHIJKLMNOP";

describe("findSecrets", () => {
  it.each([
    ["a Groq key", `const k="${groq}";`, "groq-key"],
    ["an OpenAI-style key", `x("${openai}")`, "sk-key"],
    ["a GitHub token", `token:"${github}"`, "github-token"],
    ["an AWS access key id", `id=${aws}`, "aws-access-key"],
    ["a bearer token", "Authorization: Bearer abcdefghijklmnopqrstuvwxyz0123456789", "bearer-token"],
    ["a private key block", "-----BEGIN RSA PRIVATE KEY-----\nMIIE", "private-key"],
    [
      "a database URL with a password",
      "postgresql+psycopg://provenance:hunter2@db.example.com:5432/app",
      "database-url",
    ],
  ])("detects %s", (_name, text, pattern) => {
    expect(findSecrets(text, [])).toContain(pattern);
  });

  it("reports pattern names, never the secret itself", () => {
    const found = findSecrets(`k="${groq}"`, []);

    expect(found.join(" ")).not.toContain(groq);
  });

  it("ignores key prefixes in prose and a bearer scheme named without a token", () => {
    const prose = "Keys start with gsk_ or sk- and are sent as a Bearer token. A task-based plan.";

    expect(findSecrets(prose, [])).toEqual([]);
  });

  it("ignores a database URL that has no password", () => {
    expect(findSecrets("postgresql://db.example.com/app", [])).toEqual([]);
  });

  it("detects a literal secret from the environment", () => {
    const secret = ["correct", "horse", "battery", "staple", "1234"].join("-");

    expect(findSecrets(`window.__x="${secret}"`, [secret])).toContain("environment-secret");
  });

  it("ignores environment values too short to be secrets", () => {
    expect(findSecrets("port 5432 on localhost", ["5432", ""])).toEqual([]);
  });
});
