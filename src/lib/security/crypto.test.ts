import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { decryptSecret, encryptSecret } from "./crypto";

test("secret encryption fails closed when no master key is configured", () => {
  const previousDirectory = process.cwd();
  const previousAppKey = process.env.APP_MASTER_ENCRYPTION_KEY;
  const previousTokenKey = process.env.TOKEN_ENCRYPTION_KEY;
  const isolatedDirectory = mkdtempSync(join(tmpdir(), "postdiao-crypto-no-key-"));

  try {
    process.chdir(isolatedDirectory);
    process.env.APP_MASTER_ENCRYPTION_KEY = "";
    process.env.TOKEN_ENCRYPTION_KEY = "";

    assert.throws(
      () => encryptSecret("provider-token"),
      /APP_MASTER_ENCRYPTION_KEY or TOKEN_ENCRYPTION_KEY must be configured/,
    );
  } finally {
    process.chdir(previousDirectory);
    rmSync(isolatedDirectory, { recursive: true, force: true });

    if (previousAppKey === undefined) delete process.env.APP_MASTER_ENCRYPTION_KEY;
    else process.env.APP_MASTER_ENCRYPTION_KEY = previousAppKey;

    if (previousTokenKey === undefined) delete process.env.TOKEN_ENCRYPTION_KEY;
    else process.env.TOKEN_ENCRYPTION_KEY = previousTokenKey;
  }
});

test("AES-256-GCM secret round-trip works with an explicit 32-byte hex key", () => {
  const previousAppKey = process.env.APP_MASTER_ENCRYPTION_KEY;
  const previousTokenKey = process.env.TOKEN_ENCRYPTION_KEY;

  try {
    process.env.APP_MASTER_ENCRYPTION_KEY = "";
    process.env.TOKEN_ENCRYPTION_KEY = "a".repeat(64);

    const encrypted = encryptSecret("provider-token-value");
    assert.notEqual(encrypted.encryptedValue, "provider-token-value");
    assert.equal(decryptSecret(encrypted), "provider-token-value");
    assert.equal(encrypted.iv.length > 0, true);
    assert.equal(encrypted.authTag.length > 0, true);
  } finally {
    if (previousAppKey === undefined) delete process.env.APP_MASTER_ENCRYPTION_KEY;
    else process.env.APP_MASTER_ENCRYPTION_KEY = previousAppKey;

    if (previousTokenKey === undefined) delete process.env.TOKEN_ENCRYPTION_KEY;
    else process.env.TOKEN_ENCRYPTION_KEY = previousTokenKey;
  }
});
