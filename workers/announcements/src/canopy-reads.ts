/**
 * Anonymous count of canopy reads of the feed (GET /).
 *
 * A canopy with announcements on reads the feed once an hour with the user
 * agent `canopy/<version>`. Each such read writes one point to the Analytics
 * Engine dataset `univerlab_canopy_reads`: the index is the constant `canopy`,
 * blob1 is the version and double1 is 1. The point holds nothing else: no IP
 * address, country, referrer, full user agent or identifier of any kind.
 */

const CANOPY_UA = /^canopy\/(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/;
const MAX_VERSION_LENGTH = 32;

export interface CanopyReadsEnv {
  CANOPY_READS?: AnalyticsEngineDataset;
}

/** Returns the canopy version of a user agent, or null when it is not canopy's. */
export function canopyVersion(userAgent: string | null): string | null {
  if (!userAgent) return null;
  const match = CANOPY_UA.exec(userAgent);
  if (!match) return null;
  const version = match[1];
  return version.length <= MAX_VERSION_LENGTH ? version : null;
}

/** Writes one point for a canopy read. Never throws: a failed write must not change the feed. */
export function recordCanopyRead(env: CanopyReadsEnv, version: string): void {
  try {
    env.CANOPY_READS?.writeDataPoint({
      indexes: ['canopy'],
      blobs: [version],
      doubles: [1],
    });
  } catch {
    // The count is an estimate; a failed write is dropped on purpose.
  }
}
