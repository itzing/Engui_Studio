import crypto from 'crypto';

// src/lib/runpodService.ts

interface RunPodJobResponse {
  id: string;
  status: 'IN_QUEUE' | 'IN_PROGRESS' | 'COMPLETED' | 'FAILED';
  output?: any;
  error?: string;
  upstreamNotFound?: boolean;
}

// Generic input type - model-specific payload creation is handled by createPayload
export interface RunPodInput {
  __encryptSensitiveZImage?: boolean;
  __encryptSensitiveUpscale?: boolean;
  [key: string]: any;
}

class RunPodService {
  private apiKey: string;
  private endpointId: string;
  private baseUrl: string;
  private generateTimeout: number; // AI 생성 작업 타임아웃 (밀리초)
  private fieldEncKeyB64?: string;

  constructor(apiKey?: string, endpointId?: string, generateTimeout?: number, fieldEncKeyB64?: string) {
    // Use provided credentials or fall back to environment variables
    this.apiKey = apiKey || process.env.RUNPOD_API_KEY!;
    this.endpointId = endpointId || process.env.RUNPOD_ENDPOINT_ID!;
    const baseUrlOverride = process.env.RUNPOD_BASE_URL?.trim();
    this.baseUrl = baseUrlOverride
      ? `${baseUrlOverride.replace(/\/$/, '')}/${this.endpointId}`
      : `https://api.runpod.ai/v2/${this.endpointId}`;
    this.generateTimeout = (generateTimeout || 3600) * 1000; // 초를 밀리초로 변환
    this.fieldEncKeyB64 = fieldEncKeyB64;
    
    if (!this.apiKey || !this.endpointId) {
      throw new Error('RunPod API key and endpoint ID are required');
    }
  }

  private buildWan22LoraPairs(input: RunPodInput): Array<{ high?: string; low?: string; high_weight: number; low_weight: number }> {
    const loraPairs: Array<{ high?: string; low?: string; high_weight: number; low_weight: number }> = [];

    for (let i = 1; i <= 4; i++) {
      const highKey = `lora_high_${i}`;
      const lowKey = `lora_low_${i}`;
      const highWeightKey = `lora_high_${i}_weight`;
      const lowWeightKey = `lora_low_${i}_weight`;

      const highPath = input[highKey];
      const lowPath = input[lowKey];

      if (highPath || lowPath) {
        const highFilename = highPath ? String(highPath).replace(/^\/runpod-volume\/loras\//, '') : undefined;
        const lowFilename = lowPath ? String(lowPath).replace(/^\/runpod-volume\/loras\//, '') : undefined;

        loraPairs.push({
          ...(highFilename ? { high: highFilename } : {}),
          ...(lowFilename ? { low: lowFilename } : {}),
          high_weight: input[highWeightKey] ?? 1.0,
          low_weight: input[lowWeightKey] ?? 1.0
        });
      }
    }

    return loraPairs;
  }

  private getHeaders() {
    return {
      'Authorization': `Bearer ${this.apiKey}`,
      'Content-Type': 'application/json',
    };
  }

  private getZImageEncryptionKey(): Buffer | null {
    const keyBase64 = this.fieldEncKeyB64 || process.env.FIELD_ENC_KEY_B64;
    if (!keyBase64) {
      return null;
    }

    try {
      const key = Buffer.from(keyBase64, 'base64');
      if (key.length !== 32) {
        throw new Error(`Expected 32-byte key, got ${key.length}`);
      }
      return key;
    } catch (error: any) {
      throw new Error(`Invalid Z-Image encryption key: ${error.message}`);
    }
  }

  private getUpscaleEncryptionKey(): Buffer | null {
    const keyBase64 = this.fieldEncKeyB64 || process.env.FIELD_ENC_KEY_B64;
    if (!keyBase64) {
      return null;
    }

    try {
      const key = Buffer.from(keyBase64, 'base64');
      if (key.length !== 32) {
        throw new Error(`Expected 32-byte key, got ${key.length}`);
      }
      return key;
    } catch (error: any) {
      throw new Error(`Invalid Upscale encryption key: ${error.message}`);
    }
  }

  private encryptUpscaleSensitiveFields(input: RunPodInput): Record<string, any> | null {
    const key = this.getUpscaleEncryptionKey();
    if (!key) {
      throw new Error('Upscale secure mode is enabled but UPSCALE_FIELD_ENC_KEY_B64 is missing on Engui server');
    }

    const sensitivePayload: Record<string, any> = {};
    const sensitiveKeys = ['image_base64', 'video_base64', 'image_url', 'video_url'];

    for (const keyName of sensitiveKeys) {
      if (typeof input[keyName] === 'string' && input[keyName].trim() !== '') {
        sensitivePayload[keyName] = input[keyName];
      }
    }

    if (input.upscale_options !== undefined) sensitivePayload.upscale_options = input.upscale_options;

    if (Object.keys(sensitivePayload).length === 0) {
      return null;
    }

    const nonce = crypto.randomBytes(12);
    const aad = Buffer.from('engui:upscale-interpolation:v1', 'utf8');
    const cipher = crypto.createCipheriv('aes-256-gcm', key, nonce);
    cipher.setAAD(aad);

    const plaintext = Buffer.from(JSON.stringify(sensitivePayload), 'utf8');
    const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const authTag = cipher.getAuthTag();
    const cipherWithTag = Buffer.concat([encrypted, authTag]);

    return {
      v: 1,
      alg: 'AES-256-GCM',
      kid: process.env.UPSCALE_FIELD_ENC_KID || 'upscale-k1',
      ts: Math.floor(Date.now() / 1000),
      nonce: nonce.toString('base64'),
      ciphertext: cipherWithTag.toString('base64'),
    };
  }

  private encryptZImageSensitiveFields(input: RunPodInput): {
    secureBlock: Record<string, any>;
    loraWeights: number[];
  } {
    const key = this.getZImageEncryptionKey();
    if (!key) {
      throw new Error('Z-Image secure mode is enabled but FIELD_ENC_KEY_B64 is missing on Engui server');
    }

    const loraEntries = Array.isArray(input.lora) ? input.lora : [];
    const loraNames: string[] = [];
    const loraWeights: number[] = [];

    for (const entry of loraEntries) {
      if (Array.isArray(entry) && entry.length >= 1) {
        loraNames.push(String(entry[0] || ''));
        const weight = entry.length >= 2 ? Number(entry[1]) : 1.0;
        loraWeights.push(Number.isFinite(weight) ? weight : 1.0);
      }
    }

    const sensitivePayload = {
      prompt: String(input.prompt || ''),
      negative_prompt: String(input.negativePrompt || input.negative_prompt || ''),
      lora_names: loraNames,
    };

    const nonce = crypto.randomBytes(12);
    const aad = Buffer.from('engui:zimage:v1', 'utf8');
    const cipher = crypto.createCipheriv('aes-256-gcm', key, nonce);
    cipher.setAAD(aad);

    const plaintext = Buffer.from(JSON.stringify(sensitivePayload), 'utf8');
    const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const authTag = cipher.getAuthTag();
    const cipherWithTag = Buffer.concat([encrypted, authTag]);

    const secureBlock = {
      v: 1,
      alg: 'AES-256-GCM',
      kid: process.env.ZIMAGE_FIELD_ENC_KID || 'zimage-k1',
      ts: Math.floor(Date.now() / 1000),
      nonce: nonce.toString('base64'),
      ciphertext: cipherWithTag.toString('base64'),
    };

    return {
      secureBlock,
      loraWeights,
    };
  }

  /**
   * Create model-specific payload for RunPod API
   * Each model has its own payload structure
   */
  private createPayload(modelId: string, input: RunPodInput): { input: Record<string, any> } {
    switch (modelId) {
      case 'multitalk':
        return {
          input: {
            prompt: input.prompt || "a man talking",
            image_path: input.image_path,
            audio_paths: input.audio_paths,
            ...(input.audio_type && { audio_type: input.audio_type })
          }
        };

      case 'flux-kontext':
        return {
          input: {
            prompt: input.prompt,
            image_path: input.image_path,
            width: input.width,
            height: input.height,
            seed: input.seed,
            guidance: input.guidance
          }
        };

      case 'flux-krea':
        return {
          input: {
            prompt: input.prompt,
            width: input.width,
            height: input.height,
            seed: input.seed,
            guidance: input.guidance,
            ...(input.model && { model: input.model }),
            ...(input.lora && { lora: input.lora })
          }
        };

      case 'wan22':
        const wan22Input: Record<string, any> = {
          ...(input._secure && { _secure: input._secure }),
          ...(input.media_inputs && { media_inputs: input.media_inputs }),
          ...(input.transport_request && { transport_request: input.transport_request }),
          width: input.width,
          height: input.height,
          seed: input.seed,
          cfg: input.cfg,
          length: input.length,
          steps: input.steps,
          fps: input.fps,
          sigma_shift: input.sigma_shift,
          context_overlap: input.context_overlap,
          ...(input.looped === true && { looped: true }),
          ...(input.return_continuation_frame === true && { return_continuation_frame: true }),
        };

        const loraPairs = this.buildWan22LoraPairs(input);
        
        // Only add lora_pairs if we have at least one pair
        if (loraPairs.length > 0) {
          wan22Input.lora_pairs = loraPairs;
        }
        
        return { input: wan22Input };

      case 'wan22-t2v':
        const wan22T2vInput: Record<string, any> = {
          mode: 't2v',
          ...(!input._secure && input.prompt ? { prompt: input.prompt } : {}),
          ...(!input._secure && input.negativePrompt ? { negativePrompt: input.negativePrompt } : {}),
          ...(input._secure && { _secure: input._secure }),
          ...(input.transport_request && { transport_request: input.transport_request }),
          width: input.width,
          height: input.height,
          seed: input.seed,
          cfg: input.cfg,
          length: input.length,
          steps: input.steps,
        };

        const t2vLoraPairs = this.buildWan22LoraPairs(input);
        if (t2vLoraPairs.length > 0) {
          wan22T2vInput.lora_pairs = t2vLoraPairs;
        }

        return {
          input: wan22T2vInput
        };

      case 'wan-animate':
        return {
          input: {
            ...(!input._secure && input.prompt ? { prompt: input.prompt } : {}),
            ...(!input._secure && (input.positive_prompt || input.prompt) ? { positive_prompt: input.positive_prompt || input.prompt } : {}),
            ...(input._secure && { _secure: input._secure }),
            ...(input.media_inputs && { media_inputs: input.media_inputs }),
            ...(input.transport_request && { transport_request: input.transport_request }),
            seed: input.seed,
            cfg: input.cfg,
            steps: input.steps,
            width: input.width,
            height: input.height,
            ...(input.fps && { fps: input.fps }),
            ...(input.mode && { mode: input.mode }),
            ...(input.points_store && { points_store: input.points_store }),
            ...(input.coordinates && { coordinates: input.coordinates }),
            ...(input.neg_coordinates && { neg_coordinates: input.neg_coordinates }),
            ...(!input.media_inputs && input.image_path ? { image_path: input.image_path } : {}),
            ...(!input.media_inputs && input.video_path ? { video_path: input.video_path } : {})
          }
        };

      case 'infinite-talk':
        return {
          input: {
            prompt: input.prompt,
            input_type: input.input_type,
            person_count: input.person_count,
            ...(input.image_path && { image_path: input.image_path }),
            ...(input.video_path && { video_path: input.video_path }),
            wav_path: input.wav_path || input.audio,
            ...(input.wav_path_2 && { wav_path_2: input.wav_path_2 }),
            width: input.width,
            height: input.height,
            ...(input.network_volume && { network_volume: true })
          }
        };

      case 'video-upscale': {
        const videoUpscaleInput: Record<string, any> = {
          ...(input.upscale_options !== undefined && !input._secure ? { upscale_options: input.upscale_options } : {}),
          ...(!input.media_inputs && input.video_path ? { video_path: input.video_path } : {}),
          ...(input.video_url && { video_url: input.video_url }),
          ...(input.video_base64 && { video_base64: input.video_base64 }),
          ...(input._secure && { _secure: input._secure }),
          ...(input.media_inputs && { media_inputs: input.media_inputs }),
          ...(input.transport_request && { transport_request: input.transport_request }),
          task_type: input.task_type,
          output: input.output || 'base64',
          network_volume: true
        };

        if (input.__encryptSensitiveUpscale === true && !input._secure) {
          const secureBlock = this.encryptUpscaleSensitiveFields(input);
          if (secureBlock) {
            videoUpscaleInput._secure = secureBlock;
            delete videoUpscaleInput.video_url;
            delete videoUpscaleInput.video_base64;
            delete videoUpscaleInput.upscale_options;
          }
        }

        return { input: videoUpscaleInput };
      }

      case 'upscale': {
        const upscaleInput: Record<string, any> = {
          ...(input.upscale_options !== undefined && !input._secure ? { upscale_options: input.upscale_options } : {}),
          ...(!input.media_inputs && input.image_path ? { image_path: input.image_path } : {}),
          ...(input.image_url && { image_url: input.image_url }),
          ...(input.image_base64 && { image_base64: input.image_base64 }),
          ...(!input.media_inputs && input.video_path ? { video_path: input.video_path } : {}),
          ...(input.video_url && { video_url: input.video_url }),
          ...(input.video_base64 && { video_base64: input.video_base64 }),
          ...(input._secure && { _secure: input._secure }),
          ...(input.media_inputs && { media_inputs: input.media_inputs }),
          ...(input.transport_request && { transport_request: input.transport_request }),
          task_type: input.task_type,
          output: input.output || 'base64',
          network_volume: true
        };

        if (input.__encryptSensitiveUpscale === true && !input._secure) {
          const secureBlock = this.encryptUpscaleSensitiveFields(input);
          if (secureBlock) {
            upscaleInput._secure = secureBlock;
            delete upscaleInput.image_url;
            delete upscaleInput.image_base64;
            delete upscaleInput.video_url;
            delete upscaleInput.video_base64;
            delete upscaleInput.upscale_options;
          }
        }

        return { input: upscaleInput };
      }

      case 'ltx25':
      case 'qwen-image-edit-maskflow':
        return { input: { _secure: input._secure, media_inputs: input.media_inputs, transport_request: input.transport_request } };

      case 'qwen-image-edit':
        return {
          input: {
            ...(!input._secure && input.prompt ? { prompt: input.prompt } : {}),
            ...(!input.media_inputs && input.image_path ? { image_path: input.image_path } : {}),
            ...(!input.media_inputs && input.image_path_2 ? { image_path_2: input.image_path_2 } : {}),
            ...(input._secure && { _secure: input._secure }),
            ...(input.media_inputs && { media_inputs: input.media_inputs }),
            ...(input.transport_request && { transport_request: input.transport_request }),
            seed: input.seed,
            width: input.width,
            height: input.height,
            ...(input.steps && { steps: input.steps }),
            guidance_scale: input.guidance_scale || input.guidance
          }
        };

      case 'z-image':
      case 'krea2-turbo':
        const zImageInput: Record<string, any> = {
          prompt: input.prompt,
          seed: input.seed,
          width: input.width,
          height: input.height,
          steps: input.steps,
          cfg: input.cfg,
          ...(input.negativePrompt && { negativePrompt: input.negativePrompt }),
          ...(input.negativePrompt && { negative_prompt: input.negativePrompt }),
          ...(!input.media_inputs && input.condition_image ? { condition_image: input.condition_image } : {}),
          ...(!input.media_inputs && input.init_image ? { init_image: input.init_image } : {}),
          ...(!input.media_inputs && input.source_image ? { source_image: input.source_image } : {}),
          ...(input._secure && { _secure: input._secure }),
          ...(input.media_inputs && { media_inputs: input.media_inputs }),
          ...(input.transport_request && { transport_request: input.transport_request }),
          ...(input.use_controlnet !== undefined && { use_controlnet: input.use_controlnet }),
          ...(input.controlnet_strength !== undefined && { controlnet_strength: input.controlnet_strength }),
          ...(input.task_type && { task_type: input.task_type, task: input.task_type }),
          ...(input.mode && { mode: input.mode }),
          ...(input.denoise !== undefined && { denoise: input.denoise }),
          ...(input.openpose_resolution !== undefined && { openpose_resolution: input.openpose_resolution }),
          ...(input.detect_body !== undefined && { detect_body: input.detect_body }),
          ...(input.detect_hand !== undefined && { detect_hand: input.detect_hand }),
          ...(input.detect_face !== undefined && { detect_face: input.detect_face })
        };

        // Add lora array if provided
        // Format: lora: [["style_lora.safetensors", 0.8]]
        if (input.lora && Array.isArray(input.lora) && input.lora.length > 0) {
          zImageInput.lora = input.lora;
        }

        if (input.__encryptSensitiveZImage === true) {
          if (!input._secure) {
            const { secureBlock, loraWeights } = this.encryptZImageSensitiveFields(input);
            zImageInput._secure = secureBlock;

            // Keep only non-sensitive LoRA metadata in plain text.
            if (loraWeights.length > 0) {
              zImageInput.lora_weights = loraWeights;
            }
          }

          delete zImageInput.prompt;
          delete zImageInput.negativePrompt;
          delete zImageInput.negative_prompt;
          delete zImageInput.lora;
        }

        return { input: zImageInput };

      default:
        // Generic fallback - pass input as-is
        console.log(`⚠️ Unknown model '${modelId}', using generic payload`);
        return { input: { ...input } };
    }
  }

  /**
   * Log payload details for debugging
   */
  private logPayload(modelId: string, payload: { input: Record<string, any> }): void {
    const input = payload.input;
    const summary = {
      keys: Object.keys(input),
      hasSecureEnvelope: !!input._secure,
      mediaInputsCount: Array.isArray(input.media_inputs) ? input.media_inputs.length : 0,
      hasTransportRequest: !!input.transport_request,
      hasPrompt: typeof input.prompt === 'string' && input.prompt.trim() !== '',
      hasNegativePrompt: typeof input.negativePrompt === 'string' && input.negativePrompt.trim() !== '',
      hasImageUrl: typeof input.image_url === 'string' && input.image_url.trim() !== '',
      hasVideoUrl: typeof input.video_url === 'string' && input.video_url.trim() !== '',
      hasImageBase64: typeof input.image_base64 === 'string' && input.image_base64.trim() !== '',
      hasVideoBase64: typeof input.video_base64 === 'string' && input.video_base64.trim() !== '',
      loraCount: Array.isArray(input.lora) ? input.lora.length : 0,
      loraPairCount: Array.isArray(input.lora_pairs) ? input.lora_pairs.length : 0,
    };

    console.log(`Payload summary for ${modelId}:`, summary);
  }

  async submitJob(input: RunPodInput, modelId?: string, policy?: { noRetry: boolean }): Promise<string> {
    console.log('Submitting job to RunPod', {
      modelId: modelId || 'unknown',
      endpointId: this.endpointId,
    });

    // Create model-specific payload
    const payload = modelId 
      ? this.createPayload(modelId, input)
      : { input: { ...input } }; // Fallback for backward compatibility

    this.logPayload(modelId || 'unknown', payload);

    const requestBody = JSON.stringify(payload);
    
    try {
      const response = await this.fetchWithRetry(`${this.baseUrl}/run`, {
        method: 'POST',
        headers: this.getHeaders(),
        body: requestBody,
        ...(policy?.noRetry ? { signal: AbortSignal.timeout(60000) } : {}),
      }, policy?.noRetry ? 1 : 3);

      const responseText = await response.text();

      if (!response.ok) {
        if (policy?.noRetry && [400, 401, 403, 404, 422, 429].includes(response.status)) {
          throw Object.assign(new Error('RunPod rejected the submission before acceptance.'), { code: 'PROVIDER_REJECTED' });
        }
        throw new Error(`RunPod API error: ${response.status} - ${responseText}`);
      }

      const data = JSON.parse(responseText);
      console.log('RunPod job submitted successfully', {
        jobId: data.id,
      });

      if (!data.id) {
        throw new Error('RunPod API did not return a job ID');
      }

      return data.id;
    } catch (error) {
      console.error('RunPod submission failed:', policy?.noRetry ? { code: (error as any)?.code === 'PROVIDER_REJECTED' ? 'PROVIDER_REJECTED' : 'SUBMISSION_UNKNOWN' } : error);
      throw error;
    }
  }

  // 네트워크 에러가 재시도 가능한지 확인하는 함수
  private isRetryableError(error: any): boolean {
    if (!error) return false;

    const errorMessage = error.message || '';

    // 네트워크 관련 에러들 (재시도 가능)
    if (errorMessage.includes('SocketError') ||
        errorMessage.includes('other side closed') ||
        errorMessage.includes('ECONNRESET') ||
        errorMessage.includes('ENOTFOUND') ||
        errorMessage.includes('timeout') ||
        errorMessage.includes('fetch failed')) {
      return true;
    }

    return false;
  }

  // 재시도 로직이 포함된 fetch wrapper
  private async fetchWithRetry(url: string, options: RequestInit, maxRetries: number = 3): Promise<Response> {
    let lastError: any;

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        const response = await fetch(url, options);
        return response;
      } catch (error) {
        lastError = error;

        if (!this.isRetryableError(error) || attempt === maxRetries) {
          throw error;
        }

        console.log(`🔄 Retry attempt ${attempt}/${maxRetries} for network error:`, (error as any).message);
        await new Promise(resolve => setTimeout(resolve, 1000 * attempt)); // 지수 백오프: 1초, 2초, 3초
      }
    }

    throw lastError;
  }

  async getJobStatus(jobId: string): Promise<RunPodJobResponse> {

    const response = await this.fetchWithRetry(`${this.baseUrl}/status/${jobId}`, {
      method: 'GET',
      headers: this.getHeaders(),
    });

    if (!response.ok) {
      const errorText = await response.text();
      
      // 404 에러는 job이 아직 준비 중이거나 취소/만료된 경우
      if (response.status === 404) {
        console.log(`🔄 Job ${jobId} not yet registered in RunPod (404) - waiting for initialization...`);
        // IN_QUEUE 상태로 반환하여 계속 polling하도록 함
        // RunPod는 job을 막 생성한 직후에는 404를 반환할 수 있음
        return {
          id: jobId,
          status: 'IN_QUEUE',
          error: 'upstream_not_found',
          upstreamNotFound: true
        };
      }
      
      throw new Error(`RunPod status API error: ${response.status} - ${errorText}`);
    }

    const data = await response.json();

    // 상태가 변경되었을 때만 로그 출력
    if (data.status === 'COMPLETED' || data.status === 'FAILED') {
      console.log(`📊 Job ${jobId} status:`, data.status);

      // 완료된 경우에만 간단한 출력 정보만 로그
      if (data.status === 'COMPLETED' && data.output) {
        const outputKeys = Object.keys(data.output);
        console.log(`📊 Output keys:`, outputKeys);
      }
    }

    return data;
  }


  async cancelJob(jobId: string): Promise<boolean> {
    const cancelUrl = `${this.baseUrl}/cancel/${jobId}`;
    console.log('Submitting RunPod cancel request', {
      endpointId: this.endpointId,
      jobId,
      url: cancelUrl,
    });

    const response = await this.fetchWithRetry(cancelUrl, {
      method: 'POST',
      headers: this.getHeaders(),
    });

    const responseText = await response.text();
    console.log('RunPod cancel response received', {
      endpointId: this.endpointId,
      jobId,
      status: response.status,
      ok: response.ok,
      body: responseText,
    });

    if (!response.ok) {
      throw new Error(`RunPod cancel API error: ${response.status} - ${responseText}`);
    }

    return true;
  }

  async waitForCompletion(jobId: string, maxWaitTime?: number): Promise<RunPodJobResponse> {
    const startTime = Date.now();
    const pollInterval = 5000; // 5 seconds
    const timeout = maxWaitTime || this.generateTimeout; // 사용자 지정 타임아웃 또는 기본값 사용

    console.log(`⏰ Waiting for job completion with timeout: ${timeout / 1000}초`);

    while (Date.now() - startTime < timeout) {
      const status = await this.getJobStatus(jobId);

      if (status.status === 'COMPLETED') {
        console.log('✅ Job completed successfully!');
        return status;
      }

      if (status.status === 'FAILED') {
        console.log('❌ Job failed:', status.error);
        throw new Error(`Job failed: ${status.error}`);
      }

      if (status.status === 'IN_QUEUE' || status.status === 'IN_PROGRESS') {
        // 진행 상황은 30초마다만 로그 출력
        const elapsed = Math.floor((Date.now() - startTime) / 1000);
        if (elapsed % 30 === 0) {
          console.log(`⏳ Job in progress... (${status.status}) - ${elapsed}초 경과`);
        }
        await new Promise(resolve => setTimeout(resolve, pollInterval));
        continue;
      }

      throw new Error(`Unknown job status: ${status.status}`);
    }

    throw new Error(`Job timeout: Maximum wait time (${timeout / 1000}초) exceeded`);
  }

  /**
   * Submit an upscale job to RunPod
   * @param s3Path - S3 path of the source image/video to upscale
   * @param mediaType - Type of media: 'image' or 'video'
   * @param withInterpolation - Whether to apply frame interpolation (video only)
   * @returns RunPod job ID
   */
  async submitUpscaleJob(s3Path: string, mediaType: 'image' | 'video', withInterpolation: boolean = false): Promise<string> {
    console.log(`🔼 Submitting upscale job: ${mediaType}${withInterpolation ? ' + interpolation' : ''}`);
    console.log(`📥 Source S3 path: ${s3Path}`);

    // Determine task_type
    const taskType = withInterpolation ? 'upscale_and_interpolation' : 'upscale';
    
    // Build payload based on media type
    const payload: any = {
      input: {
        task_type: taskType
      }
    };

    // Add appropriate path key based on media type
    if (mediaType === 'image') {
      payload.input.image_path = s3Path;
    } else {
      payload.input.video_path = s3Path;
    }

    const requestBody = JSON.stringify(payload);
    console.log('📤 Upscale request payload:', requestBody);

    try {
      const response = await this.fetchWithRetry(`${this.baseUrl}/run`, {
        method: 'POST',
        headers: this.getHeaders(),
        body: requestBody,
      });

      const responseText = await response.text();

      if (!response.ok) {
        throw new Error(`RunPod API error: ${response.status} - ${responseText}`);
      }

      const data = JSON.parse(responseText);
      console.log('✅ Upscale job submitted successfully, ID:', data.id);

      if (!data.id) {
        throw new Error('RunPod API did not return a job ID');
      }

      return data.id;
    } catch (error) {
      console.error('❌ Upscale job submission failed:', error);
      throw error;
    }
  }
}

export default RunPodService;
