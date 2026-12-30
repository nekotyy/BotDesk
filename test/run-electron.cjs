const { spawnSync } = require('node:child_process');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const electron = require('electron');

for (const test of ['electron.cjs', 'interface.cjs', 'playback.cjs']) {
  const profile = mkdtempSync(path.join(tmpdir(), 'botdesk-test-'));
  try {
    const result = spawnSync(electron, [path.join(__dirname, test), '--user-data-dir=' + profile], {
      env: { ...process.env, BOTDESK_TEST_PROFILE: profile },
      windowsHide: true,
      stdio: 'inherit',
      timeout: 45000,
    });
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error(`${test} завершился с кодом ${result.status}`);
  } finally {
    rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  }
}
