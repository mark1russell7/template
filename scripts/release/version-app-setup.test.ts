// The tests of version-app-setup.ts: node --test scripts/release/

import assert from "node:assert/strict";
import { test } from "node:test";
import { APP_ID_VARIABLE, APP_KEY_SECRET, isAppId, isPrivateKey, missingApp, missingLine, setupTargets, type RepositoryNode } from "./version-app-setup.ts";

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

test("--check lists each repository that cannot read the variable or the secret, from its own values or its organization", () => {
  const rows = [
    { name: "own", variables: [APP_ID_VARIABLE], secrets: [APP_KEY_SECRET] },
    { name: "zeta", variables: [], secrets: [] },
    { name: "org", variables: ["OTHER", APP_ID_VARIABLE], secrets: [APP_KEY_SECRET, "NPM_TOKEN"] },
    { name: "beta", variables: [APP_ID_VARIABLE], secrets: [] },
    { name: "alpha", variables: [], secrets: [APP_KEY_SECRET] },
  ];
  assert.deepEqual(missingApp(rows), [
    { name: "alpha", variable: true, secret: false },
    { name: "beta", variable: false, secret: true },
    { name: "zeta", variable: true, secret: true },
  ]);
  assert.deepEqual(missingApp([]), []);
});

test("a value with a near name does not count as the value of the App", () => {
  assert.deepEqual(missingApp([{ name: "near", variables: [`${APP_ID_VARIABLE}_OLD`, APP_ID_VARIABLE.toLowerCase()], secrets: [`${APP_KEY_SECRET} `] }]), [
    { name: "near", variable: true, secret: true },
  ]);
});

test("the line of a repository with no App names each value that it cannot read", () => {
  assert.equal(missingLine("acme", { name: "lib", variable: true, secret: true }), `  acme/lib: cannot read ${APP_ID_VARIABLE} and ${APP_KEY_SECRET}`);
  assert.equal(missingLine("acme", { name: "lib", variable: false, secret: true }), `  acme/lib: cannot read ${APP_KEY_SECRET}`);
});

test("an App ID has digits only", () => {
  assert.equal(isAppId("2318842"), true);
  assert.equal(isAppId("abc"), false);
  assert.equal(isAppId(""), false);
});
