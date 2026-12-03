import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { reportScanError, startScanMeasurement } from '../observability/scan';
import { getScanFilesSize } from './scanFileSize';

const MAX_SIMULTANEOUS_COMPRESSIONS = 2;

const compressImage = async (uri: string): Promise<string> => {
  const context = ImageManipulator.manipulate(uri);
  try {
    const image = await context.resize({ width: 2048 }).renderAsync();
    try {
      const result = await image.saveAsync({ compress: 0.85, format: SaveFormat.JPEG });
      return result.uri;
    } finally {
      image.release();
    }
  } finally {
    context.release();
  }
};

const compressInBatches = async (uris: string[]): Promise<string[]> => {
  const batch = uris.slice(0, MAX_SIMULTANEOUS_COMPRESSIONS);
  if (batch.length === 0) return [];

  // Let both native operations release their images before starting another batch.
  const results = await Promise.allSettled(batch.map(compressImage));
  const compressed = results.map((result) => {
    if (result.status === 'rejected') throw result.reason;
    return result.value;
  });
  return [...compressed, ...(await compressInBatches(uris.slice(batch.length)))];
};

const compressImages = async (uris: string[], source: 'camera' | 'gallery') => {
  const inputBytes = getScanFilesSize(uris);
  const finish = startScanMeasurement('compression', {
    source,
    pageCount: uris.length,
    inputBytes,
  });
  try {
    const compressed = await compressInBatches(uris);
    finish('success', () => getScanFilesSize(compressed));
    return compressed;
  } catch (cause) {
    if (finish('failed')) reportScanError('compression', cause);
    throw cause;
  }
};

export const compressScanImage = async (uri: string): Promise<string> => {
  const [compressed] = await compressImages([uri], 'camera');
  return compressed;
};

export type GalleryPickResult =
  | { status: 'denied' }
  | { status: 'canceled' }
  | { status: 'picked'; uris: string[]; truncated: boolean };

// limit 장까지 갤러리에서 선택해 압축한 uri를 선택 순서대로 반환
export const pickGalleryImages = async (limit: number): Promise<GalleryPickResult> => {
  const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (status !== 'granted') return { status: 'denied' };

  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    quality: 1,
    allowsMultipleSelection: limit > 1,
    selectionLimit: limit,
    orderedSelection: true,
  });
  if (result.canceled || result.assets.length === 0) return { status: 'canceled' };

  // Android 12 이하는 selectionLimit이 적용되지 않을 수 있어 한 번 더 자름
  const assets = result.assets.slice(0, limit);
  const uris = await compressImages(
    assets.map((asset) => asset.uri),
    'gallery'
  );
  return { status: 'picked', uris, truncated: result.assets.length > limit };
};
