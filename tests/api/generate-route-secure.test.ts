import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockPrisma,
  mockSubmitJob,
  mockGetSettings,
  mockProcessFileUpload,
  mockCreateSecureStateSkeleton,
  mockCreateStructuredEnvelope,
  mockDecodeMasterKey,
  mockUploadEncryptedMediaInput,
  mockBuildAttemptPaths,
  mockBuildOutputFileName,
  mockStartRunPodSupervisor,
  mockEnsureStudioSessionMaterializationTaskForJob,
  mockUuid,
  mockGetModelById,
} = vi.hoisted(() => ({
  mockPrisma: {
    vibePreset: { findFirst: vi.fn() },
    job: {
      create: vi.fn(),
      update: vi.fn(),
    },
    workspace: {
      findFirst: vi.fn(),
    },
    promptWildcard: {
      findMany: vi.fn(),
    },
  },
  mockSubmitJob: vi.fn(),
  mockGetSettings: vi.fn(),
  mockProcessFileUpload: vi.fn(),
  mockCreateSecureStateSkeleton: vi.fn(),
  mockCreateStructuredEnvelope: vi.fn(),
  mockDecodeMasterKey: vi.fn(),
  mockUploadEncryptedMediaInput: vi.fn(),
  mockBuildAttemptPaths: vi.fn(),
  mockBuildOutputFileName: vi.fn(),
  mockStartRunPodSupervisor: vi.fn(),
  mockEnsureStudioSessionMaterializationTaskForJob: vi.fn(),
  mockUuid: vi.fn(),
  mockGetModelById: vi.fn(),
}));

// This suite exercises submission; workspace authorization has separate route tests.
vi.mock('@/lib/workspaces/route', () => ({ withWorkspaceRoute: (handler: unknown) => handler }));
vi.mock('@/lib/defaultWorkspace', () => ({ resolveJobWorkspaceId: async () => 'workspace-default' }));
vi.mock('@/lib/workspaces/references', () => ({ validateContentReferences: async () => {} }));
vi.mock('@/lib/workspaces/storage', () => ({ storageTarget: async () => ({ fingerprint: 'fixture' }) }));
vi.mock('@/lib/workspaces/files', () => ({ registerWorkspaceFile: async () => {} }));
vi.mock('@/lib/workspaces/loraAccess', () => ({
  validateGenerationLoras: async () => {},
  withGenerationLoraPins: async (_form: unknown, run: () => unknown) => run(),
  resolveLoraReference: async (path: string) => ({ path, relative: path.replace('/runpod-volume/loras/', ''), row: { id: 'fixture-lora' } }),
}));

vi.mock('@prisma/client', () => ({
  PrismaClient: function PrismaClient() {
    return mockPrisma as any;
  },
}));

vi.mock('@/lib/prisma', () => ({
  prisma: mockPrisma,
}));

vi.mock('@/lib/runpodService', () => ({
  default: class RunPodService {
    submitJob = mockSubmitJob;
  },
}));

vi.mock('@/lib/settingsService', () => ({
  default: class SettingsService {
    getSettings = mockGetSettings;
  },
}));

vi.mock('@/lib/elevenlabsService', () => ({
  default: class ElevenLabsService {},
}));

vi.mock('@/lib/s3Service', () => ({
  default: class S3Service {},
}));

vi.mock('@/lib/serverFileUtils', () => ({
  processFileUpload: mockProcessFileUpload,
}));

vi.mock('@/lib/secureTransport', () => ({
  createSecureStateSkeleton: mockCreateSecureStateSkeleton,
  createStructuredEnvelope: mockCreateStructuredEnvelope,
  decodeMasterKey: mockDecodeMasterKey,
  uploadEncryptedMediaInput: mockUploadEncryptedMediaInput,
  buildAttemptPaths: mockBuildAttemptPaths,
  buildOutputFileName: mockBuildOutputFileName,
}));

vi.mock('@/lib/runpodSupervisor', () => ({
  startRunPodSupervisor: mockStartRunPodSupervisor,
}));

vi.mock('@/lib/studio-sessions/server', () => ({
  ensureStudioSessionMaterializationTaskForJob: mockEnsureStudioSessionMaterializationTaskForJob,
}));

vi.mock('@/lib/apiMessages', () => ({
  getApiMessage: vi.fn((group: string, code: string) => `${group}:${code}`),
}));

vi.mock('@/lib/models/modelConfig', () => ({
  getModelById: mockGetModelById,
}));

vi.mock('uuid', () => ({
  v4: mockUuid,
}));

import { POST } from '@/app/api/generate/route';
import { resolvePromptVariants } from '@/lib/generation/promptVariants';

function buildRequest(formData: FormData) {
  return new Request('http://localhost/api/generate', {
    method: 'POST',
    body: formData,
  });
}

describe('POST /api/generate secure RunPod flow', () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mockGetModelById.mockReturnValue({
      id: 'wan22',
      name: 'WAN 2.2',
      type: 'video',
      api: {
        type: 'runpod',
        endpoint: 'wan22',
      },
      inputs: ['text', 'image'],
      imageInputKey: 'image_path',
      parameters: [
        { name: 'negative_prompt', type: 'string' },
      ],
    });

    mockPrisma.workspace.findFirst.mockResolvedValue({ id: 'workspace-default' });
    mockPrisma.promptWildcard.findMany.mockResolvedValue([]);

    mockEnsureStudioSessionMaterializationTaskForJob.mockResolvedValue(null);

    mockPrisma.job.create.mockImplementation(async ({ data }: any) => ({
      id: data.id,
      ...data,
    }));
    mockPrisma.job.update.mockResolvedValue(undefined);
    mockProcessFileUpload.mockResolvedValue({
      s3Path: 's3://bucket/input.png',
      webPath: '/results/input.png',
    });
    mockCreateSecureStateSkeleton.mockReturnValue({
      activeAttempt: {
        request: {
          mediaInputs: [],
        },
      },
      cleanup: {
        transportStatus: 'pending',
      },
    });
    mockCreateStructuredEnvelope.mockReturnValue({ encrypted: true });
    mockDecodeMasterKey.mockReturnValue(Buffer.alloc(32, 1));
    mockUploadEncryptedMediaInput.mockResolvedValue({
      role: 'source_image',
      kind: 'image',
      mime: 'image/png',
      storage_path: '/runpod-volume/wan22-inputs/job-1__attempt-1__input.bin',
      envelope: { v: 1 },
    });
    mockBuildAttemptPaths.mockImplementation((jobId: string, attemptId: string) => ({
      outputsDir: `/runpod-volume/secure-jobs/${jobId}/${attemptId}/outputs`,
    }));
    mockBuildOutputFileName.mockReturnValue('result.bin');
    mockSubmitJob.mockResolvedValue('rp-job-1');
    mockUuid.mockReset();
    mockUuid
      .mockReturnValueOnce('job-1')
      .mockReturnValueOnce('attempt-1');
  });

  it.each([false, true])('Add prompt prepends saved resolved source text only when checked (%s)', async addPrompt => {
    mockGetSettings.mockResolvedValue({ settings: {
      runpod: { apiKey: 'fixture', endpoints: { wan22: 'endpoint-1' }, fieldEncKeyB64: Buffer.alloc(32).toString('base64') },
      s3: { endpointUrl: 'https://fixture.invalid', accessKeyId: 'fixture', secretAccessKey: 'fixture', bucketName: 'fixture' },
    } });
    const source = { prompt: 'Old {a|b} template', resolvedPrompt: 'Frozen {literal|source}' };
    const form = new FormData();
    form.set('modelId', 'wan22'); form.set('prompt', 'Camera moves'); form.set('addPrompt', String(addPrompt));
    form.set('image', new File(['image'], 'source.png', { type: 'image/png' }));
    form.set('sourceImageGenerationSnapshot', JSON.stringify(source));
    const response = await POST(buildRequest(form) as any);
    expect(response.status).toBe(200);
    const result = await response.json();
    const expected = addPrompt ? 'Frozen {literal|source}\n\nCamera moves' : 'Camera moves';
    expect(result.resolvedPrompt).toBe(expected);
    expect(mockCreateStructuredEnvelope).toHaveBeenCalledWith(expect.any(Buffer), expect.any(Object), expect.objectContaining({ prompt: expected }));
    const options = JSON.parse(mockPrisma.job.update.mock.calls[0][0].data.options);
    expect(options).toMatchObject({ addPrompt, inputVideoPrompt: 'Camera moves', resolvedVideoPrompt: expected, sourceImageGenerationSnapshot: source });
  });

  it('rejects checked Add prompt without source metadata before creating a job', async () => {
    const form = new FormData(); form.set('modelId', 'wan22'); form.set('prompt', 'Motion'); form.set('addPrompt', 'true');
    form.set('image', new File(['image'], 'source.png', { type: 'image/png' }));
    const response = await POST(buildRequest(form) as any);
    expect(response.status).toBe(400);
    expect((await response.json()).error).toContain('source image has no saved prompt');
    expect(mockPrisma.job.create).not.toHaveBeenCalled(); expect(mockSubmitJob).not.toHaveBeenCalled();
  });

  it('rejects secure submit when the global key is missing', async () => {
    mockGetSettings.mockResolvedValue({
      settings: {
        runpod: {
          apiKey: 'rp-key',
          endpoints: { wan22: 'endpoint-1' },
          fieldEncKeyB64: '',
        },
      },
    });

    const formData = new FormData();
    formData.set('modelId', 'wan22');
    formData.set('prompt', 'test prompt');
    formData.set('image', new File([Buffer.from('image-bytes')], 'frame.png', { type: 'image/png' }));

    const response = await POST(buildRequest(formData) as any);
    const json = await response.json();

    expect(response.status).toBe(400);
    expect(json.error).toBe('RunPod field encryption key is not configured');
    expect(mockSubmitJob).not.toHaveBeenCalled();
  });

  it('rejects secure submit when the configured key is invalid', async () => {
    mockGetSettings.mockResolvedValue({
      settings: {
        runpod: {
          apiKey: 'rp-key',
          endpoints: { wan22: 'endpoint-1' },
          fieldEncKeyB64: 'not-base64',
        },
        s3: {
          endpointUrl: 'https://s3.local',
          accessKeyId: 'key',
          secretAccessKey: 'secret',
          bucketName: 'bucket',
          region: 'us-east-1',
        },
      },
    });
    mockDecodeMasterKey.mockImplementation(() => {
      throw new Error('Invalid field encryption key');
    });

    const formData = new FormData();
    formData.set('modelId', 'wan22');
    formData.set('prompt', 'test prompt');
    formData.set('image', new File([Buffer.from('image-bytes')], 'frame.png', { type: 'image/png' }));

    const response = await POST(buildRequest(formData) as any);
    const json = await response.json();

    expect(response.status).toBe(500);
    expect(json.error).toBe('Invalid field encryption key');
    expect(mockSubmitJob).not.toHaveBeenCalled();
  });

  it('builds secure RunPod submit payload with _secure, media_inputs, and transport_request', async () => {
    mockGetSettings.mockResolvedValue({
      settings: {
        runpod: {
          apiKey: 'rp-key',
          endpoints: { wan22: 'endpoint-1' },
          fieldEncKeyB64: Buffer.alloc(32, 9).toString('base64'),
          generateTimeout: 3600,
        },
        s3: {
          endpointUrl: 'https://s3.local',
          accessKeyId: 'key',
          secretAccessKey: 'secret',
          bucketName: 'bucket',
          region: 'us-east-1',
        },
      },
    });

    const formData = new FormData();
    formData.set('modelId', 'wan22');
    formData.set('prompt', 'animate this frame');
    formData.set('negative_prompt', 'low quality');
    formData.set('image', new File([Buffer.from('image-bytes')], 'frame.png', { type: 'image/png' }));

    const response = await POST(buildRequest(formData) as any);
    const json = await response.json();

    expect(response.status).toBe(200);
    expect(json).toMatchObject({
      success: true,
      jobId: 'job-1',
      runpodJobId: 'rp-job-1',
      status: 'IN_QUEUE',
    });

    expect(mockSubmitJob).toHaveBeenCalledTimes(1);
    const [payload, submittedModelId] = mockSubmitJob.mock.calls[0];
    expect(submittedModelId).toBe('wan22');
    expect(payload._secure).toEqual({ encrypted: true });
    expect(payload.media_inputs).toHaveLength(1);
    expect(payload.transport_request).toEqual({
      output_dir: '/runpod-volume/secure-jobs/job-1/attempt-1/outputs/',
      output_file_name: 'result.bin',
    });
    expect(payload.looped).toBeUndefined();
    expect(payload.return_continuation_frame).toBeUndefined();
    expect(payload.prompt).toBeUndefined();
    expect(payload.negative_prompt).toBeUndefined();
    expect(payload.image_path).toBeUndefined();
    expect(mockProcessFileUpload).not.toHaveBeenCalled();

    expect(mockCreateStructuredEnvelope).toHaveBeenCalledWith(
      expect.any(Buffer),
      expect.objectContaining({
        job_id: 'job-1',
        model_id: 'wan22',
        attempt_id: 'attempt-1',
        direction: 'engui_to_endpoint',
      }),
      {
        prompt: 'animate this frame',
        negative_prompt: 'low quality',
      },
    );
    expect(mockUploadEncryptedMediaInput).toHaveBeenCalledWith(expect.objectContaining({
      jobId: 'job-1',
      modelId: 'wan22',
      attemptId: 'attempt-1',
      role: 'source_image',
      kind: 'image',
    }));
    expect(mockStartRunPodSupervisor).toHaveBeenCalledTimes(1);
  });

  it('submits Wan Animate source video through secure media_inputs without preprocessing it', async () => {
    mockGetModelById.mockReturnValue({
      id: 'wan-animate',
      name: 'Wan Animate',
      type: 'video',
      api: {
        type: 'runpod',
        endpoint: 'wan-animate',
      },
      inputs: ['text', 'image', 'video'],
      imageInputKey: 'image_path',
      videoInputKey: 'video_path',
      parameters: [
        { name: 'width', type: 'number', default: 512 },
        { name: 'height', type: 'number', default: 512 },
        { name: 'fps', type: 'number', default: 30 },
        { name: 'seed', type: 'number', default: 42 },
      ],
    });
    mockGetSettings.mockResolvedValue({
      settings: {
        runpod: {
          apiKey: 'rp-key',
          endpoints: { 'wan-animate': 'endpoint-wan-animate' },
          fieldEncKeyB64: Buffer.alloc(32, 9).toString('base64'),
          generateTimeout: 3600,
        },
        s3: {
          endpointUrl: 'https://s3.local',
          accessKeyId: 'key',
          secretAccessKey: 'secret',
          bucketName: 'bucket',
          region: 'us-east-1',
        },
      },
    });

    const sourceVideoBytes = Buffer.from('portrait-video-bytes');
    const formData = new FormData();
    formData.set('modelId', 'wan-animate');
    formData.set('prompt', 'animate the reference');
    formData.set('image', new File([Buffer.from('image-bytes')], 'reference.png', { type: 'image/png' }));
    formData.set('video', new File([sourceVideoBytes], 'portrait-720x1280.mp4', { type: 'video/mp4' }));
    formData.set('width', '704');
    formData.set('height', '1280');

    const response = await POST(buildRequest(formData) as any);

    expect(response.status).toBe(200);
    expect(mockProcessFileUpload).not.toHaveBeenCalled();
    expect(mockUploadEncryptedMediaInput).toHaveBeenCalledWith(expect.objectContaining({
      jobId: 'job-1',
      modelId: 'wan-animate',
      attemptId: 'attempt-1',
      role: 'source_video',
      kind: 'video',
      mime: 'video/mp4',
      plaintext: sourceVideoBytes,
      fileName: 'source_video.bin',
    }));

    const [payload, submittedModelId] = mockSubmitJob.mock.calls[0];
    expect(submittedModelId).toBe('wan-animate');
    expect(payload.video_path).toBeUndefined();
    expect(payload.media_inputs).toHaveLength(2);
  });

  it('passes the WAN22 continuation frame flag only when explicitly requested', async () => {
    mockGetSettings.mockResolvedValue({
      settings: {
        runpod: {
          apiKey: 'rp-key',
          endpoints: { wan22: 'endpoint-1' },
          fieldEncKeyB64: Buffer.alloc(32, 9).toString('base64'),
          generateTimeout: 3600,
        },
        s3: {
          endpointUrl: 'https://s3.local',
          accessKeyId: 'key',
          secretAccessKey: 'secret',
          bucketName: 'bucket',
          region: 'us-east-1',
        },
      },
    });

    const formData = new FormData();
    formData.set('modelId', 'wan22');
    formData.set('prompt', 'animate this frame');
    formData.set('return_continuation_frame', 'true');
    formData.set('image', new File([Buffer.from('image-bytes')], 'frame.png', { type: 'image/png' }));

    const response = await POST(buildRequest(formData) as any);

    expect(response.status).toBe(200);
    const [payload] = mockSubmitJob.mock.calls[0];
    expect(payload.return_continuation_frame).toBe(true);
  });

  it('preserves WAN22 looped requests in the secure payload', async () => {
    mockGetSettings.mockResolvedValue({
      settings: {
        runpod: {
          apiKey: 'rp-key',
          endpoints: { wan22: 'endpoint-1' },
          fieldEncKeyB64: Buffer.alloc(32, 9).toString('base64'),
          generateTimeout: 3600,
        },
        s3: {
          endpointUrl: 'https://s3.local',
          accessKeyId: 'key',
          secretAccessKey: 'secret',
          bucketName: 'bucket',
          region: 'us-east-1',
        },
      },
    });

    const formData = new FormData();
    formData.set('modelId', 'wan22');
    formData.set('prompt', 'loop this frame');
    formData.set('looped', 'true');
    formData.set('image', new File([Buffer.from('image-bytes')], 'frame.png', { type: 'image/png' }));

    const response = await POST(buildRequest(formData) as any);

    expect(response.status).toBe(200);
    const [payload] = mockSubmitJob.mock.calls[0];
    expect(payload.looped).toBe(true);
  });

  it('resolves brace prompt variants by seed before creating the secure payload', async () => {
    mockGetModelById.mockReturnValue({
      id: 'wan22',
      name: 'WAN 2.2',
      type: 'video',
      api: {
        type: 'runpod',
        endpoint: 'wan22',
      },
      inputs: ['text', 'image'],
      imageInputKey: 'image_path',
      parameters: [
        { name: 'seed', type: 'number', default: 123 },
        { name: 'negative_prompt', type: 'string' },
      ],
    });
    mockGetSettings.mockResolvedValue({
      settings: {
        runpod: {
          apiKey: 'rp-key',
          endpoints: { wan22: 'endpoint-1' },
          fieldEncKeyB64: Buffer.alloc(32, 9).toString('base64'),
          generateTimeout: 3600,
        },
        s3: {
          endpointUrl: 'https://s3.local',
          accessKeyId: 'key',
          secretAccessKey: 'secret',
          bucketName: 'bucket',
          region: 'us-east-1',
        },
      },
    });

    const template = '{4k UHD footage|iphone video from 2000s|vintage 1970s|futuristic 8k} {pov|side-shot|top-down pov|4k video}';
    const expectedPrompt = resolvePromptVariants(template, 123);
    const formData = new FormData();
    formData.set('modelId', 'wan22');
    formData.set('prompt', template);
    formData.set('seed', '123');
    formData.set('image', new File([Buffer.from('image-bytes')], 'frame.png', { type: 'image/png' }));

    const response = await POST(buildRequest(formData) as any);
    const json = await response.json();

    expect(response.status).toBe(200);
    expect(json.prompt).toBe(template);
    expect(json.resolvedPrompt).toBe(expectedPrompt);
    expect(json.seed).toBe(123);
    expect(mockCreateStructuredEnvelope).toHaveBeenCalledWith(
      expect.any(Buffer),
      expect.any(Object),
      expect.objectContaining({
        prompt: expectedPrompt,
      }),
    );
    expect(mockPrisma.job.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        prompt: template,
      }),
    }));
    const updateOptions = JSON.parse(mockPrisma.job.update.mock.calls[0][0].data.options);
    expect(updateOptions).toMatchObject({
      prompt: template,
      videoPrompt: template,
      resolvedVideoPrompt: expectedPrompt,
      promptTemplate: template,
      resolvedPrompt: expectedPrompt,
      resolvedPromptSeed: 123,
    });
  });

  it('expands workspace prompt wildcards before resolving brace variants', async () => {
    mockGetModelById.mockReturnValue({
      id: 'wan22',
      name: 'WAN 2.2',
      type: 'video',
      api: {
        type: 'runpod',
        endpoint: 'wan22',
      },
      inputs: ['text', 'image'],
      imageInputKey: 'image_path',
      parameters: [
        { name: 'seed', type: 'number', default: 42 },
      ],
    });
    mockGetSettings.mockResolvedValue({
      settings: {
        runpod: {
          apiKey: 'rp-key',
          endpoints: { wan22: 'endpoint-1' },
          fieldEncKeyB64: Buffer.alloc(32, 9).toString('base64'),
          generateTimeout: 3600,
        },
        s3: {
          endpointUrl: 'https://s3.local',
          accessKeyId: 'key',
          secretAccessKey: 'secret',
          bucketName: 'bucket',
          region: 'us-east-1',
        },
      },
    });
    mockPrisma.promptWildcard.findMany.mockResolvedValue([
      { key: 'hairColor', name: 'Hair color', value: '{black hair|blonde hair}' },
      { key: 'eyeColor', name: 'Eye color', value: '{blue eyes|green eyes}' },
    ]);

    const template = 'portrait, {hairColor}, {eyeColor}';
    const expandedTemplate = 'portrait, {black hair|blonde hair}, {blue eyes|green eyes}';
    const expectedPrompt = resolvePromptVariants(expandedTemplate, 42);
    const formData = new FormData();
    formData.set('modelId', 'wan22');
    formData.set('workspaceId', 'workspace-default');
    formData.set('prompt', template);
    formData.set('seed', '42');
    formData.set('image', new File([Buffer.from('image-bytes')], 'frame.png', { type: 'image/png' }));

    const response = await POST(buildRequest(formData) as any);
    const json = await response.json();

    expect(response.status).toBe(200);
    expect(json.prompt).toBe(template);
    expect(json.resolvedPrompt).toBe(expectedPrompt);
    expect(mockCreateStructuredEnvelope).toHaveBeenCalledWith(
      expect.any(Buffer),
      expect.any(Object),
      expect.objectContaining({
        prompt: expectedPrompt,
      }),
    );
    const updateOptions = JSON.parse(mockPrisma.job.update.mock.calls[0][0].data.options);
    expect(updateOptions).toMatchObject({
      prompt: template,
      videoPrompt: template,
      resolvedVideoPrompt: expectedPrompt,
      promptTemplate: template,
      expandedPromptTemplate: expandedTemplate,
      resolvedPrompt: expectedPrompt,
      resolvedPromptSeed: 42,
      promptWildcardReplacements: [
        { key: 'hairColor', name: 'Hair color', placeholder: '{hairColor}' },
        { key: 'eyeColor', name: 'Eye color', placeholder: '{eyeColor}' },
      ],
    });
  });

  it('persists resolved video prompt after multiline workspace wildcard expansion', async () => {
    mockGetModelById.mockReturnValue({
      id: 'wan22',
      name: 'WAN 2.2',
      type: 'video',
      api: {
        type: 'runpod',
        endpoint: 'wan22',
      },
      inputs: ['text', 'image'],
      imageInputKey: 'image_path',
      parameters: [
        { name: 'seed', type: 'number', default: 77 },
      ],
    });
    mockGetSettings.mockResolvedValue({
      settings: {
        runpod: {
          apiKey: 'rp-key',
          endpoints: { wan22: 'endpoint-1' },
          fieldEncKeyB64: Buffer.alloc(32, 9).toString('base64'),
          generateTimeout: 3600,
        },
        s3: {
          endpointUrl: 'https://s3.local',
          accessKeyId: 'key',
          secretAccessKey: 'secret',
          bucketName: 'bucket',
          region: 'us-east-1',
        },
      },
    });
    mockPrisma.promptWildcard.findMany.mockResolvedValue([
      {
        key: 'videoMove',
        name: 'Video move',
        value: `{
slowly turns left with a soft smile
|steps back and spins once
|leans toward the lens, then waves
}`,
      },
    ]);

    const template = 'camera starts close, {videoMove}';
    const expandedTemplate = `camera starts close, {
slowly turns left with a soft smile
|steps back and spins once
|leans toward the lens, then waves
}`;
    const expectedPrompt = resolvePromptVariants(expandedTemplate, 77);
    const formData = new FormData();
    formData.set('modelId', 'wan22');
    formData.set('workspaceId', 'workspace-default');
    formData.set('prompt', template);
    formData.set('seed', '77');
    formData.set('image', new File([Buffer.from('image-bytes')], 'frame.png', { type: 'image/png' }));

    const response = await POST(buildRequest(formData) as any);
    const json = await response.json();

    expect(response.status).toBe(200);
    expect(json.resolvedPrompt).toBe(expectedPrompt);
    expect(json.resolvedPrompt).not.toContain('{');
    expect(mockCreateStructuredEnvelope).toHaveBeenCalledWith(
      expect.any(Buffer),
      expect.any(Object),
      expect.objectContaining({
        prompt: expectedPrompt,
      }),
    );
    const createdOptions = JSON.parse(mockPrisma.job.create.mock.calls[0][0].data.options);
    expect(createdOptions).toMatchObject({
      prompt: template,
      videoPrompt: template,
      resolvedVideoPrompt: expectedPrompt,
      expandedPromptTemplate: expandedTemplate,
      resolvedPrompt: expectedPrompt,
      promptWildcardReplacements: [
        { key: 'videoMove', name: 'Video move', placeholder: '{videoMove}' },
      ],
    });
    const updateOptions = JSON.parse(mockPrisma.job.update.mock.calls[0][0].data.options);
    expect(updateOptions.resolvedVideoPrompt).toBe(expectedPrompt);
  });

  it.each([true, false])('persists video Random Seed=%s and the actual provider seed', async (randomizeSeed) => {
    const model = mockGetModelById();
    mockGetModelById.mockReturnValue({ ...model, parameters: [...model.parameters, { name: 'seed', type: 'number', default: 777 }] });
    mockGetSettings.mockResolvedValue({ settings: { runpod: {
      apiKey: 'fixture', endpoints: { wan22: 'endpoint-1' }, fieldEncKeyB64: Buffer.alloc(32, 9).toString('base64'),
    } } });
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.2);
    try {
      const form = new FormData();
      form.set('modelId', 'wan22'); form.set('prompt', 'Animate a camera move');
      form.set('seed', '777'); form.set('randomizeSeed', String(randomizeSeed));
      form.set('image', new File([Buffer.from('image-bytes')], 'frame.png', { type: 'image/png' }));
      const response = await POST(buildRequest(form) as any);
      expect(response.status).toBe(200);
      const seed = randomizeSeed ? Math.floor(0.2 * 2147483647) + 1 : 777;
      expect(JSON.parse(mockPrisma.job.create.mock.calls[0][0].data.options)).toMatchObject({ randomizeSeed, seed });
      for (const [arg] of mockPrisma.job.update.mock.calls) {
        if (arg.data.options) expect(JSON.parse(arg.data.options)).toMatchObject({ randomizeSeed, seed });
      }
      expect(mockSubmitJob.mock.calls[0][0].seed).toBe(seed);
    } finally { random.mockRestore(); }
  });

  it('persists source image generation metadata on WAN22 jobs', async () => {
    mockGetSettings.mockResolvedValue({
      settings: {
        runpod: {
          apiKey: 'rp-key',
          endpoints: { wan22: 'endpoint-1' },
          fieldEncKeyB64: Buffer.alloc(32, 9).toString('base64'),
          generateTimeout: 3600,
        },
        s3: {
          endpointUrl: 'https://s3.local',
          accessKeyId: 'key',
          secretAccessKey: 'secret',
          bucketName: 'bucket',
          region: 'us-east-1',
        },
      },
    });

    const sourceImageGenerationSnapshot = {
      promptTemplate: 'original {red|blue} image prompt',
      prompt: 'original red image prompt',
      resolvedPrompt: 'original blue image prompt',
      modelId: 'z-image',
      width: 1024,
      seed: 77,
    };
    const formData = new FormData();
    formData.set('modelId', 'wan22');
    formData.set('prompt', 'animate this frame');
    formData.set('sourceImageGenerationSnapshot', JSON.stringify(sourceImageGenerationSnapshot));
    formData.set('image', new File([Buffer.from('image-bytes')], 'frame.png', { type: 'image/png' }));

    const response = await POST(buildRequest(formData) as any);

    expect(response.status).toBe(200);
    expect(mockPrisma.job.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        options: expect.any(String),
      }),
    }));
    const createdOptions = JSON.parse(mockPrisma.job.create.mock.calls[0][0].data.options);
    expect(createdOptions.sourceImageGenerationSnapshot).toEqual(sourceImageGenerationSnapshot);
    expect(createdOptions).toMatchObject({
      videoPrompt: 'animate this frame',
      resolvedVideoPrompt: 'animate this frame',
      sourceImagePrompt: 'original {red|blue} image prompt',
      resolvedSourceImagePrompt: 'original blue image prompt',
    });
    const updatedOptions = JSON.parse(mockPrisma.job.update.mock.calls[0][0].data.options);
    expect(updatedOptions.sourceImageGenerationSnapshot).toEqual(sourceImageGenerationSnapshot);
    expect(updatedOptions).toMatchObject({
      videoPrompt: 'animate this frame',
      resolvedVideoPrompt: 'animate this frame',
      sourceImagePrompt: 'original {red|blue} image prompt',
      resolvedSourceImagePrompt: 'original blue image prompt',
    });
  });

  it('submits Z-Image I2I init image only through secure media_inputs', async () => {
    mockGetModelById.mockReturnValue({
      id: 'z-image',
      name: 'Z-Image',
      type: 'image',
      api: {
        type: 'runpod',
        endpoint: 'z-image',
      },
      inputs: ['text', 'image'],
      imageInputKey: 'condition_image',
      parameters: [
        { name: 'task_type', type: 'string' },
        { name: 'denoise', type: 'number', default: 0.35 },
      ],
    });
    mockGetSettings.mockResolvedValue({
      settings: {
        runpod: {
          apiKey: 'rp-key',
          endpoints: { 'z-image': 'endpoint-z' },
          fieldEncKeyB64: Buffer.alloc(32, 9).toString('base64'),
          generateTimeout: 3600,
        },
        s3: {
          endpointUrl: 'https://s3.local',
          accessKeyId: 'key',
          secretAccessKey: 'secret',
          bucketName: 'bucket',
          region: 'us-east-1',
        },
      },
    });
    mockUploadEncryptedMediaInput.mockResolvedValue({
      role: 'init_image',
      kind: 'image',
      mime: 'image/png',
      storage_path: '/runpod-volume/secure-jobs/job-1__attempt-1__input__init_image.bin',
      envelope: { v: 1 },
    });

    const formData = new FormData();
    formData.set('modelId', 'z-image');
    formData.set('prompt', 'use this init image');
    formData.set('task_type', 'image_to_image');
    formData.set('denoise', '0.42');
    formData.set('image', new File([Buffer.from('image-bytes')], 'init.png', { type: 'image/png' }));

    const response = await POST(buildRequest(formData) as any);

    expect(response.status).toBe(200);
    expect(mockProcessFileUpload).not.toHaveBeenCalled();
    expect(mockUploadEncryptedMediaInput).toHaveBeenCalledWith(expect.objectContaining({
      jobId: 'job-1',
      modelId: 'z-image',
      attemptId: 'attempt-1',
      role: 'init_image',
      kind: 'image',
    }));

    const [payload, submittedModelId] = mockSubmitJob.mock.calls[0];
    expect(submittedModelId).toBe('z-image');
    expect(payload.media_inputs).toHaveLength(1);
    expect(payload.condition_image).toBeUndefined();
    expect(payload.init_image).toBeUndefined();
    expect(payload.source_image).toBeUndefined();
    expect(payload.mode).toBe('i2i');
    expect(payload.task_type).toBe('image_to_image');
    expect(payload.__encryptSensitiveZImage).toBe(true);
  });
  it('prepends the active image Vibe before variants and persists reusable source metadata', async () => {
    mockGetModelById.mockReturnValue({ id: 'krea2-turbo', name: 'Krea', type: 'image', inputs: ['text'], parameters: [{ name: 'seed', type: 'number', default: 42 }], api: { type: 'runpod', endpoint: 'image-endpoint' } });
    mockPrisma.vibePreset.findFirst.mockResolvedValue({ id: 'v1', name: 'Calm', baseDescription: '{soft|bright} lighting' });
    mockGetSettings.mockResolvedValue({ settings: {
      runpod: { apiKey: 'test', endpoints: { 'krea2-turbo': 'image-endpoint' }, fieldEncKeyB64: Buffer.alloc(32, 9).toString('base64') },
      s3: { endpointUrl: 'https://s3.local', accessKeyId: 'key', secretAccessKey: 'secret', bucketName: 'bucket', region: 'us-east-1' },
    } });
    mockDecodeMasterKey.mockReturnValue(Buffer.alloc(32, 1));
    const form = new FormData(); form.set('modelId', 'krea2-turbo'); form.set('prompt', 'A {red|blue} chair'); form.set('selectedVibeId', 'v1'); form.set('seed', '42');
    const response = await POST(buildRequest(form) as any);
    const data = await response.json();
    expect(response.status, JSON.stringify(data)).toBe(200);
    const template = '{soft|bright} lighting\n\nA {red|blue} chair';
    expect(data.prompt).toBe(template);
    expect(data.resolvedPrompt).toBe(resolvePromptVariants(template, 42));
    expect(data.sourceVibe).toEqual({ id: 'v1', name: 'Calm', baseDescription: '{soft|bright} lighting', basePrompt: 'A {red|blue} chair' });
    const created = mockPrisma.job.create.mock.calls[0][0].data;
    const updated = mockPrisma.job.update.mock.calls.at(-1)![0].data;
    expect(JSON.parse(created.options).sourceVibe).toEqual(data.sourceVibe);
    expect(JSON.parse(updated.options).sourceVibe).toEqual(data.sourceVibe);
    expect(mockPrisma.vibePreset.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'v1', status: 'active', workspaceId: 'workspace-default' } }));
  });

  it('rejects missing Vibes before creating a job and rejects Vibes for video', async () => {
    const form = new FormData(); form.set('modelId', 'wan22'); form.set('prompt', 'chair'); form.set('selectedVibeId', 'v1');
    expect((await POST(buildRequest(form) as any)).status).toBe(400);
    mockGetModelById.mockReturnValue({ id: 'image', name: 'Image', type: 'image', inputs: ['text'], parameters: [], api: { type: 'runpod' } });
    mockPrisma.vibePreset.findFirst.mockResolvedValue(null);
    expect((await POST(buildRequest(form) as any)).status).toBe(400);
    expect(mockPrisma.job.create).not.toHaveBeenCalled();
    expect(mockSubmitJob).not.toHaveBeenCalled();
  });


  describe('image Randomize preference with preselected batch seeds', () => {
    beforeEach(() => {
      mockGetModelById.mockReturnValue({
        id: 'flux-dev', name: 'Flux', type: 'image', api: { type: 'runpod', endpoint: 'flux-dev' },
        inputs: ['text'], parameters: [{ name: 'seed', type: 'number', default: 42 }],
      });
      mockGetSettings.mockResolvedValue({settings: {runpod: {apiKey: 'fixture', endpoints: {'flux-dev': 'fixture-endpoint'}}}});
    });

    it.each([[true, true], [false, true], [true, false], [false, false]])(
      'saves Randomize=%s independently of preselected=%s', async (randomizeSeed, seedIsPreselected) => {
        vi.spyOn(Math, 'random').mockReturnValue(0.2);
        const form = new FormData();
        form.set('modelId', 'flux-dev'); form.set('prompt', 'Batch regression'); form.set('seed', '777');
        form.set('randomizeSeed', String(randomizeSeed));
        if (seedIsPreselected) form.set('seedIsPreselected', 'true');
        const response = await POST(buildRequest(form) as any);
        const body = await response.json();
        expect(response.status, JSON.stringify(body)).toBe(200);
        const expectedSeed = randomizeSeed && !seedIsPreselected ? Math.floor(0.2 * 2147483647) + 1 : 777;
        expect(body.seed).toBe(expectedSeed);
        const created = JSON.parse(mockPrisma.job.create.mock.calls[0][0].data.options);
        expect(created).toMatchObject({randomizeSeed, seed: expectedSeed});
        expect(created).not.toHaveProperty('seedIsPreselected');
        const providerInput = mockSubmitJob.mock.calls[0][0];
        expect(providerInput.seed).toBe(expectedSeed);
        expect(providerInput).not.toHaveProperty('seedIsPreselected');
        for (const [arg] of mockPrisma.job.update.mock.calls) {
          if (arg.data.options) expect(JSON.parse(arg.data.options)).toMatchObject({randomizeSeed, seed: expectedSeed});
        }
      },
    );

    it.each(['0', '-1', '2147483648', '1.5', 'NaN', '12oops', ''])(
      'rejects invalid preselected seed %s before a job/provider call', async (seed) => {
        const form = new FormData();
        form.set('modelId', 'flux-dev'); form.set('prompt', 'Batch regression'); form.set('seed', seed);
        form.set('randomizeSeed', 'true'); form.set('seedIsPreselected', 'true');
        const response = await POST(buildRequest(form) as any);
        expect(response.status).toBe(400);
        expect((await response.json()).error).toContain('preselected seed');
        expect(mockPrisma.job.create).not.toHaveBeenCalled();
        expect(mockSubmitJob).not.toHaveBeenCalled();
      },
    );
  });
});
