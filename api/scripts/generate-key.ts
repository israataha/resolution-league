// Prints a new ES256 signing key as a JWK for the confidential OAuth client.
// Store it as a secret, never in git or chat:
//   npm run keygen | npx wrangler secret put ATPROTO_SIGNING_JWK -c wrangler.container.jsonc
// For local use, put it in .dev.vars (gitignored) as ATPROTO_SIGNING_JWK=<json>.
import { JoseKey } from '@atproto/jwk-jose';

const key = await JoseKey.generate(['ES256'], `rl-${new Date().toISOString().slice(0, 10)}`);
console.log(JSON.stringify(key.privateJwk));
