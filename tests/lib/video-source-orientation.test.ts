/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getVideoSourceOrientationError, readSourceMediaDimensions } from '@/lib/create/videoSourceOrientation';

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

describe('video source orientation', () => {
    it.each([
        [1920, 1080, 768, 512],
        [720, 1280, 512, 768],
        [1024, 1024, 512, 512],
    ])('allows matching orientations without requiring matching aspect ratios (%s × %s)', (sw, sh, width, height) => {
        expect(getVideoSourceOrientationError({ width: sw, height: sh }, { width, height }, 'image')).toBeNull();
    });

    it.each([
        [720, 1280, 1280, 720, 'portrait', 'landscape'],
        [1280, 720, 720, 1280, 'landscape', 'portrait'],
        [1024, 1024, 1280, 720, 'square', 'landscape'],
        [1280, 720, 1024, 1024, 'landscape', 'square'],
    ])('rejects different orientations (%s × %s → %s × %s)', (sw, sh, width, height, from, to) => {
        const error = getVideoSourceOrientationError({ width: Number(sw), height: Number(sh) }, { width: Number(width), height: Number(height) }, 'video');
        expect(error).toContain(`Source video is ${from}`);
        expect(error).toContain(`video settings are ${to}`);
    });

    it('does not silently accept unreadable source or invalid target dimensions', () => {
        expect(getVideoSourceOrientationError({ width: 0, height: 720 }, { width: 1280, height: 720 }, 'image')).toContain('Could not read');
        expect(getVideoSourceOrientationError({ width: 1280, height: 720 }, { width: NaN, height: 720 }, 'image')).toContain('Enter a valid');
    });
});

function mockObjectUrls() {
    const create = vi.fn(() => 'blob:orientation-source');
    const revoke = vi.fn();
    vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL: create, revokeObjectURL: revoke }));
    return { create, revoke };
}

function mockImage(width: number, height: number) {
    const element = document.createElement('img');
    Object.defineProperties(element, { naturalWidth: { value: width }, naturalHeight: { value: height } });
    vi.stubGlobal('Image', class { constructor() { return element; } });
    return element;
}

describe('source file metadata', () => {
    const file = new File(['image'], 'phone.jpg', { type: 'image/jpeg' });

    it('waits for decoded intrinsic image dimensions and releases its object URL', async () => {
        const urls = mockObjectUrls();
        const element = mockImage(720, 1280);
        const result = readSourceMediaDimensions(file, 'image');
        expect(urls.create).toHaveBeenCalledWith(file);
        element.dispatchEvent(new Event('load'));
        await expect(result).resolves.toEqual({ width: 720, height: 1280 });
        expect(urls.revoke).toHaveBeenCalledWith('blob:orientation-source');
        expect(element.hasAttribute('src')).toBe(false);
    });

    it('reads source video metadata', async () => {
        const urls = mockObjectUrls();
        const element = document.createElement('video');
        Object.defineProperties(element, { videoWidth: { value: 1920 }, videoHeight: { value: 1080 } });
        const createElement = document.createElement.bind(document);
        vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => tag === 'video' ? element : createElement(tag)) as typeof document.createElement);
        const result = readSourceMediaDimensions(new File(['video'], 'source.mp4', { type: 'video/mp4' }), 'video');
        element.dispatchEvent(new Event('loadedmetadata'));
        await expect(result).resolves.toEqual({ width: 1920, height: 1080 });
        expect(urls.revoke).toHaveBeenCalledOnce();
    });

    it.each(['error', 'load'])('rejects failed or zero-size decoding and releases the URL (%s)', async (event) => {
        const urls = mockObjectUrls();
        const element = mockImage(0, 0);
        const result = readSourceMediaDimensions(file, 'image');
        element.dispatchEvent(new Event(event));
        await expect(result).rejects.toThrow('Could not read the source image dimensions');
        expect(urls.revoke).toHaveBeenCalledOnce();
    });

    it('times out unreadable metadata without leaving the submit pending forever', async () => {
        vi.useFakeTimers();
        const urls = mockObjectUrls();
        mockImage(0, 0);
        const result = readSourceMediaDimensions(file, 'image');
        const assertion = expect(result).rejects.toThrow('Could not read the source image dimensions');
        await vi.advanceTimersByTimeAsync(10000);
        await assertion;
        expect(urls.revoke).toHaveBeenCalledOnce();
    });
});
