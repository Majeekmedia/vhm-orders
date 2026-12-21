/**
 * The backup gate must be a gate, not a habit.
 *
 * "Always back up before deleting" is written in `steering/permissions.md`, but a
 * written rule is only as good as the moment someone is in a hurry. `db:push`
 * already gates migrations on a backup; the destructive `--apply` scripts did not.
 *
 * These tests prove the shared gate:
 *   1. refuses to let the caller proceed when the backup fails (non-zero exit),
 *   2. does not care about the label's characters — they become filename-safe,
 *   3. treats "could not run" as a failure rather than a pass,
 *   4. proceeds only on a real zero exit.
 */

import { describe, expect, it, vi } from 'vitest';
import { backupFailed, backupLabelFor, requireBackup, type BackupRunner } from '@/scripts/lib/backup-gate.mjs';

function exitSpy() {
  return vi.spyOn(process, 'exit').mockImplementation(((code?: number) => {
    throw new Error(`process.exit(${code})`);
  }) as never);
}

describe('backup gate', () => {
  it('aborts the caller when the backup exits non-zero', () => {
    const exit = exitSpy();
    const run: BackupRunner = () => ({ status: 1 });

    expect(() => requireBackup('before-purge-test-orders', { run })).toThrow('process.exit(1)');
    expect(exit).toHaveBeenCalledWith(1);

    exit.mockRestore();
  });

  it('treats a backup that could not start (status null) as a failure', () => {
    const exit = exitSpy();
    const run: BackupRunner = () => ({ status: null });

    expect(() => requireBackup('before-purge-test-data', { run })).toThrow('process.exit(1)');
    expect(exit).toHaveBeenCalledWith(1);

    exit.mockRestore();
  });

  it('lets the caller proceed only when the backup exits zero', () => {
    const exit = exitSpy();
    const run: BackupRunner = () => ({ status: 0 });

    expect(() => requireBackup('before-seed-extras', { run })).not.toThrow();
    expect(exit).not.toHaveBeenCalled();

    exit.mockRestore();
  });

  it('runs the backup script with the label passed through as an argument', () => {
    const calls: { command: string; args: string[] }[] = [];
    const run: BackupRunner = (command, args) => {
      calls.push({ command, args });
      return { status: 0 };
    };

    requireBackup('my label/path', { run });

    expect(calls).toHaveLength(1);
    expect(calls[0]!.command).toBe(process.execPath);
    expect(calls[0]!.args).toContain('scripts/backup-database.mjs');
    expect(calls[0]!.args).toContain('--label');
    expect(calls[0]!.args).toContain('my-label-path');
  });

  it('normalises a label into a filename-safe slug', () => {
    expect(backupLabelFor('before purge!')).toBe('before-purge-');
    expect(backupLabelFor('')).toBe('before-destructive-action');
  });

  it('classifies exit statuses correctly', () => {
    expect(backupFailed(0)).toBe(false);
    expect(backupFailed(1)).toBe(true);
    expect(backupFailed(null)).toBe(true);
  });
});
