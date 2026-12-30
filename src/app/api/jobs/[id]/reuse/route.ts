import { buildLtx25ReusePayload } from '@/lib/create/ltx25Reuse';
import { withWorkspaceRoute } from '@/lib/workspaces/route';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import type { SceneSnapshot } from '@/lib/prompt-constructor/types';

type ReuseAction = 'txt2img' | 'img2img' | 'img2vid' | 'txt2vid' | 'scene-template-v2';

type NormalizedJobOutput = {
  outputId: string;
  type: 'image' | 'video' | 'audio';
  url: string;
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
  return typeof rawOptions === 'object' ? (rawOptions as Record<string, any>) : {};
}

function normalizeUrlCandidate(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

function normalizeSnapshot(value: unknown): Record<string, any> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, any> : null;
}

function parseSceneSnapshot(rawValue: unknown): SceneSnapshot | null {
  if (!rawValue) return null;
  if (typeof rawValue === 'string') {
    try {
      const parsed = JSON.parse(rawValue);
      return parsed && parsed.templateId === 'scene_template_v2' ? parsed as SceneSnapshot : null;
    } catch {
      return null;
    }
  }
  return typeof rawValue === 'object' && (rawValue as Record<string, any>).templateId === 'scene_template_v2'
    ? rawValue as SceneSnapshot
    : null;
}

function buildNormalizedOutputs(job: any): NormalizedJobOutput[] {
  const options = parseJobOptions(job.options);
  const mediaType = job.type === 'video' ? 'video' : (job.type === 'audio' || job.type === 'tts' || job.type === 'music') ? 'audio' : 'image';
  const secureMode = options.secureMode === true;

  const directCandidates = secureMode
    ? [normalizeUrlCandidate(job.resultUrl)].filter(Boolean) as string[]
    : [
        normalizeUrlCandidate(job.resultUrl),
        normalizeUrlCandidate(options.url),
        normalizeUrlCandidate(options.resultUrl),
        normalizeUrlCandidate(options.image),
        normalizeUrlCandidate(options.image_url),
        normalizeUrlCandidate(options.image_path),
        normalizeUrlCandidate(options.video),
        normalizeUrlCandidate(options.video_url),
        normalizeUrlCandidate(options.video_path),
        normalizeUrlCandidate(options.audioUrl),
        normalizeUrlCandidate(options.output_path),
        normalizeUrlCandidate(options.s3_path),
      ].filter(Boolean) as string[];

  const listCandidates: string[] = [];
  for (const key of ['images', 'videos', 'outputs', 'resultUrls'] as const) {
    const value = options[key];
    if (Array.isArray(value)) {
      for (const item of value) {
        const normalized = normalizeUrlCandidate(item);
        if (normalized) listCandidates.push(normalized);
      }
    }
  }

  const uniqueUrls = Array.from(new Set([...directCandidates, ...listCandidates]));
  return uniqueUrls.map((url, index) => ({
    outputId: `output-${index + 1}`,
    type: mediaType,
    url,
  }));
}

function buildSourceImageSnapshot(snapshot: Record<string, any>) {
  return {
    ...snapshot,
    prompt: typeof snapshot.prompt === 'string' ? snapshot.prompt : '',
    modelId: typeof snapshot.modelId === 'string' ? snapshot.modelId : undefined,
    endpointId: typeof snapshot.endpointId === 'string' ? snapshot.endpointId : undefined,
  };
}

function buildImageTxt2ImgPayload(action: 'txt2img', snapshot: Record<string, any>, promptOverride?: string | null) {
  const prompt = typeof promptOverride === 'string' ? promptOverride : typeof snapshot.prompt === 'string' ? snapshot.prompt : '';
  const modelId = typeof snapshot.modelId === 'string' ? snapshot.modelId : undefined;
  const baseOptions = { ...snapshot };
  delete baseOptions.prompt;
  delete baseOptions.modelId;
  delete baseOptions.endpointId;
  delete baseOptions.sourceImageGenerationSnapshot;

  const txt2imgOptions = { ...baseOptions };
  delete txt2imgOptions.image_path;
  delete txt2imgOptions.image_path_2;

  if (modelId === 'z-image') txt2imgOptions.use_controlnet = false;
  if (modelId === 'z-image' || modelId === 'krea2-turbo') txt2imgOptions.task_type = '';

  return {
    action,
    type: 'image',
    modelId,
    prompt,
    options: txt2imgOptions,
  };
}

function buildTextToVideoPayload(action: 'txt2vid', snapshot: Record<string, any>) {
  const prompt = typeof snapshot.prompt === 'string' ? snapshot.prompt : '';
  const baseOptions = { ...snapshot };
  delete baseOptions.prompt;
  delete baseOptions.modelId;
  delete baseOptions.endpointId;
  delete baseOptions.image_path;
  delete baseOptions.image_path_2;
  delete baseOptions.video_path;

  return {
    action,
    type: 'video',
    modelId: 'wan22-t2v',
    prompt,
    options: baseOptions,
  };
}

function buildReusePayload(action: ReuseAction, output: NormalizedJobOutput, snapshot: Record<string, any>, promptOverride?: string | null) {
  const prompt = typeof snapshot.prompt === 'string' ? snapshot.prompt : '';
  const modelId = typeof snapshot.modelId === 'string' ? snapshot.modelId : undefined;
  const baseOptions = { ...snapshot };
  delete baseOptions.prompt;
  delete baseOptions.modelId;
  delete baseOptions.endpointId;

  if (action === 'txt2img') {
    const sourceSnapshot = output.type === 'video'
      ? normalizeSnapshot(snapshot.sourceImageGenerationSnapshot)
      : snapshot;
    if (!sourceSnapshot) {
      return null;
    }
    return buildImageTxt2ImgPayload(action, sourceSnapshot, output.type === 'video' ? null : promptOverride);
  }

  if (action === 'img2img') {
    return {
      action,
      type: 'image',
      modelId,
      prompt,
      imageInputPath: output.url,
      options: {
        ...baseOptions,
        ...(modelId === 'z-image' ? { use_controlnet: true, task_type: 'image_to_image' } : {}),
        ...(modelId === 'krea2-turbo' ? { task_type: 'image_to_image' } : {}),
        image_path: output.url,
      },
    };
  }

  if (action === 'txt2vid') {
    return buildTextToVideoPayload(action, snapshot);
  }

  const sourceImageGenerationSnapshot = buildSourceImageSnapshot(snapshot);
  return {
    action,
    type: 'video',
    modelId: 'wan22',
    prompt: '',
    imageInputPath: output.url,
    sourceImageGenerationSnapshot,
    preserveVideoDraftFields: true,
    options: {
      image_path: output.url,
    },
  };
}

async function POSTImpl(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const body = await request.json().catch(() => ({}));
    const action = body.action as ReuseAction;
    const targetModelId = body.targetModelId ?? 'wan22';
    if (body.targetModelId !== undefined && (action !== 'img2vid' || !['wan22', 'ltx25'].includes(body.targetModelId))) {
      return NextResponse.json({ success: false, error: 'Invalid I2V target model' }, { status: 400 });
    }
    const outputId = typeof body.outputId === 'string' ? body.outputId : 'output-1';
    const promptOverride = action === 'txt2img' && typeof body.promptOverride === 'string' ? body.promptOverride : null;

    if (!action || !['txt2img', 'img2img', 'img2vid', 'txt2vid', 'scene-template-v2'].includes(action)) {
      return NextResponse.json({ success: false, error: 'Valid action is required' }, { status: 400 });
    }

    const job = await prisma.job.findUnique({ where: { id } });
    if (!job) {
      return NextResponse.json({ success: false, error: 'Job not found' }, { status: 404 });
    }

    if (action === 'scene-template-v2') {
      const sceneSnapshot = parseSceneSnapshot((job as any).sceneSnapshotJson);
      if (!sceneSnapshot) {
        return NextResponse.json({ success: false, error: 'This job does not contain a reusable scene snapshot' }, { status: 400 });
      }

      return NextResponse.json({
        success: true,
        jobId: job.id,
        payload: {
          workflow: 'scene-template-v2',
          workspaceId: job.workspaceId || null,
          sourceJobId: job.id,
          snapshot: sceneSnapshot,
        },
      });
    }

    const outputs = buildNormalizedOutputs(job);
    const selectedOutput = outputs.find(output => output.outputId === outputId);
    if (!selectedOutput) {
      return NextResponse.json({ success: false, error: 'Output not found' }, { status: 404 });
    }

    const snapshot = parseJobOptions(job.options);
    const modelId = (job as any).modelId || snapshot.modelId;
    const ltxVideoReuse = action === 'img2vid' && targetModelId === 'ltx25' && ['ltx25', 'wan22'].includes(modelId);
    if (selectedOutput.type !== 'image' && !(selectedOutput.type === 'video' && (action === 'txt2img' || action === 'txt2vid' || ltxVideoReuse))) {
      return NextResponse.json({ success: false, error: 'Reuse action is not compatible with this output' }, { status: 400 });
    }

    if (action === 'txt2vid' && modelId !== 'wan22-t2v') {
      return NextResponse.json({ success: false, error: 'To T2V is only supported for WAN22 T2V jobs' }, { status: 400 });
    }
    const payload = action === 'img2vid' && targetModelId === 'ltx25'
      ? buildLtx25ReusePayload(selectedOutput.type, selectedOutput.url, {
          ...snapshot, prompt: job.prompt || snapshot.prompt || '', modelId,
        }, job.imageInputPath)
      : buildReusePayload(action, selectedOutput, {
      ...snapshot,
      prompt: job.prompt || snapshot.prompt || '',
      modelId,
      endpointId: (job as any).endpointId || snapshot.endpointId,
    }, promptOverride);
    if (!payload) {
      return NextResponse.json({ success: false, error: 'Source image metadata is not available for this video' }, { status: 400 });
    }

    return NextResponse.json({
      success: true,
      jobId: job.id,
      outputId,
      payload,
    });
  } catch (error: any) {
    console.error('Failed to build job reuse payload:', error);
    return NextResponse.json({ success: false, error: error.message || 'Internal server error' }, { status: 500 });
  }
}

export const POST = withWorkspaceRoute(POSTImpl, 'content');
