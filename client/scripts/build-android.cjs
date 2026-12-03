const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const mode = process.argv[2] === 'release' ? 'release' : 'debug';
const androidDir = path.resolve(__dirname, '../android');

function findAndroidSdk() {
  const candidates = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Android', 'Sdk') : '',
    process.env.HOME ? path.join(process.env.HOME, 'Android', 'Sdk') : '',
    'C:\\Android\\Sdk',
  ].filter(Boolean);

  return candidates.find((dir) => fs.existsSync(dir)) || '';
}

const sdkDir = findAndroidSdk();
if (!sdkDir) {
  console.error('\n[QGate Android Build] Android SDK tidak ditemukan di mesin ini (ANDROID_HOME kosong).');
  console.error('Opsi gratis tanpa Play Store:');
  console.error('  1) Jalankan workflow GitHub Actions "Build Android APK" (tab Actions -> Run workflow), lalu unduh artefak .apk');
  console.error('  2) Atau pasang Android Command-Line Tools gratis ke C:\\Android\\Sdk & set ANDROID_HOME=C:\\Android\\Sdk\n');
  process.exit(1);
}

const isWin = process.platform === 'win32';
const gradlew = isWin ? path.join(androidDir, 'gradlew.bat') : './gradlew';
const task = mode === 'release' ? 'assembleRelease' : 'assembleDebug';

const env = {
  ...process.env,
  ANDROID_HOME: sdkDir,
  ANDROID_SDK_ROOT: sdkDir,
};

console.log(`[QGate Android Build] Menjalankan ${task} (ANDROID_HOME=${sdkDir})...`);
const result = spawnSync(gradlew, [task], {
  cwd: androidDir,
  stdio: 'inherit',
  env,
  shell: isWin,
});

if (result.status !== 0) {
  process.exit(result.status || 1);
}

const outputsDir = path.join(androidDir, 'app', 'build', 'outputs', 'apk', mode);
if (fs.existsSync(outputsDir)) {
  const apks = fs.readdirSync(outputsDir).filter((f) => f.endsWith('.apk'));
  for (const apk of apks) {
    const full = path.join(outputsDir, apk);
    const sha = crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex');
    console.log(`[QGate Android Build] APK siap: ${full}`);
    console.log(`[QGate Android Build] SHA-256: ${sha}`);
  }
}
