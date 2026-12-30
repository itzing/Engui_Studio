import { prisma as workspacePrisma } from '@/lib/prisma';
// src/lib/settingsService.ts

import { PrismaClient } from '@prisma/client';
import EncryptionService from './encryptionService';
import { logger } from './logger';

// Global Prisma client instance
declare global {
  var __prisma: PrismaClient | undefined;
}

const prisma = globalThis.__prisma || workspacePrisma;

if (process.env.NODE_ENV !== 'production') {
  globalThis.__prisma = prisma;
}

interface ServiceConfig {
  runpod: RunPodConfig;
  elevenlabs: ElevenLabsConfig;
  s3: S3Config;
  promptHelper?: PromptHelperConfig;
  visionPromptHelper?: PromptHelperConfig;
  workspace?: WorkspaceConfig;
  ui?: UIConfig;
  qwenImageEditHandler?: QwenImageEditHandlerConfig;
}

interface QwenImageEditHandlerConfig {
  imageNode?: number;
  imageNode2?: number;
  promptNode?: number;
  seedNode?: number;
  widthNode?: number;
  heightNode?: number;
  stepsNode?: number;
  guidanceNode?: number;
  workflowSingleImage?: string;
  workflowDualImage?: string;
}

interface WorkspaceConfig {
  currentWorkspaceId?: string;
  defaultWorkspaceId?: string;
}

interface UIConfig {
  language?: 'ko' | 'en';
}

interface PromptHelperConfig {
  provider?: 'disabled' | 'local' | 'runpod';
  local?: {
    baseUrl?: string;
    model?: string;
    apiKey?: string;
  };
}

interface RunPodConfig {
  apiKey: string;
  generateTimeout?: number;
  fieldEncKeyB64?: string;
  endpoints: {
    image: string;
    video: string;
    multitalk: string;
    'flux-kontext': string; // FLUX KONTEXT endpoint 추가
    'flux-krea': string; // FLUX KREA endpoint 추가
    wan22: string; // WAN 2.2 endpoint 추가
    'wan22-t2v': string; // WAN 2.2 T2V endpoint
    'wan-animate': string; // WAN Animate endpoint 추가
    'infinite-talk': string; // Infinite Talk endpoint 추가
    upscale: string; // Upscale endpoint
    'qwen3-vl-helper'?: string;
    'qwen-image-edit-maskflow'?: string; // MCP-only secure masked editing
    'qwen-image-edit': string; // Qwen Image Edit endpoint 추가
    'z-image': string; // Z-Image endpoint 추가
    'krea2-turbo': string; // Krea2 Turbo endpoint
    onetoall: string; // OneToAll endpoint 추가
    'video-upscale': string; // Video Upscale endpoint 추가
    ltx25?: string; // Protected LTX-2.5 endpoint
    ltx2: string; // LTX2 endpoint 추가
  };
}

interface ElevenLabsConfig {
  apiKey: string;
  voiceId?: string;
  model?: string;
  stability?: number;
  similarity?: number;
  style?: number;
  useStreaming?: boolean;
}

interface S3Config {
  endpointUrl: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucketName: string;
  region: string;
  timeout?: number;
  useGlobalNetworking?: boolean;
}

interface Settings {
  runpod: RunPodConfig;
  elevenlabs: ElevenLabsConfig;
  s3: S3Config;
}

interface ServiceStatus {
  configured: 'configured' | 'partial' | 'missing';
  runpod: 'configured' | 'partial' | 'missing';
  elevenlabs: 'configured' | 'partial' | 'missing';
  s3: 'configured' | 'partial' | 'missing';
}

class SettingsService {
  private encryption: EncryptionService;

  constructor() {
    this.encryption = new EncryptionService();
  }

  private isSensitiveKey(serviceName: string, configKey: string): boolean {
    // 암호화 비활성화 - 모든 키를 평문으로 처리
    return false;
  }

  async getSettings(userId: string): Promise<{ settings: Partial<ServiceConfig>; status: ServiceStatus }> {
    try {
      logger.emoji.loading(`Loading settings for user: ${userId}`);

      // Test database connection first
      logger.emoji.testing('Testing database connection...');

      // Check if prisma is properly initialized
      if (!prisma) {
        throw new Error('Prisma client is not initialized');
      }

      logger.emoji.testing('Prisma client is available, attempting to query...');

      const userSettings = await prisma.userSetting.findMany({
        where: { userId },
      });

      logger.emoji.stats(`Found ${userSettings.length} settings for user ${userId}`);


      const settings: any = {
        runpod: {
          apiKey: '',
          endpoints: {
            image: '',
            video: '',
            multitalk: '',
            'flux-kontext': '', // FLUX KONTEXT endpoint 추가
            'flux-krea': '', // FLUX KREA endpoint 추가
            wan22: '', // WAN 2.2 endpoint 추가
            'wan22-t2v': '', // WAN 2.2 T2V endpoint
            'wan-animate': '', // WAN Animate endpoint 추가
            'infinite-talk': '', // Infinite Talk endpoint 추가
            upscale: '', // Upscale endpoint
            'qwen-image-edit': '', // Qwen Image Edit endpoint 추가
            'z-image': '', // Z-Image endpoint 추가
            'krea2-turbo': '', // Krea2 Turbo endpoint
            onetoall: '', // OneToAll endpoint 추가
            'video-upscale': '', // Video Upscale endpoint 추가
            ltx25: '',
            ltx2: '' // LTX2 endpoint 추가
          },
          generateTimeout: 3600, // default: 1 hour
          fieldEncKeyB64: ''
        },

        elevenlabs: {
          apiKey: '',
          voiceId: 'EXAVITQu4vr4xnSDxMaL',
          model: 'eleven_multilingual_v2',
          stability: 0.8,
          similarity: 0.8,
          style: 0.0,
          useStreaming: false
        },
        s3: {
          endpointUrl: '',
          accessKeyId: '',
          secretAccessKey: '',
          bucketName: '',
          region: '',
          timeout: 3600, // 기본값 3600초 (1시간)
          useGlobalNetworking: false // 기본값 false (Local network mode)
        },
        promptHelper: {
          provider: 'disabled',
          local: {
            baseUrl: '',
            model: '',
            apiKey: ''
          }
        },
        visionPromptHelper: {
          provider: 'disabled',
          local: {
            baseUrl: '',
            model: '',
            apiKey: ''
          }
        },
        workspace: {
          currentWorkspaceId: '',
          defaultWorkspaceId: ''
        },
        ui: {
          language: 'ko' // 기본값 한국어
        },
        qwenImageEditHandler: {
          imageNode: 78,
          imageNode2: 123,
          promptNode: 111,
          seedNode: 3,
          widthNode: 128,
          heightNode: 129,
          stepsNode: 130,
          guidanceNode: 131,
          workflowSingleImage: '/qwen_image_edit_1.json',
          workflowDualImage: '/qwen_image_edit_2.json'
        }
      };


      let decryptionErrors = 0;
      let successfulDecryptions = 0;

      // Populate settings from database
      for (const setting of userSettings) {
        try {
          const value = setting.isEncrypted
            ? this.encryption.decrypt(setting.configValue)
            : setting.configValue;


          // 올바른 중첩 구조로 데이터 배치
          if (setting.serviceName === 'runpod') {
            if (setting.configKey === 'apiKey') {
              settings.runpod.apiKey = value;
            } else if (setting.configKey.startsWith('endpoints.')) {
              const endpointType = setting.configKey.split('.')[1];
              if (endpointType && ['image', 'video', 'multitalk', 'flux-kontext', 'flux-krea', 'wan22', 'wan22-t2v', 'wan-animate', 'infinite-talk', 'upscale', 'qwen-image-edit', 'qwen-image-edit-maskflow', 'qwen3-vl-helper', 'z-image', 'krea2-turbo', 'onetoall', 'video-upscale', 'ltx2', 'ltx25'].includes(endpointType)) {
                settings.runpod.endpoints[endpointType as keyof typeof settings.runpod.endpoints] = value;
              }
            } else if (setting.configKey === 'generateTimeout') {
              settings.runpod.generateTimeout = parseInt(value) || 3600;
            } else if (setting.configKey === 'fieldEncKeyB64') {
              settings.runpod.fieldEncKeyB64 = value;
            }
          } else if (setting.serviceName === 'elevenlabs') {
            if (setting.configKey === 'apiKey') {
              settings.elevenlabs.apiKey = value;
            } else if (setting.configKey === 'voiceId') {
              settings.elevenlabs.voiceId = value;
            } else if (setting.configKey === 'model') {
              settings.elevenlabs.model = value;
            } else if (setting.configKey === 'stability') {
              settings.elevenlabs.stability = parseFloat(value) || 0.8;
            } else if (setting.configKey === 'similarity') {
              settings.elevenlabs.similarity = parseFloat(value) || 0.8;
            } else if (setting.configKey === 'style') {
              settings.elevenlabs.style = parseFloat(value) || 0.0;
            } else if (setting.configKey === 'useStreaming') {
              settings.elevenlabs.useStreaming = value === 'true';
            }
          } else if (setting.serviceName === 's3') {
            if (['endpointUrl', 'accessKeyId', 'secretAccessKey', 'bucketName', 'region'].includes(setting.configKey)) {
              // Region을 소문자로 정규화 (AWS CLI expects lowercase)
              const processedValue = setting.configKey === 'region' ? value.toLowerCase() : value;
              settings.s3[setting.configKey as keyof typeof settings.s3] = processedValue;
            } else if (setting.configKey === 'timeout') {
              // timeout은 숫자로 변환
              settings.s3.timeout = parseInt(value) || 3600;
            } else if (setting.configKey === 'useGlobalNetworking') {
              // useGlobalNetworking은 boolean으로 변환
              settings.s3.useGlobalNetworking = value === 'true';
            }
          } else if (setting.serviceName === 'promptHelper') {
            if (setting.configKey === 'provider') {
              settings.promptHelper.provider = value === 'local' || value === 'runpod' ? value : 'disabled';
            } else if (setting.configKey === 'local.baseUrl') {
              settings.promptHelper.local.baseUrl = value;
            } else if (setting.configKey === 'local.model') {
              settings.promptHelper.local.model = value;
            } else if (setting.configKey === 'local.apiKey') {
              settings.promptHelper.local.apiKey = value;
            }
          } else if (setting.serviceName === 'visionPromptHelper') {
            if (setting.configKey === 'provider') {
              settings.visionPromptHelper.provider = value === 'local' || value === 'runpod' ? value : 'disabled';
            } else if (setting.configKey === 'local.baseUrl') {
              settings.visionPromptHelper.local.baseUrl = value;
            } else if (setting.configKey === 'local.model') {
              settings.visionPromptHelper.local.model = value;
            } else if (setting.configKey === 'local.apiKey') {
              settings.visionPromptHelper.local.apiKey = value;
            }
          } else if (setting.serviceName === 'workspace') {
            if (setting.configKey === 'currentWorkspaceId') {
              settings.workspace.currentWorkspaceId = value;
            } else if (setting.configKey === 'defaultWorkspaceId') {
              settings.workspace.defaultWorkspaceId = value;
            }
          } else if (setting.serviceName === 'ui') {
            if (setting.configKey === 'language') {
              settings.ui.language = value as 'ko' | 'en';
            }
          } else if (setting.serviceName === 'qwenImageEditHandler') {
            if (!settings.qwenImageEditHandler) {
              settings.qwenImageEditHandler = {};
            }
            // 숫자 타입의 필드들
            if (['imageNode', 'imageNode2', 'promptNode', 'seedNode', 'widthNode', 'heightNode', 'stepsNode', 'guidanceNode'].includes(setting.configKey)) {
              settings.qwenImageEditHandler[setting.configKey as keyof typeof settings.qwenImageEditHandler] = parseInt(value) || 0;
            } else {
              // 문자열 타입의 필드들 (workflow paths)
              settings.qwenImageEditHandler[setting.configKey as keyof typeof settings.qwenImageEditHandler] = value;
            }
          }

          successfulDecryptions++;

        } catch (decryptError) {
          decryptionErrors++;
          console.error(`❌ Failed to decrypt setting ${setting.configKey}:`, decryptError);

          // In development, provide more context
          if (process.env.NODE_ENV === 'development') {
            console.error(`🔍 Setting details:`, {
              key: setting.configKey,
              isEncrypted: setting.isEncrypted,
              valueLength: setting.configValue?.length,
              valuePreview: setting.configValue?.substring(0, 50)
            });
          }

          // Skip this setting and continue with others
          continue;
        }
      }

      logger.emoji.stats(`Decryption summary: ${successfulDecryptions} successful, ${decryptionErrors} failed`);

      // If we have decryption errors, suggest clearing the database
      if (decryptionErrors > 0) {
        console.warn(`⚠️  ${decryptionErrors} settings failed to decrypt. Consider clearing the database to start fresh.`);
      }


      // Calculate status
      const status = this.calculateStatus(settings);

      logger.info(`Loaded settings for user ${userId}:`, {
        runpodConfigured: !!settings.runpod.apiKey,
        s3Configured: !!settings.s3.accessKeyId,
        status
      });

      return { settings, status };
    } catch (error) {
      logger.error('Error loading settings:', error);
      throw new Error(`Failed to load settings: ${error}`);
    }
  }

  async saveSettings(userId: string, settings: Partial<ServiceConfig>): Promise<void> {
    try {
      logger.info(`Saving settings for user: ${userId}`);

      // Flatten the nested settings structure for database storage
      const flatSettings: Array<{
        serviceName: string;
        configKey: string;
        configValue: string;
        isEncrypted: boolean;
      }> = [];

      // Process ElevenLabs settings
      if (settings.elevenlabs) {
        // API Key
        if (settings.elevenlabs.apiKey) {
          flatSettings.push({
            serviceName: 'elevenlabs',
            configKey: 'apiKey',
            configValue: settings.elevenlabs.apiKey,
            isEncrypted: this.isSensitiveKey('elevenlabs', 'apiKey')
          });
        }

        // Voice ID
        if (settings.elevenlabs.voiceId) {
          flatSettings.push({
            serviceName: 'elevenlabs',
            configKey: 'voiceId',
            configValue: settings.elevenlabs.voiceId,
            isEncrypted: false
          });
        }

        // Model
        if (settings.elevenlabs.model) {
          flatSettings.push({
            serviceName: 'elevenlabs',
            configKey: 'model',
            configValue: settings.elevenlabs.model,
            isEncrypted: false
          });
        }

        // Stability
        if (settings.elevenlabs.stability !== undefined) {
          flatSettings.push({
            serviceName: 'elevenlabs',
            configKey: 'stability',
            configValue: String(settings.elevenlabs.stability),
            isEncrypted: false
          });
        }

        // Similarity
        if (settings.elevenlabs.similarity !== undefined) {
          flatSettings.push({
            serviceName: 'elevenlabs',
            configKey: 'similarity',
            configValue: String(settings.elevenlabs.similarity),
            isEncrypted: false
          });
        }

        // Style
        if (settings.elevenlabs.style !== undefined) {
          flatSettings.push({
            serviceName: 'elevenlabs',
            configKey: 'style',
            configValue: String(settings.elevenlabs.style),
            isEncrypted: false
          });
        }

        // Use Streaming
        if (settings.elevenlabs.useStreaming !== undefined) {
          flatSettings.push({
            serviceName: 'elevenlabs',
            configKey: 'useStreaming',
            configValue: String(settings.elevenlabs.useStreaming),
            isEncrypted: false
          });
        }
      }

      // Process RunPod settings
      if (settings.runpod) {
        // API Key
        if (settings.runpod.apiKey) {
          flatSettings.push({
            serviceName: 'runpod',
            configKey: 'apiKey',
            configValue: settings.runpod.apiKey,
            isEncrypted: this.isSensitiveKey('runpod', 'apiKey')
          });
        }

        // Endpoints
        if (settings.runpod.endpoints) {
          Object.entries(settings.runpod.endpoints).forEach(([endpointType, endpointId]) => {
            if (endpointId) {
              flatSettings.push({
                serviceName: 'runpod',
                configKey: `endpoints.${endpointType}`,
                configValue: endpointId,
                isEncrypted: false
              });
            }
          });
        }

        // Generate Timeout
        if (settings.runpod.generateTimeout !== undefined) {
          flatSettings.push({
            serviceName: 'runpod',
            configKey: 'generateTimeout',
            configValue: String(settings.runpod.generateTimeout),
            isEncrypted: false
          });
        }

        if (settings.runpod.fieldEncKeyB64 !== undefined) {
          flatSettings.push({
            serviceName: 'runpod',
            configKey: 'fieldEncKeyB64',
            configValue: settings.runpod.fieldEncKeyB64,
            isEncrypted: false
          });
        }
      }

      // Process S3 settings
      if (settings.s3) {
        Object.entries(settings.s3).forEach(([key, value]) => {
          if (value !== undefined && value !== '') { // timeout은 0일 수 있으므로 undefined 체크
            flatSettings.push({
              serviceName: 's3',
              configKey: key,
              configValue: String(value), // 모든 값을 문자열로 변환
              isEncrypted: this.isSensitiveKey('s3', key)
            });
          }
        });
      }

      // Process Prompt Helper settings
      if (settings.promptHelper) {
        if (settings.promptHelper.provider) {
          flatSettings.push({
            serviceName: 'promptHelper',
            configKey: 'provider',
            configValue: settings.promptHelper.provider,
            isEncrypted: false
          });
        }

        if (settings.promptHelper.local?.baseUrl !== undefined) {
          flatSettings.push({
            serviceName: 'promptHelper',
            configKey: 'local.baseUrl',
            configValue: settings.promptHelper.local.baseUrl,
            isEncrypted: false
          });
        }

        if (settings.promptHelper.local?.model !== undefined) {
          flatSettings.push({
            serviceName: 'promptHelper',
            configKey: 'local.model',
            configValue: settings.promptHelper.local.model,
            isEncrypted: false
          });
        }

        if (settings.promptHelper.local?.apiKey !== undefined) {
          flatSettings.push({
            serviceName: 'promptHelper',
            configKey: 'local.apiKey',
            configValue: settings.promptHelper.local.apiKey,
            isEncrypted: false
          });
        }
      }

      // Process Vision Prompt Helper settings
      if (settings.visionPromptHelper) {
        if (settings.visionPromptHelper.provider) {
          flatSettings.push({
            serviceName: 'visionPromptHelper',
            configKey: 'provider',
            configValue: settings.visionPromptHelper.provider,
            isEncrypted: false
          });
        }

        if (settings.visionPromptHelper.local?.baseUrl !== undefined) {
          flatSettings.push({
            serviceName: 'visionPromptHelper',
            configKey: 'local.baseUrl',
            configValue: settings.visionPromptHelper.local.baseUrl,
            isEncrypted: false
          });
        }

        if (settings.visionPromptHelper.local?.model !== undefined) {
          flatSettings.push({
            serviceName: 'visionPromptHelper',
            configKey: 'local.model',
            configValue: settings.visionPromptHelper.local.model,
            isEncrypted: false
          });
        }

        if (settings.visionPromptHelper.local?.apiKey !== undefined) {
          flatSettings.push({
            serviceName: 'visionPromptHelper',
            configKey: 'local.apiKey',
            configValue: settings.visionPromptHelper.local.apiKey,
            isEncrypted: false
          });
        }
      }

      // Process workspace settings
      if (settings.workspace) {
        Object.entries(settings.workspace).forEach(([key, value]) => {
          if (value !== undefined && value !== '') {
            flatSettings.push({
              serviceName: 'workspace',
              configKey: key,
              configValue: String(value),
              isEncrypted: false
            });
          }
        });
      }

      // Process UI settings
      if (settings.ui) {
        Object.entries(settings.ui).forEach(([key, value]) => {
          if (value !== undefined && value !== '') {
            flatSettings.push({
              serviceName: 'ui',
              configKey: key,
              configValue: String(value),
              isEncrypted: false
            });
          }
        });
      }

      // Process Qwen Image Edit Handler settings
      if (settings.qwenImageEditHandler) {
        Object.entries(settings.qwenImageEditHandler).forEach(([key, value]) => {
          if (value !== undefined && value !== '' && value !== null) {
            flatSettings.push({
              serviceName: 'qwenImageEditHandler',
              configKey: key,
              configValue: String(value),
              isEncrypted: false
            });
          }
        });
      }

      logger.emoji.testing(`Flattened ${flatSettings.length} settings to save`);

      await prisma.userSetting.deleteMany({
        where: {
          userId,
          serviceName: 'runpod',
          configKey: {
            in: [
              'encryptSensitiveZImage',
              'zImageFieldEncKeyB64',
              'encryptSensitiveUpscale',
              'upscaleFieldEncKeyB64'
            ]
          }
        }
      });

      // Validate every transport change before writing any settings.
      const writes = flatSettings.filter(setting => !(/(?:apiKey|fieldEncKeyB64|secretAccessKey|accessKeyId)$/.test(setting.configKey) && setting.configValue.includes('*')));
      const transportWrites = writes.filter(setting => setting.serviceName === 's3' || (setting.serviceName === 'runpod' && ['apiKey','fieldEncKeyB64'].includes(setting.configKey)));
      if (transportWrites.length && await prisma.helperRun.count({where:{OR:[{cleanupDone:false},{status:{in:['preparing','submitting','submitted','cancel_requested','submission_unknown']}}]}})) {
        for (const setting of transportWrites) {
          const old = await this.getDecryptedSetting(userId,setting.serviceName,setting.configKey);
          if (old !== setting.configValue) throw new Error('Wait for RunPod Helper jobs and cleanup before changing transport settings.');
        }
      }
      // Save each setting using upsert
      for (const setting of writes) {
        const configValue = setting.isEncrypted
          ? this.encryption.encrypt(setting.configValue)
          : setting.configValue;

        await prisma.userSetting.upsert({
          where: {
            userId_serviceName_configKey: {
              userId,
              serviceName: setting.serviceName,
              configKey: setting.configKey
            }
          },
          update: {
            configValue,
            isEncrypted: setting.isEncrypted,
            updatedAt: new Date()
          },
          create: {
            userId,
            serviceName: setting.serviceName,
            configKey: setting.configKey,
            configValue,
            isEncrypted: setting.isEncrypted
          }
        });
      }

      logger.info(`Successfully saved ${flatSettings.length} settings`);

    } catch (error) {
      logger.error('Failed to save settings:', error);
      throw new Error(`Failed to save settings: ${error}`);
    }
  }

  async getDecryptedSetting(userId: string, serviceName: string, configKey: string): Promise<string | null> {
    try {
      const setting = await prisma.userSetting.findUnique({
        where: {
          userId_serviceName_configKey: {
            userId,
            serviceName,
            configKey
          }
        }
      });

      if (!setting) {
        return null;
      }

      return setting.isEncrypted
        ? this.encryption.decrypt(setting.configValue)
        : setting.configValue;
    } catch (error) {
      console.error('❌ Error getting decrypted setting:', error);
      return null;
    }
  }

  // Helper method to flatten nested settings object




  // Calculate configuration status
  private calculateStatus(settings: any): ServiceStatus {
    const runpodStatus = this.getServiceStatus(settings.runpod, [
      'apiKey',
      'endpoints.image',
      'endpoints.video',
      'endpoints.multitalk',
      'endpoints.flux-kontext',
      'endpoints.flux-krea',
      'endpoints.wan22',
      'endpoints.wan22-t2v',
      'endpoints.wan-animate',
      'endpoints.infinite-talk',
      'endpoints.video-upscale',
      'endpoints.krea2-turbo',
      'endpoints.qwen-image-edit'
      // generateTimeout은 선택적 설정이므로 상태 계산에서 제외
    ]);

    const elevenlabsStatus = this.getServiceStatus(settings.elevenlabs, [
      'apiKey',
      'voiceId',
      'model'
      // stability, similarity, style, useStreaming은 선택적 설정
    ]);

    const s3Status = this.getServiceStatus(settings.s3, [
      'endpointUrl',
      'accessKeyId',
      'secretAccessKey',
      'bucketName',
      'region'
      // timeout은 선택적 설정이므로 상태 계산에서 제외
    ]);

    return {
      configured: 'configured', // This field is not directly used in the new ServiceStatus interface
      runpod: runpodStatus,
      elevenlabs: elevenlabsStatus,
      s3: s3Status
    };
  }

  private getServiceStatus(serviceConfig: any, requiredFields: string[]): 'configured' | 'partial' | 'missing' {
    if (!serviceConfig) return 'missing';

    let configuredCount = 0;

    for (const field of requiredFields) {
      const value = this.getNestedValue(serviceConfig, field);
      // 숫자 타입이거나 문자열이면서 비어있지 않은 경우를 체크
      if (value !== undefined && value !== null && value !== '') {
        if (typeof value === 'string') {
          if (value.trim() !== '') {
            configuredCount++;
          }
        } else {
          // 숫자 타입이거나 다른 타입인 경우
          configuredCount++;
        }
      }
    }

    if (configuredCount === 0) return 'missing';
    if (configuredCount === requiredFields.length) return 'configured';
    return 'partial';
  }

  private getNestedValue(obj: any, path: string): any {
    return path.split('.').reduce((current, key) => current?.[key], obj);
  }

  // 권한 데이터를 위해 워크스페이스 ID 가져오기
  async getCurrentWorkspaceId(userId: string): Promise<string | null> {
    try {
      const { settings } = await this.getSettings(userId);
      return settings.workspace?.currentWorkspaceId || settings.workspace?.defaultWorkspaceId || null;
    } catch (error) {
      console.error('❌ Error getting current workspace ID:', error);
      return null;
    }
  }

  // 현재 워크스페이스 설정
  async setCurrentWorkspaceId(userId: string, workspaceId: string): Promise<void> {
    try {
      const { settings } = await this.getSettings(userId);
      if (!settings.workspace) {
        settings.workspace = {};
      }
      settings.workspace.currentWorkspaceId = workspaceId;
      await this.saveSettings(userId, settings);
    } catch (error) {
      console.error('❌ Error setting current workspace ID:', error);
      throw error;
    }
  }

  // 언어 설정 가져오기
  async getLanguagePreference(userId: string): Promise<'ko' | 'en'> {
    try {
      const { settings } = await this.getSettings(userId);
      return settings.ui?.language || 'ko';
    } catch (error) {
      console.error('❌ Error getting language preference:', error);
      return 'ko';
    }
  }

  // 언어 설정 저장하기
  async setLanguagePreference(userId: string, language: 'ko' | 'en'): Promise<void> {
    try {
      const { settings } = await this.getSettings(userId);
      if (!settings.ui) {
        settings.ui = {};
      }
      settings.ui.language = language;
      await this.saveSettings(userId, settings);
    } catch (error) {
      console.error('❌ Error setting language preference:', error);
      throw error;
    }
  }

  // Mask sensitive data for display
  maskSensitiveData(settings: Partial<ServiceConfig>): Partial<ServiceConfig> {
    const masked = structuredClone(settings);

    // Mask RunPod API key
    if (masked.runpod?.apiKey) {
      masked.runpod.apiKey = '********';
    }

    if (masked.runpod?.fieldEncKeyB64) {
      masked.runpod.fieldEncKeyB64 = '********';
    }

    // Mask Eleven Labs API key
    if (masked.elevenlabs?.apiKey) {
      masked.elevenlabs.apiKey = this.encryption.maskSensitiveData(masked.elevenlabs.apiKey);
    }

    // Mask S3 secret access key
    if (masked.s3?.secretAccessKey) {
      masked.s3.secretAccessKey = this.encryption.maskSensitiveData(masked.s3.secretAccessKey);
    }

    if (masked.promptHelper?.local?.apiKey) {
      masked.promptHelper.local.apiKey = '********';
    }

    if (masked.visionPromptHelper?.local?.apiKey) masked.visionPromptHelper.local.apiKey = '********';
    return masked;
  }
}

export default SettingsService;
