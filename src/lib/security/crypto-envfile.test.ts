import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { decryptSecret, encryptSecret } from "./crypto";

test("local env file can supply TOKEN_ENCRYPTION_KEY when APP_MASTER_ENCRYPTION_KEY is blank", () => {
  const previousDirectory = process.cwd();
  const previousAppKey = process.env.APP_MASTER_ENCRYPTION_KEY;
  const previousTokenKey = process.env.TOKEN_ENCRYPTION_KEY;
  const isolatedDirectory = mkdtempSync(join(tmpdir(), "postdiao-crypto-env-file-"));
  const localKey = "b".repeat(64);

  try {
    writeFileSync(
      join(isolatedDirectory, ".env.local"),
      `APP_MASTER_ENCRYPTION_KEY=""\nTOKEN_ENCRYPTION_KEY="${localKey}"\n`,
      "utf8",
    );
    process.chdir(isolatedDirectory);
    process.env.APP_MASTER_ENCRYPTION_KEY = "";
    process.env.TOKEN_ENCRYPTION_KEY = "";

    const encrypted = encryptSecret("provider-token-from-env-file");
    assert.equal(decryptSecret(encrypted), "provider-token-from-env-file");
  } finally {
    process.chdir(previousDirectory);
    rmSync(isolatedDirectory, { recursive: true, force: true });

    if (previousAppKey === undefined) delete process.env.APP_MASTER_ENCRYPTION_KEY;
    else process.env.APP_MASTER_ENCRYPTION_KEY = previousAppKey;

    if (previousTokenKey === undefined) delete process.env.TOKEN_ENCRYPTION_KEY;
    else process.env.TOKEN_ENCRYPTION_KEY = previousTokenKey;
  }
});
