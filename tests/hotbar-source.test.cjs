const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

test("upstream Card, Button and rendering sources remain byte-for-byte copies", () => {
  const dir = path.join(__dirname, "../scripts/vendor/liquid-glass");
  const hashes = JSON.parse(fs.readFileSync(path.join(dir, "SHA256.json"), "utf8"));
  for (const [file, expected] of Object.entries(hashes)) {
    const actual = crypto.createHash("sha256").update(fs.readFileSync(path.join(dir, file))).digest("hex");
    assert.equal(actual, expected, `${file} must remain unchanged; put Foundry integration in the adapter.`);
  }
});
