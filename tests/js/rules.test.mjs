// The browser rules must pass the same fixtures as the Python rules (tests/test_rules.py).
// Run: node --test "tests/js/*.test.mjs"
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as rules from "../../site/static/rules.js";

const { cases } = JSON.parse(readFileSync(new URL("../fixtures/rules.json", import.meta.url)));

cases.forEach((c, i) => {
  test(`${String(i).padStart(2, "0")}-${c.fn}`, () => {
    assert.equal(typeof rules[c.fn], "function", `rules.js has no ${c.fn}`);
    assert.deepStrictEqual(rules[c.fn](...structuredClone(c.args)), c.expect);
  });
});
