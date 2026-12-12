/**
 * Business switcher endpoint.
 *
 * A route handler rather than a server action binding, so the console's switcher
 * form works as a plain HTML POST with no client JavaScript. That matters on the
 * cheap Android devices staff actually use.
 */

import { switchBusinessAction } from '../actions';

export async function POST(request: Request): Promise<Response> {
  const formData = await request.formData();
  // The action redirects on every path, so this never returns normally.
  await switchBusinessAction(formData);
  return new Response(null, { status: 303, headers: { location: '/console' } });
}
