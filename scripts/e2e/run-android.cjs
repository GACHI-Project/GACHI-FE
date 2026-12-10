/* eslint-env node */
const { execFileSync, spawn, spawnSync } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const {
  appendFileSync,
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  writeFileSync,
} = require('node:fs');
const path = require('node:path');
const { appId, scheme, apiHost, apiPort, apkPath } = require('./config.cjs');
const { createFixtureServer } = require('./fixture-server.cjs');

const flowsDirectory = '.maestro/flows';
const outputRoot = '.expo/e2e-results';
const maestroStateRoot = path.resolve('.expo/e2e-maestro');
const adbTimeout = 10_000;
const maestroEnv = {
  ...process.env,
  XDG_STATE_HOME: maestroStateRoot,
  MAESTRO_CLI_NO_ANALYTICS: 'true',
  MAESTRO_DISABLE_UPDATE_CHECK: 'true',
  MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED: 'true',
};

const runMaestro = (serial, flow, directory, env, signal) =>
  new Promise((resolve, reject) => {
    const output = openSync(path.join(directory, 'maestro.log'), 'w');
    const child = spawn(
      'maestro',
      [
        '--device',
        serial,
        'test',
        '--format',
        'junit',
        '--output',
        path.join(directory, 'report.xml'),
        '--debug-output',
        path.join(directory, 'debug'),
        '--test-output-dir',
        path.join(directory, 'artifacts'),
        flow,
      ],
      { env, stdio: ['ignore', output, output], timeout: 180_000, signal }
    );
    let spawnError;
    child.once('error', (error) => {
      spawnError = error;
    });
    child.once('close', (code, exitSignal) => {
      closeSync(output);
      if (signal.aborted) reject(signal.reason);
      else if (spawnError) reject(spawnError);
      else if (code === 0) resolve();
      else
        reject(new Error(`Maestro failed (${exitSignal ?? code}). See ${directory}/maestro.log.`));
    });
  });

const runFlow = async (serial, scenario, directory, signal) => {
  const loginId = `e2e${randomBytes(5).toString('hex')}`;
  const password = randomBytes(16).toString('hex');
  const { server, verify } = createFixtureServer({
    scenario,
    loginId,
    password,
    report: (line) => appendFileSync(path.join(directory, 'requests.log'), `${line}\n`),
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, apiHost, resolve);
  });

  const devicePort = `tcp:${apiPort}`;
  const adb = (...args) => execFileSync('adb', ['-s', serial, ...args], { timeout: adbTimeout });
  let forwarded = false;
  try {
    signal.throwIfAborted();
    adb('reverse', '--no-rebind', devicePort, `tcp:${server.address().port}`);
    forwarded = true;
    await runMaestro(
      serial,
      path.join(flowsDirectory, `${scenario}.yaml`),
      directory,
      {
        ...maestroEnv,
        MAESTRO_APP_ID: appId,
        MAESTRO_APP_SCHEME: scheme,
        MAESTRO_LOGIN_ID: loginId,
        MAESTRO_PASSWORD: password,
      },
      signal
    );
    await verify({ signal });
  } finally {
    try {
      if (forwarded) adb('reverse', '--remove', devicePort);
    } finally {
      await new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      });
    }
  }
};

const captureDeviceDiagnostics = (serial, directory) => {
  const logcat = spawnSync('adb', ['-s', serial, 'logcat', '-d', '-t', '2000'], {
    encoding: 'utf8',
    timeout: adbTimeout,
  });
  writeFileSync(path.join(directory, 'logcat.txt'), logcat.stdout ?? '');
  const screenshot = spawnSync('adb', ['-s', serial, 'exec-out', 'screencap', '-p'], {
    maxBuffer: 8 * 1024 * 1024,
    timeout: adbTimeout,
  });
  if (screenshot.status === 0 && screenshot.stdout.length)
    writeFileSync(path.join(directory, 'failure.png'), screenshot.stdout);
};

const main = async (signal) => {
  const scenarios = readdirSync(flowsDirectory)
    .filter((file) => file.endsWith('.yaml'))
    .map((file) => path.basename(file, '.yaml'))
    .sort();
  const requested = process.argv.slice(2);
  const selected = requested.length ? requested : scenarios;
  const repeat = Number(process.env.E2E_REPEAT ?? 1);
  if (!selected.length || selected.some((name) => !scenarios.includes(name))) {
    throw new Error(`Available flows: ${scenarios.join(', ')}`);
  }
  if (!Number.isInteger(repeat) || repeat < 1)
    throw new Error('E2E_REPEAT must be a positive integer.');
  if (!existsSync(apkPath)) throw new Error('Run npm run e2e:android:build first.');

  const serial = execFileSync('adb', ['get-serialno'], { encoding: 'utf8' }).trim();
  if (!serial.startsWith('emulator-'))
    throw new Error('Select an Android emulator with ANDROID_SERIAL.');
  // Unzipping the CLI skips the installer that creates its state directory.
  mkdirSync(path.join(maestroStateRoot, 'maestro'), { recursive: true });
  execFileSync('maestro', ['--version'], { env: maestroEnv, stdio: 'inherit' });
  execFileSync('adb', ['-s', serial, 'install', '-r', apkPath], { stdio: 'inherit' });

  mkdirSync(outputRoot, { recursive: true });
  const output = mkdtempSync(path.join(outputRoot, 'run-'));
  const timingLog = path.join(output, 'timings.tsv');
  writeFileSync(timingLog, 'run\tflow\tseconds\tstatus\n');
  let failed = false;
  // Run sequentially because each flow owns the same app and reverse port on the emulator.
  const runs = Array.from({ length: repeat }, (_, index) =>
    selected.map((scenario) => ({ attempt: index + 1, scenario }))
  ).flat();
  await runs.reduce(async (previous, { attempt, scenario }) => {
    await previous;
    if (signal.aborted) return;
    const directory = path.join(output, String(attempt), scenario);
    mkdirSync(directory, { recursive: true });
    const start = performance.now();
    let status = 'passed';
    try {
      await runFlow(serial, scenario, directory, signal);
    } catch (error) {
      status = 'failed';
      failed = true;
      process.stderr.write(`${error.message}\n`);
      writeFileSync(path.join(directory, 'failure.txt'), `${error.message}\n`);
      if (!signal.aborted) captureDeviceDiagnostics(serial, directory);
    } finally {
      const seconds = ((performance.now() - start) / 1000).toFixed(1);
      appendFileSync(timingLog, `${attempt}\t${scenario}\t${seconds}\t${status}\n`);
      process.stdout.write(`${attempt} ${scenario}: ${status} (${seconds}s)\n`);
    }
  }, Promise.resolve());
  process.stdout.write(`Android E2E artifacts: ${output}\n`);
  if (failed || signal.aborted) process.exitCode = 1;
};

const interruption = new AbortController();
['SIGINT', 'SIGTERM'].forEach((signal) => {
  process.once(signal, () => interruption.abort(new Error(`Android E2E interrupted (${signal}).`)));
});

main(interruption.signal).catch((error) => {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
});
