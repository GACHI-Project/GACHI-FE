/* eslint-env node */
const { spawnSync } = require('node:child_process');
const { globSync } = require('node:fs');

const pattern = 'tests/**/*.test.cjs';
const files = globSync(pattern);

if (files.length === 0) {
  process.stderr.write(`No test files match ${pattern}.\n`);
  process.exitCode = 1;
} else {
  const { error, status } = spawnSync(
    process.execPath,
    ['--test', ...process.argv.slice(2), ...files],
    {
      stdio: 'inherit',
    }
  );
  if (error) throw error;
  process.exitCode = status ?? 1;
}
