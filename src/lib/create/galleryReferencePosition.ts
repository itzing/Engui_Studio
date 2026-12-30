import { workspaceStorage } from '@/lib/workspaces/client';

export type GalleryReferencePosition = {
  version: 1;
  query: string;
  assetId: string | null;
  viewportOffset: number;
};

const STORAGE_KEY = 'create.video.galleryReferencePosition.v1';
export const emptyGalleryReferencePosition = (query = ''): GalleryReferencePosition => ({
  version: 1, query: query.trim(), assetId: null, viewportOffset: 0,
});

export function readGalleryReferencePosition(workspaceId: string | null): GalleryReferencePosition {
  if (!workspaceId) return emptyGalleryReferencePosition();
  try {
    const value = JSON.parse(workspaceStorage(workspaceId)?.getItem(STORAGE_KEY) || 'null');
    if (value?.version !== 1 || typeof value.query !== 'string' || value.query.length > 2000
      || !(value.assetId === null || (typeof value.assetId === 'string' && value.assetId.length > 0 && value.assetId.length <= 256))
      || !Number.isFinite(value.viewportOffset)) return emptyGalleryReferencePosition();
    return { version: 1, query: value.query.trim(), assetId: value.assetId, viewportOffset: value.viewportOffset };
  } catch { return emptyGalleryReferencePosition(); }
}

export function writeGalleryReferencePosition(workspaceId: string | null, position: GalleryReferencePosition) {
  if (!workspaceId) return;
  try { workspaceStorage(workspaceId)?.setItem(STORAGE_KEY, JSON.stringify(position)); }
  catch { /* The current mounted picker remains usable when storage is unavailable. */ }
}
