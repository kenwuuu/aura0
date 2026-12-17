/**
 * One test run at a time, machine-wide.
 *
 * A single vitest or Playwright run is sized to fit in memory (see the worker
 * caps in vitest.config.ts and playwright.config.ts). What exhausts the machine
 * is several runs at once: parallel agents or terminals, each starting its own
 * workers, browsers and dev servers. Both configs take this lock before doing
 * any work, so a second run waits for the first to finish instead of stacking
 * on top of it.
 *
 * The lock is a directory (mkdir is atomic) holding the owner's pid and command.
 * It is released when the owning process exits, however it exits; a holder that
 * was SIGKILLed leaves a directory whose pid is dead, and the next run reclaims
 * it. Plain JavaScript so both configs can import it with no build step.
 *
 * Skipped on CI (one run per machine already). Opt out locally with
 * AURA_TEST_LOCK=off.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** /tmp rather than os.tmpdir(): sandboxed shells can each get their own TMPDIR,
 * and a lock that two agents see in different places locks nothing. */
export const LOCK_DIR = process.platform === 'win32' ? join(tmpdir(), 'aura-test-run.lock') : '/tmp/aura-test-run.lock';
const OWNER_FILE = join(LOCK_DIR, 'owner.json');
const POLL_MS = 2000;
const GIVE_UP_MS = 30 * 60 * 1000;

let held = false;

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function readOwner() {
  try {
    return JSON.parse(readFileSync(OWNER_FILE, 'utf8'));
  } catch {
    return null;
  }
}

function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM'; // exists, just not ours to signal
  }
}

function release() {
  if (!held) return;
  held = false;
  const owner = readOwner();
  if (owner && owner.pid !== process.pid) return; // not ours anymore; leave it
  rmSync(LOCK_DIR, { recursive: true, force: true });
}

/**
 * Block until this process holds the lock. Synchronous on purpose: Playwright
 * must hold it before it starts dev servers or clears its output directory,
 * and the only hook early enough is loading the config itself.
 */
export function acquireTestLockSync(label) {
  if (held || process.env.CI || process.env.AURA_TEST_LOCK === 'off') return;
  const started = Date.now();
  let announced = false;

  for (;;) {
    try {
      mkdirSync(LOCK_DIR);
      writeFileSync(OWNER_FILE, JSON.stringify({ pid: process.pid, label, cwd: process.cwd(), since: new Date().toISOString() }));
      held = true;
      process.on('exit', release);
      if (announced) console.log(`[test-lock] Got the lock after ${Math.round((Date.now() - started) / 1000)}s.`);
      return;
    } catch (e) {
      if (e.code !== 'EEXIST') {
        // Can't create the lock at all (read-only /tmp, odd sandbox): run unlocked
        // rather than refuse to test.
        console.warn(`[test-lock] Could not create ${LOCK_DIR} (${e.code}); running without the lock.`);
        return;
      }
    }

    const owner = readOwner();
    if (owner && !isAlive(owner.pid)) {
      rmSync(LOCK_DIR, { recursive: true, force: true }); // holder died without cleaning up
      continue;
    }
    if (!owner && Date.now() - started > 10_000) {
      // A directory with no owner file for 10s+: its creator died between the
      // mkdir and the write.
      rmSync(LOCK_DIR, { recursive: true, force: true });
      continue;
    }
    if (!announced && owner) {
      console.log(
        `[test-lock] Another test run is in progress (pid ${owner.pid}: ${owner.label} in ${owner.cwd}). ` +
          'Waiting for it to finish. AURA_TEST_LOCK=off skips the wait.',
      );
      announced = true;
    }
    if (Date.now() - started > GIVE_UP_MS) {
      throw new Error(`[test-lock] Still waiting after 30 minutes for pid ${owner?.pid}. Is it hung? Remove ${LOCK_DIR} to force.`);
    }
    sleepSync(POLL_MS);
  }
}
