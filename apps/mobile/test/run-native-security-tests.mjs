import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Runs the production media-permission state machine on a JVM without an
// Android SDK. This does not replace a Kotlin build or physical WebView test.
const java = process.env.JAVA_HOME ? join(process.env.JAVA_HOME, 'bin/java') : 'java';
const policy = fileURLToPath(new URL('../android/app/src/main/java/com/livestar/live/MediaRequestPolicy.java', import.meta.url));
const test = fileURLToPath(new URL('./native/MediaRequestPolicySecurityTest.java', import.meta.url));
const output = mkdtempSync(join(tmpdir(), 'livestar-mobile-security-'));
try {
  const compilation = spawnSync(java, ['-m', 'jdk.compiler/com.sun.tools.javac.Main', '-source', '17', '-target', '17', '-d', output, policy, test], { encoding: 'utf8', timeout: 30_000 });
  assert.equal(compilation.status, 0, compilation.stderr || compilation.error?.message);
  const execution = spawnSync(java, ['-cp', output, 'com.livestar.live.MediaRequestPolicySecurityTest'], { encoding: 'utf8', timeout: 30_000 });
  assert.equal(execution.status, 0, execution.stderr || execution.error?.message);
  const result = JSON.parse(execution.stdout.trim());
  assert.equal(result.passed, true);
  assert.equal(result.jvmPolicyChecks, 9);
  console.log(JSON.stringify({ ...result, androidBuildTested: false, realDeviceTested: false }));
} finally {
  rmSync(output, { recursive: true, force: true });
}
