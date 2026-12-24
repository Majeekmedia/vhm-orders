/**
 * Load the bell's notice payload for the current console member.
 *
 * One query, scoped to the business and to this user, filtered to open tasks. Sharing
 * this between the server-rendered bell and the polling endpoint means the badge can
 * never show a different number than the popover lists.
 */

import { getServiceClient } from './supabase';
import type { ConsoleContext } from './console-context';
import { canReceiveTaskNotices, toNoticePayload, type NoticePayload, type TaskNoticeRow } from './task-notices';

export async function loadNotices(context: ConsoleContext): Promise<NoticePayload> {
  if (!canReceiveTaskNotices(context.actor)) return { count: 0, notices: [] };

  const { data, error } = await getServiceClient()
    .from('tasks')
    .select('id, title, instructions, due_at, status, assigned_to')
    .eq('business_id', context.business.id)
    .eq('assigned_to', context.actor.userId)
    .eq('status', 'open')
    .order('due_at', { ascending: true, nullsFirst: false })
    .returns<TaskNoticeRow[]>();

  if (error) {
    // A failed count must not be shown as "no notices"; fail to an empty bell rather
    // than a wrong one, and record why.
    console.error('[notices] task lookup failed', { code: error.code });
    return { count: 0, notices: [] };
  }

  return toNoticePayload(context.actor.userId, data ?? []);
}
