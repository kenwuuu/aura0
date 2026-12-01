import type { TestProject } from 'vitest/node';
import { acquireTestLockSync } from '../../scripts/test-lock.mjs';

/**
 * Runs once in vitest's main process before any worker starts: wait for any
 * other test run on this machine to finish first (scripts/test-lock.mjs).
 * Watch mode is left out: an open watcher would hold the lock indefinitely.
 */
export default function setup(project: TestProject) {
  if (project.config.watch) return;
  acquireTestLockSync('vitest');
}
