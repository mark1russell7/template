// The tests of version-app-setup.ts: node --test scripts/release/

import assert from "node:assert/strict";
import { test } from "node:test";
import { isAppId, isPrivateKey, setupTargets, type RepositoryNode } from "./version-app-setup.ts";

const NODES: RepositoryNode[] = [
  { name: "lib", isArchived: false, release: { id: "a" } },
  { name: "app", isArchived: false, release: null },
  { name: "old", isArchived: true, release: { id: "b" } },
  { name: "core", isArchived: false, release: { id: "c" } },
];

test("the targets are the repositories with a release workflow that are not archived, sorted", () => {
  assert.deepEqual(setupTargets(NODES), ["core", "lib"]);
});

test("--only keeps only the named targets", () => {
  assert.deepEqual(setupTargets(NODES, ["lib", "app"]), ["lib"]);
});

test("a key file must have the form of a PEM private key", () => {
  assert.equal(isPrivateKey("-----BEGIN RSA PRIVATE KEY-----\nAAAA\n-----END RSA PRIVATE KEY-----\n"), true);
  assert.equal(isPrivateKey("-----BEGIN PRIVATE KEY-----\r\nAAAA\r\n-----END PRIVATE KEY-----"), true);
  assert.equal(isPrivateKey("-----BEGIN PUBLIC KEY-----\nAAAA\n-----END PUBLIC KEY-----\n"), false);
  assert.equal(isPrivateKey("123456"), false);
});

test("an App ID has digits only", () => {
  assert.equal(isAppId("2318842"), true);
  assert.equal(isAppId("abc"), false);
  assert.equal(isAppId(""), false);
});
