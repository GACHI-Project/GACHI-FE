import { File } from 'expo-file-system';
import { isScanTelemetryEnabled } from '../observability/scan';

// Metadata can be unavailable for some URI providers. Missing measurements
// must not block compression or change the multipart upload.
export const getScanFilesSize = (uris: readonly string[]): number | undefined => {
  if (!isScanTelemetryEnabled()) return undefined;

  try {
    const sizes = uris.map((uri) => new File(uri).size);
    return sizes.every((size) => Number.isSafeInteger(size) && size > 0)
      ? sizes.reduce((sum, size) => sum + size, 0) || undefined
      : undefined;
  } catch {
    return undefined;
  }
};
