/** Types for `test-lock.mjs`, so the TypeScript test configs can import it. */

/** Where the machine-wide lock directory lives. */
export declare const LOCK_DIR: string;

/** Block until this process holds the machine-wide test lock; released on exit. */
export declare function acquireTestLockSync(label: string): void;
