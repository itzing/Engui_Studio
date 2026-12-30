'use client';
import { isUncertainJob, jobStatusLabel } from "@/lib/jobControl";
import { ManagedVideo } from '@/components/media/ManagedVideo';
import { workspaceFetch as fetch } from '@/lib/workspaces/client';
import { useWorkspaceFetch } from '@/lib/workspaces/useWorkspaceFetch';


import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ChevronLeft, ChevronRight, Clapperboard, Copy, Download, FolderPlus, Loader2, RefreshCw, Sparkles, Type, X } from 'lucide-react';

type GalleryBucket = 'common' | 'draft';
import { persistCreateReuseDraft } from '@/lib/create/persistCreateReuseDraft';
import { persistPromptConstructorReuseDraft } from '@/lib/prompt-constructor/persistPromptConstructorReuseDraft';
import MobileHeader from '@/components/mobile/MobileHeader';
import MobileTaggers from '@/components/mobile/MobileTaggers';
import MobileScreen from '@/components/mobile/MobileScreen';
import { Button } from '@/components/ui/button';
import { InlineConfirmDeleteButton } from '@/components/jobs/InlineConfirmDeleteButton';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useToast } from '@/components/ui/toast';
import { useMobileJobDetails } from '@/hooks/jobs/useMobileJobDetails';
import { getPromptForMode, getPromptVersions, getSourceImagePromptVersions, type PromptVersionMode } from '@/lib/promptVersions';
import { getGenerationSeedFromOptions, shouldShowGenerationSeed } from '@/lib/generationSeed';
import { getAvailableDetailsPromptMode, readDetailsPromptModePreference, writeDetailsPromptModePreference, type DetailsPromptMode } from '@/lib/detailsPromptModePreference';
import {
  buildMobileDetailsNavigationState,
  findMobileDetailsEntry,
  getMobileDetailsEntryIdAtIndex,
  readMobileDetailsSnapshot,
  type MobileDetailsNavigationState,
} from '@/lib/mobile/detailsNavigation';

type MediaResolution = { width: number; height: number };
type JobPromptMode = DetailsPromptMode;

const EMPTY_NAVIGATION: MobileDetailsNavigationState = {
  currentIndex: null,
  totalCount: null,
  previousId: null,
  nextId: null,
  canGoPrevious: false,
  canGoNext: false,
};

function parseJobOptions(rawOptions: unknown): Record<string, any> {
  if (!rawOptions) return {};
  if (typeof rawOptions === 'string') {
    try {
      const parsed = JSON.parse(rawOptions);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }
  return typeof rawOptions === 'object' ? rawOptions as Record<string, any> : {};
}

function readResolutionCandidate(value: unknown): MediaResolution | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const width = Number(record.width);
  const height = Number(record.height);
  return Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0
    ? { width: Math.round(width), height: Math.round(height) }
    : null;
}

function getRequestedResolution(job: { options?: unknown } | null): MediaResolution | null {
  if (!job) return null;
  const options = parseJobOptions((job as any).options);
  const studioContext = parseJobOptions(options.studioSessionContext);
  return readResolutionCandidate(studioContext.outputDimensions)
    || readResolutionCandidate(studioContext.renderedOpenPoseControl)
    || readResolutionCandidate(options);
}

function formatResolution(value: MediaResolution | null) {
  return value ? `${value.width} × ${value.height}` : '—';
}

function compactLoraName(value: unknown) {
  if (typeof value !== 'string' || !value.trim()) return '';
  const normalized = value.trim().split('/').pop() || value.trim();
  return normalized.replace(/\.safetensors$/i, '');
}

export default function MobileJobDetailsScreen({ jobId }: { jobId: string }) {
  const fetch = useWorkspaceFetch();
  const router = useRouter();
  const { showToast } = useToast();
  const { job, isLoading, error, refresh, setJob } = useMobileJobDetails(jobId);
  const [isUpscaling, setIsUpscaling] = useState(false);
  const [actualResolutionByOutput, setActualResolutionByOutput] = useState<Record<string, MediaResolution>>({});
  const [promptMode, setPromptMode] = useState<JobPromptMode>(() => readDetailsPromptModePreference());
  const [navigation, setNavigation] = useState<MobileDetailsNavigationState>(EMPTY_NAVIGATION);
  const selectedOutput = job?.outputs?.[0] || null;
  const selectedActualResolution = selectedOutput ? actualResolutionByOutput[selectedOutput.outputId] || null : null;
  const requestedResolution = useMemo(() => getRequestedResolution(job), [job]);
  const generationSeed = useMemo(() => (
    shouldShowGenerationSeed(job?.type) ? getGenerationSeedFromOptions(job?.options) : null
  ), [job]);
  const isRunning = job ? ['queueing_up', 'queued', 'processing', 'finalizing', 'submission_unknown'].includes(job.status) : false;
  const isFinished = job ? ['completed', 'failed', 'submission_unknown'].includes(job.status) : false;
  const hasSceneSnapshot = !!(job as any)?.sceneSnapshotJson;
  const promptVersions = useMemo(() => getPromptVersions({
    prompt: job?.prompt,
    options: (job as any)?.options,
  }), [job]);
  const sourcePromptVersions = useMemo(() => getSourceImagePromptVersions((job as any)?.options), [job]);
  const promptModeOptions = useMemo(() => {
    const hasSourcePrompt = job?.type === 'video' && !!sourcePromptVersions.originalPrompt;
    return [
      { mode: 'original' as const, label: hasSourcePrompt ? 'Video' : 'Original' },
      ...(promptVersions.hasResolvedPrompt ? [{ mode: 'resolved' as const, label: hasSourcePrompt ? 'Resolved video' : 'Resolved' }] : []),
      ...(hasSourcePrompt ? [{ mode: 'sourceImage' as const, label: 'Source image' }] : []),
      ...(hasSourcePrompt && sourcePromptVersions.hasResolvedPrompt ? [{ mode: 'sourceImageResolved' as const, label: 'Resolved source' }] : []),
    ];
  }, [job?.type, promptVersions.hasResolvedPrompt, sourcePromptVersions.hasResolvedPrompt, sourcePromptVersions.originalPrompt]);
  const selectedPromptMode = useMemo(() => getAvailableDetailsPromptMode(promptMode, promptModeOptions), [promptMode, promptModeOptions]);
  const selectedPrompt = selectedPromptMode === 'sourceImage'
    ? sourcePromptVersions.originalPrompt
    : selectedPromptMode === 'sourceImageResolved'
      ? sourcePromptVersions.resolvedPrompt || sourcePromptVersions.originalPrompt
      : getPromptForMode(promptVersions, selectedPromptMode as PromptVersionMode);
  const loraSummary = useMemo(() => {
    if (!job) return '';
    const options = parseJobOptions((job as any).options);

    const zImageSlots = Array.isArray(options.zImageLoraSlots)
      ? options.zImageLoraSlots
          .map((slot: any) => {
            const name = compactLoraName(slot?.path);
            if (!name) return null;
            const rawWeight = slot?.weight;
            const weight = typeof rawWeight === 'number' ? rawWeight : Number(rawWeight ?? 1);
            return `${name} (${Number.isFinite(weight) ? weight : 1})`;
          })
          .filter(Boolean)
      : [];

    if (zImageSlots.length > 0) {
      return zImageSlots.join(' • ');
    }

    const simpleSlots = Array.from({ length: 8 }, (_, index) => index + 1)
      .map((index) => {
        const pathKey = index === 1 ? 'lora' : `lora${index}`;
        const weightKey = index === 1 ? 'loraWeight' : `loraWeight${index}`;
        const name = compactLoraName(options[pathKey]);
        if (!name) return null;
        const rawWeight = options[weightKey];
        const weight = typeof rawWeight === 'number' ? rawWeight : Number(rawWeight ?? 1);
        return `${name} (${Number.isFinite(weight) ? weight : 1})`;
      })
      .filter(Boolean);

    if (simpleSlots.length > 0) {
      return simpleSlots.join(' • ');
    }

    const arraySlots = Array.isArray(options.lora)
      ? options.lora
          .map((entry: any) => {
            if (!Array.isArray(entry)) return null;
            const name = compactLoraName(entry[0]);
            if (!name) return null;
            const rawWeight = entry[1];
            const weight = typeof rawWeight === 'number' ? rawWeight : Number(rawWeight ?? 1);
            return `${name} (${Number.isFinite(weight) ? weight : 1})`;
          })
          .filter(Boolean)
      : [];

    return arraySlots.join(' • ');
  }, [job]);

  const handlePromptModeChange = (mode: JobPromptMode) => {
    setPromptMode(mode);
    writeDetailsPromptModePreference(mode);
  };

  useEffect(() => {
    let cancelled = false;

    const loadNavigation = async () => {
      const snapshot = readMobileDetailsSnapshot('jobs');
      const entry = findMobileDetailsEntry(snapshot, jobId);
      if (!snapshot || !entry) {
        if (!cancelled) setNavigation(EMPTY_NAVIGATION);
        return;
      }

      const resolveNeighborId = async (targetIndex: number) => {
        const cachedId = getMobileDetailsEntryIdAtIndex(snapshot, targetIndex);
        if (cachedId) return cachedId;

        const page = Math.floor(targetIndex / snapshot.pageSize) + 1;
        const search = new URLSearchParams({
          limit: String(snapshot.pageSize),
          page: String(page),
        });
        if (snapshot.workspaceId) search.set('workspaceId', snapshot.workspaceId);

        try {
          const response = await fetch(`/api/jobs?${search.toString()}`, { cache: 'no-store' });
          const data = await response.json();
          if (!response.ok || !data.success || !Array.isArray(data.jobs) || !data.pagination) return null;
          const indexOnPage = targetIndex - ((data.pagination.page - 1) * data.pagination.limit);
          return data.jobs[indexOnPage]?.id || null;
        } catch {
          return null;
        }
      };

      const [previousId, nextId] = await Promise.all([
        entry.absoluteIndex > 0 ? resolveNeighborId(entry.absoluteIndex - 1) : Promise.resolve(null),
        entry.absoluteIndex < snapshot.totalCount - 1 ? resolveNeighborId(entry.absoluteIndex + 1) : Promise.resolve(null),
      ]);

      if (!cancelled) {
        setNavigation(buildMobileDetailsNavigationState(snapshot, jobId, previousId, nextId));
      }
    };

    void loadNavigation();
    return () => {
      cancelled = true;
    };
  }, [jobId]);

  const rememberOutputResolution = (outputId: string | undefined, width: number, height: number) => {
    if (!outputId || !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return;
    const next = { width: Math.round(width), height: Math.round(height) };
    setActualResolutionByOutput((current) => {
      const previous = current[outputId];
      if (previous?.width === next.width && previous?.height === next.height) return current;
      return { ...current, [outputId]: next };
    });
  };

  const downloadOutput = async () => {
    if (!selectedOutput?.url) return;
    try {
      const response = await fetch(selectedOutput.url);
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `job-${jobId}-${selectedOutput.outputId}.${selectedOutput.type === 'video' ? 'mp4' : selectedOutput.type === 'audio' ? 'mp3' : 'png'}`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
    } catch {
      window.open(selectedOutput.url, '_blank', 'noopener,noreferrer');
    }
  };

  const saveToBucket = async (bucket: GalleryBucket) => {
    if (!job || !selectedOutput || selectedOutput.savedBuckets.includes(bucket)) return;
    const response = await fetch('/api/gallery/assets/from-job-output', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jobId: job.id, outputId: selectedOutput.outputId, bucket }),
    });
    const data = await response.json();
    if (response.ok && data.success) {
      setJob((prev) => prev ? ({
        ...prev,
        outputs: prev.outputs.map((output, index) => index === 0 ? {
          ...output,
          alreadyInGallery: true,
          galleryAssetId: output.galleryAssetId || data.asset?.id || null,
          savedBuckets: output.savedBuckets.includes(bucket) ? output.savedBuckets : [...output.savedBuckets, bucket],
          galleryAssetIdsByBucket: data.asset?.id ? {
            ...output.galleryAssetIdsByBucket,
            [bucket]: [...(output.galleryAssetIdsByBucket[bucket] || []), data.asset.id],
          } : output.galleryAssetIdsByBucket,
        } : output),
      }) : prev);
    }
  };

  const openInCreate = async (action: 'txt2img' | 'img2img' | 'img2vid' | 'txt2vid', targetModelId?: 'ltx25') => {
    if (!job || !selectedOutput) return;
    if (selectedOutput.type !== 'image' && !(selectedOutput.type === 'video' && (action === 'txt2img' || action === 'txt2vid' || (action === 'img2vid' && targetModelId === 'ltx25')))) return;
    const response = await fetch(`/api/jobs/${job.id}/reuse`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
          ...(targetModelId ? { targetModelId } : {}),
        action,
        outputId: selectedOutput.outputId,
        ...(action === 'txt2img' && selectedOutput.type === 'image' ? { promptOverride: selectedPrompt } : {}),
      }),
    });
    const data = await response.json();
    if (response.ok && data.success && data.payload) {
      persistCreateReuseDraft(data.payload);
      router.push('/m/create');
    }
  };

  const openInPromptConstructor = async () => {
    if (!job) return;
    const response = await fetch(`/api/jobs/${job.id}/reuse`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'scene-template-v2' }),
    });
    const data = await response.json();
    if (response.ok && data.success && data.payload) {
      persistPromptConstructorReuseDraft(data.payload);
      router.push('/prompt-constructor');
    }
  };

  const upscaleJob = async () => {
    if (!job || isUpscaling) return;
    if (job.type !== 'image' && job.type !== 'video') {
      showToast('Upscale is only available for image and video results', 'error');
      return;
    }

    setIsUpscaling(true);
    showToast(`Starting upscale for ${job.type}...`, 'info');

    try {
      const response = await fetch('/api/upscale', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jobId: job.id, type: job.type }),
      });
      const data = await response.json();
      if (!response.ok || !data.success || !data.job) {
        showToast(data.error || 'Failed to create upscale job', 'error');
        return;
      }
      showToast('Upscale job created and processing', 'success');
      router.push('/m/jobs');
    } catch (error) {
      console.error('Failed to create mobile job details upscale job:', error);
      showToast('Failed to create upscale job', 'error');
    } finally {
      setIsUpscaling(false);
    }
  };

  const deleteJob = async () => {
    if (!job) return;
    const response = await fetch(`/api/jobs/${job.id}`, { method: 'DELETE' });
    const data = await response.json();
    if (response.ok && data.success) {
      router.push('/m/jobs');
    } else showToast(data.error || 'Failed to delete job', 'error');
  };

  const cancelJob = async () => {
    if (!job) return;
    const response = await fetch(`/api/jobs/${job.id}/cancel`, { method: 'POST' });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.success) { showToast(data.error || "Failed to cancel job", "error"); return; }
    if (data.outcome === 'deleted' || data.deletedJobId) {
      showToast('Job deleted', 'success');
      router.push('/m/jobs');
      return;
    }
    showToast(data.message || 'Job cancelled', 'success');
    await refresh();
  };

  const copyError = async () => {
    if (!job?.error) return;
    try {
      await navigator.clipboard.writeText(job.error);
      showToast('Error copied', 'success');
    } catch {
      showToast('Failed to copy error', 'error');
    }
  };

  return (
    <MobileScreen>
      <MobileHeader
        title="Job details"
        subtitle={job ? `${job.modelId} • ${jobStatusLabel(job)}` : 'Standalone mobile route for job inspection.'}
        backHref="/m/jobs"
        action={
          <Button variant="outline" size="sm" onClick={() => void refresh()}>
            <RefreshCw className="mr-2 h-4 w-4" />
            Refresh
          </Button>
        }
      />

      <div className="flex-1 overflow-y-auto px-4 py-4 pb-24 custom-scrollbar">
        <div className="space-y-4">
          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigation.previousId && router.push(`/m/jobs/${navigation.previousId}`)}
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
              onClick={() => navigation.nextId && router.push(`/m/jobs/${navigation.nextId}`)}
              disabled={!navigation.canGoNext || !navigation.nextId}
              className="justify-end"
            >
              Next
              <ChevronRight className="ml-1 h-4 w-4" />
            </Button>
          </div>
          {isLoading ? <div className="flex items-center gap-2 rounded-lg border border-border px-4 py-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Loading job...</div> : null}
          {error ? <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</div> : null}
          {!isLoading && !error && !job ? <div className="rounded-lg border border-dashed border-border px-4 py-8 text-sm text-muted-foreground">Job not found.</div> : null}

          {job ? (
            <>
              <Card>
                <CardContent className="p-3">
                  <div className="flex min-h-[18rem] items-center justify-center overflow-hidden rounded-lg border border-border bg-black/30">
                    {selectedOutput?.url ? (
                      selectedOutput.type === 'video' ? (
                        <ManagedVideo mobileSound modelId={job.modelId} src={selectedOutput.url} controls playsInline className="max-h-[70vh] w-full object-contain" onLoadedMetadata={(event) => rememberOutputResolution(selectedOutput.outputId, event.currentTarget.videoWidth, event.currentTarget.videoHeight)} />
                      ) : selectedOutput.type === 'audio' ? (
                        <audio src={selectedOutput.url} controls className="w-full" />
                      ) : (
                        <img src={selectedOutput.previewUrl || selectedOutput.url} alt={job.prompt || job.id} className="max-h-[70vh] w-full object-contain" onLoad={(event) => rememberOutputResolution(selectedOutput.outputId, event.currentTarget.naturalWidth, event.currentTarget.naturalHeight)} />
                      )
                    ) : (
                      <div className="p-6 text-sm text-muted-foreground">No output media yet.</div>
                    )}
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-3">
                  <CardDescription>Details</CardDescription>
                  <CardTitle className="text-lg">{job.modelId}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 pt-0 text-sm">
                  <div className="grid grid-cols-2 gap-3">
                    <div><div className="text-muted-foreground">Status</div><div>{jobStatusLabel(job)}</div></div>
                    <div><div className="text-muted-foreground">Type</div><div>{job.type}</div></div>
                    <div><div className="text-muted-foreground">Created</div><div>{new Date(job.createdAt || Date.now()).toLocaleString()}</div></div>
                    <div><div className="text-muted-foreground">Execution</div><div>{typeof job.executionMs === 'number' ? `${(job.executionMs / 1000).toFixed(2)}s` : '—'}</div></div>
                    {generationSeed !== null ? <div><div className="text-muted-foreground">Seed</div><div className="font-mono">{generationSeed}</div></div> : null}
                    <div><div className="text-muted-foreground">Result resolution</div><div>{formatResolution(selectedActualResolution || requestedResolution)}</div></div>
                  </div>
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-muted-foreground">Prompt</div>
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
                  {selectedOutput ? (
                    <div>
                      <div className="text-muted-foreground">Saved state</div>
                      <div className="flex flex-wrap gap-2 pt-1">
                        {selectedOutput.savedBuckets.includes('common') ? <span className="rounded border border-green-500/20 bg-green-500/10 px-2 py-0.5 text-xs text-green-300">In Gallery</span> : null}
                        {selectedOutput.savedBuckets.includes('draft') ? <span className="rounded border border-amber-500/20 bg-amber-500/10 px-2 py-0.5 text-xs text-amber-300">Draft Saved</span> : null}
                        {selectedOutput.savedBuckets.includes('upscale') ? <span className="rounded border border-violet-500/20 bg-violet-500/10 px-2 py-0.5 text-xs text-violet-300">Upscale</span> : null}
                        {selectedOutput.savedBuckets.length === 0 ? <span className="text-sm">Not saved yet</span> : null}
                      </div>
                    </div>
                  ) : null}
                  {loraSummary ? (
                    <div>
                      <div className="text-muted-foreground">LoRAs used</div>
                      <div className="truncate">{loraSummary}</div>
                    </div>
                  ) : null}
                  {job.error ? (
                    <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">
                      <div className="mb-2 flex items-start justify-between gap-3">
                        <div className="font-medium">Error</div>
                        <button
                          type="button"
                          onClick={() => void copyError()}
                          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-red-500/30 text-red-200 hover:bg-red-500/10"
                          aria-label="Copy error"
                          title="Copy error"
                        >
                          <Copy className="h-4 w-4" />
                        </button>
                      </div>
                      <div className="whitespace-pre-wrap break-words">{job.error}</div>
                    </div>
                  ) : null}
                </CardContent>
              </Card>

              {job.status === 'completed' && (job.type === 'image' || job.type === 'video') && job.outputs.length ? <MobileTaggers kind="jobs" targetId={job.id} outputs={job.outputs.filter(output => output.type === 'image' || output.type === 'video')} /> : null}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Button variant="outline" onClick={() => void downloadOutput()} disabled={!selectedOutput?.url}>
                  <Download className="mr-2 h-4 w-4" />Download
                </Button>
                <Button variant="outline" onClick={() => void saveToBucket('draft')} disabled={!selectedOutput || selectedOutput.savedBuckets.includes('draft')}>
                  <FolderPlus className="mr-2 h-4 w-4" />{selectedOutput?.savedBuckets.includes('draft') ? 'Draft Saved' : 'Save Draft'}
                </Button>
                <Button variant="outline" onClick={() => void saveToBucket('common')} disabled={!selectedOutput || selectedOutput.savedBuckets.includes('common')}>
                  <FolderPlus className="mr-2 h-4 w-4" />{selectedOutput?.savedBuckets.includes('common') ? 'In Gallery' : 'Add to Gallery'}
                </Button>
                {hasSceneSnapshot ? <Button variant="outline" onClick={() => void openInPromptConstructor()}><Sparkles className="mr-2 h-4 w-4" />Reuse scene</Button> : null}
                {job.type === 'image' ? <Button variant="outline" onClick={() => void openInCreate('txt2img')}><Type className="mr-2 h-4 w-4" />To txt2img</Button> : null}
                {job.type === 'image' ? <Button onClick={() => void openInCreate('img2img')}><Sparkles className="mr-2 h-4 w-4" />To img2img</Button> : null}
                {job.type === 'image' ? <>
<Button variant="outline" onClick={() => void openInCreate('img2vid')}><Clapperboard className="mr-2 h-4 w-4" />To img2vid</Button>
<Button aria-label="Open in LTX-2.5 I2V" variant="outline" onClick={() => void openInCreate('img2vid', 'ltx25')}>To LTX-2.5 I2V</Button>
</> : null}
                {job.type === 'video' ? <Button variant="outline" onClick={() => void openInCreate('txt2img')}><Type className="mr-2 h-4 w-4" />To txt2img</Button> : null}
                {job.type === 'video' && ['ltx25', 'wan22'].includes(job.modelId || '') ? <Button aria-label="Open in LTX-2.5 I2V" variant="outline" onClick={() => void openInCreate('img2vid', 'ltx25')}>To LTX-2.5 I2V</Button> : null}
      {job.type === 'video' && job.modelId === 'wan22-t2v' ? <Button variant="outline" onClick={() => void openInCreate('txt2vid')}><Clapperboard className="mr-2 h-4 w-4" />To T2V</Button> : null}
                {(job.type === 'image' || job.type === 'video') ? <Button variant="outline" onClick={() => void upscaleJob()} disabled={isUpscaling}><Sparkles className="mr-2 h-4 w-4" />{isUpscaling ? 'Starting...' : 'Upscale'}</Button> : null}
                {isRunning ? <Button variant="outline" onClick={() => void cancelJob()}><X className="mr-2 h-4 w-4" />{isUncertainJob(job) ? "Stop locally (provider unknown)" : "Cancel job"}</Button> : null}
                {isFinished ? (
                  <InlineConfirmDeleteButton
                    onConfirm={deleteJob}
                    resetKey={job.id}
                    label="Delete job"
                    confirmLabel="Confirm delete"
                    className="inline-flex h-10 items-center justify-center gap-2 rounded-md bg-destructive px-4 py-2 text-sm font-medium text-destructive-foreground shadow-sm hover:bg-destructive/90 disabled:pointer-events-none disabled:opacity-50"
                    confirmClassName="inline-flex h-10 items-center justify-center gap-2 rounded-md bg-red-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-red-500 disabled:pointer-events-none disabled:opacity-50"
                    iconClassName="h-4 w-4"
                  />
                ) : null}
              </div>
            </>
          ) : null}
        </div>
      </div>
    </MobileScreen>
  );
}
