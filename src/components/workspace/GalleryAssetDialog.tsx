'use client';
import { workspaceFetch as fetch } from '@/lib/workspaces/client';
import { useWorkspaceFetch } from '@/lib/workspaces/useWorkspaceFetch';


import React, { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Check, Clapperboard, Copy, Download, Sparkles, Trash2, Type, X } from 'lucide-react';
import { InlineConfirmDeleteButton } from '@/components/jobs/InlineConfirmDeleteButton';
import { getPromptForMode, getPromptVersions, type PromptVersionMode } from '@/lib/promptVersions';
import { shouldShowGenerationSeed } from '@/lib/generationSeed';
import { getAvailableDetailsPromptMode, readDetailsPromptModePreference, writeDetailsPromptModePreference, type DetailsPromptMode } from '@/lib/detailsPromptModePreference';

type ReuseAction = 'txt2img' | 'img2img' | 'img2vid' | 'txt2vid' | 'scene-template-v2';
type GalleryPromptMode = DetailsPromptMode;
import { useToast } from '@/components/ui/toast';

export type GalleryAssetDialogAsset = {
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
  sourceOutputId?: string | null;
  enrichmentStatus?: string;
  prompt?: string | null;
  promptTemplate?: string | null;
  resolvedPrompt?: string | null;
  sourceImagePrompt?: string | null;
  sourceImageResolvedPrompt?: string | null;
  seed?: number | null;
  modelId?: string | null;
  addedToGalleryAt: string;
};

interface GalleryAssetDialogProps {
  asset: GalleryAssetDialogAsset | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onToggleFavorite: () => void;
  onTrash: () => void;
  onPermanentDelete: () => void;
  onSaveTags: (tags: string[]) => Promise<void> | void;
  onRemoveAutoTag: (tag: string) => Promise<void> | void;
  onTagClick: (tag: string) => void;
  onReuseComplete?: (action: ReuseAction) => void;
}

export function GalleryAssetDialog({ asset, open, onOpenChange, onToggleFavorite, onTrash, onPermanentDelete, onSaveTags, onRemoveAutoTag, onTagClick, onReuseComplete }: GalleryAssetDialogProps) {
  const fetch = useWorkspaceFetch();
  const safeOpen = open && !!asset;
  const [tagsInput, setTagsInput] = useState('');
  const [isEnriching, setIsEnriching] = useState(false);
  const [isReusing, setIsReusing] = useState<ReuseAction | null>(null);
  const [isUpscaling, setIsUpscaling] = useState(false);
  const [promptMode, setPromptMode] = useState<GalleryPromptMode>(() => readDetailsPromptModePreference());
  const [hasCopiedPrompt, setHasCopiedPrompt] = useState(false);
  const { showToast } = useToast();
  const promptVersions = getPromptVersions({
    prompt: asset?.prompt,
    promptTemplate: asset?.promptTemplate,
    resolvedPrompt: asset?.resolvedPrompt,
  });
  const hasSourceImagePrompt = asset?.type === 'video' && !!asset.sourceImagePrompt;
  const promptModeOptions = [
    { mode: 'original' as const, label: hasSourceImagePrompt ? 'Video' : 'Original' },
    ...(promptVersions.hasResolvedPrompt ? [{ mode: 'resolved' as const, label: hasSourceImagePrompt ? 'Resolved video' : 'Resolved' }] : []),
    ...(hasSourceImagePrompt ? [{ mode: 'sourceImage' as const, label: 'Source image' }] : []),
    ...(hasSourceImagePrompt && asset?.sourceImageResolvedPrompt ? [{ mode: 'sourceImageResolved' as const, label: 'Resolved source' }] : []),
  ];
  const selectedPromptMode = getAvailableDetailsPromptMode(promptMode, promptModeOptions);
  const selectedPrompt = selectedPromptMode === 'sourceImage'
    ? asset?.sourceImagePrompt || ''
    : selectedPromptMode === 'sourceImageResolved'
      ? asset?.sourceImageResolvedPrompt || asset?.sourceImagePrompt || ''
    : getPromptForMode(promptVersions, selectedPromptMode as PromptVersionMode);
  const generationSeed = asset && shouldShowGenerationSeed(asset.type) && typeof asset.seed === 'number' && Number.isFinite(asset.seed)
    ? Math.trunc(asset.seed)
    : null;

  useEffect(() => {
    setTagsInput((asset?.userTags || []).join(', '));
  }, [asset?.id, asset?.userTags]);

  useEffect(() => {
    if (selectedPromptMode !== promptMode) {
      setPromptMode(selectedPromptMode);
    }
  }, [promptMode, selectedPromptMode]);

  const handlePromptModeChange = (mode: GalleryPromptMode) => {
    setPromptMode(mode);
    writeDetailsPromptModePreference(mode);
    setHasCopiedPrompt(false);
  };

  const handleCopyPrompt = async () => {
    if (!selectedPrompt.trim()) {
      showToast('No prompt to copy', 'error');
      return;
    }

    try {
      await navigator.clipboard.writeText(selectedPrompt);
      setHasCopiedPrompt(true);
      showToast('Prompt copied', 'success');
      window.setTimeout(() => setHasCopiedPrompt(false), 1800);
    } catch (error) {
      console.error('Failed to copy gallery prompt:', error);
      showToast('Failed to copy prompt', 'error');
    }
  };

  const handleDownload = async () => {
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

  const handleRunEnrichment = async () => {
    if (!asset || isEnriching) return;
    setIsEnriching(true);
    try {
      const response = await fetch(`/api/gallery/assets/${asset.id}/enrich`, { method: 'POST' });
      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.error || 'Failed to enrich gallery asset');
      }
      showToast('Gallery enrichment completed', 'success');
      onOpenChange(false);
    } catch (error) {
      console.error('Failed to enrich gallery asset:', error);
      showToast(error instanceof Error ? error.message : 'Failed to enrich gallery asset', 'error');
    } finally {
      setIsEnriching(false);
    }
  };

  const handleUpscale = async () => {
    if (!asset || isUpscaling) return;
    if (asset.type !== 'image' && asset.type !== 'video') {
      showToast('Upscale is only available for image and video results', 'error');
      return;
    }

    setIsUpscaling(true);
    showToast(`Starting upscale for ${asset.type}...`, 'info');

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
      showToast('Upscale job created and processing', 'success');
      onOpenChange(false);
    } catch (error) {
      console.error('Failed to upscale gallery asset:', error);
      showToast(error instanceof Error ? error.message : 'Failed to create upscale job', 'error');
    } finally {
      setIsUpscaling(false);
    }
  };

  const handleReuse = async (action: ReuseAction, targetModelId?: 'ltx25') => {
    if (!asset || isReusing) return;
    setIsReusing(action);
    try {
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
      if (!response.ok || !data.success || !data.payload) {
        throw new Error(data.error || 'Failed to prepare reuse payload');
      }

      if (typeof window !== 'undefined') {
        if (action === 'scene-template-v2') {
          const { persistPromptConstructorReuseDraft } = await import('@/lib/prompt-constructor/persistPromptConstructorReuseDraft');
          persistPromptConstructorReuseDraft(data.payload);
          window.location.href = '/prompt-constructor';
          return;
        }

        const { persistCreateReuseDraft } = await import('@/lib/create/persistCreateReuseDraft');
        const { announceCreateModeChange } = await import('@/lib/create/createModeEvents');
        const result = persistCreateReuseDraft(data.payload);
        if (result?.workflow) {
          announceCreateModeChange(result.workflow);
        }
      }

      showToast(targetModelId === 'ltx25' ? 'Opened in LTX-2.5 I2V' : `Opened in ${action}`, 'success');
      onOpenChange(false);
      onReuseComplete?.(action);
    } catch (error) {
      console.error('Failed to reuse gallery asset:', error);
      showToast(error instanceof Error ? error.message : 'Failed to reuse gallery asset', 'error');
    } finally {
      setIsReusing(null);
    }
  };

  return (
    <Dialog open={safeOpen} onOpenChange={onOpenChange}>
      {asset && (
        <DialogContent onOpenAutoFocus={(event) => event.preventDefault()} className="max-w-4xl w-[96vw] md:w-[90vw] h-[92dvh] md:h-[85vh] p-0 gap-0 bg-background border-border overflow-hidden flex flex-col md:flex-row">
          <div className="flex-none bg-black/90 flex items-center justify-center relative min-h-[220px] max-h-[32dvh] md:min-h-[300px] md:max-h-none md:flex-1 md:h-full overflow-hidden p-4">
            {asset.type === 'video' ? (
              <video src={asset.previewUrl || asset.originalUrl} controls className="max-w-full max-h-full object-contain" />
            ) : asset.type === 'audio' ? (
              <div className="flex flex-col items-center justify-center w-full max-w-md gap-6 p-8 bg-zinc-900/50 rounded-xl border border-white/10 backdrop-blur-sm">
                <div className="text-orange-400 text-sm font-medium">Audio Asset</div>
                <audio src={asset.originalUrl} controls className="w-full" />
              </div>
            ) : (
              <img src={asset.previewUrl || asset.originalUrl} alt="Gallery asset" className="max-w-full max-h-full object-contain" />
            )}
          </div>

          <div className="w-full md:w-[350px] min-h-0 flex-1 md:flex-initial flex flex-col border-t md:border-t-0 md:border-l border-border bg-card overflow-hidden">
            <DialogHeader className="p-4 border-b border-border">
              <DialogTitle className="text-lg font-semibold">Gallery Asset</DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground font-mono flex flex-col gap-1">
                <span className="truncate">ID: {asset.id}</span>
                <span>Type: {asset.type}</span>
              </DialogDescription>
            </DialogHeader>

            <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-6 overscroll-contain">
              <div className="grid grid-cols-1 gap-4">
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1">
                      <span className="text-xs text-muted-foreground">Prompt</span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6"
                        onClick={() => void handleCopyPrompt()}
                        disabled={!selectedPrompt.trim()}
                        aria-label={hasCopiedPrompt ? 'Prompt copied' : 'Copy selected prompt'}
                        title={hasCopiedPrompt ? 'Prompt copied' : 'Copy selected prompt'}
                      >
                        {hasCopiedPrompt ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      </Button>
                    </div>
                    {promptModeOptions.length > 1 ? (
                      <div className="flex max-w-full flex-wrap justify-end gap-1 rounded-md border border-border bg-muted/20 p-0.5">
                        {promptModeOptions.map(({ mode, label }) => (
                          <button
                            key={mode}
                            type="button"
                            onClick={() => handlePromptModeChange(mode)}
                            className={`whitespace-nowrap rounded px-2 py-0.5 text-[11px] transition-colors ${selectedPromptMode === mode ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                  <div className="text-sm whitespace-pre-wrap break-words rounded-md border border-border/60 bg-muted/20 px-3 py-2 max-h-40 overflow-y-auto">{selectedPrompt || '—'}</div>
                </div>
                <div className="space-y-1">
                  <span className="text-xs text-muted-foreground">Source Job</span>
                  <div className="text-sm font-medium break-all">{asset.sourceJobId || '—'}</div>
                </div>
                <div className="space-y-1">
                  <span className="text-xs text-muted-foreground">Source Output</span>
                  <div className="text-sm font-medium">{asset.sourceOutputId || '—'}</div>
                </div>
                {generationSeed !== null ? (
                  <div className="space-y-1">
                    <span className="text-xs text-muted-foreground">Seed</span>
                    <div className="text-sm font-medium font-mono">{generationSeed}</div>
                  </div>
                ) : null}
                <div className="space-y-1">
                  <span className="text-xs text-muted-foreground">Added to Gallery</span>
                  <div className="text-sm font-medium">{new Date(asset.addedToGalleryAt).toLocaleString()}</div>
                </div>
                <div className="space-y-1">
                  <span className="text-xs text-muted-foreground">Status</span>
                  <div className="text-sm font-medium flex items-center gap-2 flex-wrap">
                    {asset.favorited && <span className="text-[11px] px-2 py-0.5 rounded bg-pink-500/10 text-pink-400 border border-pink-500/20">Favorited</span>}
                    {!asset.trashed ? <span className="text-[11px] px-2 py-0.5 rounded bg-green-500/10 text-green-500 border border-green-500/20">Active</span> : <span className="text-[11px] px-2 py-0.5 rounded bg-red-500/10 text-red-400 border border-red-500/20">Trashed</span>}
                    {asset.enrichmentStatus === 'completed' && <span className="text-[11px] px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">Auto-tagged</span>}
                    {asset.enrichmentStatus === 'pending' && <span className="text-[11px] px-2 py-0.5 rounded bg-amber-500/10 text-amber-400 border border-amber-500/20">Enrichment pending</span>}
                  </div>
                </div>
                <div className="space-y-2">
                  <span className="text-xs text-muted-foreground">Tags</span>
                  <input
                    value={tagsInput}
                    onChange={(e) => setTagsInput(e.target.value)}
                    placeholder="portrait, favorites, client-a"
                    className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                  />
                  {!!asset.userTags?.length && (
                    <div className="space-y-1">
                      <div className="text-[11px] text-muted-foreground">Manual tags</div>
                      <div className="flex flex-wrap gap-1">
                        {(asset.userTags || []).map(tag => (
                          <button
                            key={tag}
                            type="button"
                            onClick={() => onTagClick(tag)}
                            className="text-[11px] px-2 py-0.5 rounded bg-blue-500/10 text-blue-400 border border-blue-500/20 hover:bg-blue-500/20"
                          >
                            {tag}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  {!!asset.autoTags?.length && (
                    <div className="space-y-1">
                      <div className="text-[11px] text-muted-foreground">Auto tags</div>
                      <div className="flex flex-wrap gap-1">
                        {(asset.autoTags || []).map(tag => (
                          <div
                            key={tag}
                            className="inline-flex items-center gap-1 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20"
                          >
                            <button
                              type="button"
                              onClick={() => onTagClick(tag)}
                              className="text-[11px] px-2 py-0.5 hover:bg-emerald-500/20 rounded-l"
                            >
                              {tag}
                            </button>
                            <button
                              type="button"
                              onClick={() => void onRemoveAutoTag(tag)}
                              className="px-1.5 py-0.5 text-emerald-300 hover:text-white hover:bg-emerald-500/20 rounded-r"
                              aria-label={`Remove auto tag ${tag}`}
                              title="Remove auto tag"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  <div className="flex gap-2 flex-wrap">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => onSaveTags(tagsInput.split(',').map(tag => tag.trim()).filter(Boolean))}
                    >
                      Save Tags
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={handleRunEnrichment}
                      disabled={isEnriching}
                    >
                      {isEnriching ? 'Running...' : 'Re-run Enrichment'}
                    </Button>
                    {(asset as any).hasSceneSnapshot && (
                      <Button variant="outline" size="sm" onClick={() => void handleReuse('scene-template-v2')} disabled={!!isReusing}>
                        {isReusing === 'scene-template-v2' ? 'Opening...' : 'Reuse scene'}
                      </Button>
                    )}
                    {asset.type === 'image' && (
                      <>
                        <Button variant="outline" size="sm" onClick={() => void handleReuse('txt2img')} disabled={!!isReusing}>
                          {isReusing === 'txt2img' ? 'Opening...' : 'Open in txt2img'}
                        </Button>
                        <Button variant="outline" size="sm" onClick={() => void handleReuse('img2img')} disabled={!!isReusing}>
                          {isReusing === 'img2img' ? 'Opening...' : 'Open in img2img'}
                        </Button>
                        <>
<Button variant="outline" size="sm" onClick={() => void handleReuse('img2vid')} disabled={!!isReusing}>
                          {isReusing === 'img2vid' ? 'Opening...' : 'Open in img2vid'}
                        </Button>
<Button aria-label="Open in LTX-2.5 I2V" variant="outline" size="sm" onClick={() => void handleReuse('img2vid', 'ltx25')} disabled={!!isReusing}>To LTX-2.5 I2V</Button>
</>
                      </>
                    )}
                    {asset.type === 'video' && asset.modelId === 'wan22' && (
                      <>
                        <Button variant="outline" size="sm" onClick={() => void handleReuse('txt2img')} disabled={!!isReusing}>
                          <Type className="w-4 h-4 mr-2" />
                          {isReusing === 'txt2img' ? 'Opening...' : 'Open in txt2img'}
                        </Button>
                        <>
<Button variant="outline" size="sm" onClick={() => void handleReuse('img2vid')} disabled={!!isReusing}>
                          <Clapperboard className="w-4 h-4 mr-2" />
                          {isReusing === 'img2vid' ? 'Opening...' : 'Open in img2vid'}
                        </Button>
<Button aria-label="Open in LTX-2.5 I2V" variant="outline" size="sm" onClick={() => void handleReuse('img2vid', 'ltx25')} disabled={!!isReusing}>To LTX-2.5 I2V</Button>
</>
                      </>
                    )}
                    {asset.type === 'video' && asset.modelId === 'ltx25' ? <Button aria-label="Open in LTX-2.5 I2V" variant="outline" onClick={() => void handleReuse('img2vid', 'ltx25')}>To LTX-2.5 I2V</Button> : null}
                    {asset.type === 'video' && asset.modelId === 'wan22-t2v' && (
                      <Button variant="outline" size="sm" onClick={() => void handleReuse('txt2vid')} disabled={!!isReusing}>
                        <Clapperboard className="w-4 h-4 mr-2" />
                        {isReusing === 'txt2vid' ? 'Opening...' : 'Open in T2V'}
                      </Button>
                    )}
                    {(asset.type === 'image' || asset.type === 'video') && (
                      <Button variant="outline" size="sm" onClick={() => void handleUpscale()} disabled={isUpscaling}>
                        <Sparkles className="w-4 h-4 mr-2" />
                        {isUpscaling ? 'Starting...' : 'Upscale'}
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            </div>

            <div className="p-4 border-t border-border bg-muted/10 flex gap-2 flex-wrap shrink-0">
              <Button className="flex-1" variant="outline" onClick={handleDownload}>
                <Download className="w-4 h-4 mr-2" />
                Download
              </Button>
              <Button className="flex-1" variant="default" onClick={onToggleFavorite}>
                {asset.favorited ? 'Unfavorite' : 'Favorite'}
              </Button>
              <Button variant="ghost" size="icon" className="text-red-500 hover:text-red-600 hover:bg-red-500/10" onClick={onTrash} title={asset.trashed ? 'Restore' : 'Move to trash'}>
                <Trash2 className="w-4 h-4" />
              </Button>
              {asset.trashed && (
                <InlineConfirmDeleteButton
                  onConfirm={onPermanentDelete}
                  resetKey={asset.id}
                  className="inline-flex h-9 items-center justify-center gap-2 rounded-md bg-destructive px-3 text-sm font-medium text-destructive-foreground shadow-sm hover:bg-destructive/90"
                  confirmClassName="inline-flex h-9 items-center justify-center gap-2 rounded-md bg-red-600 px-3 text-sm font-medium text-white shadow-sm hover:bg-red-500"
                  title="Delete forever"
                  confirmTitle="Confirm permanent delete"
                  ariaLabel="Delete gallery asset forever"
                  confirmAriaLabel="Confirm delete gallery asset forever"
                  label="Delete forever"
                  confirmLabel="Confirm"
                  iconClassName="w-4 h-4"
                />
              )}
            </div>
          </div>
        </DialogContent>
      )}
    </Dialog>
  );
}
