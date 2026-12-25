import { describe, expect, it } from 'vitest';
import { DELETE_CONFIRM_WORD, isDeleteConfirmed } from './destructive';

describe('delete confirmation word', () => {
  it('is the word DELETE', () => {
    expect(DELETE_CONFIRM_WORD).toBe('DELETE');
  });

  it('accepts the word regardless of case and surrounding whitespace', () => {
    for (const typed of ['DELETE', 'delete', 'Delete', '  DELETE  ', '\tdelete\n']) {
      expect(isDeleteConfirmed(typed), JSON.stringify(typed)).toBe(true);
    }
  });

  it('rejects anything that is not the word', () => {
    for (const typed of [
      '',
      '   ',
      'DELET',
      'DELETED',
      'DELETE IT',
      'DELETE!',
      'yes',
      'remove',
      'DELETE DELETE',
    ]) {
      expect(isDeleteConfirmed(typed), JSON.stringify(typed)).toBe(false);
    }
  });
});
