/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { workspaceStorage } from '@/lib/workspaces/client';
import { emptyGalleryReferencePosition, readGalleryReferencePosition, writeGalleryReferencePosition } from '@/lib/create/galleryReferencePosition';
import { galleryPositionScrollOffset } from '@/lib/mobile/galleryPosition';

const key = 'create.video.galleryReferencePosition.v1';
describe('I2V latest Gallery position', () => {
  beforeEach(() => { vi.restoreAllMocks(); localStorage.clear(); });
  it('keeps only the latest state, scoped to a workspace', () => {
    writeGalleryReferencePosition('one', { version: 1, query: 'blue_square', assetId: 'image-one', viewportOffset: 55 });
    writeGalleryReferencePosition('two', { version: 1, query: 'round_shape', assetId: 'image-two', viewportOffset: 15 });
    expect(readGalleryReferencePosition('one').assetId).toBe('image-one');
    expect(readGalleryReferencePosition('two').assetId).toBe('image-two');
    writeGalleryReferencePosition('one', emptyGalleryReferencePosition('round_shape'));
    writeGalleryReferencePosition('one', emptyGalleryReferencePosition('blue_square'));
    expect(readGalleryReferencePosition('one')).toEqual(emptyGalleryReferencePosition('blue_square'));
    expect(readGalleryReferencePosition('two').assetId).toBe('image-two');
    expect(localStorage.length).toBe(2);
  });
  it.each(['broken', '{}', '{"version":2}', '{"version":1,"query":"blue_square","assetId":"a","viewportOffset":"bad"}'])('ignores malformed storage %s', raw => {
    workspaceStorage('one')!.setItem(key, raw);
    expect(readGalleryReferencePosition('one')).toEqual(emptyGalleryReferencePosition());
  });
  it('handles unavailable storage and missing workspace', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    expect(() => writeGalleryReferencePosition('one', emptyGalleryReferencePosition())).not.toThrow();
    expect(readGalleryReferencePosition('one')).toEqual(emptyGalleryReferencePosition());
    expect(readGalleryReferencePosition(null)).toEqual(emptyGalleryReferencePosition());
  });
  it('restores by current layout and clamps an offset to the viewport', () => {
    expect(galleryPositionScrollOffset(72, 6, 116, 500, 60)).toBe(1332);
    expect(galleryPositionScrollOffset(72, 2, 132, 500, 60)).toBe(4692);
    expect(galleryPositionScrollOffset(72, 2, 132, 200, 400)).toBe(4553);
  });
});
