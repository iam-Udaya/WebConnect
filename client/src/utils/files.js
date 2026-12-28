import api from '../api/axios';

/**
 * Attachment URLs are short-lived signed links. When one expires (long-open tab),
 * ask the server for a fresh one; the server re-checks that we may still see it.
 */
export function isSignedUrlExpired(url, skewSec = 60) {
  try {
    const exp = Number(new URL(url).searchParams.get('exp'));
    return Number.isFinite(exp) && exp > 0 && exp - skewSec < Date.now() / 1000;
  } catch {
    return false;
  }
}

export async function refreshFileUrl(uploadId) {
  const { data } = await api.get(`/files/${uploadId}/url`);
  return data.fileUrl;
}

/** Returns a URL that is valid right now for the message's attachment. */
export async function currentFileUrl(msg) {
  if (!msg?.upload || !isSignedUrlExpired(msg.fileUrl)) return msg?.fileUrl || '';
  return refreshFileUrl(msg.upload);
}
