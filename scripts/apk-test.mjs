// Builds a debug-signed test APK for the phone: pnpm apk:test
//
// The test app is called "BirdEcho Test" and has its own id, so it installs next to the real app. It is not for
// releases: those need the release key. Only arm64 phones are supported, which keeps the build short; with
// --emulator (pnpm apk:test --emulator) the APK is for the x86_64 Android emulator instead.
//
// Building happens in a copy that is kept between runs, so Gradle only redoes what changed. The copy has a short path
// because the C++ build breaks on long ones on Windows. Set BIRDECHO_TEST_DIR to put it elsewhere; delete it to start over.
import { Buffer } from 'node:buffer';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const windows = process.platform === 'win32';
const repo = resolve(import.meta.dirname, '..');
const dir = resolve(process.env.BIRDECHO_TEST_DIR ?? (windows ? 'C:/dev/be-test' : join(repo, '../birdecho-test')));
const stateFile = join(dir, '.apk-test.json');
const started = Date.now();
const emulator = process.argv.includes('--emulator');

const env = { ...process.env, CI: '1', NODE_ENV: 'production' };
env.ANDROID_HOME ||= windows ? join(process.env.LOCALAPPDATA, 'Android/Sdk') : '';
const adoptium = 'C:/Program Files/Eclipse Adoptium';
const jdk17 = windows && existsSync(adoptium) ? readdirSync(adoptium).find((d) => d.startsWith('jdk-17')) : undefined;
if (jdk17) env.JAVA_HOME = join(adoptium, jdk17);

function run(command, cwd = dir) {
  console.log(`\n> ${command}`);
  const { status } = spawnSync(command, { cwd, env, shell: true, stdio: 'inherit' });
  if (status !== 0) process.exit(status ?? 1);
}

/** Writes only when the content differs, so unchanged files keep their date and Gradle skips them. */
function put(file, content) {
  const target = join(dir, file);
  if (existsSync(target) && readFileSync(target).equals(content)) return;
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content);
}

const hash = (files) => {
  const h = createHash('sha256');
  for (const f of files) h.update(f).update(readFileSync(join(repo, f)));
  return h.digest('hex');
};

// 1. Bring the copy up to date with the working tree, including changes that are not committed yet.
const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], { cwd: repo, encoding: 'utf8' })
  .split('\0')
  .filter((f) => f && existsSync(join(repo, f)));
const state = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, 'utf8')) : {};
const saveState = (changes) => writeFileSync(stateFile, JSON.stringify(Object.assign(state, changes)));
mkdirSync(dir, { recursive: true });

const app = JSON.parse(readFileSync(join(repo, 'app.json'), 'utf8'));
app.expo.name += ' Test';
app.expo.android.package += '.test';
for (const f of files) {
  put(f, f === 'app.json' ? Buffer.from(`${JSON.stringify(app, null, 2)}\n`) : readFileSync(join(repo, f)));
}
const current = new Set(files);
for (const f of state.files ?? []) if (!current.has(f)) rmSync(join(dir, f), { force: true });
saveState({ files });

// 2. Packages, only when they changed.
const packages = hash(files.filter((f) => /^(pnpm-lock\.yaml|pnpm-workspace\.yaml|\.npmrc|patches\/.*)$/.test(f)));
if (state.packages !== packages || !existsSync(join(dir, 'node_modules'))) {
  run('npx -y pnpm@10 install --frozen-lockfile --prod=false --config.node-linker=hoisted');
  saveState({ packages });
}

// 3. The native project: from scratch when packages or its configuration changed, otherwise only refreshed (version).
const native = `${packages}-${hash(['app.config.ts'])}-${app.expo.android.package}`;
const clean = state.native !== native || !existsSync(join(dir, 'android'));
run(`npx expo prebuild --platform android --no-install${clean ? ' --clean' : ''}`);
saveState({ native });

// 4. The APK. The Gradle daemon stays for 30 minutes so the next build starts faster.
run(
  [
    windows ? '.\\gradlew.bat' : './gradlew',
    'assembleRelease',
    '--build-cache',
    '--console=plain',
    `-PreactNativeArchitectures=${emulator ? 'x86_64' : 'arm64-v8a'}`,
    '"-Dorg.gradle.jvmargs=-Xmx4g -XX:MaxMetaspaceSize=1g"',
    '-Dorg.gradle.daemon.idletimeout=1800000',
  ].join(' '),
  join(dir, 'android'),
);

const apk = join(dir, `birdecho-test-${app.expo.version}${emulator ? '-emulator' : ''}.apk`);
copyFileSync(join(dir, 'android/app/build/outputs/apk/release/app-release.apk'), apk);
console.log(`\nTest APK (${Math.round((Date.now() - started) / 1000)} s): ${apk}`);
