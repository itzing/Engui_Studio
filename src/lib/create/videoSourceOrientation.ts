export type MediaDimensions = { width: number; height: number };
export type SourceMediaKind = 'image' | 'video';

function orientation({ width, height }: MediaDimensions): 'landscape' | 'portrait' | 'square' | null {
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null;
    return width === height ? 'square' : width > height ? 'landscape' : 'portrait';
}

export function getVideoSourceOrientationError(
    source: MediaDimensions,
    output: MediaDimensions,
    kind: SourceMediaKind,
): string | null {
    const sourceOrientation = orientation(source);
    const outputOrientation = orientation(output);
    if (!sourceOrientation) return `Could not read the source ${kind} dimensions. Reload the source and try again.`;
    if (!outputOrientation) return 'Enter a valid video width and height before generating.';
    if (sourceOrientation === outputOrientation) return null;
    return `Source ${kind} is ${sourceOrientation} (${source.width} × ${source.height}), but video settings are ${outputOrientation} (${output.width} × ${output.height}). Match the video width and height orientation to the source before generating.`;
}

// Decode the submitted file, not a thumbnail or stale Gallery/draft metadata.
// Browser image decoding respects EXIF orientation, including phone uploads.
export function readSourceMediaDimensions(file: File, kind: SourceMediaKind): Promise<MediaDimensions> {
    return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(file);
        const media = kind === 'image' ? new Image() : document.createElement('video');
        let settled = false;
        const finish = (dimensions?: MediaDimensions) => {
            if (settled) return;
            settled = true;
            clearTimeout(timeout);
            media.onload = null;
            media.onloadedmetadata = null;
            media.onerror = null;
            media.removeAttribute('src');
            URL.revokeObjectURL(url);
            if (dimensions && orientation(dimensions)) resolve(dimensions);
            else reject(new Error(`Could not read the source ${kind} dimensions. Reload the source and try again.`));
        };
        const timeout = setTimeout(() => finish(), 10000);
        media.onerror = () => finish();
        if (media instanceof HTMLVideoElement) {
            media.preload = 'metadata';
            media.onloadedmetadata = () => finish({ width: media.videoWidth, height: media.videoHeight });
        } else {
            media.onload = () => finish({ width: media.naturalWidth, height: media.naturalHeight });
        }
        media.src = url;
    });
}
