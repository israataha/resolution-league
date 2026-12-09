import { COLLECTIONS, LEAGUE_SPACE_TYPE } from './types';

/**
 * OAuth scopes for league Spaces, in the syntax of `@atproto/oauth-scopes`
 * (`space:<type>?authority&skey&collection&action&manage`). NOT yet added to `SCOPE` in
 * src/auth/atproto.ts: add `LEAGUE_SCOPE` there when the handlers land, and people sign in again.
 * The PDS rewrites what it grants, so never compare scope strings; handle ScopeMissingError instead.
 *
 * - Creating and administering the person's own league Spaces (create, change members, delete).
 * - Reading and writing records in any league Space they belong to (`authority=*`); `read` is what
 *   `getDelegationToken` needs.
 * - Proof photos: com.atproto.repo.uploadBlob.
 */
const collections = Object.values(COLLECTIONS).map((c) => `&collection=${c}`).join('');
const actions = ['read', 'create', 'update', 'delete'].map((a) => `&action=${a}`).join('');

export const LEAGUE_SPACE_SCOPE_MANAGE = `space:${LEAGUE_SPACE_TYPE}?authority=self&manage=create&manage=update&manage=delete${actions}${collections}`;
export const LEAGUE_SPACE_SCOPE_MEMBER = `space:${LEAGUE_SPACE_TYPE}?authority=*${actions}${collections}`;
export const BLOB_SCOPE = 'blob:image/*';

export const LEAGUE_SCOPE = [LEAGUE_SPACE_SCOPE_MANAGE, LEAGUE_SPACE_SCOPE_MEMBER, BLOB_SCOPE].join(' ');
