export type PromptHelperProviderType = 'disabled' | 'local' | 'runpod';
export type PromptHelperProfile = 'default' | 'wan22-video';

export interface PromptHelperSettings {
  provider?: PromptHelperProviderType;
  local?: {
    baseUrl?: string;
    model?: string;
    apiKey?: string;
  };
}

export interface PromptHelperRequest {
  prompt: string;
  negativePrompt?: string;
  instruction: string;
  modelId?: string;
  helperProfile?: PromptHelperProfile;
  width?: number;
  height?: number;
  frameCount?: number;
  durationSeconds?: number;
  fps?: number;
}

export interface PromptHelperDebugInfo {
  content?: string;
  reasoningContent?: string;
  finishReason?: string;
}

export interface PromptHelperResult {
  improvedPrompt: string;
  improvedNegativePrompt: string;
}

export type PromptHelperProviderErrorCode = 'invalid_json' | 'truncated_response' | 'empty_response' | 'empty_prompt' | 'provider_error';

export class PromptHelperProviderError extends Error {
  debug?: PromptHelperDebugInfo;
  code: PromptHelperProviderErrorCode;

  constructor(message: string, debug?: PromptHelperDebugInfo, code: PromptHelperProviderErrorCode = 'provider_error') {
    super(message);
    this.name = 'PromptHelperProviderError';
    this.debug = debug;
    this.code = code;
  }
}

export interface PromptHelperProvider {
  improve(request: PromptHelperRequest): Promise<PromptHelperResult>;
  testConnection(): Promise<void>;
}
