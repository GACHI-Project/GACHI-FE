/* eslint-env node */
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { scripts } = require('../package.json');

test('the test command fails when no test files match', (t) => {
  const cwd = mkdtempSync(path.join(tmpdir(), 'gachi-test-runner-'));
  t.after(() => rmSync(cwd, { force: true, recursive: true }));
  mkdirSync(path.join(cwd, 'tests'));
  writeFileSync(path.join(cwd, 'tests', 'helper.cjs'), '');
  mkdirSync(path.join(cwd, 'scripts'));
  copyFileSync(
    path.join(__dirname, '../scripts/run-tests.cjs'),
    path.join(cwd, 'scripts/run-tests.cjs')
  );

  const result = spawnSync(scripts.test, { cwd, encoding: 'utf8', shell: true });

  assert.ifError(result.error);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /No test files match/);
});
