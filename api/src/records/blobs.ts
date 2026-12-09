import type { PdsSession } from '../auth/spaces';
import { errorFromResponse } from './errors';
import type { BlobRef, SpaceRefString } from './types';
import { queryString, xrpc, type Send } from './xrpc';

/**
 * Proof photos for check-ins.
 *
 * The published Space lexicons have NO upload method: `com.atproto.space.getBlob` and `listBlobs` only
 * read "blobs referenced by records in a space repo". So a photo is uploaded with the ordinary
 * `com.atproto.repo.uploadBlob` (needs the `blob:image/*` OAuth scope), then named by a checkin
 * record written with createRecord. A blob nothing references is garbage-collected by the PDS, so
 * write the record promptly. On vlpds a blob that only Space records name is served only by
 * `space.getBlob` to a credential for that Space, never by `sync.getBlob`.
 */
export async function uploadBlob(pds: PdsSession, bytes: Uint8Array | ArrayBuffer, mimeType: string): Promise<BlobRef> {
  const res = await pds.fetch('/xrpc/com.atproto.repo.uploadBlob', { method: 'POST', headers: { 'content-type': mimeType }, body: bytes as BodyInit });
  if (!res.ok) throw await errorFromResponse(res, 'com.atproto.repo.uploadBlob');
  const { blob } = (await res.json()) as { blob: BlobRef };
  return blob;
}

export const blobCid = (blob: BlobRef): string => blob.ref.$link;

/** The blob itself (the response is the raw bytes). Pass `headers` when sending with a space credential. */
export async function getSpaceBlob(
  send: Send,
  t: { space: SpaceRefString; repo: string; cid: string },
  headers?: Record<string, string>,
): Promise<{ bytes: Uint8Array; contentType: string }> {
  const res = await send(`/xrpc/com.atproto.space.getBlob?${queryString(t)}`, { headers });
  if (!res.ok) throw await errorFromResponse(res, 'com.atproto.space.getBlob');
  return { bytes: new Uint8Array(await res.arrayBuffer()), contentType: res.headers.get('content-type') ?? 'application/octet-stream' };
}

/** CIDs of the blobs a repo's records reference in this Space. */
export async function listSpaceBlobs(send: Send, t: { space: SpaceRefString; repo: string; limit?: number; cursor?: string }, headers?: Record<string, string>) {
  return xrpc<{ cids: string[]; cursor?: string }>(send, 'com.atproto.space.listBlobs', { params: t, headers });
}
