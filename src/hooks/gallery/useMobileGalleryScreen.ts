'use client';
import { workspaceStorage } from '@/lib/workspaces/client';
import { workspaceFetch as fetch } from '@/lib/workspaces/client';
import { useWorkspaceFetch } from '@/lib/workspaces/useWorkspaceFetch';


import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useStudio } from '@/lib/context/StudioContext';
import { writeMobileDetailsSnapshot } from '@/lib/mobile/detailsNavigation';
import type { GalleryPosition, GalleryPositionRestoreResult } from '@/lib/mobile/galleryPosition';

export type GallerySemanticFilter = 'all' | 'common' | 'draft' | 'upscale';

export type MobileGalleryAsset = {
  id: string;
  workspaceId: string;
  type: 'image' | 'video' | 'audio';
  originalUrl: string;
  previewUrl?: string | null;
  thumbnailUrl?: string | null;
  favorited: boolean;
  trashed: boolean;
  userTags?: string[];
  autoTags?: string[];
  sourceJobId?: string | null;
  modelId?: string | null;
  sourceOutputId?: string | null;
  bucket?: 'common' | 'draft' | 'upscale';
  prompt?: string | null;
  promptTemplate?: string | null;
  resolvedPrompt?: string | null;
  seed?: number | null;
  addedToGalleryAt: string;
};

type GalleryPageResponse = {
  success: boolean;
  assets?: MobileGalleryAsset[];
  pagination?: {
    page: number;
    limit: number;
    totalCount: number;
    hasNextPage: boolean;
    hasPrevPage: boolean;
  };
  focus?: {
    assetId: string;
    found: boolean;
    page: number | null;
    indexOnPage: number | null;
    absoluteIndex: number | null;
  };
  error?: string;
};

type LoadedGalleryPage = {
  page: number;
  startIndex: number;
  assets: MobileGalleryAsset[];
};

const PAGE_SIZE = 24;
const TYPE_FILTERS = ['image', 'video', 'audio'] as const;
type MediaFilter = typeof TYPE_FILTERS[number];

export function normalizeGalleryMediaFilters(value: unknown): MediaFilter[] {
  if (!Array.isArray(value)) return [...TYPE_FILTERS];
  const normalized = TYPE_FILTERS.filter((filter) => value.includes(filter));
  return normalized.length > 0 ? normalized : [...TYPE_FILTERS];
}

function parseStoredGalleryMediaFilters(value: string | null): MediaFilter[] | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value);
    if (parsed === 'all') return [...TYPE_FILTERS];
    if (!Array.isArray(parsed)) return null;
    return normalizeGalleryMediaFilters(parsed);
  } catch {
    return null;
  }
}

function serializeGalleryMediaFilters(filters: MediaFilter[]) {
  return JSON.stringify(normalizeGalleryMediaFilters(filters));
}

// Browser storage is a convenience: blocked/full storage must not break filtering.
function readGalleryPreference(key: string) {
  try { return window.localStorage.getItem(key); } catch { return null; }
}
function writeGalleryPreference(key: string, value: string) {
  try { window.localStorage.setItem(key, value); } catch { /* Keep current in-memory filters. */ }
}

export function useMobileGalleryScreen(surface: 'mobile' | 'desktop' = 'mobile') {
  const fetch = useWorkspaceFetch();
  const { activeWorkspaceId, workspaces } = useStudio();
  const effectiveWorkspaceId = activeWorkspaceId || workspaces[0]?.id || null;
  const [loadedPages, setLoadedPages] = useState<Record<number, LoadedGalleryPage>>({});
  const [totalCount, setTotalCount] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [selectedFilters, setSelectedFilters] = useState<MediaFilter[]>(['image', 'video', 'audio']);
  const [semanticFilter, setSemanticFilter] = useState<GallerySemanticFilter>(() => surface === 'desktop' ? 'all' : 'common');
  const preferenceScope = `${surface}:${effectiveWorkspaceId || ''}`;
  const [hydratedPreferenceScope, setHydratedPreferenceScope] = useState<string | null>(null);
  const prefsHydrated = hydratedPreferenceScope === preferenceScope;
  const [showTrashed, setShowTrashed] = useState(false);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null);
  const [selectedAbsoluteIndex, setSelectedAbsoluteIndex] = useState<number | null>(null);
  const [viewerOpen, setViewerOpen] = useState(false);
  const [viewerIndex, setViewerIndex] = useState(0);
  const [restoreTick, setRestoreTick] = useState(0);
  const [restoreAbsoluteIndex, setRestoreAbsoluteIndex] = useState<number | null>(null);
  const [restoreViewportOffset, setRestoreViewportOffset] = useState<number | null>(null);
  const [positionRestoreTick, setPositionRestoreTick] = useState(0);
  const [positionRestoreResult, setPositionRestoreResult] = useState<GalleryPositionRestoreResult | null>(null);
  const pendingPositionRef = useRef<GalleryPosition | null>(null);
  const loadingPagesRef = useRef<Set<number>>(new Set());
  const hydratedSelectionRef = useRef(false);
  const loadGenerationRef = useRef(0);
  const lastHydrationRef = useRef<{ scope: string; filters: string } | null>(null);
  const filterSignature = JSON.stringify([query.trim(), selectedFilters, semanticFilter, showTrashed, favoritesOnly]);


  const storageKey = effectiveWorkspaceId ? `engui.gallery.lastViewed.${effectiveWorkspaceId}` : null;
  const desktopOverlayKey = effectiveWorkspaceId ? `engui.desktop.gallery.semanticFilter.v2.${effectiveWorkspaceId}` : null;
  const legacyDesktopOverlayKey = effectiveWorkspaceId ? `engui.desktop.gallery.semanticFilter.${effectiveWorkspaceId}` : null;
  const mediaFilterStorageKey = effectiveWorkspaceId ? `engui.${surface}.gallery.mediaFilters.${effectiveWorkspaceId}` : null;
  const mobileFavoritesStorageKey = effectiveWorkspaceId ? `engui.mobile.gallery.favoritesOnly.${effectiveWorkspaceId}` : null;

  const mobileQueryStorageKey = effectiveWorkspaceId ? `engui.mobile.gallery.tagQuery.${effectiveWorkspaceId}` : null;
  const mobileTrashStorageKey = effectiveWorkspaceId ? `engui.mobile.gallery.showTrashed.${effectiveWorkspaceId}` : null;

  useEffect(() => {
    if (typeof window === 'undefined') return;

    if (!effectiveWorkspaceId) {
      setHydratedPreferenceScope(preferenceScope);
      return;
    }

    if (surface === 'desktop') {
      const savedDesktop = desktopOverlayKey ? readGalleryPreference(desktopOverlayKey) : null;
      const savedLegacyDesktop = legacyDesktopOverlayKey ? readGalleryPreference(legacyDesktopOverlayKey) : null;
      const savedMediaFilters = mediaFilterStorageKey ? parseStoredGalleryMediaFilters(readGalleryPreference(mediaFilterStorageKey)) : null;
      if (savedDesktop === 'all' || savedDesktop === 'common' || savedDesktop === 'draft' || savedDesktop === 'upscale') {
        setSemanticFilter(savedDesktop);
      } else if (savedLegacyDesktop === 'all' || savedLegacyDesktop === 'draft' || savedLegacyDesktop === 'upscale') {
        setSemanticFilter(savedLegacyDesktop);
      } else {
        setSemanticFilter('all');
      }
      if (savedMediaFilters) {
        setSelectedFilters(savedMediaFilters);
      }
      setHydratedPreferenceScope(preferenceScope);
      return;
    }

    const scopedKey = `engui.mobile.gallery.semanticFilter.${effectiveWorkspaceId}`;
    const mobileLegacyKey = 'engui.mobile.library.semanticFilter';
    const saved = [scopedKey, mobileLegacyKey]
      .map((key) => readGalleryPreference(key))
      .find((value) => value === 'all' || value === 'common' || value === 'draft' || value === 'upscale');
    setSemanticFilter(saved === 'all' || saved === 'common' || saved === 'draft' || saved === 'upscale' ? saved : 'common');
    const savedMediaFilters = mediaFilterStorageKey ? parseStoredGalleryMediaFilters(readGalleryPreference(mediaFilterStorageKey)) : null;
    setSelectedFilters(savedMediaFilters || [...TYPE_FILTERS]);
    setQuery((mobileQueryStorageKey ? readGalleryPreference(mobileQueryStorageKey) : null) || '');
    setShowTrashed(!!mobileTrashStorageKey && readGalleryPreference(mobileTrashStorageKey) === 'true');
    if (mobileFavoritesStorageKey) {
      setFavoritesOnly(readGalleryPreference(mobileFavoritesStorageKey) === 'true');
    }
    setHydratedPreferenceScope(preferenceScope);
  }, [desktopOverlayKey, effectiveWorkspaceId, legacyDesktopOverlayKey, mediaFilterStorageKey, mobileFavoritesStorageKey, mobileQueryStorageKey, mobileTrashStorageKey, preferenceScope, surface]);

  const loadedAssets = useMemo(() => {
    const entries = Object.values(loadedPages)
      .sort((a, b) => a.startIndex - b.startIndex)
      .flatMap((page) => page.assets.map((asset, index) => ({ asset, absoluteIndex: page.startIndex + index })));

    const seen = new Set<number>();
    return entries.filter((entry) => {
      if (seen.has(entry.absoluteIndex)) return false;
      seen.add(entry.absoluteIndex);
      return true;
    });
  }, [loadedPages]);

  const itemsByAbsoluteIndex = useMemo(() => {
    const next: Record<number, MobileGalleryAsset> = {};
    for (const entry of loadedAssets) {
      next[entry.absoluteIndex] = entry.asset;
    }
    return next;
  }, [loadedAssets]);

  const assetIndexMap = useMemo(() => {
    const next: Record<string, number> = {};
    for (const entry of loadedAssets) {
      next[entry.asset.id] = entry.absoluteIndex;
    }
    return next;
  }, [loadedAssets]);

  const loadedViewerItems = useMemo(
    () => loadedAssets.map((entry) => ({
      id: entry.asset.id,
      modelId: entry.asset.modelId,
      url: entry.asset.originalUrl,
      posterUrl: entry.asset.type === 'video' ? (entry.asset.thumbnailUrl || entry.asset.previewUrl || null) : null,
      favorited: entry.asset.favorited,
      absoluteIndex: entry.absoluteIndex,
    })),
    [loadedAssets],
  );

  const fetchPage = useCallback(async (page: number, options?: { focusAssetId?: string | null }) => {
    if (!effectiveWorkspaceId) return null;

    const search = new URLSearchParams({
      workspaceId: effectiveWorkspaceId,
      limit: String(PAGE_SIZE),
      sort: 'newest',
      page: String(page),
      includeTrashed: showTrashed ? 'true' : 'false',
      onlyTrashed: showTrashed ? 'true' : 'false',
      favoritesOnly: favoritesOnly ? 'true' : 'false',
      bucket: semanticFilter,
      type: selectedFilters.length === TYPE_FILTERS.length ? 'all' : selectedFilters.join(','),
    });

    if (query.trim()) {
      search.set('q', query.trim());
    }
    if (options?.focusAssetId) {
      search.set('focusAssetId', options.focusAssetId);
    }

    const response = await fetch(`${surface === 'mobile' ? '/api/mobile/visual-gallery' : '/api/gallery/assets'}?${search.toString()}`, { cache: 'no-store' });
    const data = await response.json() as GalleryPageResponse;
    if (!response.ok || !data.success || !Array.isArray(data.assets) || !data.pagination) {
      throw new Error(data.error || 'Failed to load gallery');
    }
    return data;
  }, [effectiveWorkspaceId, favoritesOnly, query, selectedFilters, semanticFilter, showTrashed, surface]);

  const mergePage = useCallback((pageNumber: number, data: GalleryPageResponse) => {
    if (!data.pagination) return;
    const startIndex = (pageNumber - 1) * data.pagination.limit;
    setLoadedPages((prev) => ({
      ...prev,
      [pageNumber]: {
        page: pageNumber,
        startIndex,
        assets: data.assets || [],
      },
    }));
    setTotalCount(data.pagination.totalCount);
  }, []);

  const loadPage = useCallback(async (pageNumber: number, options?: { focusAssetId?: string | null; generation?: number }) => {
    if (pageNumber < 1 || loadingPagesRef.current.has(pageNumber)) return null;
    loadingPagesRef.current.add(pageNumber);
    try {
      const data = await fetchPage(pageNumber, options);
      if (data?.pagination) {
        if (typeof options?.generation !== 'number' || options.generation === loadGenerationRef.current) {
          mergePage(data.pagination.page || pageNumber, data);
        }
      }
      return data;
    } finally {
      loadingPagesRef.current.delete(pageNumber);
    }
  }, [fetchPage, mergePage]);

  const hydrateInitialState = useCallback(async () => {
    if (!effectiveWorkspaceId) {
      setLoadedPages({});
      setTotalCount(0);
      setSelectedAssetId(null);
      setSelectedAbsoluteIndex(null);
      loadGenerationRef.current += 1;
      hydratedSelectionRef.current = true;
      return;
    }

    const requestedPosition = pendingPositionRef.current?.workspaceId === effectiveWorkspaceId
      ? pendingPositionRef.current : null;
    pendingPositionRef.current = null;
    const generation = loadGenerationRef.current + 1;
    loadGenerationRef.current = generation;
    loadingPagesRef.current.clear();
    setIsLoading(true);
    setError(null);
    try {
      // A remount (including Details -> Gallery) restores the item within the
      // saved filter set. Changing filters starts a new result set instead.
      // Keep same-filter retries/StrictMode replays eligible for restoration.
      const previousHydration = lastHydrationRef.current;
      const restoreSelection = surface === 'desktop'
        ? !query.trim()
        : previousHydration?.scope !== preferenceScope || previousHydration.filters === filterSignature;
      lastHydrationRef.current = { scope: preferenceScope, filters: filterSignature };
      const savedSelection = requestedPosition?.assetId || (restoreSelection && storageKey && typeof window !== 'undefined'
        ? readGalleryPreference(storageKey)
        : null);

      setLoadedPages({});
      const focusData = await loadPage(1, { focusAssetId: savedSelection, generation });
      if (generation !== loadGenerationRef.current) return;
      if (!focusData?.pagination) return;

      const basePage = focusData.pagination.page;
      const pagesToLoad = new Set<number>([basePage]);
      if (basePage * focusData.pagination.limit < focusData.pagination.totalCount) pagesToLoad.add(basePage + 1);

      await Promise.all(
        Array.from(pagesToLoad)
          .filter((page) => page !== focusData.pagination?.page)
          .map((page) => loadPage(page, { generation })),
      );
      if (generation !== loadGenerationRef.current) return;

      const focusedAssetId = focusData.focus?.found ? focusData.focus.assetId : null;
      const focusedAbsoluteIndex = typeof focusData.focus?.absoluteIndex === 'number' ? focusData.focus.absoluteIndex : null;
      const fallbackAssetId = (focusData.assets || [])[0]?.id || null;
      const selectedId = focusedAssetId || fallbackAssetId;
      const selectedIndex = focusedAbsoluteIndex ?? ((focusData.assets || []).length > 0 ? 0 : null);

      setSelectedAssetId(selectedId);
      setSelectedAbsoluteIndex(selectedIndex);
      setRestoreViewportOffset(requestedPosition?.viewportOffset ?? null);
      if (requestedPosition) {
        setPositionRestoreResult({
          workspaceId: effectiveWorkspaceId,
          assetId: requestedPosition.assetId,
          status: focusedAssetId ? 'restored' : 'missing',
        });
      }
      setRestoreAbsoluteIndex(focusedAbsoluteIndex);
      // The virtualizer can retain its scroll offset even while the list reloads.
      // An unfocused Mobile result set must explicitly reset that offset to zero.
      if (focusedAbsoluteIndex !== null || (surface === 'mobile' && selectedIndex !== null)) {
        setRestoreTick((value) => value + 1);
      }

      hydratedSelectionRef.current = true;
    } catch (fetchError) {
      if (generation === loadGenerationRef.current) {
        setError(fetchError instanceof Error ? fetchError.message : 'Failed to load gallery');
        setLoadedPages({});
        setTotalCount(0);
      }
    } finally {
      if (generation === loadGenerationRef.current) {
        setIsLoading(false);
      }
    }
  }, [effectiveWorkspaceId, filterSignature, loadPage, preferenceScope, query, storageKey, surface]);

  useEffect(() => {
    if (!prefsHydrated) return;
    hydratedSelectionRef.current = false;
    void hydrateInitialState();
  }, [hydrateInitialState, prefsHydrated, positionRestoreTick]);

  const restorePosition = useCallback((position: GalleryPosition) => {
    if (surface !== 'mobile' || position.workspaceId !== effectiveWorkspaceId) return;
    pendingPositionRef.current = position;
    setQuery(position.filters.query);
    setSelectedFilters(position.filters.selectedFilters);
    setSemanticFilter(position.filters.semanticFilter);
    setShowTrashed(position.filters.showTrashed);
    setFavoritesOnly(position.filters.favoritesOnly);
    setPositionRestoreResult(null);
    setPositionRestoreTick((value) => value + 1);
  }, [effectiveWorkspaceId, surface]);

  const applyMediaFilters = useCallback((filters: MediaFilter[]) => { setSelectedFilters(normalizeGalleryMediaFilters(filters)); }, []);
  const toggleMediaFilter = useCallback((filter: 'all' | MediaFilter) => {
    setSelectedFilters((prev) => {
      if (filter === 'all') {
        return [...TYPE_FILTERS];
      }
      if (prev.includes(filter)) {
        const next = prev.filter((entry) => entry !== filter);
        return normalizeGalleryMediaFilters(next);
      }
      return normalizeGalleryMediaFilters([...prev, filter]);
    });
  }, []);

  const toggleGalleryFavorites = useCallback(() => {
    setFavoritesOnly((prev) => !prev);
  }, []);

  const toggleGalleryTrash = useCallback(() => {
    setShowTrashed((prev) => !prev);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !effectiveWorkspaceId || !prefsHydrated) return;
    if (surface === 'desktop') {
      if (desktopOverlayKey) {
        writeGalleryPreference(desktopOverlayKey, semanticFilter);
      }
      return;
    }
    writeGalleryPreference(`engui.mobile.gallery.semanticFilter.${effectiveWorkspaceId}`, semanticFilter);
    try { workspaceStorage(effectiveWorkspaceId)?.setItem('engui.mobile.library.semanticFilter', semanticFilter); } catch { /* Storage may be unavailable. */ }
  }, [desktopOverlayKey, effectiveWorkspaceId, prefsHydrated, semanticFilter, surface]);

  useEffect(() => {
    if (typeof window === 'undefined' || !mediaFilterStorageKey || !prefsHydrated) return;
    writeGalleryPreference(mediaFilterStorageKey, serializeGalleryMediaFilters(selectedFilters));
  }, [mediaFilterStorageKey, prefsHydrated, selectedFilters]);

  useEffect(() => {
    if (typeof window === 'undefined' || !mobileFavoritesStorageKey || !prefsHydrated || surface !== 'mobile') return;
    writeGalleryPreference(mobileFavoritesStorageKey, favoritesOnly ? 'true' : 'false');
  }, [favoritesOnly, mobileFavoritesStorageKey, prefsHydrated, surface]);

  useEffect(() => {
    if (surface !== 'mobile' || !prefsHydrated || !mobileQueryStorageKey || !mobileTrashStorageKey) return;
    writeGalleryPreference(mobileQueryStorageKey, query);
    writeGalleryPreference(mobileTrashStorageKey, showTrashed ? 'true' : 'false');
  }, [mobileQueryStorageKey, mobileTrashStorageKey, prefsHydrated, query, showTrashed, surface]);

  useEffect(() => {
    if (!prefsHydrated || !storageKey || !selectedAssetId || typeof window === 'undefined') return;
    // Do not carry the old workspace's selection into the new workspace while loading.
    if (!loadedAssets.some(({ asset }) => asset.id === selectedAssetId && asset.workspaceId === effectiveWorkspaceId)) return;
    writeGalleryPreference(storageKey, selectedAssetId);
  }, [effectiveWorkspaceId, loadedAssets, prefsHydrated, selectedAssetId, storageKey]);

  useEffect(() => {
    if (!prefsHydrated || !effectiveWorkspaceId || surface !== 'mobile' || loadedAssets.length === 0 || totalCount <= 0
      || loadedAssets.some(({ asset }) => asset.workspaceId !== effectiveWorkspaceId)) return;
    writeMobileDetailsSnapshot('gallery', {
      workspaceId: effectiveWorkspaceId,
      entries: loadedAssets.map(({ asset, absoluteIndex }) => ({ id: asset.id, absoluteIndex })),
      totalCount,
      pageSize: PAGE_SIZE,
      queryParams: {
        workspaceId: effectiveWorkspaceId,
        sort: 'newest',
        includeTrashed: showTrashed ? 'true' : 'false',
        onlyTrashed: showTrashed ? 'true' : 'false',
        favoritesOnly: favoritesOnly ? 'true' : 'false',
        bucket: semanticFilter,
        type: selectedFilters.length === TYPE_FILTERS.length ? 'all' : selectedFilters.join(','),
        ...(query.trim() ? { q: query.trim() } : {}),
      },
    });
  }, [effectiveWorkspaceId, favoritesOnly, loadedAssets, prefsHydrated, query, selectedFilters, semanticFilter, showTrashed, surface, totalCount]);

  useEffect(() => {
    const handleGalleryAssetChanged = () => {
      void hydrateInitialState();
    };

    window.addEventListener('galleryAssetChanged', handleGalleryAssetChanged);
    return () => window.removeEventListener('galleryAssetChanged', handleGalleryAssetChanged);
  }, [hydrateInitialState]);

  const ensureRangeLoaded = useCallback(async (startIndex: number, endIndex: number) => {
    if (totalCount <= 0) return;
    const safeStart = Math.max(0, startIndex);
    const safeEnd = Math.min(totalCount - 1, endIndex);
    if (safeEnd < safeStart) return;

    const firstPage = Math.floor(safeStart / PAGE_SIZE) + 1;
    const lastPage = Math.floor(safeEnd / PAGE_SIZE) + 1;
    const missingPages: number[] = [];

    for (let page = firstPage; page <= lastPage; page += 1) {
      if (!loadedPages[page] && !loadingPagesRef.current.has(page)) {
        missingPages.push(page);
      }
    }

    if (missingPages.length === 0) return;

    setIsLoadingMore(true);
    const generation = loadGenerationRef.current;
    try {
      await Promise.all(missingPages.map((page) => loadPage(page, { generation })));
    } catch (fetchError) {
      if (generation === loadGenerationRef.current) {
        setError(fetchError instanceof Error ? fetchError.message : 'Failed to load gallery range');
      }
    } finally {
      if (generation === loadGenerationRef.current) {
        setIsLoadingMore(false);
      }
    }
  }, [loadPage, loadedPages, totalCount]);

  useEffect(() => {
    if (!viewerOpen || selectedAbsoluteIndex === null || totalCount <= 0) return;
    const preloadStart = Math.max(0, selectedAbsoluteIndex - PAGE_SIZE);
    const preloadEnd = Math.min(totalCount - 1, selectedAbsoluteIndex + PAGE_SIZE);
    void ensureRangeLoaded(preloadStart, preloadEnd);
  }, [ensureRangeLoaded, selectedAbsoluteIndex, totalCount, viewerOpen]);

  const refresh = useCallback(async () => {
    if (!effectiveWorkspaceId) return;
    setIsLoading(true);
    setError(null);
    const generation = loadGenerationRef.current + 1;
    loadGenerationRef.current = generation;
    loadingPagesRef.current.clear();
    try {
      const focusData = await loadPage(1, { generation });
      if (generation !== loadGenerationRef.current) return;
      if (!focusData?.pagination) return;

      const basePage = focusData.pagination.page;
      const pagesToLoad = new Set<number>([basePage]);
      if (basePage * focusData.pagination.limit < focusData.pagination.totalCount) pagesToLoad.add(basePage + 1);

      await Promise.all(
        Array.from(pagesToLoad)
          .filter((page) => page !== focusData.pagination?.page)
          .map((page) => loadPage(page, { generation })),
      );
    } catch (fetchError) {
      if (generation === loadGenerationRef.current) {
        setError(fetchError instanceof Error ? fetchError.message : 'Failed to load gallery');
        setLoadedPages({});
        setTotalCount(0);
      }
    } finally {
      if (generation === loadGenerationRef.current) {
        setIsLoading(false);
      }
    }
  }, [effectiveWorkspaceId, loadPage]);

  const selectedAsset = useMemo(
    () => (selectedAbsoluteIndex !== null ? itemsByAbsoluteIndex[selectedAbsoluteIndex] || null : null),
    [itemsByAbsoluteIndex, selectedAbsoluteIndex],
  );

  const selectAsset = useCallback((asset: MobileGalleryAsset | null, absoluteIndex?: number | null) => {
    const nextAssetId = asset?.id || null;
    setSelectedAssetId(nextAssetId);
    setSelectedAbsoluteIndex(typeof absoluteIndex === 'number' ? absoluteIndex : asset ? assetIndexMap[asset.id] ?? null : null);
    if (nextAssetId && storageKey && typeof window !== 'undefined') {
      writeGalleryPreference(storageKey, nextAssetId);
    }
  }, [assetIndexMap, storageKey]);

  const openViewer = useCallback((assetId?: string | null) => {
    const resolvedAssetId = assetId || selectedAssetId;
    if (!resolvedAssetId) return;
    const index = loadedViewerItems.findIndex((asset) => asset.id === resolvedAssetId);
    if (index < 0) return;
    setSelectedAssetId(resolvedAssetId);
    setSelectedAbsoluteIndex(loadedViewerItems[index]?.absoluteIndex ?? null);
    setViewerIndex(index);
    setViewerOpen(true);
  }, [loadedViewerItems, selectedAssetId]);

  const closeViewer = useCallback(() => {
    setViewerOpen(false);
    setRestoreViewportOffset(null);
    if (selectedAbsoluteIndex !== null) {
      setRestoreAbsoluteIndex(selectedAbsoluteIndex);
      setRestoreTick((value) => value + 1);
    }
  }, [selectedAbsoluteIndex]);

  const updateViewerIndex = useCallback((index: number) => {
    const asset = loadedViewerItems[index];
    if (!asset) return;
    setViewerIndex(index);
    setSelectedAssetId(asset.id);
    setSelectedAbsoluteIndex(asset.absoluteIndex);
  }, [loadedViewerItems]);

  const handleTilePress = useCallback((asset: MobileGalleryAsset, absoluteIndex: number) => {
    if (selectedAssetId === asset.id) {
      openViewer(asset.id);
      return;
    }
    setSelectedAssetId(asset.id);
    setSelectedAbsoluteIndex(absoluteIndex);
    if (storageKey && typeof window !== 'undefined') {
      writeGalleryPreference(storageKey, asset.id);
    }
  }, [openViewer, selectedAssetId, storageKey]);

  const updateLoadedAsset = useCallback((assetId: string, updater: (asset: MobileGalleryAsset) => MobileGalleryAsset | null) => {
    setLoadedPages((prev) => {
      const next: Record<number, LoadedGalleryPage> = {};
      for (const [pageKey, pageData] of Object.entries(prev)) {
        next[Number(pageKey)] = {
          ...pageData,
          assets: pageData.assets
            .map((asset) => (asset.id === assetId ? updater(asset) : asset))
            .filter((asset): asset is MobileGalleryAsset => asset !== null),
        };
      }
      return next;
    });
  }, []);

  const toggleFavorite = useCallback(async (assetId: string) => {
    const absoluteIndex = assetIndexMap[assetId];
    const asset = typeof absoluteIndex === 'number' ? itemsByAbsoluteIndex[absoluteIndex] : null;
    if (!asset) return false;
    const nextFavorited = !asset.favorited;

    updateLoadedAsset(assetId, (current) => ({ ...current, favorited: nextFavorited }));
    try {
      const response = await fetch(`/api/gallery/assets/${assetId}/favorite`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ favorited: nextFavorited }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.error || 'Failed to update favorite');
      return nextFavorited;
    } catch (fetchError) {
      updateLoadedAsset(assetId, (current) => ({ ...current, favorited: asset.favorited }));
      throw fetchError;
    }
  }, [assetIndexMap, itemsByAbsoluteIndex, updateLoadedAsset]);

  const updateBucket = useCallback(async (assetId: string, bucket: GallerySemanticFilter) => {
    if (bucket !== 'common' && bucket !== 'draft' && bucket !== 'upscale') return false;
    const absoluteIndex = assetIndexMap[assetId];
    const asset = typeof absoluteIndex === 'number' ? itemsByAbsoluteIndex[absoluteIndex] : null;
    if (!asset || asset.bucket === bucket) return false;

    const response = await fetch(`/api/gallery/assets/${assetId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bucket }),
    });
    const data = await response.json();
    if (!response.ok || !data.success) throw new Error(data.error || 'Failed to update bucket');

    updateLoadedAsset(assetId, (current) => ({ ...current, bucket }));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('galleryAssetChanged', {
        detail: { workspaceId: asset.workspaceId, assetId, reason: 'updated' }
      }));
    }
    return true;
  }, [assetIndexMap, itemsByAbsoluteIndex, updateLoadedAsset]);

  const toggleTrash = useCallback(async (assetId: string) => {
    const absoluteIndex = assetIndexMap[assetId];
    const asset = typeof absoluteIndex === 'number' ? itemsByAbsoluteIndex[absoluteIndex] : null;
    if (!asset) return;
    const nextTrashed = !asset.trashed;

    const response = await fetch(`/api/gallery/assets/${assetId}/trash`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ trashed: nextTrashed }),
    });
    const data = await response.json();
    if (!response.ok || !data.success) throw new Error(data.error || 'Failed to update trash state');

    if (nextTrashed) {
      updateLoadedAsset(assetId, () => null);
      if (selectedAssetId === assetId) {
        setSelectedAssetId(null);
        setSelectedAbsoluteIndex(null);
      }
    } else {
      updateLoadedAsset(assetId, (current) => ({ ...current, trashed: false }));
    }
  }, [assetIndexMap, itemsByAbsoluteIndex, selectedAssetId, updateLoadedAsset]);

  return {
    totalCount,
    pageSize: PAGE_SIZE,
    itemsByAbsoluteIndex,
    loadedAssets,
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
    selectedAsset,
    selectAsset,
    handleTilePress,
    viewerOpen,
    viewerIndex,
    openViewer,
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
    workspaceId: effectiveWorkspaceId,
    hydratedSelection: hydratedSelectionRef.current,
  };
}
