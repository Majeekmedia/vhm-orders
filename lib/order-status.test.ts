import { describe, expect, it } from 'vitest';
import {
  isStepComplete,
  presentFulfilment,
  presentPayment,
  STATUS_STEPS,
  stepIndexFor,
} from './order-status';

describe('presentFulfilment (FR-063)', () => {
  it('writes guest-facing labels, not internal staff words', () => {
    expect(presentFulfilment('new').label).toBe('Order received');
    expect(presentFulfilment('preparing').label).toBe('Being prepared');
    expect(presentFulfilment('ready').label).toBe('Ready');
  });

  it('marks only finished states terminal so a status page can stop polling', () => {
    for (const s of ['new', 'accepted', 'preparing', 'ready'] as const) {
      expect(presentFulfilment(s).terminal, s).toBe(false);
    }
    for (const s of ['served', 'completed', 'rejected', 'cancelled'] as const) {
      expect(presentFulfilment(s).terminal, s).toBe(true);
    }
  });

  it('treats rejected and cancelled as stop states with a readable message', () => {
    expect(presentFulfilment('rejected').tone).toBe('stop');
    expect(presentFulfilment('cancelled').tone).toBe('stop');
    expect(presentFulfilment('rejected').detail.length).toBeGreaterThan(10);
  });

  it('never throws on an unknown status', () => {
    expect(presentFulfilment('mystery').label).toBe('In progress');
  });
});

describe('presentPayment', () => {
  it('reads the payment states for a guest', () => {
    expect(presentPayment('paid')).toBe('Paid');
    expect(presentPayment('unpaid')).toBe('Pay at the counter');
    expect(presentPayment('refunded')).toBe('Refunded');
  });
});

describe('stepIndexFor', () => {
  it('maps the happy path in order', () => {
    expect(stepIndexFor('new')).toBe(0);
    expect(stepIndexFor('preparing')).toBe(2);
    expect(stepIndexFor('served')).toBe(STATUS_STEPS.length - 1);
  });

  it('returns -1 for a stop state so no progress bar is shown', () => {
    expect(stepIndexFor('rejected')).toBe(-1);
    expect(stepIndexFor('cancelled')).toBe(-1);
  });
});

describe('isStepComplete', () => {
  const last = STATUS_STEPS.length - 1;

  it('ticks every earlier step', () => {
    expect(isStepComplete(0, 2)).toBe(true);
    expect(isStepComplete(1, 2)).toBe(true);
  });

  it('does not tick the step the order is still on', () => {
    expect(isStepComplete(2, 2)).toBe(false);
    expect(isStepComplete(0, 0)).toBe(false);
  });

  it('ticks the final step once the order has finished (was showing a number)', () => {
    expect(isStepComplete(last, last)).toBe(true);
  });

  it('does not tick anything for a stop state', () => {
    expect(isStepComplete(0, -1)).toBe(false);
    expect(isStepComplete(last, -1)).toBe(false);
  });
});
