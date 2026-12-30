'use client';
import { ManagedVideo } from '@/components/media/ManagedVideo';
import { workspaceFetch as fetch } from '@/lib/workspaces/client';
import { useWorkspaceFetch } from '@/lib/workspaces/useWorkspaceFetch';


import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Check, ChevronLeft, ChevronRight, Clapperboard, Copy, Download, Heart, Loader2, RefreshCw, Sparkles, Trash2, Type } from 'lucide-react';
import MobileHeader from '@/components/mobile/MobileHeader';
import MobileScreen from '@/components/mobile/MobileScreen';
import MobileTaggers from '@/components/mobile/MobileTaggers';
import MobileGalleryTagStatus from './MobileGalleryTagStatus';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useMobileGalleryDetails } from '@/hooks/gallery/useMobileGalleryDetails';
import { persistCreateReuseDraft } from '@/lib/create/persistCreateReuseDraft';
import { persistPromptConstructorReuseDraft } from '@/lib/prompt-constructor/persistPromptConstructorReuseDraft';
import { getPromptForMode, getPromptVersions, type PromptVersionMode } from '@/lib/promptVersions';
import { shouldShowGenerationSeed } from '@/lib/generationSeed';
import { getAvailableDetailsPromptMode, readDetailsPromptModePreference, writeDetailsPromptModePreference, type DetailsPromptMode } from '@/lib/detailsPromptModePreference';
import {
  buildMobileDetailsNavigationState,
  findMobileDetailsEntry,
  getMobileDetailsEntryIdAtIndex,
  readMobileDetailsSnapshot,
  type MobileDetailsNavigationState,
} from '@/lib/mobile/detailsNavigation';

type GalleryPromptMode = DetailsPromptMode;

const EMPTY_NAVIGATION: MobileDetailsNavigationState = {
  currentIndex: null,
  totalCount: null,
  previousId: null,
  nextId: null,
  canGoPrevious: false,
  canGoNext: false,
};

export default function MobileGalleryDetailsScreen({ assetId }: { assetId: string }) {
  const fetch = useWorkspaceFetch();
  const router = useRouter();
  const { asset, isLoading, error, refresh, setAsset } = useMobileGalleryDetails(assetId);
  const [indexedTags,setIndexedTags]=useState(false);
  const [tagsInput, setTagsInput] = useState('');
  const [isUpscaling, setIsUpscaling] = useState(false);
  const [promptMode, setPromptMode] = useState<GalleryPromptMode>(() => readDetailsPromptModePreference());
  const [hasCopiedPrompt, setHasCopiedPrompt] = useState(false);
  const [navigation, setNavigation] = useState<MobileDetailsNavigationState>(EMPTY_NAVIGATION);

  useEffect(() => {
    setTagsInput(asset?.userTags.join(', ') || '');
  }, [asset?.id, asset?.userTags]);

  useEffect(() => {
    // Includes next/previous navigation in Details, not just the original tile.
    // The hook can briefly retain the previous asset while a new route loads.
    if (isLoading || error || !asset?.workspaceId || asset.id !== assetId) return;
    try {
      window.localStorage.setItem(`engui.gallery.lastViewed.${asset.workspaceId}`, asset.id);
    } catch { /* Navigation still works when browser storage is unavailable. */ }
  }, [asset, assetId, error, isLoading]);

  const mediaUrl = useMemo(() => asset?.previewUrl || asset?.originalUrl || '', [asset]);
  const promptVersions = useMemo(() => getPromptVersions({
    prompt: asset?.prompt,
    promptTemplate: asset?.promptTemplate,
    resolvedPrompt: asset?.resolvedPrompt,
  }), [asset]);
  const hasSourceImagePrompt = asset?.type === 'video' && !!asset.sourceImagePrompt;
  const promptModeOptions = useMemo(() => [
    { mode: 'original' as const, label: hasSourceImagePrompt ? 'Video' : 'Original' },
    ...(promptVersions.hasResolvedPrompt ? [{ mode: 'resolved' as const, label: hasSourceImagePrompt ? 'Resolved video' : 'Resolved' }] : []),
    ...(hasSourceImagePrompt ? [{ mode: 'sourceImage' as const, label: 'Source image' }] : []),
    ...(hasSourceImagePrompt && asset?.sourceImageResolvedPrompt ? [{ mode: 'sourceImageResolved' as const, label: 'Resolved source' }] : []),
  ], [asset?.sourceImageResolvedPrompt, hasSourceImagePrompt, promptVersions.hasResolvedPrompt]);
  const selectedPromptMode = useMemo(() => getAvailableDetailsPromptMode(promptMode, promptModeOptions), [promptMode, promptModeOptions]);
  const selectedPrompt = selectedPromptMode === 'sourceImage'
    ? asset?.sourceImagePrompt || ''
    : selectedPromptMode === 'sourceImageResolved'
      ? asset?.sourceImageResolvedPrompt || asset?.sourceImagePrompt || ''
    : getPromptForMode(promptVersions, selectedPromptMode as PromptVersionMode);
  const generationSeed = asset && shouldShowGenerationSeed(asset.type) && typeof asset.seed === 'number' && Number.isFinite(asset.seed)
    ? Math.trunc(asset.seed)
    : null;

  const handlePromptModeChange = (mode: GalleryPromptMode) => {
    setPromptMode(mode);
    writeDetailsPromptModePreference(mode);
    setHasCopiedPrompt(false);
  };

  const copyPrompt = async () => {
    if (!selectedPrompt.trim()) return;

    try {
      await navigator.clipboard.writeText(selectedPrompt);
      setHasCopiedPrompt(true);
      window.setTimeout(() => setHasCopiedPrompt(false), 1800);
    } catch (error) {
      console.error('Failed to copy mobile gallery prompt:', error);
    }
  };

  useEffect(() => {
    let cancelled = false;

    const loadNavigation = async () => {
      const snapshot = readMobileDetailsSnapshot('gallery');
      const entry = findMobileDetailsEntry(snapshot, assetId);
      if (!snapshot || !entry) {
        if (!cancelled) setNavigation(EMPTY_NAVIGATION);
        return;
      }

      const resolveNeighborId = async (targetIndex: number) => {
        const cachedId = getMobileDetailsEntryIdAtIndex(snapshot, targetIndex);
        if (cachedId) return cachedId;

        const page = Math.floor(targetIndex / snapshot.pageSize) + 1;
        const search = new URLSearchParams({
          ...(snapshot.queryParams || {}),
          limit: String(snapshot.pageSize),
          page: String(page),
        });

        try {
          const response = await fetch(`/api/mobile/visual-gallery?${search.toString()}`, { cache: 'no-store' });
          const data = await response.json();
          if (!response.ok || !data.success || !Array.isArray(data.assets) || !data.pagination) return null;
          const indexOnPage = targetIndex - ((data.pagination.page - 1) * data.pagination.limit);
          return data.assets[indexOnPage]?.id || null;
        } catch {
          return null;
        }
      };

      const [previousId, nextId] = await Promise.all([
        entry.absoluteIndex > 0 ? resolveNeighborId(entry.absoluteIndex - 1) : Promise.resolve(null),
        entry.absoluteIndex < snapshot.totalCount - 1 ? resolveNeighborId(entry.absoluteIndex + 1) : Promise.resolve(null),
      ]);

      if (!cancelled) {
        setNavigation(buildMobileDetailsNavigationState(snapshot, assetId, previousId, nextId));
      }
    };

    void loadNavigation();
    return () => {
      cancelled = true;
    };
  }, [assetId]);

  const downloadAsset = async () => {
    if (!asset) return;
    try {
      const response = await fetch(asset.originalUrl);
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `gallery-${asset.id}.${asset.type === 'video' ? 'mp4' : asset.type === 'audio' ? 'mp3' : 'png'}`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
    } catch {
      window.open(asset.originalUrl, '_blank', 'noopener,noreferrer');
    }
  };

  const toggleFavorite = async () => {
    if (!asset) return;
    const nextFavorited = !asset.favorited;
    const response = await fetch(`/api/gallery/assets/${asset.id}/favorite`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ favorited: nextFavorited }),
    });
    const data = await response.json();
    if (response.ok && data.success) {
      setAsset((prev) => prev ? { ...prev, favorited: nextFavorited } : prev);
    }
  };

  const toggleTrash = async () => {
    if (!asset) return;
    const nextTrashed = !asset.trashed;
    const response = await fetch(`/api/gallery/assets/${asset.id}/trash`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ trashed: nextTrashed }),
    });
    const data = await response.json();
    if (response.ok && data.success) {
      setAsset((prev) => prev ? { ...prev, trashed: nextTrashed } : prev);
      if (nextTrashed) router.push('/m/gallery');
    }
  };

  const saveTags = async () => {
    if (!asset) return;
    const tags = tagsInput.split(',').map((tag) => tag.trim()).filter(Boolean);
    const response = await fetch(`/api/gallery/assets/${asset.id}/tags`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userTags: tags, autoTags: asset.autoTags }),
    });
    const data = await response.json();
    if (response.ok && data.success) {
      setAsset((prev) => prev ? { ...prev, userTags: data.userTags || tags } : prev);
    }
  };

  const upscale = async () => {
    if (!asset || isUpscaling) return;
    if (asset.type !== 'image' && asset.type !== 'video') return;

    setIsUpscaling(true);
    try {
      const response = await fetch('/api/upscale', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ galleryAssetId: asset.id, type: asset.type }),
      });
      const data = await response.json();
      if (!response.ok || !data.success || !data.job) {
        throw new Error(data.error || 'Failed to create upscale job');
      }
      router.push('/m/jobs');
    } catch (error) {
      console.error('Failed to create mobile gallery upscale job:', error);
    } finally {
      setIsUpscaling(false);
    }
  };

  const reuse = async (action: 'txt2img' | 'img2img' | 'img2vid' | 'txt2vid' | 'scene-template-v2', targetModelId?: 'ltx25') => {
    if (!asset) return;
    const response = await fetch(`/api/gallery/assets/${asset.id}/reuse`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
          ...(targetModelId ? { targetModelId } : {}),
        action,
        ...(action === 'txt2img' && asset.type === 'image' ? { promptOverride: selectedPrompt } : {}),
      }),
    });
    const data = await response.json();
    if (response.ok && data.success && data.payload) {
      if (action === 'scene-template-v2') {
        persistPromptConstructorReuseDraft(data.payload);
        router.push('/prompt-constructor');
        return;
      }
      persistCreateReuseDraft(data.payload);
      router.push('/m/create');
    }
  };

  return (
    <MobileScreen>
      <MobileHeader
        title="Gallery details"
        subtitle={asset ? `${asset.type} asset` : 'Standalone mobile route for gallery asset details.'}
        backHref="/m/gallery"
        action={
          <Button variant="outline" size="sm" onClick={() => void refresh()}>
            <RefreshCw className="mr-2 h-4 w-4" />Refresh
          </Button>
        }
      />

      <div className="flex-1 overflow-y-auto px-4 py-4 pb-24 custom-scrollbar">
        <div className="space-y-4">
          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigation.previousId && router.push(`/m/gallery/${navigation.previousId}`)}
              disabled={!navigation.canGoPrevious || !navigation.previousId}
              className="justify-start"
            >
              <ChevronLeft className="mr-1 h-4 w-4" />
              Previous
            </Button>
            <div className="text-xs text-muted-foreground">
              {navigation.currentIndex !== null && navigation.totalCount !== null ? `${navigation.currentIndex + 1} of ${navigation.totalCount}` : 'List'}
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigation.nextId && router.push(`/m/gallery/${navigation.nextId}`)}
              disabled={!navigation.canGoNext || !navigation.nextId}
              className="justify-end"
            >
              Next
              <ChevronRight className="ml-1 h-4 w-4" />
            </Button>
          </div>
          {isLoading ? <div className="flex items-center gap-2 rounded-lg border border-border px-4 py-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Loading asset...</div> : null}
          {error ? <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</div> : null}
          {!isLoading && !error && !asset ? <div className="rounded-lg border border-dashed border-border px-4 py-8 text-sm text-muted-foreground">Gallery asset not found.</div> : null}

          {asset ? (
            <>
              <Card>
                <CardContent className="p-3">
                  <div className="flex min-h-[18rem] items-center justify-center overflow-hidden rounded-lg border border-border bg-black/30">
                    {asset.type === 'video' ? (
                      <ManagedVideo mobileSound modelId={asset.modelId} src={mediaUrl} poster={asset.thumbnailUrl || undefined} controls playsInline preload="metadata" className="max-h-[70vh] w-full object-contain" />
                    ) : asset.type === 'audio' ? (
                      <audio src={asset.originalUrl} controls className="w-full" />
                    ) : (
                      <img src={mediaUrl} alt={asset.prompt || asset.id} className="max-h-[70vh] w-full object-contain" />
                    )}
                  </div>
                </CardContent>
              </Card>

              {(asset.type === 'image' || asset.type === 'video') && !asset.trashed ? <><MobileGalleryTagStatus assetId={asset.id} onEnabled={setIndexedTags} /><MobileTaggers kind="gallery" targetId={asset.id} /></> : null}

              <Card>
                <CardHeader className="pb-3">
                  <CardDescription>Details</CardDescription>
                  <CardTitle className="text-lg">{asset.modelId || asset.id}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 pt-0 text-sm">
                  <div className="grid grid-cols-2 gap-3">
                    <div><div className="text-muted-foreground">Type</div><div>{asset.type}</div></div>
                    <div><div className="text-muted-foreground">Status</div><div>{asset.trashed ? 'Trashed' : asset.favorited ? 'Favorited' : 'Active'}</div></div>
                    <div><div className="text-muted-foreground">Added</div><div>{new Date(asset.addedToGalleryAt).toLocaleString()}</div></div>
                    <div><div className="text-muted-foreground">Source job</div><div>{asset.sourceJobId || '—'}</div></div>
                    {generationSeed !== null ? <div><div className="text-muted-foreground">Seed</div><div className="font-mono">{generationSeed}</div></div> : null}
                  </div>
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-1">
                        <div className="text-muted-foreground">Prompt</div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          onClick={() => void copyPrompt()}
                          disabled={!selectedPrompt.trim()}
                          aria-label={hasCopiedPrompt ? 'Prompt copied' : 'Copy selected prompt'}
                          title={hasCopiedPrompt ? 'Prompt copied' : 'Copy selected prompt'}
                        >
                          {hasCopiedPrompt ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                        </Button>
                      </div>
                      {promptModeOptions.length > 1 ? (
                        <div className="flex max-w-[75%] flex-wrap justify-end gap-1 rounded-md border border-border bg-muted/20 p-0.5">
                          {promptModeOptions.map(({ mode, label }) => (
                            <button
                              key={mode}
                              type="button"
                              onClick={() => handlePromptModeChange(mode)}
                              className={`whitespace-nowrap rounded px-2 py-0.5 text-[11px] transition-colors ${selectedPromptMode === mode ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground'}`}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      ) : null}
                    </div>
                    <div className="whitespace-pre-wrap">{selectedPrompt || 'No prompt saved.'}</div>
                  </div>
                  {!indexedTags ? <div className="space-y-2">
                    <div className="text-muted-foreground">Tags</div>
                    <Input value={tagsInput} onChange={(event) => setTagsInput(event.target.value)} placeholder="portrait, favorites, client-a" className="text-base sm:text-sm" />
                    <Button variant="outline" onClick={() => void saveTags()}>Save tags</Button>
                  </div> : <p className="text-xs text-muted-foreground">Search tags are managed by EVA02.</p>}
                </CardContent>
              </Card>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Button variant="outline" onClick={() => void downloadAsset()}><Download className="mr-2 h-4 w-4" />Download</Button>
                <Button variant="outline" onClick={() => void toggleFavorite()}><Heart className="mr-2 h-4 w-4" />{asset.favorited ? 'Unfavorite' : 'Favorite'}</Button>
                {(asset as any).hasSceneSnapshot ? <Button variant="outline" onClick={() => void reuse('scene-template-v2')}><Sparkles className="mr-2 h-4 w-4" />Reuse scene</Button> : null}
                {asset.type === 'image' ? <Button variant="outline" onClick={() => void reuse('txt2img')}><Type className="mr-2 h-4 w-4" />To txt2img</Button> : null}
                {asset.type === 'image' ? <Button onClick={() => void reuse('img2img')}><Sparkles className="mr-2 h-4 w-4" />To img2img</Button> : null}
                {asset.type === 'image' ? <>
<Button variant="outline" onClick={() => void reuse('img2vid')}><Clapperboard className="mr-2 h-4 w-4" />To img2vid</Button>
<Button aria-label="Open in LTX-2.5 I2V" variant="outline" onClick={() => void reuse('img2vid', 'ltx25')}>To LTX-2.5 I2V</Button>
</> : null}
                {asset.type === 'video' && asset.modelId === 'wan22' ? <Button variant="outline" onClick={() => void reuse('txt2img')}><Type className="mr-2 h-4 w-4" />To txt2img</Button> : null}
                {asset.type === 'video' && asset.modelId === 'wan22' ? <>
<Button variant="outline" onClick={() => void reuse('img2vid')}><Clapperboard className="mr-2 h-4 w-4" />To img2vid</Button>
<Button aria-label="Open in LTX-2.5 I2V" variant="outline" onClick={() => void reuse('img2vid', 'ltx25')}>To LTX-2.5 I2V</Button>
</> : null}
                {asset.type === 'video' && asset.modelId === 'ltx25' ? <Button aria-label="Open in LTX-2.5 I2V" variant="outline" onClick={() => void reuse('img2vid', 'ltx25')}>To LTX-2.5 I2V</Button> : null}
                    {asset.type === 'video' && asset.modelId === 'wan22-t2v' ? <Button variant="outline" onClick={() => void reuse('txt2vid')}><Clapperboard className="mr-2 h-4 w-4" />To T2V</Button> : null}
                {(asset.type === 'image' || asset.type === 'video') ? <Button variant="outline" onClick={() => void upscale()} disabled={isUpscaling}><Sparkles className="mr-2 h-4 w-4" />{isUpscaling ? 'Starting...' : 'Upscale'}</Button> : null}
                <Button variant="destructive" onClick={() => void toggleTrash()}><Trash2 className="mr-2 h-4 w-4" />{asset.trashed ? 'Restore' : 'Move to trash'}</Button>
                {asset.sourceJobId ? <Button variant="ghost" asChild><Link href={`/m/jobs/${asset.sourceJobId}`}>Open source job</Link></Button> : null}
              </div>
            </>
          ) : null}
        </div>
      </div>
    </MobileScreen>
  );
}
