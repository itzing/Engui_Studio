'use client';
import { ltx25ValidationError } from '@/lib/models/ltx25';
import { LTX25_SELECTOR_FILES, ltx25GenerationSettings, parseLtx25LoraWeightInput } from '@/lib/models/ltx25Loras';
import { workspaceStorage } from '@/lib/workspaces/client';

import { workspaceFetch as fetch } from '@/lib/workspaces/client';
import { useWorkspaceFetch } from '@/lib/workspaces/useWorkspaceFetch';


import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useStudio } from '@/lib/context/StudioContext';
import MobileGalleryTagSearch from '@/components/mobile/gallery/MobileGalleryTagSearch';
import { galleryPositionScrollOffset } from '@/lib/mobile/galleryPosition';
import { emptyGalleryReferencePosition, readGalleryReferencePosition, writeGalleryReferencePosition } from '@/lib/create/galleryReferencePosition';
import { getModelsByType, getModelById, isInputVisible } from '@/lib/models/modelConfig';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ArrowLeftRight, Check, ChevronDown, Images, Loader2, Minus, Plus, Save, Sparkles, Trash2, Upload, WandSparkles, X } from 'lucide-react';
import { PhotoIcon } from '@heroicons/react/24/outline';
import { usePathname } from 'next/navigation';
import { loadFileFromPath } from '@/lib/fileUtils';
import { LoRASelector, type LoRAFile } from '@/components/lora/LoRASelector';
import { LoRAPairSelector } from '@/components/lora/LoRAPairSelector';
import { LoRAManagementDialog } from '@/components/lora/LoRAManagementDialog';
import { useI18n } from '@/lib/i18n/context';
import PromptTemplateTextarea from '@/components/prompt-wildcards/PromptTemplateTextarea';
import { sanitizeHydratedLoraParameterValues } from '@/lib/create/loraDraftSanitizer';
import { getLoraWeightInputError } from '@/lib/lora/loraWeightInput';
import { filterLorasForModel } from '@/lib/lora/modelFilters';
import { getWorkflowActiveModel, getWorkflowDraft, saveWorkflowDraft, setWorkflowActiveModel } from '@/lib/createDrafts';
import { extractImagePromptFromDataUrl, requestImagePromptImprovement } from '@/lib/create/imagePromptHelper';
import { buildVideoSourcePromptCacheKey, readVideoSourcePromptCache, writeVideoSourcePromptCache } from '@/lib/create/videoSourcePromptCache';
import {
    clearLocalVideoCreatePresets,
    createVideoCreatePreset,
    deleteVideoCreatePreset,
    deleteServerVideoCreatePreset,
    fetchVideoCreatePresets,
    loadVideoCreatePresets,
    sanitizeVideoPresetParameterValues,
    saveServerVideoCreatePreset,
    shouldClearMissingVideoCreatePresetSelection,
    syncVideoCreatePresets,
    updateVideoCreatePresetSnapshot,
    upsertVideoCreatePreset,
    applyVideoPresetParameterValues,
    type VideoCreatePreset,
} from '@/lib/create/videoPresets';
import { normalizePromptWildcardSelections, type PromptWildcardSelectionMap } from '@/lib/prompt-wildcards/selections';
import { sourceImagePromptText, MISSING_SOURCE_PROMPT } from '@/lib/create/videoPrompt';
import { getVideoSourceOrientationError, readSourceMediaDimensions, type SourceMediaKind } from '@/lib/create/videoSourceOrientation';

type GalleryReferenceAsset = {
    id: string;
    type: 'image' | 'video' | 'audio';
    originalUrl: string;
    previewUrl?: string | null;
    thumbnailUrl?: string | null;
    prompt?: string | null;
    resolvedPrompt?: string | null;
    modelId?: string | null;
    seed?: number | null;
    randomizeSeed?: boolean | string | number | null;
    addedToGalleryAt: string;
};

type GalleryReferencePageResponse = {
    success: boolean;
    assets?: GalleryReferenceAsset[];
    pagination?: {
        page: number;
        limit: number;
        totalCount: number;
        hasNextPage: boolean;
        hasPrevPage: boolean;
    };
    error?: string;
    focus?: { assetId: string; found: boolean; absoluteIndex: number | null };
};

type LoadedGalleryReferencePage = {
    page: number;
    startIndex: number;
    assets: GalleryReferenceAsset[];
};

type SourceVideoDimensions = {
    width: number;
    height: number;
};

const GALLERY_REFERENCE_PAGE_SIZE = 48;

export default function VideoGenerationForm() {
  const fetch = useWorkspaceFetch();
    const [isPhoneLayout, setIsPhoneLayout] = useState(false);
    const pathname = usePathname();
    const { t } = useI18n();
    const { setSelectedModel, settings, addJob, activeWorkspaceId } = useStudio();
    const [videoSelectedModel, setVideoSelectedModel] = useState<string>('wan22');
    const [prompt, setPrompt] = useState('');
    const [addPrompt, setAddPrompt] = useState(false);
    const [randomizeSeed, setRandomizeSeed] = useState(false);
    const [imageFile, setImageFile] = useState<File | null>(null);
    const [videoFile, setVideoFile] = useState<File | null>(null);
    const [audioFile, setAudioFile] = useState<File | null>(null);
    const [audioFile2, setAudioFile2] = useState<File | null>(null);
    const [imagePreviewUrl, setImagePreviewUrl] = useState<string>('');
    const [videoPreviewUrl, setVideoPreviewUrl] = useState<string>('');
    const [sourceVideoDimensions, setSourceVideoDimensions] = useState<SourceVideoDimensions | null>(null);
    const [fullscreenReferenceUrl, setFullscreenReferenceUrl] = useState<string | null>(null);
    const [showAdvanced, setShowAdvanced] = useState(false);
    const [isDragOverImage, setIsDragOverImage] = useState(false);
    const [isDragOverVideo, setIsDragOverVideo] = useState(false);
    const [isDragOverAudio, setIsDragOverAudio] = useState(false);
    const [isDragOverAudio2, setIsDragOverAudio2] = useState(false);
    const [parameterValues, setParameterValues] = useState<Record<string, any>>({});
    const [isLoadingMedia, setIsLoadingMedia] = useState(false);
    const [showReuseSuccess, setShowReuseSuccess] = useState(false);
    const [isModelDropdownOpen, setIsModelDropdownOpen] = useState(false);
    const [isPromptHelperOpen, setIsPromptHelperOpen] = useState(false);
    const [isPromptEditorOpen, setIsPromptEditorOpen] = useState(false);
    const [promptEditorDraft, setPromptEditorDraft] = useState('');
    const [promptEditorWildcardSelections, setPromptEditorWildcardSelections] = useState<PromptWildcardSelectionMap>({});
    const [promptHelperInstruction, setPromptHelperInstruction] = useState('');
    const [promptHelperChangeNegative, setPromptHelperChangeNegative] = useState(false);
    const [promptHelperEmptyPrompt, setPromptHelperEmptyPrompt] = useState(false);
    const [promptHelperError, setPromptHelperError] = useState<string | null>(null);
    const [promptHelperDebug, setPromptHelperDebug] = useState<{ content?: string; reasoningContent?: string } | null>(null);
    const [isPromptHelperLoading, setIsPromptHelperLoading] = useState(false);
    const [isPromptHelperQuickAnimating, setIsPromptHelperQuickAnimating] = useState(false);
    const [isGalleryReferencePickerOpen, setIsGalleryReferencePickerOpen] = useState(false);
    const [galleryReferencePages, setGalleryReferencePages] = useState<Record<number, LoadedGalleryReferencePage>>({});
    const [galleryReferenceTotalCount, setGalleryReferenceTotalCount] = useState(0);
    const [galleryReferenceTagQuery, setGalleryReferenceTagQuery] = useState('');
    const [galleryReferenceSearchRevision, setGalleryReferenceSearchRevision] = useState(0);
    const galleryReferencePositionRef = useRef(emptyGalleryReferencePosition());
    const [galleryReferenceRestore, setGalleryReferenceRestore] = useState<{ generation: number; index: number; viewportOffset: number } | null>(null);
    const [isGalleryReferenceLoading, setIsGalleryReferenceLoading] = useState(false);
    const [galleryReferenceError, setGalleryReferenceError] = useState<string | null>(null);
    const [selectingGalleryReferenceId, setSelectingGalleryReferenceId] = useState<string | null>(null);
    const [videoPresets, setVideoPresets] = useState<VideoCreatePreset[]>([]);
    const [selectedPresetId, setSelectedPresetId] = useState('');
    const [isPresetSelectorOpen, setIsPresetSelectorOpen] = useState(false);
    const [isPresetNameDialogOpen, setIsPresetNameDialogOpen] = useState(false);
    const [presetNameDraft, setPresetNameDraft] = useState('');
    const [hasLoadedVideoPresets, setHasLoadedVideoPresets] = useState(false);
    const [isSyncingVideoPresets, setIsSyncingVideoPresets] = useState(false);
    const [isVideoDraftHydrated, setIsVideoDraftHydrated] = useState(false);
    const [confirmingPresetDeleteId, setConfirmingPresetDeleteId] = useState<string | null>(null);
    const [isConfirmingPresetOverwrite, setIsConfirmingPresetOverwrite] = useState(false);
    const formRef = useRef<HTMLDivElement>(null);
    const imageInputRef = useRef<HTMLInputElement>(null);
    const sourceImagePromptCacheRef = useRef<{ key: string; prompt: string } | null>(null);
    const galleryReferenceScrollRef = useRef<HTMLDivElement>(null);
    const galleryReferenceLoadingPagesRef = useRef<Set<string>>(new Set());
    const galleryReferenceGenerationRef = useRef(0);
    const lastSavedVideoDraftJsonRef = useRef<string | null>(null);
    const latestVideoDraftRef = useRef<{
        modelId: string;
        draft: {
            prompt: string;
            addPrompt: boolean;
            showAdvanced: boolean;
            randomizeSeed: boolean;
            parameterValues: Record<string, any>;
            imagePreviewUrl: string;
            videoPreviewUrl: string;
            selectedPresetId: string;
        };
    } | null>(null);

    // LoRA state
    const [showLoRADialog, setShowLoRADialog] = useState(false);
    const [availableLoras, setAvailableLoras] = useState<LoRAFile[]>([]);
    const [isLoadingLoras, setIsLoadingLoras] = useState(false);
    const [loraHigh1Weight, setLoraHigh1Weight] = useState<number | string>(0.8);
    const hasRestoredDraftRef = useRef(false);
    const isApplyingDraftModelRef = useRef(false);
    const hydratedModelRef = useRef<string | null>(null);
    const draftRestoreGenerationRef = useRef(0);
    const hasUserEditedDuringDraftRestoreRef = useRef(false);
    const [loraLow1Weight, setLoraLow1Weight] = useState<number | string>(0.8);
    const [loraHigh2Weight, setLoraHigh2Weight] = useState<number | string>(0.8);
    const [loraLow2Weight, setLoraLow2Weight] = useState<number | string>(0.8);
    const [loraHigh3Weight, setLoraHigh3Weight] = useState<number | string>(0.8);
    const [loraLow3Weight, setLoraLow3Weight] = useState<number | string>(0.8);
    const [loraHigh4Weight, setLoraHigh4Weight] = useState<number | string>(0.8);
    const [loraLow4Weight, setLoraLow4Weight] = useState<number | string>(0.8);

    const getWanLoraWeight = (values: Record<string, any>, key: string, fallback = 0.8) => {
        const value = values[key];
        return value === undefined || value === null || value === '' ? fallback : value;
    };

    const supportsWanVideoModel = (modelId: string) => ['wan22', 'wan22-t2v'].includes(modelId);
    const supportsWanLoraPairsForModel = supportsWanVideoModel;
    const supportsWanRandomSeedForModel = (modelId: string) => supportsWanVideoModel(modelId) || modelId === 'ltx25';

    const buildDefaultVideoParameterValues = (modelId: string) => {
        const model = getModelById(modelId);
        const initialValues: Record<string, any> = {};
        model?.parameters.forEach(param => {
            if (param.default !== undefined) {
                initialValues[param.name] = param.default;
            }
        });
        return initialValues;
    };

    const mergeVideoParameterValues = (modelId: string, values?: Record<string, any> | null) => ({
        ...buildDefaultVideoParameterValues(modelId),
        ...((values && typeof values === 'object') ? values : {}),
    });

    const getParameterValuesWithWanLoraWeights = (values: Record<string, any>, modelId = videoSelectedModel) => {
        if (!supportsWanLoraPairsForModel(modelId)) return values;

        return {
            ...values,
            lora_high_1_weight: values.lora_high_1_weight ?? loraHigh1Weight,
            lora_low_1_weight: values.lora_low_1_weight ?? loraLow1Weight,
            lora_high_2_weight: values.lora_high_2_weight ?? loraHigh2Weight,
            lora_low_2_weight: values.lora_low_2_weight ?? loraLow2Weight,
            lora_high_3_weight: values.lora_high_3_weight ?? loraHigh3Weight,
            lora_low_3_weight: values.lora_low_3_weight ?? loraLow3Weight,
            lora_high_4_weight: values.lora_high_4_weight ?? loraHigh4Weight,
            lora_low_4_weight: values.lora_low_4_weight ?? loraLow4Weight,
        };
    };

    const getVideoParameterSnapshot = (modelId: string, values: Record<string, any>) => (
        getParameterValuesWithWanLoraWeights(mergeVideoParameterValues(modelId, values), modelId)
    );

    const saveVideoDraftParameterChange = (nextParameterValues: Record<string, any>) => {
        if (!hasRestoredDraftRef.current || !isVideoDraftHydrated) return;
        const modelId = videoSelectedModel || DEFAULT_VIDEO_MODEL;
        const draft = {
            prompt,
            addPrompt,
            showAdvanced,
            randomizeSeed,
            parameterValues: getVideoParameterSnapshot(modelId, nextParameterValues),
            imagePreviewUrl,
            videoPreviewUrl,
            selectedPresetId,
        };
        setWorkflowActiveModel('video', modelId);
        saveWorkflowDraft('video', modelId, draft);
        latestVideoDraftRef.current = { modelId, draft };
        lastSavedVideoDraftJsonRef.current = JSON.stringify(draft);
    };

    const updateVideoParameterValues = (updater: (prev: Record<string, any>) => Record<string, any>) => {
        markVideoDraftUserEdit();
        setParameterValues(prev => {
            const nextParameterValues = updater(prev);
            saveVideoDraftParameterChange(nextParameterValues);
            return nextParameterValues;
        });
    };

    const handleWanLoraWeightChange = (paramName: string, weight: string, setter: React.Dispatch<React.SetStateAction<number | string>>) => {
        setter(weight);
        updateVideoParameterValues(prev => ({
            ...prev,
            [paramName]: weight,
        }));
    };

    const getWanLoraWeightSubmitError = () => {
        if (!supportsWanLoraPairsForModel(currentModel.id)) return null;

        const pairs = [
            { highPath: parameterValues.lora_high_1, lowPath: parameterValues.lora_low_1, highWeight: loraHigh1Weight, lowWeight: loraLow1Weight },
            { highPath: parameterValues.lora_high_2, lowPath: parameterValues.lora_low_2, highWeight: loraHigh2Weight, lowWeight: loraLow2Weight },
            { highPath: parameterValues.lora_high_3, lowPath: parameterValues.lora_low_3, highWeight: loraHigh3Weight, lowWeight: loraLow3Weight },
            { highPath: parameterValues.lora_high_4, lowPath: parameterValues.lora_low_4, highWeight: loraHigh4Weight, lowWeight: loraLow4Weight },
        ];

        for (const pair of pairs) {
            if (!String(pair.highPath ?? '').trim() && !String(pair.lowPath ?? '').trim()) continue;
            const highError = getLoraWeightInputError(pair.highWeight);
            if (highError) return highError;
            const lowError = getLoraWeightInputError(pair.lowWeight);
            if (lowError) return lowError;
        }

        return null;
    };

    const markVideoDraftUserEdit = useCallback(() => {
        if (!isVideoDraftHydrated) {
            hasUserEditedDuringDraftRestoreRef.current = true;
        }
    }, [isVideoDraftHydrated]);

    useEffect(() => {
        if (typeof window === 'undefined') return;
        const mediaQuery = window.matchMedia('(max-width: 767px)');
        const updateLayout = () => {
            const isPhone = mediaQuery.matches;
            setIsPhoneLayout(isPhone);
            if (isPhone) {
                setShowAdvanced(false);
            }
        };
        updateLayout();
        if (typeof mediaQuery.addEventListener === 'function') {
            mediaQuery.addEventListener('change', updateLayout);
            return () => mediaQuery.removeEventListener('change', updateLayout);
        }

        mediaQuery.addListener(updateLayout);
        return () => mediaQuery.removeListener(updateLayout);
    }, []);

    const videoModels = getModelsByType('video');
    const DEFAULT_VIDEO_MODEL = videoModels[0]?.id || 'wan22';
    const PROMPT_HELPER_INSTRUCTION_STORAGE_KEY = 'engui:video-prompt-helper:instruction';
    const PROMPT_HELPER_EMPTY_PROMPT_STORAGE_KEY = 'engui:video-prompt-helper:empty-prompt';
    const WAN22_DEFAULT_FPS = 16;

    const dataUrlToFile = async (dataUrl: string, filename: string, fallbackType = 'application/octet-stream') => {
        const response = await fetch(dataUrl);
        const blob = await response.blob();
        return new File([blob], filename, { type: blob.type || fallbackType });
    };

    const buildGalleryReferenceFileName = (asset: GalleryReferenceAsset, blob: Blob) => {
        const urlFileName = asset.originalUrl.split('?')[0]?.split('/').filter(Boolean).pop() || '';
        const extensionFromUrl = urlFileName.includes('.') ? urlFileName.split('.').pop() : '';
        const extensionFromMime = blob.type === 'image/jpeg' ? 'jpg' : blob.type === 'image/webp' ? 'webp' : blob.type === 'image/png' ? 'png' : '';
        const extension = extensionFromUrl || extensionFromMime || 'png';
        return `gallery-${asset.id}.${extension}`;
    };

    const readFileAsDataUrl = async (file: File) => {
        return await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => {
                if (typeof reader.result === 'string') {
                    resolve(reader.result);
                } else {
                    reject(new Error('Failed to read source image as data URL'));
                }
            };
            reader.onerror = () => reject(new Error('Failed to read source image file'));
            reader.readAsDataURL(file);
        });
    };

    const buildImageAwareVideoInstruction = (instruction: string, sourceImagePrompt: string) => [
        instruction,
        '',
        'Source image context for WAN2.2 image-to-video prompting:',
        sourceImagePrompt,
        '',
        'Use the source image context as the visual starting point and identity reference. Keep the subject, identity cues, outfit, overall framing, lighting, background, and camera angle continuous by default. Treat explicit user requests for action, pose, body movement, expression, or camera change as intentional direction. Make that requested movement the primary motion beat, with the source pose as the opening position and natural body movement, gesture, expression, and secondary motion carrying the clip forward. Transform short abstract action phrases into concrete observable choreography: describe body parts, movement direction, weight transfer, rhythm, hands or arms, head direction, expression, and how the motion starts and finishes. For dance prompts, spell out hips, torso, shoulders, hands, step rhythm, and confident camera-facing expression with tasteful physical specificity. Return only the final video prompt.',
    ].join('\n');

    useEffect(() => {
        sourceImagePromptCacheRef.current = null;
    }, [imageFile]);

    useEffect(() => {
        const modelId = getWorkflowActiveModel('video') || DEFAULT_VIDEO_MODEL;
        isApplyingDraftModelRef.current = true;
        setIsVideoDraftHydrated(false);
        setVideoSelectedModel(modelId);
        setSelectedModel(modelId);
        hasRestoredDraftRef.current = true;
    }, [DEFAULT_VIDEO_MODEL, setSelectedModel]);

    useEffect(() => {
        const restoreDraft = async () => {
            if (!hasRestoredDraftRef.current || !videoSelectedModel || hydratedModelRef.current === videoSelectedModel) return;
            const restoreGeneration = draftRestoreGenerationRef.current + 1;
            draftRestoreGenerationRef.current = restoreGeneration;
            hasUserEditedDuringDraftRestoreRef.current = false;
            hydratedModelRef.current = videoSelectedModel;
            setIsVideoDraftHydrated(false);
            try {
                const draft = getWorkflowDraft<{
                    prompt?: string;
                    addPrompt?: boolean;
                    showAdvanced?: boolean;
                    randomizeSeed?: boolean;
                    parameterValues?: Record<string, any>;
                    imagePreviewUrl?: string;
                    videoPreviewUrl?: string;
                    selectedPresetId?: string;
                }>('video', videoSelectedModel);
                const restoredParameterValues = mergeVideoParameterValues(
                    videoSelectedModel,
                    draft?.parameterValues && typeof draft.parameterValues === 'object' ? draft.parameterValues : {},
                );
                const restoredImagePreviewUrl = typeof draft?.imagePreviewUrl === 'string' ? draft.imagePreviewUrl : '';
                const restoredVideoPreviewUrl = typeof draft?.videoPreviewUrl === 'string' ? draft.videoPreviewUrl : '';
                let restoredImageFile: File | null = null;
                let restoredVideoFile: File | null = null;
                if (typeof draft?.imagePreviewUrl === 'string' && draft.imagePreviewUrl.startsWith('data:')) {
                    restoredImageFile = await dataUrlToFile(draft.imagePreviewUrl, 'video-image-input');
                } else if (typeof draft?.imagePreviewUrl === 'string' && draft.imagePreviewUrl) {
                    restoredImageFile = await loadFileFromPath(draft.imagePreviewUrl);
                }
                if (typeof draft?.videoPreviewUrl === 'string' && draft.videoPreviewUrl.startsWith('data:')) {
                    restoredVideoFile = await dataUrlToFile(draft.videoPreviewUrl, 'video-input');
                } else if (typeof draft?.videoPreviewUrl === 'string' && draft.videoPreviewUrl) {
                    restoredVideoFile = await loadFileFromPath(draft.videoPreviewUrl);
                }

                if (
                    draftRestoreGenerationRef.current !== restoreGeneration
                    || hasUserEditedDuringDraftRestoreRef.current
                ) {
                    return;
                }

                setPrompt(typeof draft?.prompt === 'string' ? draft.prompt : '');
                setAddPrompt(draft?.addPrompt === true);
                setShowAdvanced(typeof draft?.showAdvanced === 'boolean' ? draft.showAdvanced : false);
                setRandomizeSeed(draft?.randomizeSeed === true);
                setSelectedPresetId(typeof draft?.selectedPresetId === 'string' ? draft.selectedPresetId : '');
                setParameterValues(restoredParameterValues);
                setLoraHigh1Weight(getWanLoraWeight(restoredParameterValues, 'lora_high_1_weight'));
                setLoraLow1Weight(getWanLoraWeight(restoredParameterValues, 'lora_low_1_weight'));
                setLoraHigh2Weight(getWanLoraWeight(restoredParameterValues, 'lora_high_2_weight'));
                setLoraLow2Weight(getWanLoraWeight(restoredParameterValues, 'lora_low_2_weight'));
                setLoraHigh3Weight(getWanLoraWeight(restoredParameterValues, 'lora_high_3_weight'));
                setLoraLow3Weight(getWanLoraWeight(restoredParameterValues, 'lora_low_3_weight'));
                setLoraHigh4Weight(getWanLoraWeight(restoredParameterValues, 'lora_high_4_weight'));
                setLoraLow4Weight(getWanLoraWeight(restoredParameterValues, 'lora_low_4_weight'));
                setImageFile(restoredImageFile);
                setVideoFile(restoredVideoFile);
                setImagePreviewUrl(restoredImagePreviewUrl);
                setVideoPreviewUrl(restoredVideoPreviewUrl);
            } catch (error) {
                console.warn('Failed to restore video draft', error);
            } finally {
                setIsVideoDraftHydrated(true);
            }
        };
        void restoreDraft();
    }, [videoSelectedModel]);

    useEffect(() => {
        if (!hasRestoredDraftRef.current || !isVideoDraftHydrated) return;
        const modelId = videoSelectedModel || DEFAULT_VIDEO_MODEL;
        const draft = {
            prompt,
            addPrompt,
            showAdvanced,
            randomizeSeed,
            parameterValues: getVideoParameterSnapshot(modelId, parameterValues),
            imagePreviewUrl,
            videoPreviewUrl,
            selectedPresetId,
        };
        setWorkflowActiveModel('video', modelId);
        saveWorkflowDraft('video', modelId, draft);
        lastSavedVideoDraftJsonRef.current = JSON.stringify(draft);
    }, [
        DEFAULT_VIDEO_MODEL,
        imagePreviewUrl,
        isVideoDraftHydrated,
        loraHigh1Weight,
        loraHigh2Weight,
        loraHigh3Weight,
        loraHigh4Weight,
        loraLow1Weight,
        loraLow2Weight,
        loraLow3Weight,
        loraLow4Weight,
        parameterValues,
        addPrompt,
        prompt,
        randomizeSeed,
        selectedPresetId,
        showAdvanced,
        videoPreviewUrl,
        videoSelectedModel,
    ]);

    useEffect(() => {
        try {
            const storedInstruction = workspaceStorage()?.getItem(PROMPT_HELPER_INSTRUCTION_STORAGE_KEY);
            if (typeof storedInstruction === 'string') {
                setPromptHelperInstruction(storedInstruction);
            }
            const storedEmptyPrompt = workspaceStorage()?.getItem(PROMPT_HELPER_EMPTY_PROMPT_STORAGE_KEY);
            if (storedEmptyPrompt !== null) {
                setPromptHelperEmptyPrompt(storedEmptyPrompt === 'true');
            }
        } catch (error) {
            console.warn('Failed to restore video prompt helper preferences', error);
        }
    }, []);

    useEffect(() => {
        let cancelled = false;

        const loadPresets = async () => {
            setHasLoadedVideoPresets(false);
            const localPresets = loadVideoCreatePresets();
            if (!activeWorkspaceId) {
                setVideoPresets(localPresets);
                setHasLoadedVideoPresets(true);
                return;
            }

            setIsSyncingVideoPresets(true);
            try {
                const serverPresets = localPresets.length > 0
                    ? await syncVideoCreatePresets({ workspaceId: activeWorkspaceId, presets: localPresets })
                    : await fetchVideoCreatePresets({ workspaceId: activeWorkspaceId });
                if (cancelled) return;
                setVideoPresets(serverPresets);
                if (localPresets.length > 0) {
                    clearLocalVideoCreatePresets();
                }
            } catch (error) {
                console.warn('Failed to load server video presets', error);
                if (!cancelled) {
                    setVideoPresets(localPresets);
                }
            } finally {
                if (!cancelled) {
                    setHasLoadedVideoPresets(true);
                    setIsSyncingVideoPresets(false);
                }
            }
        };

        void loadPresets();
        return () => {
            cancelled = true;
        };
    }, [activeWorkspaceId]);

    useEffect(() => {
        try {
            if (promptHelperInstruction.trim()) {
                workspaceStorage()?.setItem(PROMPT_HELPER_INSTRUCTION_STORAGE_KEY, promptHelperInstruction);
            } else {
                workspaceStorage()?.removeItem(PROMPT_HELPER_INSTRUCTION_STORAGE_KEY);
            }
        } catch (error) {
            console.warn('Failed to persist video prompt helper instruction', error);
        }
    }, [promptHelperInstruction]);

    useEffect(() => {
        try {
            workspaceStorage()?.setItem(PROMPT_HELPER_EMPTY_PROMPT_STORAGE_KEY, promptHelperEmptyPrompt ? 'true' : 'false');
        } catch (error) {
            console.warn('Failed to persist video prompt helper Empty prompt preference', error);
        }
    }, [promptHelperEmptyPrompt]);

    // Initialize selected model if not set
    useEffect(() => {
        if (!hasRestoredDraftRef.current) return;
        const isVideoModel = videoModels.some(m => m.id === videoSelectedModel);
        if (!videoSelectedModel || !isVideoModel) {
            if (videoModels.length > 0) {
                setVideoSelectedModel(videoModels[0].id);
            }
        }
    }, [videoModels, videoSelectedModel]);

    useEffect(() => {
        if (!videoSelectedModel) return;
        setSelectedModel(videoSelectedModel);
    }, [setSelectedModel, videoSelectedModel]);

    const currentModel = getModelById(videoSelectedModel || '') || videoModels[0];
    const promptWildcardSelections = useMemo(
        () => normalizePromptWildcardSelections(parameterValues.promptWildcardSelections),
        [parameterValues.promptWildcardSelections],
    );
    const setPromptWildcardSelections = useCallback((selections: PromptWildcardSelectionMap) => {
        markVideoDraftUserEdit();
        setParameterValues((prev) => ({ ...prev, promptWildcardSelections: selections }));
    }, [markVideoDraftUserEdit]);
    const currentModelPresets = videoPresets.filter((preset) => preset.modelId === currentModel?.id);
    const selectedPreset = currentModelPresets.find((preset) => preset.id === selectedPresetId) || null;
    const promptHelperProvider = settings.promptHelper?.provider || 'disabled';
    const isPromptHelperConfigured = promptHelperProvider === 'local'
        && !!settings.promptHelper?.local?.baseUrl?.trim()
        && !!settings.promptHelper?.local?.model?.trim();
    const isWanPromptHelperVisible = ['wan22', 'wan22-t2v'].includes(currentModel?.id || '') && currentModel.inputs.includes('text');
    const negativePromptParameterName = currentModel?.parameters.find(
        (param) => param.name === 'negativePrompt' || param.name === 'negative_prompt'
    )?.name;
    const currentNegativePrompt = negativePromptParameterName
        ? String(parameterValues[negativePromptParameterName] ?? currentModel?.parameters.find((param) => param.name === negativePromptParameterName)?.default ?? '')
        : '';
    const widthParameter = currentModel?.parameters.find((param) => param.name === 'width');
    const heightParameter = currentModel?.parameters.find((param) => param.name === 'height');
    const frameCountParameter = currentModel?.parameters.find((param) => param.name === 'length' || param.name === 'frameCount' || param.name === 'frames');
    const fpsParameter = currentModel?.parameters.find((param) => param.name === 'fps' || param.name === 'frame_rate' || param.name === 'targetFps');
    const currentWidth = widthParameter ? Number(parameterValues[widthParameter.name] ?? widthParameter.default) : undefined;
    const currentHeight = heightParameter ? Number(parameterValues[heightParameter.name] ?? heightParameter.default) : undefined;
    const currentFrameCount = frameCountParameter ? Number(parameterValues[frameCountParameter.name] ?? frameCountParameter.default) : undefined;
    const currentFps = fpsParameter ? Number(parameterValues[fpsParameter.name] ?? fpsParameter.default) : ['wan22', 'wan22-t2v'].includes(currentModel?.id || '') ? WAN22_DEFAULT_FPS : undefined;
    const currentDurationSeconds = Number.isFinite(currentFrameCount) && Number.isFinite(currentFps) && Number(currentFps) > 0
        ? Number((Number(currentFrameCount) / Number(currentFps)).toFixed(2))
        : undefined;
    const isWanAnimateModel = currentModel?.id === 'wan-animate';
    const hasImageInput = !!currentModel && isInputVisible(currentModel, 'image', parameterValues);
    const isMobileCreateRoute = pathname?.startsWith('/m/');
    const isDesktopCreateSurface = !isPhoneLayout && !isMobileCreateRoute;
    const galleryReferenceColumnCount = isPhoneLayout ? 2 : 6;
    const galleryReferenceRowSize = isPhoneLayout ? 132 : 116;
    const galleryReferenceRowCount = Math.ceil(galleryReferenceTotalCount / galleryReferenceColumnCount);
    const galleryReferenceItemsByAbsoluteIndex = useMemo(() => {
        const next: Record<number, GalleryReferenceAsset> = {};
        Object.values(galleryReferencePages).forEach((page) => {
            page.assets.forEach((asset, index) => {
                next[page.startIndex + index] = asset;
            });
        });
        return next;
    }, [galleryReferencePages]);
    const galleryReferenceRowVirtualizer = useVirtualizer({
        enabled: isGalleryReferencePickerOpen && !isGalleryReferenceLoading,
        count: galleryReferenceRowCount,
        getScrollElement: () => galleryReferenceScrollRef.current,
        estimateSize: () => galleryReferenceRowSize,
        overscan: 6,
    });
    const galleryReferenceVirtualRows = galleryReferenceRowVirtualizer.getVirtualItems();

    useEffect(() => {
        galleryReferencePositionRef.current = readGalleryReferencePosition(activeWorkspaceId || null);
        setGalleryReferenceTagQuery(galleryReferencePositionRef.current.query);
    }, [activeWorkspaceId]);

    const handleGalleryReferenceSearch = (query: string) => {
        const position = emptyGalleryReferencePosition(query);
        galleryReferencePositionRef.current = position;
        writeGalleryReferencePosition(activeWorkspaceId || null, position);
        setGalleryReferenceTagQuery(position.query);
        // Explicit searches reset the list even when the submitted tags are unchanged.
        setGalleryReferenceSearchRevision((revision) => revision + 1);
    };

    useEffect(() => {
        if (!galleryReferenceRestore || !isGalleryReferencePickerOpen || isGalleryReferenceLoading
            || galleryReferenceRestore.generation !== galleryReferenceGenerationRef.current) return;
        const container = galleryReferenceScrollRef.current;
        if (!container) return;
        container.scrollTop = galleryPositionScrollOffset(galleryReferenceRestore.index,
            galleryReferenceColumnCount, galleryReferenceRowSize, container.clientHeight, galleryReferenceRestore.viewportOffset);
        setGalleryReferenceRestore(null);
    }, [galleryReferenceRestore, isGalleryReferencePickerOpen, isGalleryReferenceLoading, galleryReferenceColumnCount, galleryReferenceRowSize]);


    if (hasRestoredDraftRef.current && isVideoDraftHydrated) {
        const draftModelId = videoSelectedModel || DEFAULT_VIDEO_MODEL;
        latestVideoDraftRef.current = {
            modelId: draftModelId,
            draft: {
                prompt,
                addPrompt,
                showAdvanced,
                randomizeSeed,
                parameterValues: getVideoParameterSnapshot(draftModelId, parameterValues),
                imagePreviewUrl,
                videoPreviewUrl,
                selectedPresetId,
            },
        };
    }

    const mergeGalleryReferencePage = useCallback((data: GalleryReferencePageResponse) => {
        if (!data.pagination) return;
        const pageNumber = data.pagination.page;
        const startIndex = (pageNumber - 1) * data.pagination.limit;
        setGalleryReferencePages((prev) => ({
            ...prev,
            [pageNumber]: {
                page: pageNumber,
                startIndex,
                assets: (data.assets || []).filter((asset) => asset.type === 'image'),
            },
        }));
        setGalleryReferenceTotalCount(data.pagination.totalCount);
    }, []);

    const loadGalleryReferencePage = useCallback(async (
        pageNumber: number,
        options?: { generation?: number; initial?: boolean },
    ) => {
        const generation = options?.generation ?? galleryReferenceGenerationRef.current;
        const pageKey = `${generation}:${pageNumber}`;
        if (!activeWorkspaceId || pageNumber < 1 || generation !== galleryReferenceGenerationRef.current || galleryReferenceLoadingPagesRef.current.has(pageKey)) return;

        galleryReferenceLoadingPagesRef.current.add(pageKey);
        if (options?.initial) {
            setIsGalleryReferenceLoading(true);
        }
        setGalleryReferenceError(null);

        try {
            const search = new URLSearchParams({
                workspaceId: activeWorkspaceId,
                type: 'image',
                bucket: 'all',
                sort: 'newest',
                page: String(pageNumber),
                limit: String(GALLERY_REFERENCE_PAGE_SIZE),
                includeTrashed: 'false',
            });
            if (galleryReferenceTagQuery.trim()) search.set('q', galleryReferenceTagQuery.trim());
            const position = galleryReferencePositionRef.current;
            const focusAssetId = options?.initial && position.query === galleryReferenceTagQuery.trim() ? position.assetId : null;
            if (focusAssetId) search.set('focusAssetId', focusAssetId);
            const response = await fetch(`/api/mobile/visual-gallery?${search.toString()}`, { cache: 'no-store' });
            const data = await response.json() as GalleryReferencePageResponse;
            if (!response.ok || !data.success || !Array.isArray(data.assets) || !data.pagination) {
                throw new Error(data.error || 'Failed to load Gallery images');
            }
            if (generation === galleryReferenceGenerationRef.current) {
                mergeGalleryReferencePage(data);
                if (focusAssetId && data.focus?.assetId === focusAssetId) {
                    if (data.focus.found && Number.isInteger(data.focus.absoluteIndex) && data.focus.absoluteIndex! >= 0 && data.focus.absoluteIndex! < data.pagination.totalCount) {
                        setGalleryReferenceRestore({ generation, index: data.focus.absoluteIndex!, viewportOffset: position.viewportOffset });
                    } else if (!data.focus.found) {
                        // A deleted or no-longer-matching image returns to the first results.
                        galleryReferencePositionRef.current = emptyGalleryReferencePosition(galleryReferenceTagQuery);
                        writeGalleryReferencePosition(activeWorkspaceId, galleryReferencePositionRef.current);
                    }
                }
            }
        } catch (error) {
            if (generation === galleryReferenceGenerationRef.current) {
                setGalleryReferenceError(error instanceof Error ? error.message : 'Failed to load Gallery images');
            }
        } finally {
            galleryReferenceLoadingPagesRef.current.delete(pageKey);
            if (options?.initial && (generation === galleryReferenceGenerationRef.current)) {
                setIsGalleryReferenceLoading(false);
            }
        }
    }, [activeWorkspaceId, galleryReferenceTagQuery, mergeGalleryReferencePage]);

    useEffect(() => {
        if (!isGalleryReferencePickerOpen || !hasImageInput) return;

        const generation = galleryReferenceGenerationRef.current + 1;
        galleryReferenceGenerationRef.current = generation;
        galleryReferenceLoadingPagesRef.current.clear();
        setGalleryReferencePages({});
        setGalleryReferenceTotalCount(0);
        setIsGalleryReferenceLoading(true);
        setGalleryReferenceRestore(null);
        if (galleryReferenceScrollRef.current) galleryReferenceScrollRef.current.scrollTop = 0;
        const timeout = window.setTimeout(async () => {
            if (!activeWorkspaceId) {
                setGalleryReferencePages({});
                setGalleryReferenceTotalCount(0);
                setGalleryReferenceError('Select a workspace before choosing from Gallery.');
                setIsGalleryReferenceLoading(false);
                return;
            }

            setGalleryReferencePages({});
            setGalleryReferenceTotalCount(0);
            setGalleryReferenceError(null);
            void loadGalleryReferencePage(1, { generation, initial: true });
        }, 180);

        return () => {
            window.clearTimeout(timeout);
            if (galleryReferenceGenerationRef.current === generation) galleryReferenceGenerationRef.current += 1;
        };
    }, [activeWorkspaceId, currentModel?.id, hasImageInput, galleryReferenceTagQuery, galleryReferenceSearchRevision, isGalleryReferencePickerOpen, loadGalleryReferencePage]);

    useEffect(() => {
        if (!isGalleryReferencePickerOpen || isGalleryReferenceLoading || galleryReferenceRestore || galleryReferenceVirtualRows.length === 0 || galleryReferenceTotalCount === 0) return;

        const firstRow = galleryReferenceVirtualRows[0]?.index ?? 0;
        const lastRow = galleryReferenceVirtualRows[galleryReferenceVirtualRows.length - 1]?.index ?? firstRow;
        const startIndex = Math.max(0, firstRow * galleryReferenceColumnCount - galleryReferenceColumnCount * 6);
        const endIndex = Math.min(
            galleryReferenceTotalCount - 1,
            ((lastRow + 1) * galleryReferenceColumnCount) + galleryReferenceColumnCount * 6,
        );
        const firstPage = Math.floor(startIndex / GALLERY_REFERENCE_PAGE_SIZE) + 1;
        const lastPage = Math.floor(endIndex / GALLERY_REFERENCE_PAGE_SIZE) + 1;

        for (let page = firstPage; page <= lastPage; page += 1) {
            if (!galleryReferencePages[page]) {
                void loadGalleryReferencePage(page, { generation: galleryReferenceGenerationRef.current });
            }
        }
    }, [
        galleryReferenceColumnCount,
        galleryReferencePages,
        galleryReferenceTotalCount,
        galleryReferenceVirtualRows,
        galleryReferenceRestore,
        isGalleryReferenceLoading,
        isGalleryReferencePickerOpen,
        loadGalleryReferencePage,
    ]);

    useEffect(() => {
        if (shouldClearMissingVideoCreatePresetSelection({
            selectedPresetId,
            presets: videoPresets,
            presetsHydrated: hasLoadedVideoPresets,
        })) {
            setSelectedPresetId('');
        }
    }, [hasLoadedVideoPresets, selectedPresetId, videoPresets]);

    useEffect(() => {
        return () => {
            const latestDraft = latestVideoDraftRef.current;
            if (!latestDraft) return;
            // A reuse handoff may already have selected a different model.
            // Do not let the outgoing form overwrite that selection on unmount.
            if (getWorkflowActiveModel('video') !== latestDraft.modelId) return;
            const currentStoredDraft = getWorkflowDraft('video', latestDraft.modelId);
            if (
                lastSavedVideoDraftJsonRef.current !== null
                && JSON.stringify(currentStoredDraft || null) !== lastSavedVideoDraftJsonRef.current
            ) {
                return;
            }
            setWorkflowActiveModel('video', latestDraft.modelId);
            saveWorkflowDraft('video', latestDraft.modelId, latestDraft.draft);
        };
    }, []);

    const isSubmitShortcut = (event: KeyboardEvent | React.KeyboardEvent) => {
        return (event.ctrlKey || event.metaKey) && event.key === 'Enter';
    };

    const openPromptEditor = () => {
        if (!isDesktopCreateSurface || isPromptHelperLoading) {
            return;
        }
        setPromptEditorDraft(prompt);
        setPromptEditorWildcardSelections(promptWildcardSelections);
        setIsPromptEditorOpen(true);
    };

    const savePromptEditor = () => {
        setPrompt(promptEditorDraft);
        setPromptWildcardSelections(promptEditorWildcardSelections);
        setIsPromptEditorOpen(false);
    };

    const submitPromptHelper = async ({
        instructionOverride,
        openOnError = false,
        closeOnSuccess = true,
        animatePromptOnSuccess = false,
    }: {
        instructionOverride?: string;
        openOnError?: boolean;
        closeOnSuccess?: boolean;
        animatePromptOnSuccess?: boolean;
    } = {}) => {
        const instruction = (instructionOverride ?? promptHelperInstruction).trim();

        if (!instruction || isPromptHelperLoading || !isWanPromptHelperVisible) {
            return;
        }

        setPromptHelperError(null);
        setPromptHelperDebug(null);
        setIsPromptHelperLoading(true);

        try {
            const promptForHelper = promptHelperEmptyPrompt ? '' : prompt;
            if (promptHelperEmptyPrompt && prompt) {
                setPrompt('');
            }

            let promptHelperInstruction = instruction;

            if (currentModel.id === 'wan22' && imageFile) {
                const cacheKey = await buildVideoSourcePromptCacheKey(imageFile, currentModel.id);
                let sourceImagePrompt = sourceImagePromptCacheRef.current?.key === cacheKey.key
                    ? sourceImagePromptCacheRef.current.prompt
                    : readVideoSourcePromptCache(cacheKey.key, cacheKey.workspaceId) || '';

                if (!sourceImagePrompt) {
                    const imageDataUrl = await readFileAsDataUrl(imageFile);
                    sourceImagePrompt = await extractImagePromptFromDataUrl({
                        imageDataUrl,
                        modelId: currentModel.id,
                        instruction: 'Describe the source image for WAN2.2 image-to-video prompting. Focus on subject, identity cues, outfit, pose, framing, lighting, background, and camera angle. Keep it factual and concise.',
                    }).catch((error) => {
                        throw new Error(`Could not analyze source image: ${error instanceof Error ? error.message : 'Vision Prompt Helper request failed'}`);
                    });
                    writeVideoSourcePromptCache({
                        ...cacheKey,
                        prompt: sourceImagePrompt,
                        fileName: imageFile.name,
                        fileSize: imageFile.size,
                        fileType: imageFile.type,
                    });
                }
                sourceImagePromptCacheRef.current = { key: cacheKey.key, prompt: sourceImagePrompt };

                promptHelperInstruction = buildImageAwareVideoInstruction(instruction, sourceImagePrompt);
            }

            const data = await requestImagePromptImprovement({
                prompt: promptForHelper,
                negativePrompt: currentNegativePrompt,
                instruction: promptHelperInstruction,
                modelId: currentModel.id,
                helperProfile: 'wan22-video',
                width: Number.isFinite(currentWidth) ? currentWidth : undefined,
                height: Number.isFinite(currentHeight) ? currentHeight : undefined,
                frameCount: Number.isFinite(currentFrameCount) ? currentFrameCount : undefined,
                durationSeconds: Number.isFinite(currentDurationSeconds) ? currentDurationSeconds : undefined,
                fps: Number.isFinite(currentFps) ? currentFps : undefined,
            });

            setPrompt(data.improvedPrompt);

            if (promptHelperChangeNegative && negativePromptParameterName && typeof data.improvedNegativePrompt === 'string') {
                setParameterValues((prev) => ({
                    ...prev,
                    [negativePromptParameterName]: data.improvedNegativePrompt,
                }));
            }

            if (animatePromptOnSuccess) {
                setIsPromptHelperQuickAnimating(true);
                window.setTimeout(() => setIsPromptHelperQuickAnimating(false), 1200);
            }

            setPromptHelperError(null);
            setPromptHelperDebug(null);
            if (closeOnSuccess) {
                setIsPromptHelperOpen(false);
            }
        } catch (error) {
            setPromptHelperError(error instanceof Error ? error.message : 'Prompt Helper request failed');
            const debug = (error as Error & { debug?: { content?: string; reasoningContent?: string } }).debug;
            setPromptHelperDebug(debug || null);
            if (openOnError) {
                setIsPromptHelperOpen(true);
            }
        } finally {
            setIsPromptHelperLoading(false);
        }
    };

    const runSavedPromptHelperInstruction = async () => {
        if (!promptHelperInstruction.trim() || isPromptHelperLoading || !isWanPromptHelperVisible) {
            return;
        }

        await submitPromptHelper({
            instructionOverride: promptHelperInstruction,
            openOnError: true,
            closeOnSuccess: false,
            animatePromptOnSuccess: true,
        });
    };

    const openPresetNameDialog = () => {
        if (!currentModel) return;
        setPresetNameDraft('');
        setIsPresetNameDialogOpen(true);
        setIsConfirmingPresetOverwrite(false);
    };

    const saveCurrentPreset = async () => {
        if (!currentModel || !presetNameDraft.trim()) return;
        const preset = createVideoCreatePreset({
            modelId: currentModel.id,
            name: presetNameDraft,
            snapshot: {
                prompt,
                showAdvanced,
                randomizeSeed,
                parameterValues: sanitizeVideoPresetParameterValues(getVideoParameterSnapshot(currentModel.id, parameterValues)),
            },
        });
        setIsSyncingVideoPresets(true);
        try {
            const nextPresets = activeWorkspaceId
                ? await saveServerVideoCreatePreset({ workspaceId: activeWorkspaceId, preset })
                : upsertVideoCreatePreset(preset, videoPresets);
            setVideoPresets(nextPresets);
            setSelectedPresetId(preset.id);
            setConfirmingPresetDeleteId(null);
            setIsConfirmingPresetOverwrite(false);
            setIsPresetNameDialogOpen(false);
            setPresetNameDraft('');
        } catch (error) {
            console.error('Failed to save video preset:', error);
            setMessage({ type: 'error', text: 'Failed to save preset' });
        } finally {
            setIsSyncingVideoPresets(false);
        }
    };

    const overwriteSelectedPresetWithInlineConfirm = async () => {
        if (!selectedPreset) return;
        if (!isConfirmingPresetOverwrite) {
            setIsConfirmingPresetOverwrite(true);
            setConfirmingPresetDeleteId(null);
            return;
        }

        const preset = updateVideoCreatePresetSnapshot({
            preset: selectedPreset,
            snapshot: {
                prompt,
                showAdvanced,
                randomizeSeed,
                parameterValues: sanitizeVideoPresetParameterValues(getVideoParameterSnapshot(currentModel.id, parameterValues)),
            },
        });
        setIsSyncingVideoPresets(true);
        try {
            const nextPresets = activeWorkspaceId
                ? await saveServerVideoCreatePreset({ workspaceId: activeWorkspaceId, preset })
                : upsertVideoCreatePreset(preset, videoPresets);
            setVideoPresets(nextPresets);
            setSelectedPresetId(preset.id);
            setIsConfirmingPresetOverwrite(false);
            setConfirmingPresetDeleteId(null);
        } catch (error) {
            console.error('Failed to update video preset:', error);
            setMessage({ type: 'error', text: 'Failed to update preset' });
        } finally {
            setIsSyncingVideoPresets(false);
        }
    };

    const applyVideoPreset = (preset: VideoCreatePreset) => {
        setPrompt(preset.prompt || '');
        setShowAdvanced(preset.showAdvanced === true);
        setRandomizeSeed(preset.randomizeSeed === true);
        const nextParameterValues = applyVideoPresetParameterValues({
            presetParameterValues: preset.parameterValues,
            currentParameterValues: parameterValues,
        });
        setParameterValues(nextParameterValues);
        setLoraHigh1Weight(getWanLoraWeight(nextParameterValues, 'lora_high_1_weight'));
        setLoraLow1Weight(getWanLoraWeight(nextParameterValues, 'lora_low_1_weight'));
        setLoraHigh2Weight(getWanLoraWeight(nextParameterValues, 'lora_high_2_weight'));
        setLoraLow2Weight(getWanLoraWeight(nextParameterValues, 'lora_low_2_weight'));
        setLoraHigh3Weight(getWanLoraWeight(nextParameterValues, 'lora_high_3_weight'));
        setLoraLow3Weight(getWanLoraWeight(nextParameterValues, 'lora_low_3_weight'));
        setLoraHigh4Weight(getWanLoraWeight(nextParameterValues, 'lora_high_4_weight'));
        setLoraLow4Weight(getWanLoraWeight(nextParameterValues, 'lora_low_4_weight'));
        setSelectedPresetId(preset.id);
        setConfirmingPresetDeleteId(null);
        setIsConfirmingPresetOverwrite(false);
        setIsPresetSelectorOpen(false);
    };

    const deletePresetWithInlineConfirm = async (presetId: string) => {
        if (confirmingPresetDeleteId !== presetId) {
            setConfirmingPresetDeleteId(presetId);
            return;
        }

        setIsSyncingVideoPresets(true);
        try {
            const nextPresets = activeWorkspaceId
                ? await deleteServerVideoCreatePreset({ workspaceId: activeWorkspaceId, presetId })
                : deleteVideoCreatePreset(presetId, videoPresets);
            setVideoPresets(nextPresets);
            if (selectedPresetId === presetId) {
                setSelectedPresetId('');
                setIsConfirmingPresetOverwrite(false);
            }
            setConfirmingPresetDeleteId(null);
        } catch (error) {
            console.error('Failed to delete video preset:', error);
            setMessage({ type: 'error', text: 'Failed to delete preset' });
        } finally {
            setIsSyncingVideoPresets(false);
        }
    };

    // Check if current model has LoRA parameters
    const hasLoRAParameter = (model: typeof currentModel) => {
        return model?.parameters.some(param => param.type === 'lora-selector');
    };

    // Ignore catalog responses from a previously selected model/workspace.
    const loraRequestGenerationRef = useRef(0);
    // Fetch available LoRAs
    const fetchAvailableLoras = async () => {
        const requestGeneration = ++loraRequestGenerationRef.current;
        if (!activeWorkspaceId) return;

        if (currentModel?.id === 'ltx25') {
            setAvailableLoras(LTX25_SELECTOR_FILES);
            setIsLoadingLoras(false);
            setParameterValues(prev => sanitizeHydratedLoraParameterValues('ltx25', prev, LTX25_SELECTOR_FILES.map(lora => lora.s3Path)).parameterValues || {});
            return;
        }
        setIsLoadingLoras(true);
        try {
            const response = await fetch(`/api/lora?workspaceId=${activeWorkspaceId}`);
            const data = await response.json();
            if (requestGeneration !== loraRequestGenerationRef.current) return;

            if (data.success && data.loras) {
                const nextLoras = currentModel
                    ? filterLorasForModel(data.loras, currentModel.id)
                    : data.loras;
                setAvailableLoras(nextLoras);
                if (currentModel && hasLoRAParameter(currentModel)) {
                    const availableLoraPaths = nextLoras.map((lora: LoRAFile) => lora.s3Path);
                    setParameterValues((prev) => {
                        const sanitized = sanitizeHydratedLoraParameterValues(
                            currentModel.id,
                            prev,
                            availableLoraPaths,
                        );
                        return sanitized.changed ? sanitized.parameterValues || {} : prev;
                    });
                }
            } else {
                console.error('Failed to fetch LoRAs:', data.error);
                setAvailableLoras([]);
            }
        } catch (error) {
            if (requestGeneration !== loraRequestGenerationRef.current) return;
            console.error('Error fetching LoRAs:', error);
            setAvailableLoras([]);
        } finally {
            if (requestGeneration === loraRequestGenerationRef.current) setIsLoadingLoras(false);
        }
    };

    // Initialize parameter values with defaults
    useEffect(() => {
        if (!currentModel) return;
        const initialValues: Record<string, any> = {};
        currentModel.parameters.forEach(param => {
            if (param.default !== undefined) {
                initialValues[param.name] = param.default;
            }
        });
        setParameterValues(prev => {
            if (hydratedModelRef.current === currentModel.id) {
                return prev;
            }
            if (isApplyingDraftModelRef.current) {
                isApplyingDraftModelRef.current = false;
                return { ...initialValues, ...prev };
            }
            return initialValues;
        });
    }, [currentModel]);

    // Fetch LoRAs when model changes or dialog closes
    useEffect(() => {
        if (currentModel && hasLoRAParameter(currentModel)) {
            fetchAvailableLoras();
        }
    }, [currentModel, showLoRADialog, activeWorkspaceId]);

    const clearSourceImageSnapshot = () => setParameterValues(prev => {
        const next = { ...prev };
        delete next.sourceImageGenerationSnapshot;
        return next;
    });

    const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (file) {
            markVideoDraftUserEdit();
            clearSourceImageSnapshot();
            setImageFile(file);
            setImagePreviewUrl(URL.createObjectURL(file));
            e.target.value = '';
        }
    };

    const openImageUploadPicker = () => {
        imageInputRef.current?.click();
    };

    const handleSelectGalleryReference = async (asset: GalleryReferenceAsset, viewportOffset: number) => {
        if (selectingGalleryReferenceId) return;
        setSelectingGalleryReferenceId(asset.id);
        setMessage(null);
        const generation = galleryReferenceGenerationRef.current;
        try {
            // Indexed lists omit source prompts; hydrate only the chosen image.
            const detailsResponse = await fetch(`/api/gallery/assets/${encodeURIComponent(asset.id)}`, { cache: 'no-store' });
            const details = await detailsResponse.json();
            if (!detailsResponse.ok || !details.success || details.asset?.id !== asset.id || details.asset?.workspaceId !== activeWorkspaceId || details.asset?.type !== 'image' || details.asset?.trashed || typeof details.asset?.originalUrl !== 'string') {
                throw new Error('Failed to load selected Gallery image details');
            }
            asset = details.asset as GalleryReferenceAsset;
            if (generation !== galleryReferenceGenerationRef.current) return;
            const imageUrl = asset.originalUrl;
            const response = await fetch(imageUrl, { cache: 'no-store' });
            if (!response.ok) {
                throw new Error('Failed to load selected Gallery image');
            }
            const blob = await response.blob();
            const file = new File([blob], buildGalleryReferenceFileName(asset, blob), { type: blob.type || 'image/png' });
            if (generation !== galleryReferenceGenerationRef.current) return;
            markVideoDraftUserEdit();
            setImageFile(file);
            setImagePreviewUrl(imageUrl);
            setParameterValues(prev => ({
                ...prev,
                sourceImageGenerationSnapshot: {
                    galleryAssetId: asset.id,
                    prompt: asset.prompt || undefined,
                    resolvedPrompt: asset.resolvedPrompt || undefined,
                    modelId: asset.modelId || undefined,
                    seed: typeof asset.seed === 'number' && Number.isFinite(asset.seed) ? asset.seed : undefined,
                    randomizeSeed: asset.randomizeSeed === true || asset.randomizeSeed === 'true' || asset.randomizeSeed === 1 || asset.randomizeSeed === '1',
                    imageInputPath: imageUrl,
                },
            }));
            galleryReferencePositionRef.current = { version: 1, query: galleryReferenceTagQuery.trim(), assetId: asset.id, viewportOffset };
            writeGalleryReferencePosition(activeWorkspaceId || null, galleryReferencePositionRef.current);
            setIsGalleryReferencePickerOpen(false);
        } catch (error) {
            if (generation === galleryReferenceGenerationRef.current) setGalleryReferenceError(error instanceof Error ? error.message : 'Failed to select Gallery image');
        } finally {
            setSelectingGalleryReferenceId(null);
        }
    };

    const setSourceVideo = (file: File, previewUrl: string) => {
        setVideoFile(file);
        setVideoPreviewUrl(previewUrl);
        setSourceVideoDimensions(null);
    };

    const applyWanAnimateSourceVideoDimensions = (width: number, height: number) => {
        if (!isWanAnimateModel || !widthParameter || !heightParameter || width <= 0 || height <= 0) return;

        const nextDimensions = {
            width: Math.round(width),
            height: Math.round(height),
        };
        setSourceVideoDimensions(nextDimensions);
        setParameterValues(prev => ({
            ...prev,
            [widthParameter.name]: nextDimensions.width,
            [heightParameter.name]: nextDimensions.height,
        }));
    };

    const handleSourceVideoMetadata = (event: React.SyntheticEvent<HTMLVideoElement>) => {
        const video = event.currentTarget;
        applyWanAnimateSourceVideoDimensions(video.videoWidth, video.videoHeight);
    };

    const handleVideoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (file) {
            setSourceVideo(file, URL.createObjectURL(file));
            e.target.value = '';
        }
    };

    const handleRemoveImage = () => {
        markVideoDraftUserEdit();
        clearSourceImageSnapshot();
        setImageFile(null);
        setImagePreviewUrl('');
        setFullscreenReferenceUrl(null);
    };

    const handleRemoveVideo = () => {
        setVideoFile(null);
        setVideoPreviewUrl('');
        setSourceVideoDimensions(null);
    };

    const handleAudioUpload = (e: React.ChangeEvent<HTMLInputElement>, isSecondAudio = false) => {
        const file = e.target.files?.[0];
        if (file) {
            if (isSecondAudio) {
                setAudioFile2(file);
            } else {
                setAudioFile(file);
            }
        }
    };

    const handleRemoveAudio = (isSecondAudio = false) => {
        if (isSecondAudio) {
            setAudioFile2(null);
        } else {
            setAudioFile(null);
        }
    };

    // Update parameter values for conditional rendering
    const handleParameterChange = (paramName: string, value: any) => {
        updateVideoParameterValues(prev => ({
            ...prev,
            [paramName]: value
        }));
    };

    const getSourceVideoAspectRatio = () => {
        if (!sourceVideoDimensions || sourceVideoDimensions.width <= 0 || sourceVideoDimensions.height <= 0) return null;
        return sourceVideoDimensions.width / sourceVideoDimensions.height;
    };

    const handleDimensionParameterChange = (widthParam: any, heightParam: any, changedParamName: string, value: number) => {
        const aspectRatio = isWanAnimateModel ? getSourceVideoAspectRatio() : null;
        if (!aspectRatio || !Number.isFinite(value) || value <= 0) {
            handleParameterChange(changedParamName, value);
            return;
        }

        if (changedParamName === widthParam.name) {
            updateVideoParameterValues(prev => ({
                ...prev,
                [widthParam.name]: value,
                [heightParam.name]: Math.max(1, Math.round(value / aspectRatio)),
            }));
            return;
        }

        updateVideoParameterValues(prev => ({
            ...prev,
            [widthParam.name]: Math.max(1, Math.round(value * aspectRatio)),
            [heightParam.name]: value,
        }));
    };

    const scaleWanAnimateDimensions = (widthParam: any, heightParam: any, factor: number) => {
        const aspectRatio = getSourceVideoAspectRatio();
        if (!aspectRatio) return;

        const currentWidth = Number(parameterValues[widthParam.name] ?? widthParam.default);
        const currentHeight = Number(parameterValues[heightParam.name] ?? heightParam.default);
        const baseWidth = Number.isFinite(currentWidth) && currentWidth > 0
            ? currentWidth
            : Number.isFinite(currentHeight) && currentHeight > 0
                ? currentHeight * aspectRatio
                : sourceVideoDimensions?.width ?? widthParam.default;
        const nextWidth = Math.max(1, Math.round(baseWidth * factor));

        updateVideoParameterValues(prev => ({
            ...prev,
            [widthParam.name]: nextWidth,
            [heightParam.name]: Math.max(1, Math.round(nextWidth / aspectRatio)),
        }));
    };

    const swapDimensionParameters = (widthParam: any, heightParam: any) => {
        const currentWidth = parameterValues[widthParam.name] ?? widthParam.default;
        const currentHeight = parameterValues[heightParam.name] ?? heightParam.default;

        updateVideoParameterValues(prev => ({
            ...prev,
            [widthParam.name]: currentHeight,
            [heightParam.name]: currentWidth,
        }));
    };

    const renderDimensionPair = (params: any[]) => {
        const widthParam = params.find(param => param.name === 'width');
        const heightParam = params.find(param => param.name === 'height');

        if (!widthParam || !heightParam || !isParameterVisible(widthParam) || !isParameterVisible(heightParam)) {
            return null;
        }

        return (
            <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                        <Label className="text-xs">Width × Height</Label>
                        {isWanAnimateModel && sourceVideoDimensions ? (
                            <div className="mt-0.5 text-[11px] text-muted-foreground">
                                Source {sourceVideoDimensions.width} × {sourceVideoDimensions.height}
                            </div>
                        ) : null}
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                        {isWanAnimateModel && sourceVideoDimensions ? (
                            <>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="icon"
                                    className="h-7 w-7"
                                    onClick={() => scaleWanAnimateDimensions(widthParam, heightParam, 0.8)}
                                    title="Scale dimensions down"
                                    aria-label="Scale dimensions down"
                                >
                                    <Minus className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="icon"
                                    className="h-7 w-7"
                                    onClick={() => scaleWanAnimateDimensions(widthParam, heightParam, 1.25)}
                                    title="Scale dimensions up"
                                    aria-label="Scale dimensions up"
                                >
                                    <Plus className="h-3.5 w-3.5" />
                                </Button>
                            </>
                        ) : null}
                        {!(isWanAnimateModel && sourceVideoDimensions) ? (
                            <Button
                                type="button"
                                variant="outline"
                                size="icon"
                                className="h-7 w-7"
                                onClick={() => swapDimensionParameters(widthParam, heightParam)}
                                title="Swap width and height"
                                aria-label="Swap width and height"
                            >
                                <ArrowLeftRight className="h-3.5 w-3.5" />
                            </Button>
                        ) : null}
                    </div>
                </div>
                <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
                    <div className="space-y-2">
                        <Label className="text-xs">{widthParam.label}</Label>
                        <Input
                            type="number"
                            name={widthParam.name}
                            value={parameterValues[widthParam.name] ?? widthParam.default}
                            step="any"
                            className="h-8 text-sm"
                            onChange={(e) => handleDimensionParameterChange(widthParam, heightParam, widthParam.name, parseFloat(e.target.value))}
                        />
                    </div>
                    <div className="pb-2 text-xs text-muted-foreground">×</div>
                    <div className="space-y-2">
                        <Label className="text-xs">{heightParam.label}</Label>
                        <Input
                            type="number"
                            name={heightParam.name}
                            value={parameterValues[heightParam.name] ?? heightParam.default}
                            step="any"
                            className="h-8 text-sm"
                            onChange={(e) => handleDimensionParameterChange(widthParam, heightParam, heightParam.name, parseFloat(e.target.value))}
                        />
                    </div>
                </div>
            </div>
        );
    };

    // Check if a parameter should be visible based on dependsOn
    const isParameterVisible = (param: any) => {
        if (!param.dependsOn) return true;
        const dependentValue = parameterValues[param.dependsOn.parameter];
        return dependentValue === param.dependsOn.value;
    };

    const isAdvancedParameterVisible = (param: any) => {
        const isWanSteps = currentModel.id === 'wan22'
            && param.name === 'steps'
            && (isDesktopCreateSurface || isPhoneLayout || isMobileCreateRoute);

        return ((!param.group || param.group === 'advanced') || isWanSteps)
            && isParameterVisible(param);
    };

    const handleImageDrop = async (e: React.DragEvent) => {
        e.preventDefault();
        setIsDragOverImage(false);

        try {
            const mediaDataStr = e.dataTransfer.getData('application/json');
            if (mediaDataStr) {
                const mediaData = JSON.parse(mediaDataStr);
                if (mediaData.type === 'image' && mediaData.url) {
                    const response = await fetch(mediaData.url);
                    const blob = await response.blob();
                    const file = new File([blob], `workspace-${mediaData.id}.png`, { type: 'image/png' });

                    markVideoDraftUserEdit();
                    setParameterValues(prev => ({ ...prev, sourceImageGenerationSnapshot: {
                        prompt: typeof mediaData.prompt === 'string' ? mediaData.prompt : undefined,
                        resolvedPrompt: typeof mediaData.resolvedPrompt === 'string' ? mediaData.resolvedPrompt : undefined,
                        imageInputPath: mediaData.url,
                    } }));
                    setImageFile(file);
                    setImagePreviewUrl(mediaData.url);
                }
                return;
            }

            const files = Array.from(e.dataTransfer.files);
            const imageFile = files.find(f => f.type.startsWith('image/'));
            if (imageFile) {
                markVideoDraftUserEdit();
                clearSourceImageSnapshot();
                setImageFile(imageFile);
                setImagePreviewUrl(URL.createObjectURL(imageFile));
            }
        } catch (error) {
            console.error('Failed to handle image drop:', error);
        }
    };

    const handleVideoDrop = async (e: React.DragEvent) => {
        e.preventDefault();
        setIsDragOverVideo(false);

        try {
            const mediaDataStr = e.dataTransfer.getData('application/json');
            if (mediaDataStr) {
                const mediaData = JSON.parse(mediaDataStr);
                if (mediaData.type === 'video' && mediaData.url) {
                    const response = await fetch(mediaData.url);
                    const blob = await response.blob();
                    const file = new File([blob], `workspace-${mediaData.id}.mp4`, { type: 'video/mp4' });

                    setSourceVideo(file, mediaData.url);
                }
                return;
            }

            const files = Array.from(e.dataTransfer.files);
            const videoFile = files.find(f => f.type.startsWith('video/'));
            if (videoFile) {
                setSourceVideo(videoFile, URL.createObjectURL(videoFile));
            }
        } catch (error) {
            console.error('Failed to handle video drop:', error);
        }
    };

    const handleImageDragOver = (e: React.DragEvent) => {
        e.preventDefault();
        setIsDragOverImage(true);
    };

    const handleImageDragLeave = (e: React.DragEvent) => {
        e.preventDefault();
        setIsDragOverImage(false);
    };

    const handleVideoDragOver = (e: React.DragEvent) => {
        e.preventDefault();
        setIsDragOverVideo(true);
    };

    const handleVideoDragLeave = (e: React.DragEvent) => {
        e.preventDefault();
        setIsDragOverVideo(false);
    };

    const handleAudioDrop = async (e: React.DragEvent, isSecondAudio = false) => {
        e.preventDefault();
        if (isSecondAudio) {
            setIsDragOverAudio2(false);
        } else {
            setIsDragOverAudio(false);
        }

        try {
            const mediaDataStr = e.dataTransfer.getData('application/json');
            if (mediaDataStr) {
                const mediaData = JSON.parse(mediaDataStr);
                // Accept 'audio', 'tts', and 'music' types as audio
                const isAudioType = ['audio', 'tts', 'music'].includes(mediaData.type);
                if (isAudioType && mediaData.url) {
                    const response = await fetch(mediaData.url);
                    const blob = await response.blob();
                    const file = new File([blob], `workspace-${mediaData.id}.mp3`, { type: 'audio/mpeg' });

                    if (isSecondAudio) {
                        setAudioFile2(file);
                    } else {
                        setAudioFile(file);
                    }
                }
                return;
            }

            const files = Array.from(e.dataTransfer.files);
            const audioFile = files.find(f => f.type.startsWith('audio/'));
            if (audioFile) {
                if (isSecondAudio) {
                    setAudioFile2(audioFile);
                } else {
                    setAudioFile(audioFile);
                }
            }
        } catch (error) {
            console.error('Failed to handle audio drop:', error);
        }
    };

    const handleAudioDragOver = (e: React.DragEvent, isSecondAudio = false) => {
        e.preventDefault();
        if (isSecondAudio) {
            setIsDragOverAudio2(true);
        } else {
            setIsDragOverAudio(true);
        }
    };

    const handleAudioDragLeave = (e: React.DragEvent, isSecondAudio = false) => {
        e.preventDefault();
        if (isSecondAudio) {
            setIsDragOverAudio2(false);
        } else {
            setIsDragOverAudio(false);
        }
    };

    const [isGenerating, setIsGenerating] = useState(false);
    const videoSubmitInFlightRef = useRef(false);
    const [message, setMessage] = useState<{ type: 'success' | 'error', text: string } | null>(null);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (videoSubmitInFlightRef.current || isLoadingMedia) return;
        setMessage(null);

        const includeSourcePrompt = addPrompt && isInputVisible(currentModel, 'image', parameterValues);
        if (includeSourcePrompt && (!imageFile || !sourceImagePromptText(parameterValues.sourceImageGenerationSnapshot))) {
            setMessage({ type: 'error', text: MISSING_SOURCE_PROMPT });
            return;
        }
        if (!prompt && !imageFile) return;
        if (currentModel.id === 'ltx25') {
            const values = ltx25GenerationSettings(mergeVideoParameterValues(currentModel.id, parameterValues));
            const fullPrompt = includeSourcePrompt ? sourceImagePromptText(parameterValues.sourceImageGenerationSnapshot) + " " + prompt : prompt;
            const error = ltx25ValidationError(fullPrompt, values);
            if (error) { setMessage({ type: 'error', text: error }); return; }
        }

        const loraWeightError = getWanLoraWeightSubmitError();
        if (loraWeightError) {
            setMessage({ type: 'error', text: loraWeightError });
            return;
        }

        videoSubmitInFlightRef.current = true;
        setIsGenerating(true);

        try {
            const formData = new FormData();
            formData.append('userId', 'user-with-settings'); // TODO: Get actual user ID
            formData.append('modelId', currentModel.id);
            if (prompt) formData.append('prompt', prompt);
            formData.append('addPrompt', includeSourcePrompt ? 'true' : 'false');
            formData.append('enableCharacterReferences', 'true');
            if (Object.keys(promptWildcardSelections).length > 0) {
                formData.append('promptWildcardSelections', JSON.stringify(promptWildcardSelections));
            }
            if (supportsWanRandomSeedForModel(currentModel.id)) {
                formData.append('randomizeSeed', randomizeSeed ? 'true' : 'false');
            }

            // Add workspace ID from context
            if (activeWorkspaceId) {
                formData.append('workspaceId', activeWorkspaceId);
            }

            if (imageFile) {
                formData.append('image', imageFile);
            }

            if (videoFile) {
                formData.append('video', videoFile);
            }

            if (audioFile) {
                formData.append('audio', audioFile);
            }

            if (audioFile2) {
                formData.append('audio2', audioFile2);
            }

            // Collect dynamic parameters (Basic, Advanced, and Hidden)
            // Use parameterValues state to ensure ALL parameters are included,
            // including conditional ones that may not be currently visible
            currentModel.parameters.forEach(param => {
                const value = parameterValues[param.name] ?? param.default;
                if (value !== undefined && value !== null) {
                    formData.append(param.name, value.toString());
                }
            });

            // Add LoRA weights for WAN 2.2 high/low pairs
            if (supportsWanLoraPairsForModel(currentModel.id)) {
                formData.append('lora_high_1_weight', loraHigh1Weight.toString());
                formData.append('lora_low_1_weight', loraLow1Weight.toString());
                formData.append('lora_high_2_weight', loraHigh2Weight.toString());
                formData.append('lora_low_2_weight', loraLow2Weight.toString());
                formData.append('lora_high_3_weight', loraHigh3Weight.toString());
                formData.append('lora_low_3_weight', loraLow3Weight.toString());
                formData.append('lora_high_4_weight', loraHigh4Weight.toString());
                formData.append('lora_low_4_weight', loraLow4Weight.toString());
            }

            const sourceImageGenerationSnapshot = parameterValues.sourceImageGenerationSnapshot;
            if (sourceImageGenerationSnapshot && typeof sourceImageGenerationSnapshot === 'object') {
                formData.append('sourceImageGenerationSnapshot', JSON.stringify(sourceImageGenerationSnapshot));
            }

            // Handle Dimensions and Duration if supported
            if (currentModel.capabilities.dimensions?.length) {
                const form = e.target as HTMLFormElement;
                const dimInput = form.elements.namedItem('dimensions') as HTMLSelectElement;
                if (dimInput) formData.append('dimensions', dimInput.value);
            }
            // Duration logic can be added here

            // Validate the actual files and dimensions captured for this submission.
            // Upload, Gallery, drag/drop and Reuse all converge on these files.
            if (widthParameter && heightParameter) {
                const sources: { file: File; kind: SourceMediaKind }[] = [];
                if (imageFile && isInputVisible(currentModel, 'image', parameterValues)) sources.push({ file: imageFile, kind: 'image' });
                if (videoFile && isInputVisible(currentModel, 'video', parameterValues)) sources.push({ file: videoFile, kind: 'video' });
                const outputDimensions = { width: Number(formData.get('width')), height: Number(formData.get('height')) };
                for (const source of sources) {
                    try {
                        const sourceDimensions = await readSourceMediaDimensions(source.file, source.kind);
                        const orientationError = getVideoSourceOrientationError(sourceDimensions, outputDimensions, source.kind);
                        if (orientationError) {
                            setMessage({ type: 'error', text: orientationError });
                            return;
                        }
                    } catch {
                        setMessage({ type: 'error', text: `Could not read the source ${source.kind} dimensions. Reload the source and try again.` });
                        return;
                    }
                }
            }

            // Construct Headers from Settings
            const headers: Record<string, string> = {};
            if (settings.apiKeys.openai) headers['X-OpenAI-Key'] = settings.apiKeys.openai;
            if (settings.apiKeys.google) headers['X-Google-Key'] = settings.apiKeys.google;
            if (settings.apiKeys.kling) headers['X-Kling-Key'] = settings.apiKeys.kling;
            if (settings.apiKeys.runpod) headers['X-RunPod-Key'] = settings.apiKeys.runpod;

            // Add RunPod Endpoint ID if applicable
            if (currentModel.api.type === 'runpod') {
                const endpointId = settings.runpod.endpoints[currentModel.id] || currentModel.api.endpoint;
                headers['X-RunPod-Endpoint-Id'] = endpointId;
            }

            // Use unified API route for all models
            const response = await fetch('/api/generate', {
                method: 'POST',
                headers: headers,
                body: formData,
            });

            const data = await response.json();

            if (response && response.ok && data.success) {
                const nextSeed = typeof data.seed === 'number' && Number.isFinite(data.seed) ? data.seed : null;
                const storedPrompt = typeof data.prompt === 'string' ? data.prompt : prompt;
                const resolvedPrompt = typeof data.resolvedPrompt === 'string' ? data.resolvedPrompt : storedPrompt;
                const nextPromptWildcardSelections = data.promptWildcardSelections && typeof data.promptWildcardSelections === 'object'
                    ? data.promptWildcardSelections as PromptWildcardSelectionMap
                    : promptWildcardSelections;

                if (nextSeed !== null) {
                    setParameterValues(prev => ({
                        ...prev,
                        seed: nextSeed,
                        promptWildcardSelections: nextPromptWildcardSelections,
                    }));
                } else {
                    setParameterValues(prev => ({
                        ...prev,
                        promptWildcardSelections: nextPromptWildcardSelections,
                    }));
                }

                // Success - job added to queue

                // Add job to context
                addJob({
                    id: data.jobId,
                    modelId: currentModel.id,
                    type: 'video',
                    status: 'queued',
                    prompt: storedPrompt,
                    createdAt: Date.now(),
                    endpointId: headers['X-RunPod-Endpoint-Id'],
                    options: {
                        ...getVideoParameterSnapshot(currentModel.id, parameterValues),
                        ...(nextSeed !== null ? { seed: nextSeed } : {}),
                        addPrompt: includeSourcePrompt,
                        inputVideoPrompt: prompt,
                        videoPrompt: storedPrompt,
                        resolvedVideoPrompt: resolvedPrompt,
                        randomizeSeed,
                        promptWildcardSelections: nextPromptWildcardSelections,
                        ...(resolvedPrompt !== storedPrompt ? { promptTemplate: storedPrompt, resolvedPrompt, resolvedPromptSeed: nextSeed } : {}),
                    },
                });
            } else {
                console.error('Generation failed', data);
                setMessage({ type: 'error', text: data.error || t('common.error.generationFailed') });
            }

        } catch (error) {
            console.error('Error submitting form:', error);
            setMessage({ type: 'error', text: t('common.error.generationError') });
        } finally {
            videoSubmitInFlightRef.current = false;
            setIsGenerating(false);
        }
    };

    if (!currentModel) return <div>{t('generationForm.loading')}</div>;

    return (
        <div ref={formRef} className="space-y-4 pb-20">
            {/* Success Toast */}
            {showReuseSuccess && (
                <div className="fixed top-4 right-4 z-50 animate-in slide-in-from-top-2 fade-in duration-300">
                    <div className="bg-green-500/10 border border-green-500/20 text-green-500 px-4 py-2 rounded-lg shadow-lg flex items-center gap-2">
                        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-5 h-5">
                            <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.857-9.809a.75.75 0 00-1.214-.882l-3.483 4.79-1.88-1.88a.75.75 0 10-1.06 1.061l2.5 2.5a.75.75 0 001.137-.089l4-5.5z" clipRule="evenodd" />
                        </svg>
                        <span className="text-sm font-medium">{t('generationForm.inputReusedSuccess')}</span>
                    </div>
                </div>
            )}

            {/* Model Selector Card */}
            <div className="space-y-2">
                <Label className="text-xs text-muted-foreground font-medium uppercase tracking-wider">{t('generationForm.using')}</Label>
                <div className="relative">
                    <button
                        type="button"
                        onClick={() => setIsModelDropdownOpen(!isModelDropdownOpen)}
                        className="w-full bg-muted/30 border border-border hover:border-primary/50 rounded-lg px-3 py-2.5 flex items-center justify-between transition-all duration-200"
                    >
                        <span className="text-sm font-semibold text-foreground">{currentModel.name}</span>
                        <div className="flex items-center gap-2">
                            <span className="px-1.5 py-0.5 bg-muted rounded text-[10px] font-mono text-muted-foreground uppercase">{currentModel.provider}</span>
                            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className={`w-4 h-4 text-muted-foreground transition-transform duration-200 ${isModelDropdownOpen ? 'rotate-180' : ''}`}>
                                <path fillRule="evenodd" d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z" clipRule="evenodd" />
                            </svg>
                        </div>
                    </button>

                    {isModelDropdownOpen && (
                        <>
                            <div className="fixed inset-0 z-10" onClick={() => setIsModelDropdownOpen(false)} />
                            <div className="absolute top-full left-0 right-0 mt-1 z-20 bg-zinc-900 border border-border rounded-lg shadow-xl overflow-hidden animate-in fade-in slide-in-from-top-2 duration-150">
                                <div className="py-1 max-h-64 overflow-y-auto">
                                    {videoModels.map(model => (
                                        <button
                                            key={model.id}
                                            type="button"
                                            onClick={() => {
                                                setIsVideoDraftHydrated(false);
                                                setVideoSelectedModel(model.id);
                                                setIsModelDropdownOpen(false);
                                            }}
                                            className={`w-full flex items-center justify-between px-3 py-2 transition-colors ${videoSelectedModel === model.id
                                                ? 'bg-primary/15 text-foreground'
                                                : 'hover:bg-muted/50 text-foreground/80'
                                                }`}
                                        >
                                            <span className="text-sm font-medium">{model.name}</span>
                                            <div className="flex items-center gap-2">
                                                <span className="px-1.5 py-0.5 bg-muted/50 rounded text-[10px] font-mono text-muted-foreground uppercase">{model.provider}</span>
                                                {videoSelectedModel === model.id && (
                                                    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-4 h-4 text-primary">
                                                        <path fillRule="evenodd" d="M16.704 4.153a.75.75 0 01.143 1.052l-8 10.5a.75.75 0 01-1.127.075l-4.5-4.5a.75.75 0 011.06-1.06l3.894 3.893 7.48-9.817a.75.75 0 011.05-.143z" clipRule="evenodd" />
                                                    </svg>
                                                )}
                                            </div>
                                        </button>
                                    ))}
                                </div>
                            </div>
                        </>
                    )}
                </div>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4" role="form">
                {/* Image Input (Conditional) */}
                {hasImageInput && (
                    <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                            <Label className="text-xs text-muted-foreground font-medium">{currentModel.id === 'ltx25' ? 'Starting image (optional)' : t('generationForm.imageReference')}</Label>
                            {hasImageInput ? (
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="h-8 gap-2 px-2 text-xs"
                                    onClick={() => setIsGalleryReferencePickerOpen(true)}
                                    disabled={isLoadingMedia || isGenerating || isPromptHelperLoading}
                                    aria-label="Choose reference image from Gallery"
                                    title="Choose reference image from Gallery"
                                >
                                    <Images className="h-3.5 w-3.5" />
                                    Gallery
                                </Button>
                            ) : null}
                        </div>
                        <input
                            ref={imageInputRef}
                            type="file"
                            accept="image/*"
                            onChange={handleImageUpload}
                            className="hidden"
                            disabled={isLoadingMedia}
                            aria-label="Upload reference image"
                        />
                        {isLoadingMedia ? (
                            <div className="border border-dashed rounded-lg p-8 text-center">
                                <div className="w-8 h-8 mx-auto mb-2 animate-spin rounded-full border-2 border-primary border-t-transparent" />
                                <span className="text-xs text-muted-foreground">{t('generationForm.loadingMedia')}</span>
                            </div>
                        ) : (imageFile && imagePreviewUrl) ? (
                            <div className="relative group rounded-lg overflow-hidden border border-border">
                                <button
                                    type="button"
                                    className="block w-full focus:outline-none focus:ring-2 focus:ring-primary/50"
                                    onClick={() => setFullscreenReferenceUrl(imagePreviewUrl)}
                                    aria-label="Open video reference image fullscreen"
                                >
                                    <img src={imagePreviewUrl} alt="Reference" className="w-full h-40 object-cover" />
                                </button>
                                <button
                                    type="button"
                                    onClick={handleRemoveImage}
                                    className="absolute top-2 right-2 p-1.5 bg-black/50 hover:bg-black/70 text-white rounded-md transition-colors opacity-0 group-hover:opacity-100"
                                    aria-label="Remove reference image"
                                    title="Remove reference image"
                                >
                                    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-4 h-4">
                                        <path fillRule="evenodd" d="M8.75 1A2.75 2.75 0 006 3.75v.443c-.795.077-1.584.176-2.365.298a.75.75 0 10.23 1.482l.149-.022.841 10.518A2.75 2.75 0 007.596 19h4.807a2.75 2.75 0 002.742-2.53l.841-10.52.149.023a.75.75 0 00.23-1.482A41.03 41.03 0 0014 4.193V3.75A2.75 2.75 0 0011.25 1h-2.5zM10 4c.84 0 1.673.025 2.5.075V3.75c0-.69-.56-1.25-1.25-1.25h-2.5c-.69 0-1.25.56-1.25 1.25v.325C8.327 4.025 9.16 4 10 4zM8.58 7.72a.75.75 0 00-1.5.06l.3 7.5a.75.75 0 101.5-.06l-.3-7.5zm4.34.06a.75.75 0 10-1.5-.06l-.3 7.5a.75.75 0 001.5.06l.3-7.5z" clipRule="evenodd" />
                                    </svg>
                                </button>
                                <div className="absolute bottom-2 left-2 flex items-center gap-2 opacity-0 transition-opacity group-hover:opacity-100">
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        className="h-8 gap-2 border-white/20 bg-black/55 px-2 text-xs text-white hover:bg-black/75 hover:text-white"
                                        onClick={openImageUploadPicker}
                                    >
                                        <Upload className="h-3.5 w-3.5" />
                                        Upload
                                    </Button>
                                    {hasImageInput ? (
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            className="h-8 gap-2 border-white/20 bg-black/55 px-2 text-xs text-white hover:bg-black/75 hover:text-white"
                                            onClick={() => setIsGalleryReferencePickerOpen(true)}
                                        >
                                            <Images className="h-3.5 w-3.5" />
                                            Gallery
                                        </Button>
                                    ) : null}
                                </div>
                            </div>
                        ) : (
                            <div
                                className={`border border-dashed rounded-lg p-8 text-center transition-colors cursor-pointer relative ${isDragOverImage ? 'border-primary bg-primary/10' : 'border-border hover:bg-muted/20'
                                    }`}
                                onClick={openImageUploadPicker}
                                onDrop={handleImageDrop}
                                onDragOver={handleImageDragOver}
                                onDragLeave={handleImageDragLeave}
                            >
                                <PhotoIcon className="w-8 h-8 mx-auto mb-2 text-muted-foreground" />
                                <span className="block text-xs text-muted-foreground">
                                    {isDragOverImage ? t('generationForm.dropImageHere') : t('generationForm.clickOrDropImage')}
                                </span>
                                {hasImageInput ? (
                                    <div className="mt-4 flex items-center justify-center gap-2">
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            className="h-8 gap-2 px-2 text-xs"
                                            onClick={(event) => {
                                                event.stopPropagation();
                                                openImageUploadPicker();
                                            }}
                                        >
                                            <Upload className="h-3.5 w-3.5" />
                                            Upload
                                        </Button>
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            className="h-8 gap-2 px-2 text-xs"
                                            onClick={(event) => {
                                                event.stopPropagation();
                                                setIsGalleryReferencePickerOpen(true);
                                            }}
                                        >
                                            <Images className="h-3.5 w-3.5" />
                                            Gallery
                                        </Button>
                                    </div>
                                ) : null}
                            </div>
                        )}
                    </div>
                )}

                {/* Video Input (Conditional) */}
                {isInputVisible(currentModel, 'video', parameterValues) && (
                    <div className="space-y-2">
                        <Label className="text-xs text-muted-foreground font-medium">{t('generationForm.videoReference')}</Label>
                        {(videoFile && videoPreviewUrl) ? (
                            <div className="relative group rounded-lg overflow-hidden border border-border bg-black">
                                <video src={videoPreviewUrl} className="h-40 w-full object-contain" controls onLoadedMetadata={handleSourceVideoMetadata} />
                                <button
                                    type="button"
                                    onClick={handleRemoveVideo}
                                    className="absolute top-2 right-2 p-1.5 bg-black/50 hover:bg-black/70 text-white rounded-md transition-colors opacity-0 group-hover:opacity-100"
                                >
                                    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-4 h-4">
                                        <path fillRule="evenodd" d="M8.75 1A2.75 2.75 0 006 3.75v.443c-.795.077-1.584.176-2.365.298a.75.75 0 10.23 1.482l.149-.022.841 10.518A2.75 2.75 0 007.596 19h4.807a2.75 2.75 0 002.742-2.53l.841-10.52.149.023a.75.75 0 00.23-1.482A41.03 41.03 0 0014 4.193V3.75A2.75 2.75 0 0011.25 1h-2.5zM10 4c.84 0 1.673.025 2.5.075V3.75c0-.69-.56-1.25-1.25-1.25h-2.5c-.69 0-1.25.56-1.25 1.25v.325C8.327 4.025 9.16 4 10 4zM8.58 7.72a.75.75 0 00-1.5.06l.3 7.5a.75.75 0 101.5-.06l-.3-7.5zm4.34.06a.75.75 0 10-1.5-.06l-.3 7.5a.75.75 0 001.5.06l.3-7.5z" clipRule="evenodd" />
                                    </svg>
                                </button>
                            </div>
                        ) : (
                            <div
                                className={`border border-dashed rounded-lg p-8 text-center transition-colors cursor-pointer relative ${isDragOverVideo ? 'border-primary bg-primary/10' : 'border-border hover:bg-muted/20'
                                    }`}
                                onDrop={handleVideoDrop}
                                onDragOver={handleVideoDragOver}
                                onDragLeave={handleVideoDragLeave}
                            >
                                <input
                                    type="file"
                                    accept="video/*"
                                    onChange={handleVideoUpload}
                                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                                />
                                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-8 h-8 mx-auto mb-2 text-muted-foreground">
                                    <path strokeLinecap="round" d="M15.75 10.5l4.72-4.72a.75.75 0 011.28.53v11.38a.75.75 0 01-1.28.53l-4.72-4.72M4.5 18.75h9a2.25 2.25 0 002.25-2.25v-9a2.25 2.25 0 00-2.25-2.25h-9A2.25 2.25 0 002.25 7.5v9a2.25 2.25 0 002.25 2.25z" />
                                </svg>
                                <span className="text-xs text-muted-foreground">
                                    {isDragOverVideo ? t('generationForm.dropVideoHere') : t('generationForm.clickOrDropVideo')}
                                </span>
                            </div>
                        )}
                    </div>
                )}

                {/* Audio Input (Conditional) */}
                {isInputVisible(currentModel, 'audio', parameterValues) && (
                    <div className="space-y-2">
                        <Label className="text-xs text-muted-foreground font-medium">{t('generationForm.audio')} {parameterValues['person_count'] === 'multi' ? '1' : ''}</Label>
                        {audioFile ? (
                            <div className="space-y-2">
                                <div className="flex items-center gap-2 p-3 rounded-lg border border-border bg-muted/30">
                                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-5 h-5 text-muted-foreground">
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M19.114 5.636a9 9 0 010 12.728M16.463 8.288a5.25 5.25 0 010 7.424M6.75 8.25l4.72-4.72a.75.75 0 011.28.53v15.88a.75.75 0 01-1.28.53l-4.72-4.72H4.51c-.88 0-1.704-.507-1.938-1.354A9.01 9.01 0 012.25 12c0-.83.112-1.633.322-2.396C2.806 8.756 3.63 8.25 4.51 8.25H6.75z" />
                                    </svg>
                                    <span className="flex-1 text-sm truncate">{audioFile.name}</span>
                                    <button
                                        type="button"
                                        onClick={() => handleRemoveAudio(false)}
                                        className="p-1 hover:bg-muted rounded transition-colors"
                                    >
                                        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-4 h-4">
                                            <path d="M6.28 5.22a.75.75 0 00-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 101.06 1.06L10 11.06l3.72 3.72a.75.75 0 101.06-1.06L11.06 10l3.72-3.72a.75.75 0 00-1.06-1.06L10 8.94 6.28 5.22z" />
                                        </svg>
                                    </button>
                                </div>
                                <audio controls className="w-full h-8" src={URL.createObjectURL(audioFile)} />
                            </div>
                        ) : (
                            <div
                                className={`border border-dashed rounded-lg p-6 text-center transition-colors cursor-pointer relative ${isDragOverAudio ? 'border-primary bg-primary/10' : 'border-border hover:bg-muted/20'
                                    }`}
                                onDrop={(e) => handleAudioDrop(e, false)}
                                onDragOver={(e) => handleAudioDragOver(e, false)}
                                onDragLeave={(e) => handleAudioDragLeave(e, false)}
                            >
                                <input
                                    type="file"
                                    accept="audio/*"
                                    onChange={(e) => handleAudioUpload(e, false)}
                                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                                />
                                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-6 h-6 mx-auto mb-2 text-muted-foreground">
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M19.114 5.636a9 9 0 010 12.728M16.463 8.288a5.25 5.25 0 010 7.424M6.75 8.25l4.72-4.72a.75.75 0 011.28.53v15.88a.75.75 0 01-1.28.53l-4.72-4.72H4.51c-.88 0-1.704-.507-1.938-1.354A9.01 9.01 0 012.25 12c0-.83.112-1.633.322-2.396C2.806 8.756 3.63 8.25 4.51 8.25H6.75z" />
                                </svg>
                                <span className="text-xs text-muted-foreground">
                                    {isDragOverAudio ? t('generationForm.dropAudioHere') : t('generationForm.clickOrDropAudio')}
                                </span>
                            </div>
                        )}
                    </div>
                )}

                {/* Second Audio Input (Conditional - for multi-person) */}
                {isInputVisible(currentModel, 'audio', parameterValues) && parameterValues['person_count'] === 'multi' && (
                    <div className="space-y-2">
                        <Label className="text-xs text-muted-foreground font-medium">{t('generationForm.audio2')}</Label>
                        {audioFile2 ? (
                            <div className="space-y-2">
                                <div className="flex items-center gap-2 p-3 rounded-lg border border-border bg-muted/30">
                                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-5 h-5 text-muted-foreground">
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M19.114 5.636a9 9 0 010 12.728M16.463 8.288a5.25 5.25 0 010 7.424M6.75 8.25l4.72-4.72a.75.75 0 011.28.53v15.88a.75.75 0 01-1.28.53l-4.72-4.72H4.51c-.88 0-1.704-.507-1.938-1.354A9.01 9.01 0 012.25 12c0-.83.112-1.633.322-2.396C2.806 8.756 3.63 8.25 4.51 8.25H6.75z" />
                                    </svg>
                                    <span className="flex-1 text-sm truncate">{audioFile2.name}</span>
                                    <button
                                        type="button"
                                        onClick={() => handleRemoveAudio(true)}
                                        className="p-1 hover:bg-muted rounded transition-colors"
                                    >
                                        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-4 h-4">
                                            <path d="M6.28 5.22a.75.75 0 00-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 101.06 1.06L10 11.06l3.72 3.72a.75.75 0 101.06-1.06L11.06 10l3.72-3.72a.75.75 0 00-1.06-1.06L10 8.94 6.28 5.22z" />
                                        </svg>
                                    </button>
                                </div>
                                <audio controls className="w-full h-8" src={URL.createObjectURL(audioFile2)} />
                            </div>
                        ) : (
                            <div
                                className={`border border-dashed rounded-lg p-6 text-center transition-colors cursor-pointer relative ${isDragOverAudio2 ? 'border-primary bg-primary/10' : 'border-border hover:bg-muted/20'
                                    }`}
                                onDrop={(e) => handleAudioDrop(e, true)}
                                onDragOver={(e) => handleAudioDragOver(e, true)}
                                onDragLeave={(e) => handleAudioDragLeave(e, true)}
                            >
                                <input
                                    type="file"
                                    accept="audio/*"
                                    onChange={(e) => handleAudioUpload(e, true)}
                                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                                />
                                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-6 h-6 mx-auto mb-2 text-muted-foreground">
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M19.114 5.636a9 9 0 010 12.728M16.463 8.288a5.25 5.25 0 010 7.424M6.75 8.25l4.72-4.72a.75.75 0 011.28.53v15.88a.75.75 0 01-1.28.53l-4.72-4.72H4.51c-.88 0-1.704-.507-1.938-1.354A9.01 9.01 0 012.25 12c0-.83.112-1.633.322-2.396C2.806 8.756 3.63 8.25 4.51 8.25H6.75z" />
                                </svg>
                                <span className="text-xs text-muted-foreground">
                                    {isDragOverAudio2 ? t('generationForm.dropAudioHere') : t('generationForm.clickOrDropAudio')}
                                </span>
                            </div>
                        )}
                    </div>
                )}

                {/* Prompt */}
                {currentModel.inputs.includes('text') && (
                    <div className="space-y-2">
                        <div className="flex items-center justify-between gap-3">
                            <Label className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Prompt</Label>
                            {prompt.trim() ? (
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8 shrink-0 rounded-full text-muted-foreground"
                                    onClick={() => setPrompt('')}
                                    disabled={isPromptHelperLoading}
                                    aria-label="Clear prompt"
                                    title="Clear prompt"
                                >
                                    <X className="h-4 w-4" />
                                </Button>
                            ) : null}
                        </div>
                        <div className="relative">
                            {isDesktopCreateSurface ? (
                            <textarea
                                className={`w-full min-h-[120px] p-3 rounded-lg border text-sm resize-none focus:ring-1 focus:ring-primary focus:border-primary transition-all placeholder:text-muted-foreground/50 ${isPromptHelperQuickAnimating ? 'border-primary bg-primary/5 shadow-[0_0_0_1px_rgba(59,130,246,0.35)]' : 'border-border bg-secondary/50'} ${isPromptHelperLoading ? 'opacity-70 cursor-not-allowed' : ''}`}
                                placeholder={t('generationForm.describeYourVideo')}
                                value={prompt}
                                onChange={(e) => setPrompt(e.target.value)}
                                onFocus={openPromptEditor}
                                disabled={isPromptHelperLoading}
                                data-testid="video-create-prompt-textarea"
                            />
                            ) : (
                              <PromptTemplateTextarea enableCharacterReferences value={prompt} onChange={setPrompt}
                                workspaceId={activeWorkspaceId} previewSeed={parameterValues.seed} randomizeSeed={randomizeSeed}
                                promptWildcardSelections={promptWildcardSelections} onPromptWildcardSelectionsChange={setPromptWildcardSelections}
                                disabled={isPromptHelperLoading} testId="video-create-prompt-textarea"
                                placeholder={t('generationForm.describeYourVideo')}
                                className="w-full min-h-[120px] rounded-lg border border-border bg-secondary/50 p-3 text-base" />
                            )}
                        </div>
                        {isDesktopCreateSurface && (
                            <div className="text-[11px] text-muted-foreground">Focus the prompt to edit it in a larger window. Press Ctrl+Enter there to save.</div>
                        )}
                        {isInputVisible(currentModel, 'image', parameterValues) && (
                            <label className="flex min-h-10 items-center gap-2 rounded-md border border-border px-3 text-xs">
                                <input type="checkbox" aria-label="Add prompt" className="h-4 w-4 rounded border-border"
                                    checked={addPrompt}
                                    onChange={event => { markVideoDraftUserEdit(); setAddPrompt(event.target.checked); }}
                                    disabled={isGenerating || isLoadingMedia || isPromptHelperLoading} />
                                <span>Add prompt</span>
                                <span className="text-muted-foreground">Prepend the source image prompt</span>
                            </label>
                        )}
                        {isWanPromptHelperVisible && (
                            <div className="grid grid-cols-[2.5rem_minmax(0,1fr)_2.5rem] items-center gap-2">
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="icon"
                                    onClick={() => {
                                        setPromptHelperError(null);
                                        setPromptHelperDebug(null);
                                        setIsPromptHelperOpen(true);
                                    }}
                                    disabled={!isPromptHelperConfigured || isPromptHelperLoading || isGenerating || isLoadingMedia}
                                    className="h-10 w-10 shrink-0"
                                    aria-label="Prompt Helper"
                                    title="Open Prompt Helper"
                                >
                                    {isPromptHelperLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                                </Button>
                                <label
                                    htmlFor="video-prompt-helper-empty-prompt"
                                    className={`inline-flex h-10 min-w-0 items-center justify-center gap-2 rounded-md border border-border bg-background px-3 text-xs font-medium text-foreground ${isPromptHelperLoading || isGenerating || isLoadingMedia ? 'cursor-not-allowed opacity-60' : 'cursor-pointer hover:bg-accent/40'}`}
                                    title="Clear the current prompt before applying Prompt Helper"
                                >
                                    <input
                                        id="video-prompt-helper-empty-prompt"
                                        type="checkbox"
                                        aria-label="Empty prompt"
                                        className="h-4 w-4 rounded border-border"
                                        checked={promptHelperEmptyPrompt}
                                        onChange={(event) => setPromptHelperEmptyPrompt(event.target.checked)}
                                        disabled={isPromptHelperLoading || isGenerating || isLoadingMedia}
                                    />
                                    <span className="truncate">Clear</span>
                                </label>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="icon"
                                    onClick={() => void runSavedPromptHelperInstruction()}
                                    disabled={!isPromptHelperConfigured || !promptHelperInstruction.trim() || isPromptHelperLoading || isGenerating || isLoadingMedia}
                                    className="h-10 w-10 shrink-0"
                                    aria-label="Apply saved Prompt Helper instruction"
                                    title={promptHelperInstruction.trim() ? 'Apply saved WAN 2.2 Prompt Helper instruction' : 'Save a WAN 2.2 Prompt Helper instruction first'}
                                >
                                    {isPromptHelperLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <WandSparkles className="h-4 w-4" />}
                                </Button>
                            </div>
                        )}
                        {supportsWanRandomSeedForModel(currentModel.id) ? (
                            <div className="space-y-3">
                                <label
                                    htmlFor="wan22-random-seed"
                                    className={`flex h-10 items-center justify-between gap-3 rounded-md border border-border bg-background px-3 text-sm text-foreground ${isGenerating || isLoadingMedia || isPromptHelperLoading ? 'cursor-not-allowed opacity-60' : 'cursor-pointer hover:bg-accent/40'}`}
                                    title="Use a new seed for each Wan 2.2 generation"
                                >
                                    <span className="min-w-0">
                                        <span className="block truncate text-xs font-medium">Random seed</span>
                                        <span className="block truncate text-[11px] text-muted-foreground">
                                            Varies prompt variants per run
                                        </span>
                                    </span>
                                    <input
                                        id="wan22-random-seed"
                                        type="checkbox"
                                        aria-label="Random seed"
                                        className="h-4 w-4 shrink-0 rounded border-border"
                                        checked={randomizeSeed}
                                        onChange={(event) => {
                                            markVideoDraftUserEdit();
                                            setRandomizeSeed(event.target.checked);
                                        }}
                                        disabled={isGenerating || isLoadingMedia || isPromptHelperLoading}
                                    />
                                </label>
                                <div className="space-y-1.5">
                                    <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Presets</div>
                                    <div className="grid grid-cols-[2.5rem_2.5rem_minmax(0,1fr)_2.5rem] items-center gap-2">
                                        <Button
                                            type="button"
                                            variant={isConfirmingPresetOverwrite ? 'default' : 'outline'}
                                            size="icon"
                                            onClick={() => void overwriteSelectedPresetWithInlineConfirm()}
                                            disabled={!selectedPreset || isGenerating || isLoadingMedia || isPromptHelperLoading || isSyncingVideoPresets}
                                            className={`h-10 w-10 shrink-0 ${isConfirmingPresetOverwrite ? 'bg-primary text-primary-foreground' : ''}`}
                                            aria-label={isConfirmingPresetOverwrite ? `Confirm save ${selectedPreset?.name || 'selected preset'}` : 'Save current settings to selected img2vid preset'}
                                            title={selectedPreset ? (isConfirmingPresetOverwrite ? 'Confirm save to selected preset' : 'Save to selected preset') : 'Select a preset to overwrite'}
                                        >
                                            {isConfirmingPresetOverwrite ? <Check className="h-4 w-4" /> : <Save className="h-4 w-4" />}
                                        </Button>
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="icon"
                                            onClick={openPresetNameDialog}
                                            disabled={isGenerating || isLoadingMedia || isPromptHelperLoading || isSyncingVideoPresets}
                                            className="h-10 w-10 shrink-0"
                                            aria-label="Save current img2vid preset"
                                            title="Save current img2vid preset"
                                        >
                                            <Plus className="h-4 w-4" />
                                        </Button>
                                        <div
                                            className="flex h-10 min-w-0 items-center rounded-md border border-border bg-background px-3 text-sm text-foreground"
                                            data-testid="video-create-selected-preset"
                                        >
                                            <span className="truncate">{selectedPreset?.name || '-'}</span>
                                        </div>
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="icon"
                                            onClick={() => {
                                                setConfirmingPresetDeleteId(null);
                                                setIsConfirmingPresetOverwrite(false);
                                                setIsPresetSelectorOpen(true);
                                            }}
                                            disabled={isGenerating || isLoadingMedia || isPromptHelperLoading || isSyncingVideoPresets}
                                            className="h-10 w-10 shrink-0"
                                            aria-label="Select img2vid preset"
                                            title="Select img2vid preset"
                                        >
                                            <ChevronDown className="h-4 w-4" />
                                        </Button>
                                    </div>
                                </div>
                            </div>
                        ) : null}
                    </div>
                )}

                {/* Basic Parameters */}
                {renderDimensionPair(currentModel.parameters.filter(p => p.group === 'basic'))}
                {currentModel.parameters.filter(p => p.group === 'basic' && isParameterVisible(p) && p.name !== 'width' && p.name !== 'height').map(param => (
                    <div key={`${param.name}-${param.default}`} className="space-y-2">
                        <Label className="text-xs">{param.label}</Label>
                        {param.type === 'boolean' ? (
                            <div className="flex items-center gap-2">
                                <input
                                    type="checkbox"
                                    name={param.name}
                                    id={param.name}
                                    aria-label={param.label}
                                    className="rounded border-border"
                                    checked={parameterValues[param.name] ?? param.default}
                                    onChange={(e) => handleParameterChange(param.name, e.target.checked)}
                                />
                                <label htmlFor={param.name} className="text-xs text-muted-foreground">{t('generationForm.enable')}</label>
                            </div>
                        ) : param.type === 'select' && param.control === 'segmented' ? (
                            <div className="grid grid-cols-2 overflow-hidden rounded-md border border-border bg-muted/20">
                                {param.options?.map(opt => (
                                    <button
                                        key={opt}
                                        type="button"
                                        className={`h-8 text-xs font-medium tabular-nums transition-colors ${String(parameterValues[param.name] ?? param.default) === opt ? 'bg-primary/15 text-primary' : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground'}`}
                                        onClick={() => handleParameterChange(param.name, opt)}
                                    >
                                        {opt}
                                    </button>
                                ))}
                            </div>
                        ) : param.type === 'select' ? (
                            <select
                                name={param.name}
                                className="w-full p-2 rounded-md border border-border bg-background text-sm"
                                value={parameterValues[param.name] ?? param.default}
                                onChange={(e) => handleParameterChange(param.name, e.target.value)}
                            >
                                {param.options?.map(opt => (
                                    <option key={opt} value={opt} className="bg-zinc-950 text-zinc-100">{opt}</option>
                                ))}
                            </select>
                        ) : param.type === 'string' ? (
                            <Input
                                type="text"
                                name={param.name}
                                value={parameterValues[param.name] ?? param.default}
                                className="h-8 text-sm"
                                onChange={(e) => handleParameterChange(param.name, e.target.value)}
                            />
                        ) : (
                            <Input
                                type="number"
                                name={param.name}
                                value={parameterValues[param.name] ?? param.default}
                                min={param.min}
                                max={param.max}
                                step={param.step}
                                className="h-8 text-sm"
                                onChange={(e) => handleParameterChange(param.name, parseFloat(e.target.value))}
                            />
                        )}
                    </div>
                ))}

                {/* Dimensions - Always Visible */}
                {currentModel.capabilities.dimensions && currentModel.capabilities.dimensions.length > 0 && (
                    <div className="space-y-2">
                        <Label className="text-xs">{t('generationForm.size')}</Label>
                        <select
                            name="dimensions"
                            className="w-full p-2 rounded-md border border-border bg-background text-sm"
                        >
                            {currentModel.capabilities.dimensions.map(dim => (
                                <option key={dim} value={dim} className="bg-zinc-950 text-zinc-100">{dim}</option>
                            ))}
                        </select>
                    </div>
                )}

                {/* Advanced Settings */}
                <div className={`border-t border-border ${isPhoneLayout ? 'pt-3' : 'pt-4'}`}>
                    <button
                        type="button"
                        onClick={() => setShowAdvanced(!showAdvanced)}
                        className="flex items-center justify-between w-full text-xs font-medium text-muted-foreground hover:text-foreground transition-colors mb-4"
                    >
                        <span>{t('generationForm.advancedSettings')}</span>
                        <svg
                            xmlns="http://www.w3.org/2000/svg"
                            viewBox="0 0 20 20"
                            fill="currentColor"
                            className={`w-4 h-4 transition-transform ${showAdvanced ? 'rotate-180' : ''}`}
                        >
                            <path fillRule="evenodd" d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z" clipRule="evenodd" />
                        </svg>
                    </button>

                    <div className={`space-y-4 animate-in slide-in-from-top-2 duration-200 ${showAdvanced ? '' : 'hidden'}`}>
                        {/* Duration */}
                        {currentModel.capabilities.durations && currentModel.capabilities.durations.length > 0 && (
                            <div className="space-y-2">
                                <Label className="text-xs">{t('generationForm.duration')}</Label>
                                <div className="flex gap-2">
                                    {currentModel.capabilities.durations.map(dur => (
                                        <button
                                            key={dur}
                                            type="button"
                                            className="flex-1 py-1.5 px-3 rounded-md border border-border bg-background hover:bg-muted text-xs transition-colors"
                                        >
                                            {dur}s
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* Advanced Parameters */}
                        {/* Special handling for WAN 2.2 LoRA pairs (4 pairs = 8 LoRAs) */}
                        {supportsWanLoraPairsForModel(currentModel.id) && (
                            <>
                                <LoRAPairSelector
                                    highValue={parameterValues['lora_high_1'] || ''}
                                    lowValue={parameterValues['lora_low_1'] || ''}
                                    highWeight={loraHigh1Weight}
                                    lowWeight={loraLow1Weight}
                                    onHighChange={(value) => handleParameterChange('lora_high_1', value)}
                                    onLowChange={(value) => handleParameterChange('lora_low_1', value)}
                                    onHighWeightChange={(weight) => handleWanLoraWeightChange('lora_high_1_weight', weight, setLoraHigh1Weight)}
                                    onLowWeightChange={(weight) => handleWanLoraWeightChange('lora_low_1_weight', weight, setLoraLow1Weight)}
                                    availableLoras={availableLoras}
                                    onManageClick={() => setShowLoRADialog(true)}
                                />
                                <LoRAPairSelector
                                    highValue={parameterValues['lora_high_2'] || ''}
                                    lowValue={parameterValues['lora_low_2'] || ''}
                                    highWeight={loraHigh2Weight}
                                    lowWeight={loraLow2Weight}
                                    onHighChange={(value) => handleParameterChange('lora_high_2', value)}
                                    onLowChange={(value) => handleParameterChange('lora_low_2', value)}
                                    onHighWeightChange={(weight) => handleWanLoraWeightChange('lora_high_2_weight', weight, setLoraHigh2Weight)}
                                    onLowWeightChange={(weight) => handleWanLoraWeightChange('lora_low_2_weight', weight, setLoraLow2Weight)}
                                    availableLoras={availableLoras}
                                    onManageClick={() => setShowLoRADialog(true)}
                                />
                                <LoRAPairSelector
                                    highValue={parameterValues['lora_high_3'] || ''}
                                    lowValue={parameterValues['lora_low_3'] || ''}
                                    highWeight={loraHigh3Weight}
                                    lowWeight={loraLow3Weight}
                                    onHighChange={(value) => handleParameterChange('lora_high_3', value)}
                                    onLowChange={(value) => handleParameterChange('lora_low_3', value)}
                                    onHighWeightChange={(weight) => handleWanLoraWeightChange('lora_high_3_weight', weight, setLoraHigh3Weight)}
                                    onLowWeightChange={(weight) => handleWanLoraWeightChange('lora_low_3_weight', weight, setLoraLow3Weight)}
                                    availableLoras={availableLoras}
                                    onManageClick={() => setShowLoRADialog(true)}
                                />
                                <LoRAPairSelector
                                    highValue={parameterValues['lora_high_4'] || ''}
                                    lowValue={parameterValues['lora_low_4'] || ''}
                                    highWeight={loraHigh4Weight}
                                    lowWeight={loraLow4Weight}
                                    onHighChange={(value) => handleParameterChange('lora_high_4', value)}
                                    onLowChange={(value) => handleParameterChange('lora_low_4', value)}
                                    onHighWeightChange={(weight) => handleWanLoraWeightChange('lora_high_4_weight', weight, setLoraHigh4Weight)}
                                    onLowWeightChange={(weight) => handleWanLoraWeightChange('lora_low_4_weight', weight, setLoraLow4Weight)}
                                    availableLoras={availableLoras}
                                    onManageClick={() => setShowLoRADialog(true)}
                                />
                            </>
                        )}

                        {renderDimensionPair(currentModel.parameters.filter(p => !p.group || p.group === 'advanced'))}
                        {currentModel.parameters.filter(p => {
                            // Filter out LoRA parameters for WAN 2.2 (handled by LoRAPairSelector)
                            if (supportsWanLoraPairsForModel(currentModel.id) && (
                                p.name === 'lora_high_1' || p.name === 'lora_low_1' ||
                                p.name === 'lora_high_2' || p.name === 'lora_low_2' ||
                                p.name === 'lora_high_3' || p.name === 'lora_low_3' ||
                                p.name === 'lora_high_4' || p.name === 'lora_low_4'
                            )) {
                                return false;
                            }
                            if (p.name === 'width' || p.name === 'height') {
                                return false;
                            }
                            return isAdvancedParameterVisible(p);
                        }).map(param => (
                            <div key={`${param.name}-${param.default}`} className="space-y-2">
                                {param.type === 'lora-selector' ? (
                                    <LoRASelector
                                        value={parameterValues[param.name] || ''}
                                        onChange={(value) => handleParameterChange(param.name, value)}
                                        label={param.label}
                                        description={param.description}
                                        availableLoras={currentModel.id === 'ltx25' ? LTX25_SELECTOR_FILES : availableLoras}
                                        onManageClick={currentModel.id === 'ltx25' ? undefined : () => setShowLoRADialog(true)}
                                    />
                                ) : (
                                    <>
                                        <Label className="text-xs">{param.label}</Label>
                                        {param.type === 'boolean' ? (
                                            <div className="flex items-center gap-2">
                                                <input
                                                    type="checkbox"
                                                    name={param.name}
                                                    id={param.name}
                                                    aria-label={param.label}
                                                    className="rounded border-border"
                                                    checked={parameterValues[param.name] ?? param.default}
                                                    onChange={(e) => handleParameterChange(param.name, e.target.checked)}
                                                />
                                                <label htmlFor={param.name} className="text-xs text-muted-foreground">{t('generationForm.enable')}</label>
                                            </div>
                                        ) : param.type === 'select' && param.control === 'segmented' ? (
                                            <div className="grid grid-cols-2 overflow-hidden rounded-md border border-border bg-muted/20">
                                                {param.options?.map(opt => (
                                                    <button
                                                        key={opt}
                                                        type="button"
                                                        className={`h-8 text-xs font-medium tabular-nums transition-colors ${String(parameterValues[param.name] ?? param.default) === opt ? 'bg-primary/15 text-primary' : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground'}`}
                                                        onClick={() => handleParameterChange(param.name, opt)}
                                                    >
                                                        {opt}
                                                    </button>
                                                ))}
                                            </div>
                                        ) : param.type === 'select' ? (
                                            <select
                                                name={param.name}
                                                className="w-full p-2 rounded-md border border-border bg-background text-sm"
                                                value={parameterValues[param.name] ?? param.default}
                                                onChange={(e) => handleParameterChange(param.name, e.target.value)}
                                            >
                                                {param.options?.map(opt => (
                                                    <option key={opt} value={opt} className="bg-zinc-950 text-zinc-100">{opt}</option>
                                                ))}
                                            </select>
                                        ) : param.type === 'string' ? (
                                            <Input
                                                type="text"
                                                name={param.name}
                                                value={parameterValues[param.name] ?? param.default}
                                                className="h-8 text-sm"
                                                onChange={(e) => handleParameterChange(param.name, e.target.value)}
                                            />
                                        ) : currentModel.id === 'ltx25' && /^ltxLoraWeight[12]$/.test(param.name) ? (
                                            <>
                                                <Input
                                                    type="text"
                                                    inputMode="decimal"
                                                    name={param.name}
                                                    aria-label={param.label}
                                                    aria-invalid={!!parseLtx25LoraWeightInput(parameterValues[param.name] ?? param.default).error}
                                                    aria-describedby={`${param.name}-error`}
                                                    value={parameterValues[param.name] ?? param.default}
                                                    className="h-8 text-sm"
                                                    onChange={(e) => handleParameterChange(param.name, e.target.value)}
                                                />
                                                {parseLtx25LoraWeightInput(parameterValues[param.name] ?? param.default).error && (
                                                    <div id={`${param.name}-error`} className="text-xs text-destructive">
                                                        {parseLtx25LoraWeightInput(parameterValues[param.name] ?? param.default).error}
                                                    </div>
                                                )}
                                            </>
                                        ) : param.control === 'slider' ? (
                                            <div className="space-y-2">
                                                <div className="flex items-center gap-3">
                                                    <input
                                                        type="range"
                                                        name={param.name}
                                                        value={parameterValues[param.name] ?? param.default}
                                                        min={param.min}
                                                        max={param.max}
                                                        step={param.step}
                                                        aria-label={param.label}
                                                        className="h-2 w-full accent-primary"
                                                        onChange={(event) => handleParameterChange(param.name, Number(event.target.value))}
                                                    />
                                                    <div className="w-8 rounded border border-border bg-muted/40 px-2 py-1 text-center text-xs tabular-nums text-foreground">
                                                        {parameterValues[param.name] ?? param.default}
                                                    </div>
                                                </div>
                                            </div>
                                        ) : (
                                            <Input
                                                type="number"
                                                name={param.name}
                                                value={parameterValues[param.name] ?? param.default}
                                                min={param.min}
                                                max={param.max}
                                                step={param.step}
                                                className="h-8 text-sm"
                                                onChange={(e) => handleParameterChange(param.name, parseFloat(e.target.value))}
                                            />
                                        )}
                                    </>
                                )}
                            </div>
                        ))}
                    </div>
                </div>

                <div className="pt-2">
                    {message && (
                        <div role={message.type === 'error' ? 'alert' : 'status'} className={`p-3 rounded-md text-sm mb-2 ${message.type === 'success' ? 'bg-green-500/10 text-green-500' : 'bg-red-500/10 text-red-500'}`}>
                            {message.text}
                        </div>
                    )}
                    <Button
                        type="submit"
                        disabled={isGenerating || isLoadingMedia || isPromptHelperLoading}
                        className="w-full bg-primary text-primary-foreground hover:bg-primary/90 font-semibold py-2.5"
                    >
                        {isLoadingMedia ? t('generationForm.loadingMedia') : isGenerating ? t('generationForm.generating') : t('generationForm.generate')}
                    </Button>
                </div>
            </form>

            <Dialog
                open={isGalleryReferencePickerOpen}
                onOpenChange={(open) => {
                    setIsGalleryReferencePickerOpen(open);
                    if (!open) {
                        setGalleryReferenceError(null);
                        setSelectingGalleryReferenceId(null);
                        setGalleryReferencePages({});
                        setGalleryReferenceTotalCount(0);
                        galleryReferenceLoadingPagesRef.current.clear();
                        galleryReferenceGenerationRef.current += 1;
                    }
                }}
            >
                <DialogContent className="flex max-h-[86dvh] flex-col overflow-hidden p-0 sm:max-w-3xl">
                    <DialogHeader className="border-b px-4 py-4">
                        <DialogTitle>Choose reference image</DialogTitle>
                        <DialogDescription>Select a starting or reference image from this workspace’s Gallery.</DialogDescription>
                    </DialogHeader>
                    <div className="space-y-3 px-4 py-4">
                        <MobileGalleryTagSearch key={activeWorkspaceId || 'no-workspace'} workspaceId={activeWorkspaceId || null}
                            value={galleryReferenceTagQuery} onSearch={handleGalleryReferenceSearch}
                            options={{ bucket: 'all', type: 'image', onlyTrashed: false }} />
                        {galleryReferenceError ? (
                            <div className="rounded-md bg-red-500/10 px-3 py-2 text-sm text-red-400">{galleryReferenceError}</div>
                        ) : null}
                    </div>
                    <div ref={galleryReferenceScrollRef} className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
                        {isGalleryReferenceLoading ? (
                            <div className="flex h-48 items-center justify-center text-sm text-muted-foreground">
                                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                Loading Gallery...
                            </div>
                        ) : galleryReferenceTotalCount === 0 ? (
                            <div className="rounded-md border border-dashed border-border px-3 py-8 text-center text-sm text-muted-foreground">
                                No Gallery images found.
                            </div>
                        ) : (
                            <div
                                className="relative w-full"
                                style={{ height: `${galleryReferenceRowVirtualizer.getTotalSize()}px` }}
                                data-testid="wan-animate-gallery-reference-grid"
                            >
                                {galleryReferenceVirtualRows.map((virtualRow) => {
                                    const rowStart = virtualRow.index * galleryReferenceColumnCount;
                                    return (
                                        <div
                                            key={virtualRow.key}
                                            className="absolute left-0 top-0 grid w-full gap-2"
                                            style={{
                                                transform: `translateY(${virtualRow.start}px)`,
                                                gridTemplateColumns: `repeat(${galleryReferenceColumnCount}, minmax(0, 1fr))`,
                                                height: `${galleryReferenceRowSize}px`,
                                            }}
                                        >
                                            {Array.from({ length: galleryReferenceColumnCount }).map((_, columnIndex) => {
                                                const absoluteIndex = rowStart + columnIndex;
                                                if (absoluteIndex >= galleryReferenceTotalCount) {
                                                    return <div key={`empty-${absoluteIndex}`} className="h-full" />;
                                                }

                                                const asset = galleryReferenceItemsByAbsoluteIndex[absoluteIndex];
                                                if (!asset) {
                                                    return (
                                                        <div
                                                            key={`placeholder-${absoluteIndex}`}
                                                            className="h-full rounded-md border border-border bg-muted/30"
                                                        />
                                                    );
                                                }

                                                const imageUrl = asset.thumbnailUrl || asset.previewUrl || asset.originalUrl;
                                                const isSelecting = selectingGalleryReferenceId === asset.id;
                                                return (
                                                    <button
                                                        key={asset.id}
                                                        type="button"
                                                        className="group relative h-full overflow-hidden rounded-md border border-border bg-black text-left focus:outline-none focus:ring-2 focus:ring-primary/70 disabled:opacity-60"
                                                        onClick={(event) => void handleSelectGalleryReference(asset,
                                                            event.currentTarget.getBoundingClientRect().top - (galleryReferenceScrollRef.current?.getBoundingClientRect().top || 0))}
                                                        disabled={!!selectingGalleryReferenceId}
                                                        aria-label={`Use Gallery image ${asset.id}`}
                                                        title="Use as reference image"
                                                    >
                                                        <img src={imageUrl} alt="" className="h-full w-full object-cover transition-transform group-hover:scale-[1.03]" />
                                                        <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 to-transparent px-2 py-2">
                                                            <div className="truncate text-[11px] font-medium text-white">{asset.prompt || asset.id}</div>
                                                        </div>
                                                        {isSelecting ? (
                                                            <div className="absolute inset-0 flex items-center justify-center bg-black/55 text-white">
                                                                <Loader2 className="h-5 w-5 animate-spin" />
                                                            </div>
                                                        ) : null}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                </DialogContent>
            </Dialog>

            <Dialog
                open={isPresetSelectorOpen}
                onOpenChange={(open) => {
                    setIsPresetSelectorOpen(open);
                    if (!open) {
                        setConfirmingPresetDeleteId(null);
                    }
                }}
            >
                <DialogContent className="max-h-[80dvh] overflow-hidden p-0 sm:max-w-md">
                    <DialogHeader className="border-b px-4 py-4">
                        <DialogTitle>Presets</DialogTitle>
                    </DialogHeader>
                    <div className="max-h-[60dvh] overflow-y-auto px-4 py-4">
                        <div className="space-y-2">
                            <button
                                type="button"
                                className={`flex h-12 w-full items-center justify-between rounded-md border px-3 text-left ${!selectedPresetId ? 'border-primary/40 bg-primary/5' : 'border-border bg-background hover:bg-accent/40'}`}
                                onClick={() => {
                                    setSelectedPresetId('');
                                    setConfirmingPresetDeleteId(null);
                                    setIsConfirmingPresetOverwrite(false);
                                    setIsPresetSelectorOpen(false);
                                }}
                            >
                                <span className="min-w-0 truncate text-sm font-medium">No preset</span>
                                {!selectedPresetId ? <Check className="h-4 w-4 shrink-0 text-primary" /> : null}
                            </button>

                            {currentModelPresets.length === 0 ? (
                                <div className="rounded-md border border-dashed border-border px-3 py-6 text-sm text-muted-foreground">
                                    No presets saved yet.
                                </div>
                            ) : (
                                currentModelPresets.map((preset) => {
                                    const isSelected = selectedPresetId === preset.id;
                                    const isConfirmingDelete = confirmingPresetDeleteId === preset.id;
                                    return (
                                        <div
                                            key={preset.id}
                                            className={`grid grid-cols-[minmax(0,1fr)_2.25rem] items-center gap-2 rounded-md border p-1 ${isSelected ? 'border-primary/40 bg-primary/5' : 'border-border bg-background'}`}
                                        >
                                            <button
                                                type="button"
                                                className="min-w-0 rounded px-2 py-2 text-left hover:bg-accent/40"
                                                onClick={() => applyVideoPreset(preset)}
                                            >
                                                <div className="truncate text-sm font-medium text-foreground">{preset.name}</div>
                                                <div className="mt-0.5 truncate text-xs text-muted-foreground">{preset.prompt.trim() || 'Empty prompt'}</div>
                                            </button>
                                            <Button
                                                type="button"
                                                variant={isConfirmingDelete ? 'default' : 'ghost'}
                                                size="icon"
                                                className={`h-9 w-9 ${isConfirmingDelete ? 'bg-red-500 text-white hover:bg-red-400' : 'text-muted-foreground hover:text-red-300'}`}
                                                onClick={() => void deletePresetWithInlineConfirm(preset.id)}
                                                disabled={isSyncingVideoPresets}
                                                aria-label={isConfirmingDelete ? `Confirm delete ${preset.name}` : `Delete ${preset.name}`}
                                                title={isConfirmingDelete ? 'Confirm delete' : 'Delete preset'}
                                            >
                                                {isConfirmingDelete ? <Check className="h-4 w-4" /> : <Trash2 className="h-4 w-4" />}
                                            </Button>
                                        </div>
                                    );
                                })
                            )}
                        </div>
                    </div>
                </DialogContent>
            </Dialog>

            <Dialog
                open={isPresetNameDialogOpen}
                onOpenChange={(open) => {
                    setIsPresetNameDialogOpen(open);
                    if (!open) {
                        setPresetNameDraft('');
                    }
                }}
            >
                <DialogContent className="sm:max-w-sm">
                    <DialogHeader>
                        <DialogTitle>Name preset</DialogTitle>
                    </DialogHeader>
                    <div className="space-y-2">
                        <Label htmlFor="video-create-preset-name">Name</Label>
                        <Input
                            id="video-create-preset-name"
                            value={presetNameDraft}
                            onChange={(event) => setPresetNameDraft(event.target.value)}
                            onKeyDown={(event) => {
                                if (!isSubmitShortcut(event) && event.key !== 'Enter') return;
                                event.preventDefault();
                                void saveCurrentPreset();
                            }}
                            autoFocus
                            maxLength={80}
                            placeholder="Preset name"
                        />
                    </div>
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={() => setIsPresetNameDialogOpen(false)}>
                            Cancel
                        </Button>
                        <Button type="button" onClick={() => void saveCurrentPreset()} disabled={!presetNameDraft.trim() || isSyncingVideoPresets}>
                            Save
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {isDesktopCreateSurface && (
                <Dialog open={isPromptEditorOpen} onOpenChange={setIsPromptEditorOpen}>
                    <DialogContent className="max-w-5xl border-border bg-background text-foreground">
                        <DialogHeader>
                            <DialogTitle>Edit video prompt</DialogTitle>
                            <DialogDescription>Use the larger editor for long prompts. Press Ctrl+Enter to save and close.</DialogDescription>
                        </DialogHeader>
                        <PromptTemplateTextarea
                            enableCharacterReferences
                            previewSeed={parameterValues.seed}
                            randomizeSeed={randomizeSeed}
                            value={promptEditorDraft}
                            onChange={setPromptEditorDraft}
                            workspaceId={activeWorkspaceId}
                            promptWildcardSelections={promptEditorWildcardSelections}
                            onPromptWildcardSelectionsChange={setPromptEditorWildcardSelections}
                            autoFocus
                            onKeyDown={(event) => {
                                if (isSubmitShortcut(event)) {
                                    event.preventDefault();
                                    savePromptEditor();
                                }
                            }}
                            className="min-h-[60vh] w-full resize-y rounded-lg border border-border bg-secondary/50 p-4 text-sm leading-6 text-foreground outline-none placeholder:text-muted-foreground/50 focus:border-primary focus:ring-1 focus:ring-primary"
                            placeholder={t('generationForm.describeYourVideo')}
                            testId="video-create-prompt-editor-textarea"
                        />
                        <DialogFooter className="gap-2 sm:space-x-0">
                            <Button type="button" variant="outline" onClick={() => setIsPromptEditorOpen(false)}>
                                Cancel
                            </Button>
                            <Button type="button" onClick={savePromptEditor}>
                                Save prompt
                            </Button>
                        </DialogFooter>
                    </DialogContent>
                </Dialog>
            )}

            <Dialog
                open={isPromptHelperOpen}
                onOpenChange={(open) => {
                    setIsPromptHelperOpen(open);
                    if (!open) {
                        setPromptHelperError(null);
                        setPromptHelperDebug(null);
                    }
                }}
            >
                <DialogContent className="sm:max-w-4xl max-h-[85vh] overflow-hidden flex flex-col">
                    <DialogHeader>
                        <DialogTitle>Prompt Helper</DialogTitle>
                    </DialogHeader>
                    <div className="space-y-3 overflow-y-auto pr-1">
                        <Label htmlFor="video-prompt-helper-instruction">Instruction</Label>
                        <textarea
                            id="video-prompt-helper-instruction"
                            className="w-full min-h-[140px] p-3 rounded-lg border border-border bg-secondary/50 text-sm resize-none focus:ring-1 focus:ring-primary focus:border-primary transition-all placeholder:text-muted-foreground/50"
                            placeholder="Describe how to improve or generate the WAN 2.2 video prompt"
                            value={promptHelperInstruction}
                            onChange={(e) => setPromptHelperInstruction(e.target.value)}
                            onKeyDown={(event) => {
                                if (!isSubmitShortcut(event)) return;
                                event.preventDefault();
                                void submitPromptHelper();
                            }}
                        />
                        <div className="flex items-center justify-between rounded-lg border border-border bg-secondary/30 px-3 py-2">
                            <div>
                                <div className="text-sm font-medium">Change negative</div>
                                <div className="text-xs text-muted-foreground">If enabled, apply the negative prompt returned by the model.</div>
                            </div>
                            <button
                                type="button"
                                role="switch"
                                aria-checked={promptHelperChangeNegative}
                                onClick={() => setPromptHelperChangeNegative((prev) => !prev)}
                                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 ${promptHelperChangeNegative ? 'bg-primary' : 'bg-muted'}`}
                            >
                                <span
                                    className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out ${promptHelperChangeNegative ? 'translate-x-5' : 'translate-x-0'}`}
                                />
                            </button>
                        </div>
                        {promptHelperError && (
                            <div className="rounded-md bg-red-500/10 px-3 py-2 text-sm text-red-400 space-y-3">
                                <div>{promptHelperError}</div>
                                {promptHelperDebug && (
                                    <div className="grid gap-3 lg:grid-cols-2">
                                        <div className="rounded-md border border-border bg-background/60 p-3">
                                            <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">content</div>
                                            <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words text-xs text-foreground">{promptHelperDebug.content || '(empty)'}</pre>
                                        </div>
                                        <div className="rounded-md border border-border bg-background/60 p-3">
                                            <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">reasoning_content</div>
                                            <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words text-xs text-foreground">{promptHelperDebug.reasoningContent || '(empty)'}</pre>
                                        </div>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={() => setIsPromptHelperOpen(false)} disabled={isPromptHelperLoading}>
                            Cancel
                        </Button>
                        <Button
                            type="button"
                            onClick={() => void submitPromptHelper()}
                            disabled={isPromptHelperLoading || !promptHelperInstruction.trim() || !isPromptHelperConfigured}
                            className="gap-2"
                        >
                            {isPromptHelperLoading && <Loader2 className="h-4 w-4 animate-spin" />}
                            {isPromptHelperLoading ? 'Applying...' : 'Apply'}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* LoRA Management Dialog */}
            <LoRAManagementDialog
                open={showLoRADialog}
                onOpenChange={setShowLoRADialog}
                onLoRAUploaded={fetchAvailableLoras}
                workspaceId={activeWorkspaceId || undefined}
            />
            {fullscreenReferenceUrl ? (
                <div
                    className="fixed inset-0 z-[120] flex items-center justify-center bg-black/95 p-4"
                    role="dialog"
                    aria-modal="true"
                    aria-label="Video reference image fullscreen"
                    onClick={() => setFullscreenReferenceUrl(null)}
                    data-testid="video-create-reference-fullscreen"
                >
                    <button
                        type="button"
                        className="absolute right-4 top-4 rounded-full bg-black/50 p-2 text-white hover:bg-white/15 focus:outline-none focus:ring-2 focus:ring-white/70"
                        onClick={(event) => {
                            event.stopPropagation();
                            setFullscreenReferenceUrl(null);
                        }}
                        aria-label="Close video reference image fullscreen"
                    >
                        <X className="h-5 w-5" />
                    </button>
                    <img
                        src={fullscreenReferenceUrl}
                        alt="Video reference fullscreen"
                        className="max-h-[calc(100dvh-2rem)] max-w-[calc(100vw-2rem)] object-contain"
                    />
                </div>
            ) : null}
        </div>
    );
}
