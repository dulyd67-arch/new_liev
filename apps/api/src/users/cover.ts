import { MAX_AVATAR_BYTES, MAX_AVATAR_DATA_URL_LENGTH, parseProfileRaster, type ProfileAvatar } from './avatar';

export const MAX_COVER_BYTES = MAX_AVATAR_BYTES;
export const MAX_COVER_DATA_URL_LENGTH = MAX_AVATAR_DATA_URL_LENGTH;
export const MAX_COVER_WIDTH = 1600;
export const MAX_COVER_HEIGHT = 600;

export function parseProfileCover(value: string): ProfileAvatar {
  return parseProfileRaster(value, MAX_COVER_WIDTH, MAX_COVER_HEIGHT,
    'Choose a JPEG, PNG or WebP cover up to 48 KiB and 1600 × 600 pixels.');
}

export function storedProfileCover(value: string | null): ProfileAvatar | null {
  if (!value) return null;
  try { return parseProfileCover(value); } catch { return null; }
}

export function publicCoverUrl(username: string, value: string | null): string | null {
  const cover = storedProfileCover(value);
  return cover ? `/api/v1/users/${encodeURIComponent(username)}/cover?v=${cover.version}` : null;
}
