import sharp from 'sharp';
import { getVideoSourceOrientationError } from '@/lib/create/videoSourceOrientation';
import { ltx25ValidationError } from '@/lib/models/ltx25';
import { ltx25GenerationSettings } from '@/lib/models/ltx25Loras';
import { identityControls, type IdentityControls } from "@/lib/datasetStudio/schema";
import { renderCreatePrompt } from '@/lib/generation/renderCreatePrompt';
import { resolveImageVibe } from '@/lib/vibes/resolveImageVibe';
import { WorkspaceError } from '@/lib/workspaces/context';
import { generationErrorMessage } from '@/lib/generation/imageModelPolicy';
import { validateContentReferences } from '@/lib/workspaces/references';
import { registerWorkspaceFile } from '@/lib/workspaces/files';
import { storageTarget } from '@/lib/workspaces/storage';
import { validateGenerationLoras, resolveLoraReference, withGenerationLoraPins } from '@/lib/workspaces/loraAccess';
import { prisma as workspacePrisma } from '@/lib/prisma';
import { NextResponse } from 'next/server';
import { PrismaClient } from '@prisma/client';
import RunPodService from '@/lib/runpodService';
import SettingsService from '@/lib/settingsService';
import ElevenLabsService from '@/lib/elevenlabsService';
import S3Service from '@/lib/s3Service';
import { processFileUpload } from '@/lib/serverFileUtils';
import { createSecureStateSkeleton, createStructuredEnvelope, decodeMasterKey, uploadEncryptedMediaInput, buildAttemptPaths, buildOutputFileName } from '@/lib/secureTransport';
import { startRunPodSupervisor } from '@/lib/runpodSupervisor';
import { mkdirSync } from 'fs';
import { writeFile } from 'fs/promises';
import { join } from 'path';
import { getApiMessage } from '@/lib/apiMessages';
import { getModelById } from '@/lib/models/modelConfig';
import { resolveJobWorkspaceId } from '@/lib/defaultWorkspace';
import { v4 as uuidv4 } from 'uuid';
import type { SceneSnapshot } from '@/lib/prompt-constructor/types';
import { ensureStudioSessionMaterializationTaskForJob } from '@/lib/studio-sessions/server';
import { hasResolvedPromptVariants, resolvePromptVariants } from '@/lib/generation/promptVariants';
import { expandPromptWildcards } from '@/lib/prompt-wildcards/server';
import { normalizePromptWildcardSelections } from '@/lib/prompt-wildcards/selections';
import { prependVideoSourcePrompt, sourceImagePromptText, MISSING_SOURCE_PROMPT } from '@/lib/create/videoPrompt';
import { getSourceImagePromptVersions } from '@/lib/promptVersions';

const prisma = workspacePrisma;
const settingsService = new SettingsService();

function parseSceneSnapshot(value: FormDataEntryValue | null): SceneSnapshot | null {
    if (typeof value !== 'string' || !value.trim()) return null;

    try {
        const parsed = JSON.parse(value);
        if (parsed && parsed.templateId === 'scene_template_v2' && parsed.state && typeof parsed.renderedPrompt === 'string') {
            return parsed as SceneSnapshot;
        }
    } catch (error) {
        console.warn('Failed to parse scene snapshot from generation request:', error);
    }

    return null;
}

function parseSourceImageGenerationSnapshot(value: FormDataEntryValue | null): Record<string, any> | null {
    if (typeof value !== 'string' || !value.trim()) return null;

    try {
        const parsed = JSON.parse(value);
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, any> : null;
    } catch (error) {
        console.warn('Failed to parse source image generation snapshot from generation request:', error);
        return null;
    }
}

function parsePromptWildcardSelections(value: FormDataEntryValue | null) {
    if (typeof value !== 'string' || !value.trim()) return {};
    try {
        return normalizePromptWildcardSelections(JSON.parse(value));
    } catch {
        return {};
    }
}

// Local storage directory
const LOCAL_STORAGE_DIR = join(process.cwd(), 'public', 'results');

// Ensure directory exists
try {
    mkdirSync(LOCAL_STORAGE_DIR, { recursive: true });
} catch (error) {
    // Directory already exists
}

// S3 upload helper - will be created per request with userId
function createUploadToS3(userId: string, language: 'ko' | 'en' = 'ko') {
    return async (file: File, fileName: string): Promise<{ s3Url: string; filePath: string }> => {
        console.log(`📤 Starting S3 upload for file: ${fileName}`);
        const { settings } = await settingsService.getSettings(userId);

        if (!settings.s3?.endpointUrl || !settings.s3?.accessKeyId || !settings.s3?.secretAccessKey) {
            throw new Error(getApiMessage('S3', 'SETTINGS_NOT_CONFIGURED', language));
        }

        const s3Service = new S3Service({
            endpointUrl: settings.s3.endpointUrl,
            accessKeyId: settings.s3.accessKeyId,
            secretAccessKey: settings.s3.secretAccessKey,
            bucketName: settings.s3.bucketName || 'my-bucket',
            region: settings.s3.region || 'us-east-1',
        });

        const fileBuffer = Buffer.from(await file.arrayBuffer());
        console.log(`📦 File buffer size: ${fileBuffer.length} bytes`);
        const result = await s3Service.uploadFile(fileBuffer, fileName, file.type);
        console.log(`✅ S3 upload complete:`, result);

        return result;
    };
}

// Internal-only hooks: never populated from public form fields.
export type PreparedSubmission = {
  video?: { addPrompt: boolean; inputVideoPrompt: string };
  upscale?: boolean;
  upscaleControls?: { wire: Record<string, unknown>; taskType: string };
  identityEdit?: IdentityControls;
  regional?: {
    globalLoraCount:number;
    regions:Array<{prompt:string;loraCount:number;maskBytes:Buffer;maskSha256:string}>;
  };
  prompt: string;
  metadata: Record<string, unknown>;
  beforeProviderSubmit: (evidence: { endpointId: string; secureState: unknown }) => Promise<void>;
  afterProviderAccepted: (runpodJobId: string) => Promise<void>;
};
export async function submitPreparedGeneration(formData: FormData, prepared: PreparedSubmission) {
  return withGenerationLoraPins(formData, () => submitOwnedGenerationFormData(formData, prepared));
}
export async function submitGenerationFormData(formData: FormData) {
    try {
        return await withGenerationLoraPins(formData, () => submitOwnedGenerationFormData(formData));
    } catch (error) {
        // Source-lease validation happens before the main submit handler.
        // Always return JSON so internal callers can preserve the actual cause.
        console.error('Generation submission preparation failed:', error);
        return NextResponse.json({
            success: false,
            error: generationErrorMessage(error),
        }, { status: error instanceof WorkspaceError ? error.status : 500 });
    }
}

async function submitOwnedGenerationFormData(formData: FormData, prepared?: PreparedSubmission) {
    try {

        // Extract basic info
        const userId = formData.get('userId') as string || 'user-with-settings';
        const modelId = formData.get('modelId') as string;
        if (prepared?.identityEdit) {
            identityControls.parse(prepared.identityEdit);
            if (modelId !== 'krea2-turbo' || process.env.ENGUI_DATASET_STUDIO_ENABLED !== '1')
                return NextResponse.json({error:'Dataset Identity Edit is not enabled.'},{status:409});
        } else if (formData.get('task_type') === 'identity_edit') {
            return NextResponse.json({error:'Use the authenticated Dataset Studio bridge for Identity Edit.'},{status:400});
        }
        if (prepared?.regional && (modelId !== 'krea2-turbo' || prepared.identityEdit))
            return NextResponse.json({error:'Regional generation requires a Krea2 MCP text plan.'},{status:400});
        if (!prepared?.regional && (formData.has('regions') || formData.has('regional') || formData.get('task_type') === 'regional'))
            return NextResponse.json({error:'Use an MCP prepared plan for regional generation.'},{status:400});
        const language = formData.get('language') as 'ko' | 'en' || 'ko';
        const workspaceId = formData.get('workspaceId') as string;
        const resolvedWorkspaceId = await resolveJobWorkspaceId(userId, workspaceId);
        await validateGenerationLoras(formData);
        const referenceData: Record<string, unknown> = {};
        for (const [key, value] of formData.entries()) {
          if (typeof value !== 'string') continue;
          if (['studioSessionContext', 'sceneSnapshot', 'sourceImageGenerationSnapshot'].includes(key)) {
            try { referenceData[key] = JSON.parse(value); } catch { referenceData[key] = value; }
          } else referenceData[key] = value;
        }
        await validateContentReferences(referenceData);

        if (!modelId) {
            return NextResponse.json({
                error: 'Missing required field: modelId',
            }, { status: 400 });
        }

        // Get model config
        const model = getModelById(modelId);
        if (!model) {
            return NextResponse.json({
                error: `Unknown model: ${modelId}`,
            }, { status: 400 });
        }

        if (modelId === 'qwen-image-edit-maskflow' && !prepared) {
            return NextResponse.json({ error: 'MaskFlow is available through MCP prepared plans only' }, { status: 400 });
        }
        const editMask = formData.get('editMask');
        if (modelId === 'qwen-image-edit-maskflow' && (!(editMask instanceof File) || editMask.size === 0)) {
            return NextResponse.json({ error: 'MaskFlow requires a prepared edit mask' }, { status: 400 });
        }
        console.log(`🎬 Processing ${model.name} generation request...`);

        // Extract prompt
        const basePrompt = typeof formData.get('prompt') === 'string' ? formData.get('prompt') as string : '';
        const selectedVibeId = typeof formData.get('selectedVibeId') === 'string' ? (formData.get('selectedVibeId') as string).trim() : '';
        if (selectedVibeId && (model.type !== 'image' || !model.inputs.includes('text'))) {
            return NextResponse.json({ success: false, error: 'Vibes are supported only for image prompts' }, { status: 400 });
        }
        let vibeResolution;
        try {
            vibeResolution = prepared ? { prompt: prepared.prompt, sourceVibe: undefined } : await resolveImageVibe(basePrompt, selectedVibeId, resolvedWorkspaceId);
        } catch {
            return NextResponse.json({ success: false, error: 'Selected Vibe is unavailable. Choose another Vibe or None.' }, { status: 400 });
        }
        const { prompt: rawPrompt, sourceVibe } = vibeResolution;
        const sceneSnapshot = parseSceneSnapshot(formData.get('sceneSnapshot'));
        const sourceImageGenerationSnapshot = parseSourceImageGenerationSnapshot(formData.get('sourceImageGenerationSnapshot'));
        const addPrompt = prepared?.video?.addPrompt ?? (formData.get('addPrompt') === 'true');
        if (addPrompt && (!model.inputs.includes('image') || model.type !== 'video'
            || !(formData.get('image') instanceof File) || !(formData.get('image') as File).size
            || !sourceImagePromptText(sourceImageGenerationSnapshot))) {
            return NextResponse.json({ success: false, error: MISSING_SOURCE_PROMPT }, { status: 400 });
        }
        const prefixSource = (text: string) => prependVideoSourcePrompt(text, sourceImageGenerationSnapshot, addPrompt && !prepared);

        const sourcePromptDocumentId = typeof formData.get('sourcePromptDocumentId') === 'string' ? (formData.get('sourcePromptDocumentId') as string).trim() : '';
        const sourcePromptDocumentTitle = typeof formData.get('sourcePromptDocumentTitle') === 'string' ? (formData.get('sourcePromptDocumentTitle') as string).trim() : '';
        const studioSessionContext = typeof formData.get('studioSessionContext') === 'string'
            ? (() => {
                try {
                    return JSON.parse(formData.get('studioSessionContext') as string);
                } catch {
                    return null;
                }
            })()
            : null;

        const secureModelIds = ['z-image', 'krea2-turbo', 'upscale', 'video-upscale', 'wan22', 'wan22-t2v', 'wan-animate', 'qwen-image-edit', 'qwen-image-edit-maskflow', 'ltx25'];
        const usesSecureTransport = secureModelIds.includes(modelId);

        // Process input files based on model.inputs
        const inputData: Record<string, any> = {};

        // Track media input paths for job reuse
        let imageInputPath: string | undefined;
        let videoInputPath: string | undefined;
        let audioInputPath: string | undefined;
        let primaryImageFile: File | undefined;
        let secondaryImageFile: File | undefined;
        let primaryVideoFile: File | undefined;

        // Handle image input
        if (model.inputs.includes('image')) {
            const imageKey = model.imageInputKey || 'image';
            const imageFile = formData.get('image') as File; // Always get from 'image' field in formData
            primaryImageFile = imageFile && imageFile.size > 0 ? imageFile : undefined;

            console.log(`🔍 Checking for image input (key: ${imageKey})`);
            console.log(`📁 Image file from formData:`, imageFile ? `${imageFile.name} (${imageFile.size} bytes)` : 'null');

            if (imageFile && imageFile.size > 0 && usesSecureTransport) {
                console.log(`🔒 Deferring image upload to secure media input pipeline for ${modelId}`);
            } else if (imageFile && imageFile.size > 0) {
                const imageFileName = `image_${uuidv4()}_${imageFile.name}`;
                console.log(`📤 Uploading image: ${imageFileName}`);
                try {
                    const uploadToS3 = createUploadToS3(userId, language);
                    const uploadResult = await processFileUpload(
                        imageFile,
                        imageFileName,
                        uploadToS3,
                        LOCAL_STORAGE_DIR
                    );
                    inputData[imageKey] = uploadResult.s3Path; // Store with the model's expected key
                    imageInputPath = uploadResult.webPath || uploadResult.s3Path; // Store for job reuse
                    console.log(`✅ Image uploaded to ${imageKey}: ${uploadResult.s3Path}`);
                    console.log(`📁 Image input path stored: ${imageInputPath}`);
                } catch (error) {
                    console.error(`❌ Failed to upload image:`, error);
                    return NextResponse.json({
                        error: getApiMessage('RUNPOD', 'S3_UPLOAD_FAILED', language),
                        requiresSetup: true,
                    }, { status: 400 });
                }
            } else {
                console.log(`⚠️ No image file provided or file is empty`);
            }

            // Handle second image input (based on model config)
            const image2Key = model.imageInput2Key;
            const imageFile2 = formData.get('image2') as File;
            secondaryImageFile = imageFile2 && imageFile2.size > 0 ? imageFile2 : undefined;

            if (model.inputs.includes('image2') && image2Key && imageFile2 && imageFile2.size > 0 && usesSecureTransport) {
                console.log(`🔒 Deferring second image upload to secure media input pipeline for ${modelId}`);
            } else if (model.inputs.includes('image2') && image2Key && imageFile2 && imageFile2.size > 0) {
                console.log(`🔍 Checking for second image input (key: ${image2Key})`);
                console.log(`📁 Second image file from formData:`, `${imageFile2.name} (${imageFile2.size} bytes)`);

                const imageFileName2 = `image2_${uuidv4()}_${imageFile2.name}`;
                console.log(`📤 Uploading second image: ${imageFileName2}`);
                try {
                    const uploadToS3 = createUploadToS3(userId, language);
                    const uploadResult = await processFileUpload(
                        imageFile2,
                        imageFileName2,
                        uploadToS3,
                        LOCAL_STORAGE_DIR
                    );
                    inputData[image2Key] = uploadResult.s3Path;
                    console.log(`✅ Second image uploaded to ${image2Key}: ${uploadResult.s3Path}`);
                } catch (error) {
                    console.error(`❌ Failed to upload second image:`, error);
                    return NextResponse.json({
                        error: getApiMessage('RUNPOD', 'S3_UPLOAD_FAILED', language),
                        requiresSetup: true,
                    }, { status: 400 });
                }
            }
        }

        // Handle video input
        if (model.inputs.includes('video')) {
            const videoKey = model.videoInputKey || 'video';
            const videoFile = formData.get('video') as File;
            primaryVideoFile = videoFile && videoFile.size > 0 ? videoFile : undefined;

            console.log(`🔍 Checking for video input (key: ${videoKey})`);
            console.log(`📁 Video file from formData:`, videoFile ? `${videoFile.name} (${videoFile.size} bytes)` : 'null');

            if (videoFile && videoFile.size > 0 && usesSecureTransport) {
                console.log(`🔒 Deferring video upload to secure media input pipeline for ${modelId}`);
            } else if (videoFile && videoFile.size > 0) {
                const videoFileName = `video_${uuidv4()}_${videoFile.name}`;
                console.log(`📤 Uploading video: ${videoFileName}`);
                try {
                    const uploadToS3 = createUploadToS3(userId, language);
                    const uploadResult = await processFileUpload(
                        videoFile,
                        videoFileName,
                        uploadToS3,
                        LOCAL_STORAGE_DIR
                    );
                    inputData[videoKey] = uploadResult.s3Path;
                    videoInputPath = uploadResult.webPath || uploadResult.s3Path; // Store for job reuse
                    console.log(`✅ Video uploaded: ${uploadResult.s3Path}`);
                    console.log(`📁 Video input path stored: ${videoInputPath}`);
                } catch (error) {
                    console.error(`❌ Failed to upload video:`, error);
                    return NextResponse.json({
                        error: getApiMessage('RUNPOD', 'S3_UPLOAD_FAILED', language),
                        requiresSetup: true,
                    }, { status: 400 });
                }
            } else {
                console.log(`⚠️ No video file provided or file is empty`);
            }
        }

        // Handle audio input
        if (model.inputs.includes('audio')) {
            const audioKey = model.audioInputKey || 'audio';
            const audioFile = formData.get('audio') as File;

            console.log(`🔍 Checking for audio input (key: ${audioKey})`);
            console.log(`📁 Audio file from formData:`, audioFile ? `${audioFile.name} (${audioFile.size} bytes)` : 'null');

            if (audioFile && audioFile.size > 0) {
                const audioFileName = `audio_${uuidv4()}_${audioFile.name}`;
                console.log(`📤 Uploading audio: ${audioFileName}`);
                try {
                    const uploadToS3 = createUploadToS3(userId, language);
                    const uploadResult = await processFileUpload(
                        audioFile,
                        audioFileName,
                        uploadToS3,
                        LOCAL_STORAGE_DIR
                    );
                    inputData[audioKey] = uploadResult.s3Path;
                    audioInputPath = uploadResult.webPath || uploadResult.s3Path; // Store for job reuse
                    console.log(`✅ Audio uploaded: ${uploadResult.s3Path}`);
                    console.log(`📁 Audio input path stored: ${audioInputPath}`);
                } catch (error) {
                    console.error(`❌ Failed to upload audio:`, error);
                    return NextResponse.json({
                        error: getApiMessage('RUNPOD', 'S3_UPLOAD_FAILED', language),
                        requiresSetup: true,
                    }, { status: 400 });
                }
            } else {
                console.log(`⚠️ No audio file provided or file is empty`);
            }

            // Handle second audio file (for multi-person scenarios)
            const audioFile2 = formData.get('audio2') as File;
            if (audioFile2 && audioFile2.size > 0) {
                const audioFileName2 = `audio2_${uuidv4()}_${audioFile2.name}`;
                console.log(`📤 Uploading second audio: ${audioFileName2}`);
                try {
                    const uploadToS3 = createUploadToS3(userId, language);
                    const uploadResult = await processFileUpload(
                        audioFile2,
                        audioFileName2,
                        uploadToS3,
                        LOCAL_STORAGE_DIR
                    );
                    inputData['wav_path_2'] = uploadResult.s3Path; // Infinite Talk uses wav_path_2
                    console.log(`✅ Second audio uploaded: ${uploadResult.s3Path}`);
                } catch (error) {
                    console.error(`❌ Failed to upload second audio:`, error);
                    return NextResponse.json({
                        error: getApiMessage('RUNPOD', 'S3_UPLOAD_FAILED', language),
                        requiresSetup: true,
                    }, { status: 400 });
                }
            }
        }

        if (modelId === 'wan22' && !primaryImageFile) {
            return NextResponse.json({
                error: 'WAN 2.2 requires an uploaded source image file.',
                code: 'WAN22_SOURCE_IMAGE_REQUIRED',
            }, { status: 400 });
        }

        const randomizeSeed = formData.get('randomizeSeed') === 'true';
        const seedIsPreselected = model.type === 'image' && formData.get('seedIsPreselected') === 'true';
        const generateRandomSeed = () => Math.floor(Math.random() * 2147483647) + 1;

        // Collect all parameters from formData
        const parameters: Record<string, any> = {};
        model.parameters.forEach(param => {
            const value = formData.get(param.name);
            if (value !== null) {
                // Type conversion
                if (param.type === 'number') {
                    parameters[param.name] = parseFloat(value as string);
                } else if (param.type === 'boolean') {
                    parameters[param.name] = value === 'true';
                } else {
                    parameters[param.name] = value;
                }
            } else if (param.default !== undefined) {
                parameters[param.name] = param.default;
            }
        });

        // MCP upscale plans share this durable submission path, not the legacy route.
        if (prepared?.upscale && ['upscale', 'video-upscale'].includes(modelId)) {
            parameters.task_type = prepared.upscaleControls?.taskType ?? (parameters.frame_interpolation ? 'upscale_and_interpolation' : 'upscale');
            if (prepared.upscaleControls) parameters.upscale_options = prepared.upscaleControls.wire;
        }

        // Batch seeds are already unique; preserve them independently of the saved UI preference.
        if (seedIsPreselected && (!model.parameters.some(param => param.name === 'seed')
            || !Number.isInteger(parameters.seed) || parameters.seed < 1 || parameters.seed > 2147483647
            || Number(formData.get('seed')) !== parameters.seed)) {
            return NextResponse.json({ error: 'A preselected seed must be an integer between 1 and 2147483647.' }, { status: 400 });
        }
        if (randomizeSeed && !seedIsPreselected && model.parameters.some(param => param.name === 'seed')) {
            parameters.seed = generateRandomSeed();
        }

        const inputPromptTemplate = rawPrompt || '';
        const promptTemplate = prefixSource(inputPromptTemplate);
        const submittedPromptWildcardSelections = parsePromptWildcardSelections(formData.get('promptWildcardSelections'));
        const createPrompt = !prepared && formData.get('enableCharacterReferences') === 'true' && ['image', 'video'].includes(model.type)
            ? await renderCreatePrompt({ prompt: inputPromptTemplate, workspaceId: resolvedWorkspaceId, seed: parameters.seed, selections: submittedPromptWildcardSelections })
            : null;
        const wildcardExpansion = createPrompt || (prepared ? { prompt: prepared.prompt, replacements: [], selections: {} } : await expandPromptWildcards(inputPromptTemplate, resolvedWorkspaceId, {
            selections: submittedPromptWildcardSelections,
        }));
        const expandedVideoTemplate = createPrompt ? createPrompt.expandedPromptTemplate : wildcardExpansion.prompt;
        const expandedPromptTemplate = prefixSource(expandedVideoTemplate);
        const prompt = prefixSource(createPrompt ? createPrompt.prompt : prepared ? prepared.prompt : resolvePromptVariants(expandedVideoTemplate, parameters.seed));
        const hasWildcardExpansion = expandedPromptTemplate !== promptTemplate;
        const promptVariantMetadata = hasResolvedPromptVariants(expandedPromptTemplate, prompt) || hasWildcardExpansion
            ? {
                promptTemplate,
                expandedPromptTemplate,
                resolvedPrompt: prompt,
                resolvedPromptSeed: parameters.seed,
                promptWildcardReplacements: wildcardExpansion.replacements,
                ...(createPrompt?.characterReferences.length ? { characterReferences: createPrompt.characterReferences } : {}),
                promptWildcardSelections: wildcardExpansion.selections,
            }
            : {};
        const sourceImagePromptVersions = getSourceImagePromptVersions({
            sourceImageGenerationSnapshot: sourceImageGenerationSnapshot || undefined,
        });
        const videoPromptMetadata = model.type === 'video'
            ? {
                addPrompt,
                inputVideoPrompt: prepared?.video?.inputVideoPrompt ?? basePrompt,
                videoPrompt: promptTemplate || undefined,
                resolvedVideoPrompt: prompt || undefined,
                sourceImagePrompt: sourceImagePromptVersions.originalPrompt || undefined,
                resolvedSourceImagePrompt: sourceImagePromptVersions.resolvedPrompt || undefined,
            }
            : {};

        // Collect LoRA weights for WAN 2.2 high/low pairs.
        if (['wan22', 'wan22-t2v'].includes(modelId)) {
            for (let i = 1; i <= 4; i++) {
                const highWeightKey = `lora_high_${i}_weight`;
                const lowWeightKey = `lora_low_${i}_weight`;

                const highWeight = formData.get(highWeightKey);
                const lowWeight = formData.get(lowWeightKey);

                if (highWeight !== null) {
                    parameters[highWeightKey] = parseFloat(highWeight as string);
                }
                if (lowWeight !== null) {
                    parameters[lowWeightKey] = parseFloat(lowWeight as string);
                }
            }

            if (modelId === 'wan22' && formData.get('return_continuation_frame') === 'true') {
                inputData.return_continuation_frame = true;
            }
            if (modelId === 'wan22' && formData.get('looped') === 'true') {
                inputData.looped = true;
            }
        }

        // Collect LoRA parameters for image multi-LoRA models from any submitted slot keys.
        // Format: lora: [["style_lora.safetensors", 0.8], ...] (filename only, not full path)
        if (modelId === 'z-image' || modelId === 'krea2-turbo') {
            const isZImageI2IRequest = parameters.task_type === 'image_to_image' || parameters.task === 'i2i' || parameters.mode === 'i2i';
            if (isZImageI2IRequest) {
                if (!primaryImageFile) {
                    return NextResponse.json({
                        error: `${modelId === 'krea2-turbo' ? 'Krea2 Turbo' : 'Z-Image'} image-to-image requires an uploaded init image file.`,
                        code: modelId === 'krea2-turbo' ? 'KREA2_I2I_INIT_IMAGE_REQUIRED' : 'ZIMAGE_I2I_INIT_IMAGE_REQUIRED',
                    }, { status: 400 });
                }
                inputData.mode = 'i2i';
                inputData.task = 'i2i';
                parameters.task_type = 'image_to_image';
            }

            if (parameters.task_type === 'openpose_extract') {
                parameters.openpose_resolution = Number(formData.get('openpose_resolution') || formData.get('openposeResolution') || 1024);
                parameters.detect_body = formData.get('detect_body') === null ? true : formData.get('detect_body') === 'true';
                parameters.detect_hand = formData.get('detect_hand') === null ? true : formData.get('detect_hand') === 'true';
                parameters.detect_face = formData.get('detect_face') === null ? true : formData.get('detect_face') === 'true';
            }

            const zImageLoraSlots: Array<{ path: string; weight: number }> = [];
            const loraIndexes = new Set<number>();

            for (const key of formData.keys()) {
                if (!/^lora\d*$/.test(key) || /^loraWeight\d*$/.test(key)) {
                    continue;
                }

                const suffix = key.slice('lora'.length);
                const slotIndex = suffix === '' ? 1 : Number.parseInt(suffix, 10);

                if (Number.isInteger(slotIndex) && slotIndex > 0) {
                    loraIndexes.add(slotIndex);
                }
            }

            const orderedLoraIndexes = Array.from(loraIndexes).sort((a, b) => a - b);

            for (const slotIndex of orderedLoraIndexes) {
                const loraKey = slotIndex === 1 ? 'lora' : `lora${slotIndex}`;
                const loraWeightKey = slotIndex === 1 ? 'loraWeight' : `loraWeight${slotIndex}`;
                const lora = formData.get(loraKey) as string;
                const rawWeight = formData.get(loraWeightKey) as string;

                delete parameters[loraKey];
                delete parameters[loraWeightKey];

                if (!lora || lora.trim() === '') {
                    continue;
                }

                const parsedWeight = rawWeight ? parseFloat(rawWeight) : 1.0;
                const weight = Number.isFinite(parsedWeight) ? parsedWeight : 1.0;
                const loraFileName = (await resolveLoraReference(lora)).relative;

                zImageLoraSlots.push({ path: lora, weight });

                if (!Array.isArray(inputData['lora'])) {
                    inputData['lora'] = [];
                }
                inputData['lora'].push([loraFileName, weight]);
            }

            if (zImageLoraSlots.length > 0) {
                inputData['zImageLoraSlots'] = zImageLoraSlots;
                inputData['zImageLora'] = zImageLoraSlots[0].path;
                inputData['zImageLoraWeight'] = zImageLoraSlots[0].weight;

                console.log('Image LoRAs attached', {
                    count: zImageLoraSlots.length,
                    loras: zImageLoraSlots.map((slot) => ({
                        fileName: slot.path.split('/').pop() || slot.path,
                        weight: slot.weight,
                    })),
                });
            }
        }

        if (prepared?.identityEdit) {
            if (!primaryImageFile || Number(parameters.cfg) !== 1 || Number(parameters.width) * Number(parameters.height) > 2097152)
                return NextResponse.json({error:'Identity Edit requires one image, CFG 1 and at most 2 MP.'},{status:400});
            parameters.task_type = 'identity_edit';
            inputData.mode = 'identity_edit';
            inputData.task = 'identity_edit';
        }

        let regionalPayload: {regions:Array<{prompt:string;loras:unknown[];mask_role:string;mask_sha256:string}>} | undefined;
        if (prepared?.regional) {
            const regional=prepared.regional, all=inputData.lora || [];
            if (primaryImageFile || Number(parameters.cfg)!==1 || regional.regions.length<1 || regional.regions.length>4 ||
                !Number.isInteger(regional.globalLoraCount) || regional.globalLoraCount<0 ||
                regional.globalLoraCount+regional.regions.reduce((n,r)=>n+r.loraCount,0)!==all.length || all.length>8)
                return NextResponse.json({error:'Invalid prepared regional configuration.'},{status:400});
            let offset=regional.globalLoraCount;
            regionalPayload={regions:regional.regions.map((r,i)=>{
                if (!Number.isInteger(r.loraCount) || r.loraCount<1 || !r.prompt.trim() ||
                    !Buffer.isBuffer(r.maskBytes) || !r.maskBytes.length || !/^[a-f0-9]{64}$/.test(r.maskSha256))
                    throw new Error('Invalid prepared region.');
                const loras=all.slice(offset,offset+r.loraCount);offset+=r.loraCount;
                return {prompt:r.prompt,loras,mask_role:'region_mask_'+i,mask_sha256:r.maskSha256};
            })};
            inputData.lora=all.slice(0,regional.globalLoraCount);
            parameters.task_type='regional';
            inputData.mode='regional';
        }

        if (modelId === 'ltx25') {
            parameters.frame_rate = Number(parameters.frame_rate);
            const error = ltx25ValidationError(prompt, ltx25GenerationSettings(parameters));
            if (error) return NextResponse.json({ error }, { status: 400 });
            if (primaryImageFile) {
                if (primaryImageFile.size > 25 * 1024 * 1024) return NextResponse.json({ error: 'Source image exceeds 25 MiB.' }, { status: 400 });
                try {
                    const meta = await sharp(Buffer.from(await primaryImageFile.arrayBuffer()), { limitInputPixels: 40000000 }).metadata();
                    if (!meta.width || !meta.height || !['png', 'jpeg', 'webp'].includes(meta.format || '') || (meta.pages ?? 1) !== 1)
                        return NextResponse.json({ error: 'Use a static PNG, JPEG or WebP source image.' }, { status: 400 });
                    const dimensions = (meta.orientation ?? 1) >= 5 ? { width: meta.height, height: meta.width } : { width: meta.width, height: meta.height };
                    const orientationError = getVideoSourceOrientationError(dimensions, parameters as { width: number; height: number }, 'image');
                    if (orientationError) return NextResponse.json({ error: orientationError }, { status: 400 });
                } catch { return NextResponse.json({ error: 'Source image cannot be decoded.' }, { status: 400 }); }
            }
        }

        // Add prompt if model accepts text
        if (model.inputs.includes('text') && prompt) {
            inputData.prompt = prompt;
        }

        const buildPersistedOptions = (params: Record<string, any>, input: Record<string, any>, extra: Record<string, any> = {}) => {
            const merged = { ...params, ...input, ...extra, ...(sourceVibe ? { sourceVibe } : {}), ...(prepared ? { mcpProvenance: prepared.metadata } : {}) } as Record<string, any>;

            if (!secureModelIds.includes(modelId)) {
                return merged;
            }

            delete merged.image_path;
            delete merged.image_path_2;
            delete merged.video_path;
            delete merged.condition_image;
            delete merged.init_image;
            delete merged.source_image;
            delete merged.output_path;
            delete merged.s3_path;
            delete merged.image_url;
            delete merged.video_url;
            delete merged.image_base64;
            delete merged.video_base64;
            delete merged._secure;
            delete merged.media_inputs;
            delete merged.transport_request;
            delete merged.__encryptSensitiveZImage;
            delete merged.__encryptSensitiveUpscale;

            return merged;
        };

        // Create job in database with media input paths
        const jobId = (formData.get('jobId') as string) || uuidv4();
        const persistedOptions = JSON.stringify(buildPersistedOptions(parameters, inputData, {
            workspaceStorageTarget: model.api.type === 'runpod' ? (await storageTarget()).fingerprint : undefined,
            prompt: promptTemplate,
            randomizeSeed,
            studioSessionContext,
            sourceImageGenerationSnapshot: sourceImageGenerationSnapshot || undefined,
            ...videoPromptMetadata,
            ...promptVariantMetadata,
        }));
        const job = await prisma.job.create({
            data: {
                id: jobId,
                userId,
                workspaceId: resolvedWorkspaceId,
                status: model.api.type === 'runpod' ? 'queueing_up' : 'processing',
                type: model.type,
                modelId: model.id,
                prompt: promptTemplate || null,
                sceneSnapshotJson: sceneSnapshot ? JSON.stringify(sceneSnapshot) : null,
                sourcePromptDocumentId: sourcePromptDocumentId || sceneSnapshot?.sourceDocumentId || null,
                sourcePromptDocumentTitle: sourcePromptDocumentTitle || sceneSnapshot?.sourceDocumentTitle || null,
                options: persistedOptions,
                imageInputPath: imageInputPath || null,
                videoInputPath: videoInputPath || null,
                audioInputPath: audioInputPath || null,
                createdAt: new Date(),
            } as any, // Prisma client type may be out of sync
        });

        if (studioSessionContext) {
            await ensureStudioSessionMaterializationTaskForJob({
                jobId: job.id,
                options: persistedOptions,
            });
        }

        console.log('Created job record', {
            jobId: job.id,
            hasImageInput: !!imageInputPath,
            hasVideoInput: !!videoInputPath,
            hasAudioInput: !!audioInputPath,
        });

        // Handle RunPod API
        if (model.api.type === 'runpod') {
            const { settings } = await settingsService.getSettings(userId);

            if (!settings.runpod?.apiKey) {
                return NextResponse.json({
                    error: getApiMessage('RUNPOD', 'API_KEY_NOT_CONFIGURED', language),
                    requiresSetup: true,
                }, { status: 400 });
            }

            const endpoints = settings.runpod.endpoints as Record<string, string> | undefined;
            const endpointId = prepared?.upscale
                ? endpoints?.upscale
                : endpoints?.[model.id] || model.api.endpoint;

            if (!endpointId) {
                return NextResponse.json({
                    error: getApiMessage('RUNPOD', 'ENDPOINT_NOT_CONFIGURED', language),
                    requiresSetup: true,
                }, { status: 400 });
            }

            const requiresSecureKey = ['z-image', 'krea2-turbo', 'upscale', 'video-upscale', 'wan22', 'wan22-t2v', 'wan-animate', 'qwen-image-edit', 'qwen-image-edit-maskflow', 'ltx25'].includes(modelId);
            if (requiresSecureKey && !settings.runpod.fieldEncKeyB64?.trim()) {
                return NextResponse.json({
                    error: 'RunPod field encryption key is not configured',
                    requiresSetup: true,
                }, { status: 400 });
            }

            const runpodService = new RunPodService(
                settings.runpod.apiKey,
                endpointId,
                settings.runpod.generateTimeout,
                settings.runpod.fieldEncKeyB64
            );

            const attemptId = uuidv4();
            const runpodInput = {
                ...inputData,
                ...parameters,
            } as Record<string, any>;

            let secureState: any = null;
            if (requiresSecureKey) {
                const masterKey = decodeMasterKey(settings.runpod.fieldEncKeyB64);
                const { settings: latestSettings } = await settingsService.getSettings(userId);
                const s3Service = new S3Service({
                    endpointUrl: latestSettings.s3?.endpointUrl,
                    accessKeyId: latestSettings.s3?.accessKeyId,
                    secretAccessKey: latestSettings.s3?.secretAccessKey,
                    bucketName: latestSettings.s3?.bucketName,
                    region: latestSettings.s3?.region,
                });

                const mediaInputs: any[] = [];
                const isZImageI2I = (modelId === 'z-image' || modelId === 'krea2-turbo')
                    && (runpodInput.task_type === 'image_to_image' || runpodInput.task === 'i2i' || runpodInput.mode === 'i2i');
                const imageRole = isZImageI2I ? 'init_image' : modelId === 'z-image' ? 'condition_image' : 'source_image';
                if (primaryImageFile) {
                    mediaInputs.push(await uploadEncryptedMediaInput({
                        s3: s3Service,
                        masterKey,
                        jobId: job.id,
                        modelId,
                        attemptId,
                        role: imageRole,
                        kind: 'image',
                        mime: primaryImageFile.type || 'image/png',
                        plaintext: Buffer.from(await primaryImageFile.arrayBuffer()),
                        fileName: `${imageRole}.bin`,
                        storagePath: modelId === 'wan22'
                            ? `/runpod-volume/wan22-inputs/${job.id}__${attemptId}__input.bin`
                            : undefined,
                    }));
                }
                if (secondaryImageFile) {
                    mediaInputs.push(await uploadEncryptedMediaInput({
                        s3: s3Service,
                        masterKey,
                        jobId: job.id,
                        modelId,
                        attemptId,
                        role: 'secondary_image',
                        kind: 'image',
                        mime: secondaryImageFile.type || 'image/png',
                        plaintext: Buffer.from(await secondaryImageFile.arrayBuffer()),
                        fileName: 'secondary_image.bin',
                    }));
                }
                if (primaryVideoFile) {
                    mediaInputs.push(await uploadEncryptedMediaInput({
                        s3: s3Service,
                        masterKey,
                        jobId: job.id,
                        modelId,
                        attemptId,
                        role: 'source_video',
                        kind: 'video',
                        mime: primaryVideoFile.type || 'video/mp4',
                        plaintext: Buffer.from(await primaryVideoFile.arrayBuffer()),
                        fileName: 'source_video.bin',
                    }));
                }

                if (modelId === 'qwen-image-edit-maskflow' && editMask instanceof File) {
                    mediaInputs.push(await uploadEncryptedMediaInput({
                        s3: s3Service, masterKey, jobId: job.id, modelId, attemptId,
                        role: 'edit_mask', kind: 'image', mime: 'image/png',
                        plaintext: Buffer.from(await editMask.arrayBuffer()), fileName: 'edit_mask.bin',
                    }));
                }
                if (prepared?.regional) {
                    for (let i=0;i<prepared.regional.regions.length;i++) {
                        const role=(['region_mask_0','region_mask_1','region_mask_2','region_mask_3'] as const)[i];
                        mediaInputs.push(await uploadEncryptedMediaInput({
                            s3:s3Service,masterKey,jobId:job.id,modelId,attemptId,
                            role,kind:'image',mime:'image/png',
                            plaintext:prepared.regional.regions[i].maskBytes,fileName:role+'.bin',
                        }));
                    }
                }
                const securePayload: Record<string, any> = {};
                if (regionalPayload) securePayload.regional=regionalPayload;
                if (prepared?.identityEdit) securePayload.identity_edit = prepared.identityEdit;
                if (prepared?.upscaleControls) securePayload.upscale_options = prepared.upscaleControls.wire;
                if (modelId === 'ltx25') {
                    securePayload.generation = ltx25GenerationSettings(runpodInput);
                }
                if (modelId === 'qwen-image-edit-maskflow') {
                    securePayload.generation = Object.fromEntries(['width', 'height', 'seed', 'steps', 'guidance'].map(key => [key, Number(runpodInput[key])]));
                }
                if (typeof runpodInput.prompt === 'string' && runpodInput.prompt.trim() !== '') {
                    securePayload.prompt = runpodInput.prompt;
                }
                if (typeof runpodInput.positive_prompt === 'string' && runpodInput.positive_prompt.trim() !== '') {
                    securePayload.positive_prompt = runpodInput.positive_prompt;
                }
                if (typeof runpodInput.negativePrompt === 'string' && runpodInput.negativePrompt.trim() !== '') {
                    securePayload.negativePrompt = runpodInput.negativePrompt;
                }
                if (typeof runpodInput.negative_prompt === 'string' && runpodInput.negative_prompt.trim() !== '') {
                    securePayload.negative_prompt = runpodInput.negative_prompt;
                }
                if (Array.isArray(runpodInput.lora) && runpodInput.lora.length > 0) {
                    securePayload.lora = runpodInput.lora;
                }

                if (Object.keys(securePayload).length > 0) {
                    runpodInput._secure = createStructuredEnvelope(masterKey, {
                        job_id: job.id,
                        model_id: modelId,
                        attempt_id: attemptId,
                        direction: 'engui_to_endpoint',
                    }, securePayload);
                }

                runpodInput.media_inputs = mediaInputs;
                runpodInput.transport_request = {
                    output_dir: `${buildAttemptPaths(job.id, attemptId).outputsDir}/`,
                    output_file_name: buildOutputFileName(job.id, attemptId, 'result.bin')
                };

                delete runpodInput.image_path;
                delete runpodInput.image_path_2;
                delete runpodInput.video_path;
                delete runpodInput.condition_image;
                delete runpodInput.init_image;
                delete runpodInput.source_image;
                delete runpodInput.image_url;
                delete runpodInput.video_url;
                delete runpodInput.image_base64;
                delete runpodInput.video_base64;

                if (runpodInput._secure) {
                    delete runpodInput.prompt;
                    delete runpodInput.positive_prompt;
                    delete runpodInput.negativePrompt;
                    delete runpodInput.negative_prompt;
                }

                secureState = createSecureStateSkeleton({
                    attemptId,
                    outputDir: `${buildAttemptPaths(job.id, attemptId).outputsDir}/`,
                    secureBlockPresent: !!runpodInput._secure,
                    mediaInputs: mediaInputs.map(media => ({
                        role: media.role,
                        kind: media.kind,
                        mime: media.mime,
                        storage_path: media.storage_path,
                    })),
                });
            }

            if (modelId === 'z-image' || modelId === 'krea2-turbo') {
                runpodInput.__encryptSensitiveZImage = true;
            }

            if (modelId === 'upscale' || modelId === 'video-upscale') {
                runpodInput.__encryptSensitiveUpscale = true;
            }

            console.log('Sending job to RunPod', {
                jobId: job.id,
                modelId,
                endpointId,
                secureMode: requiresSecureKey,
                hasSecureEnvelope: !!runpodInput._secure,
                mediaInputsCount: Array.isArray(runpodInput.media_inputs) ? runpodInput.media_inputs.length : 0,
                hasTransportRequest: !!runpodInput.transport_request,
                hasPrompt: typeof runpodInput.prompt === 'string' && runpodInput.prompt.trim() !== '',
                hasNegativePrompt: typeof runpodInput.negativePrompt === 'string' && runpodInput.negativePrompt.trim() !== '',
                loraCount: Array.isArray(runpodInput.lora) ? runpodInput.lora.length : 0,
            });

            try {
                if (prepared) await prepared.beforeProviderSubmit({ endpointId, secureState });
                const runpodJobId = await runpodService.submitJob(runpodInput, modelId, prepared ? { noRetry: true } : undefined);
                if (prepared) await prepared.afterProviderAccepted(runpodJobId);

                console.log('✅ RunPod job started:', runpodJobId);

                // Update job with runpodJobId
                await prisma.job.update({
                    where: { id: job.id },
                    data: {
                        runpodJobId,
                        endpointId,
                        options: JSON.stringify(buildPersistedOptions(parameters, inputData, {
                            prompt: promptTemplate,
                            randomizeSeed,
                            runpodJobId,
                            endpointId,
                            attemptId: requiresSecureKey ? attemptId : undefined,
                            secureMode: requiresSecureKey || undefined,
                            studioSessionContext,
                            sourceImageGenerationSnapshot: sourceImageGenerationSnapshot || undefined,
                            ...videoPromptMetadata,
                            ...promptVariantMetadata,
                        })),
                        secureState: secureState ? JSON.stringify({
                            ...secureState,
                            phase: 'runpod_queued',
                            activeAttempt: {
                                ...secureState.activeAttempt,
                                runpodJobId,
                            },
                        }) : null,
                    }
                });

                startRunPodSupervisor();

                return NextResponse.json({
                    success: true,
                    jobId: job.id,
                    runpodJobId: runpodJobId,
                    status: 'IN_QUEUE',
                    prompt: promptTemplate,
                    resolvedPrompt: prompt,
                    sourceVibe,
                    seed: parameters.seed,
                    promptWildcardSelections: wildcardExpansion.selections,
                    message: getApiMessage('RUNPOD', 'JOB_STARTED', language),
                });
            } catch (error: any) {
                if (prepared && error?.code === 'LOCAL_SUBMISSION_STOPPED') return NextResponse.json({ error: 'Job stopped locally; late provider receipt retained.', code: 'LOCAL_SUBMISSION_STOPPED' }, { status: 409 });
                console.error('RunPod submission failed', prepared ? { jobId: job.id, code: 'MCP_SUBMISSION_ERROR' } : error);

                await prisma.job.update({
                    where: { id: job.id },
                    data: {
                        status: prepared && error?.code !== 'PROVIDER_REJECTED' ? 'submission_unknown' : 'failed',
                        options: JSON.stringify(buildPersistedOptions(parameters, inputData, {
                            prompt: promptTemplate,
                            randomizeSeed,
                            error: error.message,
                            secureMode: requiresSecureKey || undefined,
                            studioSessionContext,
                            sourceImageGenerationSnapshot: sourceImageGenerationSnapshot || undefined,
                            ...videoPromptMetadata,
                            ...promptVariantMetadata,
                        }))
                    },
                });

                return NextResponse.json({
                    error: generationErrorMessage(error.message || getApiMessage('RUNPOD', 'API_ERROR', language)),
                    ...(prepared && error?.code === 'PROVIDER_REJECTED' ? { code: 'PROVIDER_REJECTED' } : {}),
                    requiresSetup: false,
                }, { status: 500 });
            }
        }

        // Handle external APIs (Eleven Labs)
        if (model.api.type === 'external') {
            // Eleven Labs models
            if (model.id.startsWith('elevenlabs-')) {

                try {
                    // Get settings again to ensure we have the API key
                    const { settings } = await settingsService.getSettings(userId);

                    if (!settings.elevenlabs?.apiKey) {
                        throw new Error('Eleven Labs API key not configured');
                    }

                    // Initialize service
                    const elevenlabsService = new ElevenLabsService({
                        apiKey: settings.elevenlabs.apiKey,
                        voiceId: settings.elevenlabs.voiceId,
                        model: settings.elevenlabs.model,
                        stability: settings.elevenlabs.stability,
                        similarity: settings.elevenlabs.similarity,
                        style: settings.elevenlabs.style,
                        useStreaming: settings.elevenlabs.useStreaming,
                    });

                    let audioBlob: Blob;
                    const modelName = model.id === 'elevenlabs-tts' ? 'TTS' : 'Music';

                    // Generate audio based on model type
                    if (model.id === 'elevenlabs-tts') {
                        // Extract TTS specific parameters from parameters object or inputData
                        const voiceId = parameters.voiceId || inputData.voiceId || settings.elevenlabs.voiceId || 'EXAVITQu4vr4xnSDxMaL';

                        audioBlob = await elevenlabsService.generateSpeech({
                            text: prompt,
                            voice_id: voiceId,
                            model_id: parameters.eleven_model_id || settings.elevenlabs.model || 'eleven_multilingual_v2',
                            voice_settings: {
                                stability: parameters.stability ?? settings.elevenlabs.stability ?? 0.8,
                                similarity_boost: parameters.similarity ?? settings.elevenlabs.similarity ?? 0.8,
                                style: parameters.style ?? settings.elevenlabs.style ?? 0.0,
                                use_speaker_boost: true,
                            },
                        });
                    } else if (model.id === 'elevenlabs-music') {
                        audioBlob = await elevenlabsService.generateMusic({
                            text: prompt,
                            model_id: parameters.eleven_model_id || 'music_generator_v2',
                            prompt_genre: parameters.prompt_genre,
                            prompt_tempo: parameters.prompt_tempo,
                            prompt_instrumentation: parameters.prompt_instrumentation,
                            prompt_structure: parameters.prompt_structure,
                            duration_seconds: parameters.duration_seconds,
                        });
                    } else {
                        throw new Error(`Unknown external model: ${model.id}`);
                    }

                    // Save to local storage
                    const audioFileName = `${model.id}_${uuidv4()}.mp3`;
                    // Ensure subdirectories exist if needed, processFileUpload handles this but we are doing manual save here
                    // LOCAL_STORAGE_DIR is 'public/results'
                    const localPath = join(LOCAL_STORAGE_DIR, audioFileName);
                    const audioBuffer = Buffer.from(await audioBlob.arrayBuffer());
                    { await registerWorkspaceFile(localPath); await writeFile(localPath, audioBuffer); }

                    const resultUrl = `/results/${audioFileName}`;

                    // Update job status to completed
                    await prisma.job.update({
                        where: { id: job.id },
                        data: {
                            status: 'completed',
                            resultUrl: resultUrl,
                            options: JSON.stringify(buildPersistedOptions(parameters, inputData, {
                                randomizeSeed,
                                duration: audioBlob.size, // Approximate
                                studioSessionContext,
                            }))
                        }
                    });

                    return NextResponse.json({
                        success: true,
                        jobId: job.id,
                        audioUrl: resultUrl,
                        localPath: `/results/${audioFileName}`,
                        duration: audioBlob.size,
                        model: modelName,
                        message: `${modelName} generation completed successfully`,
                    });

                } catch (error) {
                    console.error('❌ Eleven Labs API error:', error);

                    await prisma.job.update({
                        where: { id: job.id },
                        data: {
                            status: 'failed',
                            options: JSON.stringify(buildPersistedOptions(parameters, inputData, {
                                randomizeSeed,
                                error: error instanceof Error ? error.message : 'Unknown error',
                                studioSessionContext,
                            }))
                        },
                    });

                    return NextResponse.json({
                        error: error instanceof Error ? error.message : 'Unknown error',
                    }, { status: 500 });
                }
            }

            return NextResponse.json({
                error: 'External API not implemented for this model',
            }, { status: 501 });
        }

        return NextResponse.json({
            error: 'Unknown API type',
        }, { status: 500 });

    } catch (error: any) {
        console.error('Generation API error:', prepared ? { code: 'MCP_PREPARATION_ERROR' } : error);
        return NextResponse.json({
            error: error.message || 'Internal server error',
        }, { status: error instanceof WorkspaceError ? error.status : 500 });
    }
}
