import { handle } from '../../server/flow';

export const onRequest: PagesFunction<{ WAITLIST: D1Database }> = ({request, env}) => handle(request, env.WAITLIST);
