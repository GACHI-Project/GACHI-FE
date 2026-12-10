const { execFileSync } = require('node:child_process');
const { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync } = require('node:fs');
const path = require('node:path');
const { appId, apiHost, apiPort, apkPath } = require('./config.cjs');

const env = {
  ...process.env,
  GACHI_E2E: '1',
  EXPO_NO_DOTENV: '1',
  EXPO_PUBLIC_API_BASE_URL: `http://${apiHost}:${apiPort}`,
  EXPO_PUBLIC_SENTRY_DSN: '',
  SENTRY_DISABLE_AUTO_UPLOAD: 'true',
};

if (existsSync('android')) {
  const gradle = 'android/app/build.gradle';
  if (!existsSync(gradle) || !readFileSync(gradle, 'utf8').includes(`applicationId '${appId}'`)) {
    throw new Error('Build the E2E APK in a checkout without an existing native Android app.');
  }
}

rmSync(apkPath, { force: true });
execFileSync(
  process.execPath,
  [require.resolve('expo/bin/cli'), 'prebuild', '--platform', 'android', '--no-install'],
  { env, stdio: 'inherit' }
);

const architectures = ['x64', 'arm64'].includes(process.arch)
  ? { x64: 'x86_64', arm64: 'arm64-v8a' }[process.arch]
  : undefined;
const gradleArgs = [
  ':app:assembleRelease',
  '--no-daemon',
  '--init-script',
  path.join(__dirname, 'worklets.gradle'),
];
if (architectures) gradleArgs.push(`-PreactNativeArchitectures=${architectures}`);

execFileSync('./gradlew', gradleArgs, { cwd: 'android', env, stdio: 'inherit' });
mkdirSync(path.dirname(apkPath), { recursive: true });
copyFileSync('android/app/build/outputs/apk/release/app-release.apk', apkPath);
