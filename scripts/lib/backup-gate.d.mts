/**
 * Type declarations for `backup-gate.mjs` so a TypeScript unit test can import it
 * under `allowJs: false`.
 */

export interface BackupRunResult {
  readonly status: number | null;
}

export type BackupRunner = (
  command: string,
  args: string[],
  options: Record<string, unknown>,
) => BackupRunResult;

export interface RequireBackupOptions {
  readonly run?: BackupRunner;
}

export function backupLabelFor(label: string): string;
export function backupFailed(status: number | null): boolean;
export function requireBackup(label: string, options?: RequireBackupOptions): void;
