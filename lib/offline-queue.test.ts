import { describe, expect, it } from 'vitest';
import {
  actionLabel,
  enqueue,
  markRejected,
  newQueueId,
  pendingEntries,
  QUEUE_STORAGE_KEY,
  readQueue,
  rejectionReport,
  removeById,
  toActionPayload,
  writeQueue,
  type QueueStorage,
  type QueuedAction,
} from './offline-queue';

function memoryStorage(): QueueStorage {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
  };
}

const base: QueuedAction = {
  id: 'q-1',
  orderId: '11111111-0000-0000-0000-000000000001',
  reference: 'ORD-260620-00001',
  action: 'accept',
  queuedAt: 1,
};

describe('offline queue storage (FR-065)', () => {
  it('writes and reads a queue round-trip', () => {
    const storage = memoryStorage();
    writeQueue(storage, [base]);
    expect(readQueue(storage)).toEqual([base]);
    expect(storage.getItem(QUEUE_STORAGE_KEY)).toContain('ORD-260620-00001');
  });

  it('treats missing or corrupt storage as an empty queue', () => {
    const storage = memoryStorage();
    expect(readQueue(storage)).toEqual([]);
    storage.setItem(QUEUE_STORAGE_KEY, 'not json');
    expect(readQueue(storage)).toEqual([]);
    storage.setItem(QUEUE_STORAGE_KEY, JSON.stringify({ not: 'an array' }));
    expect(readQueue(storage)).toEqual([]);
  });

  it('enqueues at the tail, preserving order', () => {
    let queue: QueuedAction[] = [];
    queue = enqueue(queue, { id: 'a', orderId: 'o1', reference: 'r1', action: 'accept', queuedAt: 1 });
    queue = enqueue(queue, { id: 'b', orderId: 'o2', reference: 'r2', action: 'prepare', queuedAt: 2 });
    expect(queue.map((entry) => entry.id)).toEqual(['a', 'b']);
  });

  it('removes by id without dropping a later entry', () => {
    const queue = [base, { ...base, id: 'q-2', queuedAt: 2 }];
    expect(removeById(queue, 'q-1').map((entry) => entry.id)).toEqual(['q-2']);
  });
});

describe('offline replay (FR-065)', () => {
  it('sends only the payload the server action accepts (never a status)', () => {
    const payload = toActionPayload({ ...base, action: 'reject', reasonId: 'out_of_stock', reasonText: 'gone' });
    expect(payload).toEqual({
      orderId: base.orderId,
      action: 'reject',
      reasonId: 'out_of_stock',
      reasonText: 'gone',
    });
    expect('status' in payload).toBe(false);
  });

  it('hides rejected entries from the replay set but keeps them for reporting', () => {
    let queue: QueuedAction[] = [base, { ...base, id: 'q-2', queuedAt: 2 }];
    queue = markRejected(queue, 'q-1', 'Order was already served');
    expect(pendingEntries(queue).map((entry) => entry.id)).toEqual(['q-2']);
    expect(rejectionReport(queue[0]!)).toContain('was rejected');
    expect(rejectionReport(queue[0]!)).toContain('Order was already served');
  });

  it('labels every action for the visible report', () => {
    expect(actionLabel('accept')).toBe('Accept');
    expect(actionLabel('record_cash')).toBe('Record cash');
  });

  it('generates unique ids', () => {
    expect(newQueueId()).not.toBe(newQueueId());
  });
});
