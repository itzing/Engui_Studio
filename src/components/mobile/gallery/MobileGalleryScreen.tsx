'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { AudioLines, Clapperboard, Heart, Image as ImageIcon, Info, Loader2, PenSquare, Play, RefreshCw, SlidersHorizontal, Sparkles, Tags, Trash2, Video } from 'lucide-react';
import type { GalleryViewerBucket } from '@/components/workspace/GalleryFullscreenViewer';
import { useVirtualizer } from '@tanstack/react-virtual';
import MobileTagControls from './MobileTagControls';
import MobileScreen from '@/components/mobile/MobileScreen';
import MobileGalleryPositionButton from './MobileGalleryPositionButton';
import { Button } from '@/components/ui/button';
import MobileGalleryTagSearch from './MobileGalleryTagSearch';
import { Slider } from '@/components/ui/slider';
import { GalleryFullscreenViewer } from '@/components/workspace/GalleryFullscreenViewer';
import { useMobileGalleryScreen, type MobileGalleryAsset } from '@/hooks/gallery/useMobileGalleryScreen';
import { useMobileGalleryPosition } from '@/hooks/gallery/useMobileGalleryPosition';
import { galleryPositionScrollOffset } from '@/lib/mobile/galleryPosition';
import { useViewportFormFactor } from '@/hooks/mobile/useViewportFormFactor';
import { useToast } from '@/components/ui/toast';
import { prepareCreateReuseDraft } from '@/lib/create/reuseToCreate';
import {
  MOBILE_GALLERY_COLUMN_COUNT,
  TABLET_GALLERY_COLUMN_STORAGE_KEY,
  TABLET_GALLERY_DEFAULT_COLUMN_COUNT,
  TABLET_GALLERY_MAX_COLUMN_COUNT,
  TABLET_GALLERY_MIN_COLUMN_COUNT,
  getMobileGalleryRowSize,
  normalizeTabletGalleryColumnCount,
} from '@/lib/mobile/galleryGrid';

function readInitialTabletGalleryColumns() {
  if (typeof window === 'undefined') return TABLET_GALLERY_DEFAULT_COLUMN_COUNT;
  return normalizeTabletGalleryColumnCount(window.localStorage.getItem(TABLET_GALLERY_COLUMN_STORAGE_KEY));
}

function TileOverlayActions({
  asset,
  onOpenInfo,
  onToggleFavorite,
  onToggleTrash,
}: {
  asset: MobileGalleryAsset;
  onOpenInfo: (asset: MobileGalleryAsset) => void;
  onToggleFavorite: (asset: MobileGalleryAsset) => void;
  onToggleTrash: (asset: MobileGalleryAsset) => void;
}) {
  return (
    <div className="absolute inset-x-1 top-1 z-20 flex items-center justify-between gap-1">
      <button
        type="button"
        data-gallery-overlay-action="true"
        onClick={(event) => {
          event.stopPropagation();
          onOpenInfo(asset);
        }}
        className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-white/15 bg-black/45 text-white/85 backdrop-blur-sm"
        aria-label="Open asset details"
      >
        <Info className="h-3.5 w-3.5" />
      </button>
      <div className="flex items-center gap-1">
        <button
          type="button"
          data-gallery-overlay-action="true"
          onClick={(event) => {
            event.stopPropagation();
            onToggleFavorite(asset);
          }}
          className={`inline-flex h-7 w-7 items-center justify-center rounded-full border backdrop-blur-sm ${asset.favorited ? 'border-pink-400/40 bg-pink-500/25 text-pink-200' : 'border-white/15 bg-black/45 text-white/85'}`}
          aria-label={asset.favorited ? 'Unfavorite asset' : 'Favorite asset'}
        >
          <Heart className={`h-3.5 w-3.5 ${asset.favorited ? 'fill-current' : ''}`} />
        </button>
        <button
          type="button"
          data-gallery-overlay-action="true"
          onClick={(event) => {
            event.stopPropagation();
            onToggleTrash(asset);
          }}
          className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-white/15 bg-black/45 text-white/85 backdrop-blur-sm"
          aria-label="Move asset to trash"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}

function TileStatusBadges({
  favorited,
  bucket,
}: {
  favorited: boolean;
  bucket?: 'common' | 'draft' | 'upscale';
}) {
  const hasBucketBadge = bucket === 'draft' || bucket === 'upscale';
  if (!favorited && !hasBucketBadge) return null;

  return (
    <div className="pointer-events-none absolute bottom-1.5 left-1.5 z-10 flex flex-col gap-1">
      {favorited ? (
        <div className="inline-flex h-[18px] w-[18px] items-center justify-center rounded-md border border-white/10 bg-black/55 text-rose-400">
          <Heart className="h-[11px] w-[11px] fill-current" />
        </div>
      ) : null}
      {bucket === 'draft' ? (
        <div className="inline-flex h-[18px] w-[18px] items-center justify-center rounded-md border border-white/10 bg-black/55 text-amber-400">
          <PenSquare className="h-[11px] w-[11px]" />
        </div>
      ) : null}
      {bucket === 'upscale' ? (
        <div className="inline-flex h-[18px] w-[18px] items-center justify-center rounded-md border border-white/10 bg-black/55 text-violet-400">
          <Sparkles className="h-[11px] w-[11px]" />
        </div>
      ) : null}
    </div>
  );
}

function PlaceholderTile() {
  return (
    <div className="relative aspect-square w-full overflow-hidden bg-zinc-950">
      <div className="absolute inset-0 animate-pulse bg-gradient-to-br from-white/[0.04] via-white/[0.02] to-transparent" />
    </div>
  );
}

export default function MobileGalleryScreen() {
  const router = useRouter();
  const { showToast } = useToast();
  const parentRef = useRef<HTMLDivElement | null>(null);
  const restoreHandledTickRef = useRef<number>(0);
  const formFactor = useViewportFormFactor();
  const [openingImg2VidAssetId, setOpeningImg2VidAssetId] = useState<string | null>(null);
  const [galleryGridWidth, setGalleryGridWidth] = useState(0);
  const [tabletColumns, setTabletColumns] = useState(readInitialTabletGalleryColumns);
  const {
    totalCount,
    itemsByAbsoluteIndex,
    loadedViewerItems,
    isLoading,
    isLoadingMore,
    error,
    query,
    setQuery,
    selectedFilters,
    semanticFilter,
    setSemanticFilter,
    showTrashed,
    favoritesOnly,
    toggleMediaFilter,
    applyMediaFilters,
    toggleGalleryFavorites,
    toggleGalleryTrash,
    refresh,
    ensureRangeLoaded,
    selectedAssetId,
    selectedAbsoluteIndex,
    handleTilePress,
    viewerOpen,
    viewerIndex,
    closeViewer,
    updateViewerIndex,
    toggleFavorite,
    updateBucket,
    toggleTrash,
    restoreTick,
    restoreAbsoluteIndex,
    restoreViewportOffset,
    restorePosition,
    positionRestoreResult,
    workspaceId,
  } = useMobileGalleryScreen('mobile');

  const handleMissingPosition = useCallback(() => {
    showToast('Saved item is no longer available. Position cleared.', 'info');
  }, [showToast]);
  const positionControl = useMobileGalleryPosition({
    workspaceId,
    containerRef: parentRef,
    selectedAssetId,
    filters: { query, selectedFilters, semanticFilter, showTrashed, favoritesOnly },
    restorePosition,
    restoreResult: positionRestoreResult,
    onMissing: handleMissingPosition,
  });
  const isTabletGallery = formFactor === 'tablet-landscape';
  const galleryColumnCount = isTabletGallery ? tabletColumns : MOBILE_GALLERY_COLUMN_COUNT;
  const galleryRowSize = getMobileGalleryRowSize(galleryGridWidth, galleryColumnCount);
  const rowCount = Math.ceil(totalCount / galleryColumnCount);
  const rowVirtualizer = useVirtualizer({
    count: rowCount,
    getScrollElement: () => parentRef.current,
    estimateSize: () => galleryRowSize,
    overscan: 6,
  });

  const virtualRows = rowVirtualizer.getVirtualItems();

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!isTabletGallery) return;
    window.localStorage.setItem(TABLET_GALLERY_COLUMN_STORAGE_KEY, String(tabletColumns));
  }, [isTabletGallery, tabletColumns]);

  useEffect(() => {
    if (isLoading || totalCount <= 0) {
      setGalleryGridWidth(0);
      return;
    }

    const element = parentRef.current;
    if (!element) return;

    const updateWidth = () => setGalleryGridWidth(element.clientWidth);
    updateWidth();

    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', updateWidth);
      return () => window.removeEventListener('resize', updateWidth);
    }

    const observer = new ResizeObserver(updateWidth);
    observer.observe(element);
    return () => observer.disconnect();
  }, [isLoading, totalCount]);

  useEffect(() => {
    rowVirtualizer.measure();
  }, [galleryRowSize, rowVirtualizer]);

  const openAssetInImg2Vid = useCallback(async (asset: MobileGalleryAsset, targetModelId?: 'ltx25') => {
    if (asset.type !== 'image' || openingImg2VidAssetId) return;
    setOpeningImg2VidAssetId(asset.id);
    try {
      await prepareCreateReuseDraft({ kind: 'gallery-asset', id: asset.id }, 'img2vid', targetModelId);
      closeViewer();
      router.push('/m/create');
    } catch (error) {
      console.error('Failed to reuse mobile fullscreen gallery image for img2vid:', error);
      showToast(error instanceof Error ? error.message : 'Failed to open image in img2vid', 'error');
    } finally {
      setOpeningImg2VidAssetId(null);
    }
  }, [closeViewer, openingImg2VidAssetId, router, showToast]);

  useEffect(() => {
    if (virtualRows.length === 0 || totalCount === 0) return;
    const firstRow = Math.max(0, virtualRows[0]?.index ?? 0);
    const lastRow = Math.max(firstRow, virtualRows[virtualRows.length - 1]?.index ?? 0);
    const startIndex = Math.max(0, firstRow * galleryColumnCount - galleryColumnCount * 6);
    const endIndex = Math.min(totalCount - 1, ((lastRow + 1) * galleryColumnCount) + galleryColumnCount * 6);
    void ensureRangeLoaded(startIndex, endIndex);
  }, [ensureRangeLoaded, galleryColumnCount, totalCount, virtualRows]);

  useEffect(() => {
    if (restoreTick <= 0 || restoreHandledTickRef.current === restoreTick) return;
    const targetIndex = restoreAbsoluteIndex ?? 0;
    if (targetIndex < 0) return;
    if (isLoading || !parentRef.current || galleryGridWidth <= 0) return;
    restoreHandledTickRef.current = restoreTick;
    if (typeof restoreViewportOffset === 'number') {
      rowVirtualizer.scrollToOffset(galleryPositionScrollOffset(
        targetIndex, galleryColumnCount, galleryRowSize, parentRef.current.clientHeight, restoreViewportOffset,
      ));
    } else {
      rowVirtualizer.scrollToIndex(Math.floor(targetIndex / galleryColumnCount), { align: 'center' });
    }
    positionControl.updateViewport();
    void ensureRangeLoaded(Math.max(0, targetIndex - galleryColumnCount * 8), targetIndex + galleryColumnCount * 8);
  }, [ensureRangeLoaded, galleryColumnCount, galleryGridWidth, galleryRowSize, isLoading, positionControl.updateViewport, restoreAbsoluteIndex, restoreTick, restoreViewportOffset, rowVirtualizer]);

  const openAssetInfo = (asset: MobileGalleryAsset) => {
    router.push(`/m/gallery/${asset.id}`);
  };

  const selectedLoadedViewerIndex = useMemo(() => {
    if (!selectedAssetId) return -1;
    return loadedViewerItems.findIndex((entry) => entry.id === selectedAssetId);
  }, [loadedViewerItems, selectedAssetId]);

  const isAllFilterActive = selectedFilters.length === 3;

  return (
    <MobileScreen>
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="px-4 py-3 space-y-3">
          {isTabletGallery ? (
            <div data-testid="tablet-gallery-toolbar" className="flex items-center gap-2 overflow-x-auto pb-0.5">
              <div className="flex shrink-0 items-center gap-1">
                {([
                  { key: 'all', label: 'All' },
                  { key: 'common', icon: ImageIcon, title: 'Common', activeClass: 'text-blue-400 border-blue-500/40 bg-blue-500/10' },
                  { key: 'draft', icon: PenSquare, title: 'Drafts', activeClass: 'text-amber-400 border-amber-500/40 bg-amber-500/10' },
                  { key: 'upscale', icon: Sparkles, title: 'Upscale', activeClass: 'text-violet-400 border-violet-500/40 bg-violet-500/10' },
                ] as const).map((item) => {
                  const active = semanticFilter === item.key;
                  const Icon = 'icon' in item ? item.icon : null;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => setSemanticFilter(item.key)}
                      title={'title' in item ? item.title : item.label}
                      aria-label={'title' in item ? item.title : item.label}
                      className={`h-8 min-w-8 px-2 rounded border text-[10px] transition-colors inline-flex items-center justify-center gap-1 shrink-0 ${active
                        ? ('activeClass' in item ? item.activeClass : 'text-foreground border-border bg-background shadow-sm font-medium')
                        : 'text-muted-foreground border-border/40 bg-transparent grayscale opacity-40 hover:opacity-70 hover:border-border/70 hover:bg-muted/20'}`}
                    >
                      {Icon ? <Icon className="w-3.5 h-3.5" /> : item.label}
                    </button>
                  );
                })}
              </div>
              <div data-testid="tablet-gallery-divider" aria-hidden="true" className="shrink-0 px-1 text-sm text-muted-foreground/65">|</div>
              <div className="flex shrink-0 items-center gap-1">
                {([
                  { key: 'all', label: 'All' },
                  { key: 'image', icon: ImageIcon, activeClass: 'text-blue-400 border-blue-500/40 bg-blue-500/10' },
                  { key: 'video', icon: Video, activeClass: 'text-violet-400 border-violet-500/40 bg-violet-500/10' },
                  { key: 'audio', icon: AudioLines, activeClass: 'text-orange-400 border-orange-500/40 bg-orange-500/10' },
                ] as const).map((item) => {
                  const active = item.key === 'all' ? isAllFilterActive : selectedFilters.includes(item.key);
                  const Icon = 'icon' in item ? item.icon : null;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => toggleMediaFilter(item.key)}
                      className={`h-8 min-w-8 px-2 rounded border text-[10px] transition-colors inline-flex items-center justify-center gap-1 shrink-0 ${active
                        ? ('activeClass' in item ? item.activeClass : 'text-foreground border-border bg-background shadow-sm font-medium')
                        : 'text-muted-foreground border-border/40 bg-transparent grayscale opacity-40 hover:opacity-70 hover:border-border/70 hover:bg-muted/20'}`}
                    >
                      {Icon ? <Icon className="w-3.5 h-3.5" /> : item.label}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={toggleGalleryFavorites}
                  className={`h-8 w-8 rounded border transition-colors inline-flex items-center justify-center shrink-0 ${favoritesOnly ? 'text-pink-400 border-pink-500/40 bg-pink-500/10' : 'text-muted-foreground border-border/40 bg-transparent grayscale opacity-40 hover:opacity-70 hover:border-border/70 hover:bg-muted/20'}`}
                  aria-label="Toggle favorites"
                >
                  <Heart className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={toggleGalleryTrash}
                  className={`h-8 w-8 rounded border transition-colors inline-flex items-center justify-center shrink-0 ${showTrashed ? 'text-red-400 border-red-500/40 bg-red-500/10' : 'text-muted-foreground border-border/40 bg-transparent grayscale opacity-40 hover:opacity-70 hover:border-border/70 hover:bg-muted/20'}`}
                  aria-label="Toggle trash"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="ml-auto flex shrink-0 items-center gap-2">
                <div data-testid="tablet-gallery-divider" aria-hidden="true" className="shrink-0 px-1 text-sm text-muted-foreground/65">|</div>
                <div className="flex h-8 w-[196px] shrink-0 items-center gap-2 rounded border border-border/40 bg-transparent px-2 text-muted-foreground">
                  <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
                  <span className="w-[64px] shrink-0 text-[10px]">Columns: {tabletColumns}</span>
                  <Slider
                    aria-label="Gallery columns"
                    min={TABLET_GALLERY_MIN_COLUMN_COUNT}
                    max={TABLET_GALLERY_MAX_COLUMN_COUNT}
                    step={1}
                    value={[tabletColumns]}
                    onValueChange={(value) => setTabletColumns(normalizeTabletGalleryColumnCount(value[0]))}
                    className="min-w-0 flex-1"
                  />
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 rounded border border-border/40 text-muted-foreground hover:text-foreground hover:bg-muted/20 shrink-0"
                  aria-label="Refresh gallery"
                  onClick={() => void refresh()}
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                {([
                  { key: 'all', label: 'All' },
                  { key: 'common', icon: ImageIcon, title: 'Common', activeClass: 'text-blue-400 border-blue-500/40 bg-blue-500/10' },
                  { key: 'draft', icon: PenSquare, title: 'Drafts', activeClass: 'text-amber-400 border-amber-500/40 bg-amber-500/10' },
                  { key: 'upscale', icon: Sparkles, title: 'Upscale', activeClass: 'text-violet-400 border-violet-500/40 bg-violet-500/10' },
                ] as const).map((item) => {
                  const active = semanticFilter === item.key;
                  const Icon = 'icon' in item ? item.icon : null;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => setSemanticFilter(item.key)}
                      title={'title' in item ? item.title : item.label}
                      aria-label={'title' in item ? item.title : item.label}
                      className={`h-8 min-w-8 px-2 rounded border text-[10px] transition-colors inline-flex items-center justify-center gap-1 shrink-0 ${active
                        ? ('activeClass' in item ? item.activeClass : 'text-foreground border-border bg-background shadow-sm font-medium')
                        : 'text-muted-foreground border-border/40 bg-transparent grayscale opacity-40 hover:opacity-70 hover:border-border/70 hover:bg-muted/20'}`}
                    >
                      {Icon ? <Icon className="w-3.5 h-3.5" /> : item.label}
                    </button>
                  );
                })}
              </div>
              <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                {([
                  { key: 'all', label: 'All' },
                  { key: 'image', icon: ImageIcon, activeClass: 'text-blue-400 border-blue-500/40 bg-blue-500/10' },
                  { key: 'video', icon: Video, activeClass: 'text-violet-400 border-violet-500/40 bg-violet-500/10' },
                  { key: 'audio', icon: AudioLines, activeClass: 'text-orange-400 border-orange-500/40 bg-orange-500/10' },
                ] as const).map((item) => {
                  const active = item.key === 'all' ? isAllFilterActive : selectedFilters.includes(item.key);
                  const Icon = 'icon' in item ? item.icon : null;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => toggleMediaFilter(item.key)}
                      className={`h-8 min-w-8 px-2 rounded border text-[10px] transition-colors inline-flex items-center justify-center gap-1 shrink-0 ${active
                        ? ('activeClass' in item ? item.activeClass : 'text-foreground border-border bg-background shadow-sm font-medium')
                        : 'text-muted-foreground border-border/40 bg-transparent grayscale opacity-40 hover:opacity-70 hover:border-border/70 hover:bg-muted/20'}`}
                    >
                      {Icon ? <Icon className="w-3.5 h-3.5" /> : item.label}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={toggleGalleryFavorites}
                  className={`h-8 w-8 rounded border transition-colors inline-flex items-center justify-center shrink-0 ${favoritesOnly ? 'text-pink-400 border-pink-500/40 bg-pink-500/10' : 'text-muted-foreground border-border/40 bg-transparent grayscale opacity-40 hover:opacity-70 hover:border-border/70 hover:bg-muted/20'}`}
                  aria-label="Toggle favorites"
                >
                  <Heart className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={toggleGalleryTrash}
                  className={`h-8 w-8 rounded border transition-colors inline-flex items-center justify-center shrink-0 ${showTrashed ? 'text-red-400 border-red-500/40 bg-red-500/10' : 'text-muted-foreground border-border/40 bg-transparent grayscale opacity-40 hover:opacity-70 hover:border-border/70 hover:bg-muted/20'}`}
                  aria-label="Toggle trash"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="ml-auto h-8 w-8 rounded border border-border/40 text-muted-foreground hover:text-foreground hover:bg-muted/20 shrink-0"
                  aria-label="Refresh gallery"
                  onClick={() => void refresh()}
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </Button>
              </div>
            </div>
          )}
          <div className="flex items-center gap-2">
            <MobileGalleryTagSearch key={workspaceId || 'no-workspace'} workspaceId={workspaceId} value={query}
              options={{ bucket: semanticFilter, type: selectedFilters.join(','), favoritesOnly, onlyTrashed: showTrashed }}
              onSearch={next => { if (next === query) void refresh(); else setQuery(next); }} />
            <Link href="/m/gallery/index" aria-label="Tag indexing" title="Tag indexing" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-border text-muted-foreground hover:bg-muted hover:text-foreground">
              <Tags className="h-4 w-4" />
            </Link>
            <MobileGalleryPositionButton
              action={positionControl.action}
              workspaceId={workspaceId}
              disabled={isLoading || !workspaceId || (positionControl.action === 'save' && !positionControl.canSave)}
              onActivate={positionControl.activate}
              onClearAway={positionControl.clearAway}
            />
          </div>
          <MobileTagControls key={workspaceId || 'no-workspace'} workspaceId={workspaceId} query={query} onQuery={setQuery} options={{bucket:semanticFilter,type:selectedFilters.join(','),favoritesOnly}} onOptions={options=>{if(options.type)applyMediaFilters(options.type==='all'?['image','video','audio']:options.type.split(',').filter((t):t is 'image'|'video'|'audio'=>['image','video','audio'].includes(t)));if(options.bucket&&['all','common','draft','upscale'].includes(options.bucket))setSemanticFilter(options.bucket as typeof semanticFilter);if(options.favoritesOnly!==undefined&&options.favoritesOnly!==favoritesOnly)toggleGalleryFavorites();}} />
        </div>

        {isLoading ? (
          <div className="px-4 pb-4">
            <div className="flex items-center gap-2 rounded-lg border border-border px-4 py-6 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading gallery...
            </div>
          </div>
        ) : null}

        {error ? <div className="mx-4 mb-4 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</div> : null}

        {!isLoading && !error && totalCount === 0 ? (
          <div className="mx-4 rounded-lg border border-dashed border-border px-4 py-8 text-sm text-muted-foreground">
            No gallery assets yet for the current workspace.
          </div>
        ) : null}

        {!isLoading && totalCount > 0 ? (
          <div ref={parentRef} onScroll={positionControl.updateViewport} className="min-h-0 flex-1 overflow-auto">
            <div className="relative w-full" style={{ height: `${rowVirtualizer.getTotalSize()}px` }}>
              {virtualRows.map((virtualRow) => {
                const rowStart = virtualRow.index * galleryColumnCount;
                return (
                  <div
                    key={virtualRow.key}
                    className="absolute left-0 top-0 grid w-full"
                    style={{ transform: `translateY(${virtualRow.start}px)`, gridTemplateColumns: `repeat(${galleryColumnCount}, minmax(0, 1fr))` }}
                  >
                    {Array.from({ length: galleryColumnCount }).map((_, columnIndex) => {
                      const absoluteIndex = rowStart + columnIndex;
                      if (absoluteIndex >= totalCount) {
                        return <div key={`empty-${absoluteIndex}`} className="aspect-square bg-black" />;
                      }

                      const asset = itemsByAbsoluteIndex[absoluteIndex];
                      if (!asset) {
                        return <PlaceholderTile key={`placeholder-${absoluteIndex}`} />;
                      }

                      const isSelected = selectedAbsoluteIndex === absoluteIndex || selectedAssetId === asset.id;
                      const mediaUrl = asset.thumbnailUrl || asset.previewUrl || asset.originalUrl;

                      return (
                        <button
                          key={asset.id}
                          type="button"
                          data-gallery-asset-id={asset.id}
                          onClick={() => handleTilePress(asset, absoluteIndex)}
                          className="relative block aspect-square w-full overflow-hidden bg-black"
                        >
                          {asset.type === 'video' ? (
                            <>
                              <img src={mediaUrl} alt={asset.prompt || asset.id} className="h-full w-full object-cover" />
                              <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/10">
                                <div className="flex h-9 w-9 items-center justify-center rounded-full bg-black/35 text-white/85 backdrop-blur-sm">
                                  <Play className="ml-0.5 h-4 w-4 fill-current" />
                                </div>
                              </div>
                            </>
                          ) : (
                            <img src={mediaUrl} alt={asset.prompt || asset.id} className="h-full w-full object-cover" />
                          )}

                          <TileStatusBadges favorited={asset.favorited} bucket={asset.bucket} />

                          {isSelected ? (
                            <>
                              <div className="pointer-events-none absolute inset-0 ring-2 ring-inset ring-primary/70 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.18)]" />
                              <TileOverlayActions
                                asset={asset}
                                onOpenInfo={openAssetInfo}
                                onToggleFavorite={(entry) => void toggleFavorite(entry.id)}
                                onToggleTrash={(entry) => void toggleTrash(entry.id)}
                              />
                            </>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}

        {isLoadingMore ? (
          <div className="pointer-events-none px-4 py-2 text-center text-xs text-muted-foreground">
            Loading more gallery items...
          </div>
        ) : null}
      </div>

      <GalleryFullscreenViewer
        manageVideoLifecycle
        open={viewerOpen}
        items={loadedViewerItems.map((asset) => ({
          id: asset.id,
          modelId: asset.modelId,
          url: asset.url,
          posterUrl: asset.posterUrl,
          favorited: asset.favorited,
          type: Object.values(itemsByAbsoluteIndex).find((entry) => entry.id === asset.id)?.type,
          bucket: Object.values(itemsByAbsoluteIndex).find((entry) => entry.id === asset.id)?.bucket,
        }))}
        currentIndex={selectedLoadedViewerIndex >= 0 ? selectedLoadedViewerIndex : viewerIndex}
        onIndexChange={updateViewerIndex}
        onClose={closeViewer}
        enableTouchSwipeNavigation={isTabletGallery}
        onOpenInfo={(itemId) => {
          const asset = loadedViewerItems.find((entry) => entry.id === itemId);
          if (asset) {
            const resolvedAsset = Object.values(itemsByAbsoluteIndex).find((entry) => entry.id === asset.id);
            if (resolvedAsset) {
              openAssetInfo(resolvedAsset);
            }
          }
        }}
        onToggleFavorite={toggleFavorite}
        renderFooterActions={(item, meta) => {
          const asset = Object.values(itemsByAbsoluteIndex).find((entry) => entry.id === item.id);
          if (!asset || asset.type !== 'image') return null;
          return (
            <>
              {asset.bucket !== 'draft' && asset.bucket !== 'upscale' ? (
                <Button
                  size="icon"
                  variant="secondary"
                  className="h-10 w-10 rounded-full bg-black/70 hover:bg-black/85 text-white border border-white/10"
                  onClick={() => void updateBucket(asset.id, 'draft' as GalleryViewerBucket)}
                  aria-label="Mark as draft"
                  title="Move to drafts"
                >
                  <PenSquare className="w-5 h-5" />
                </Button>
              ) : null}
              <>
<Button
                size="icon"
                variant="secondary"
                className="h-10 w-10 rounded-full bg-black/70 hover:bg-black/85 text-white border border-white/10"
                onClick={() => void openAssetInImg2Vid(asset)}
                disabled={openingImg2VidAssetId === asset.id}
                aria-label="Open image in img2vid"
                title="Open in img2vid"
              >
                {openingImg2VidAssetId === asset.id ? <Loader2 className="w-5 h-5 animate-spin" /> : <Clapperboard className="w-5 h-5" />}
              </Button>
<Button
                size="icon"
                variant="secondary"
                className="h-10 w-10 rounded-full bg-black/70 hover:bg-black/85 text-white border border-white/10"
                onClick={() => void openAssetInImg2Vid(asset, 'ltx25')}
                disabled={openingImg2VidAssetId === asset.id}
                aria-label="Open in LTX-2.5 I2V"
                title="Open in LTX-2.5 I2V"
              >
LTX</Button>
</>
              {asset.bucket !== 'upscale' && meta.canMarkUpscale ? (
                <Button
                  size="icon"
                  variant="secondary"
                  className="h-10 w-10 rounded-full bg-black/70 hover:bg-black/85 text-white border border-white/10"
                  onClick={() => void updateBucket(asset.id, 'upscale' as GalleryViewerBucket)}
                  aria-label="Mark as upscale"
                  title="Move to upscale"
                >
                  <Sparkles className="w-5 h-5" />
                </Button>
              ) : null}
            </>
          );
        }}
      />
    </MobileScreen>
  );
}
