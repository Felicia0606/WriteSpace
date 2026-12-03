import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

if (process.env.RUN_FIRESTORE_RULES_TESTS === '1') {
  for (const testFile of ['tests/firestore-rules.test.ts', 'tests/storage-rules.test.ts']) {
    const result = spawnSync(
      process.execPath,
      [resolve('node_modules/vitest/vitest.mjs'), 'run', testFile],
      {
        env: { ...process.env, RUN_RULES_EMULATOR: '1' },
        stdio: 'inherit',
      }
    );
    if (result.error) {
      console.error(`Failed to run ${testFile}:`, result.error.message);
      process.exit(1);
    }
    if (result.status !== 0) process.exit(result.status ?? 1);
  }
  process.exit(0);
}

const result = spawnSync(
  process.platform === 'win32' ? 'npx.cmd' : 'npx',
  [
    '--yes',
    'firebase-tools@13.35.1',
    'emulators:exec',
    '--only',
    'firestore,storage',
    '--project',
    'demo-writespace',
    '--config',
    'firebase.json',
    process.platform === 'win32'
      ? '"node scripts/run-firestore-rules-emulator.mjs"'
      : 'node scripts/run-firestore-rules-emulator.mjs',
  ],
  {
    env: { ...process.env, RUN_FIRESTORE_RULES_TESTS: '1' },
    shell: process.platform === 'win32',
    stdio: 'inherit',
  }
);

if (result.error) {
  console.error('Failed to run the Firestore emulator:', result.error.message);
  process.exit(1);
}
process.exit(result.status ?? 1);
