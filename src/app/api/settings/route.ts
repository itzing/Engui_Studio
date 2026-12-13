import { withWorkspaceRoute } from '@/lib/workspaces/route';
// src/app/api/settings/route.ts

import { NextRequest, NextResponse } from 'next/server';
import SettingsService from '@/lib/settingsService';
import { getApiMessage } from '@/lib/apiMessages';

// Initialize settings service
let settingsService: SettingsService;

async function GETImpl(request: NextRequest) {
  try {
    // Initialize settings service if not already done
    if (!settingsService) {
      settingsService = new SettingsService();
    }
    
    // In a real app, get userId from authentication
    const userId = 'user-with-settings'; // 실제 설정이 있는 사용자 ID 사용
    
    console.log(`📖 GET /api/settings - Loading settings for user: ${userId}`);
    
    const result = await settingsService.getSettings(userId);
    
    // Mask sensitive data for client response
    const maskedSettings = settingsService.maskSensitiveData(result.settings);
    
    return NextResponse.json({
      success: true,
      settings: maskedSettings,
      status: result.status,
      timestamp: new Date().toISOString()
    });
    
  } catch (error) {
    console.error('❌ GET /api/settings error:', error);
    return NextResponse.json(
      { 
        success: false,
        error: `Failed to load settings: ${error}` 
      },
      { status: 500 }
    );
  }
}

async function POSTImpl(request: NextRequest) {
  try {
    // Initialize settings service if not already done
    if (!settingsService) {
      settingsService = new SettingsService();
    }
    
    // In a real app, get userId from authentication
    const userId = 'user-with-settings'; // 실제 설정이 있는 사용자 ID 사용
    
    console.log(`💾 POST /api/settings - Saving settings for user: ${userId}`);
    
    const body = await request.json();
    const { settings } = body;
    
    if (!settings) {
      return NextResponse.json(
        { 
          success: false,
          error: getApiMessage('SETTINGS', 'DATA_REQUIRED') 
        },
        { status: 400 }
      );
    }
    
    // Validate settings structure
    const validationError = validateSettings(settings);
    if (validationError) {
      return NextResponse.json(
        { 
          success: false,
          error: validationError 
        },
        { status: 400 }
      );
    }
    
    await settingsService.saveSettings(userId, settings);
    
    // Return updated settings with status
    const result = await settingsService.getSettings(userId);
    const maskedSettings = settingsService.maskSensitiveData(result.settings);
    
    return NextResponse.json({
      success: true,
      message: getApiMessage('SETTINGS', 'SAVED_SUCCESSFULLY'),
      settings: maskedSettings,
      status: result.status,
      timestamp: new Date().toISOString()
    });
    
  } catch (error) {
    console.error('❌ POST /api/settings error:', error);
    return NextResponse.json(
      { 
        success: false,
        error: `Failed to save settings: ${error}` 
      },
      { status: 500 }
    );
  }
}

function validateSettings(settings: any): string | null {
  // Basic validation for settings structure
  if (typeof settings !== 'object') {
    return getApiMessage('SETTINGS', 'MUST_BE_OBJECT');
  }
  
  // Validate RunPod settings if provided
  if (settings.runpod) {
    if (settings.runpod.apiKey && typeof settings.runpod.apiKey !== 'string') {
      return getApiMessage('SETTINGS', 'RUNPOD_KEY_MUST_BE_STRING');
    }
    
    if (settings.runpod.endpoints) {
      const endpoints = settings.runpod.endpoints;
      for (const [key, value] of Object.entries(endpoints)) {
        if (value && typeof value !== 'string') {
          return `RunPod endpoint ${key} must be a string`;
        }
      }
    }

    if (settings.runpod.fieldEncKeyB64 !== undefined && typeof settings.runpod.fieldEncKeyB64 !== 'string') {
      return 'RunPod fieldEncKeyB64 must be a string';
    }

    if (typeof settings.runpod.fieldEncKeyB64 === 'string' && settings.runpod.fieldEncKeyB64.trim() !== '') {
      try {
        const decoded = Buffer.from(settings.runpod.fieldEncKeyB64, 'base64');
        if (decoded.length !== 32) {
          return 'RunPod fieldEncKeyB64 must be base64 for 32-byte key';
        }
      } catch {
        return 'RunPod fieldEncKeyB64 must be valid base64';
      }
    }
  }
  
  // Validate S3 settings if provided
  if (settings.s3) {
    const s3Fields = ['endpointUrl', 'accessKeyId', 'secretAccessKey', 'bucketName', 'region'];
    for (const field of s3Fields) {
      if (settings.s3[field] && typeof settings.s3[field] !== 'string') {
        return `S3 ${field} must be a string`;
      }
    }

    // Validate useGlobalNetworking if provided
    if (settings.s3.useGlobalNetworking !== undefined && typeof settings.s3.useGlobalNetworking !== 'boolean') {
      return 'S3 useGlobalNetworking must be a boolean';
    }
  }

  // Validate Eleven Labs settings if provided
  if (settings.elevenlabs) {
    if (settings.elevenlabs.apiKey && typeof settings.elevenlabs.apiKey !== 'string') {
      return 'Eleven Labs API key must be a string';
    }

    if (settings.elevenlabs.voiceId && typeof settings.elevenlabs.voiceId !== 'string') {
      return 'Eleven Labs voice ID must be a string';
    }

    if (settings.elevenlabs.model && typeof settings.elevenlabs.model !== 'string') {
      return 'Eleven Labs model must be a string';
    }

    if (settings.elevenlabs.stability !== undefined && typeof settings.elevenlabs.stability !== 'number') {
      return 'Eleven Labs stability must be a number';
    }

    if (settings.elevenlabs.similarity !== undefined && typeof settings.elevenlabs.similarity !== 'number') {
      return 'Eleven Labs similarity must be a number';
    }

    if (settings.elevenlabs.style !== undefined && typeof settings.elevenlabs.style !== 'number') {
      return 'Eleven Labs style must be a number';
    }

    if (settings.elevenlabs.useStreaming !== undefined && typeof settings.elevenlabs.useStreaming !== 'boolean') {
      return 'Eleven Labs useStreaming must be a boolean';
    }
  }

  if (settings.promptHelper) {
    if (settings.promptHelper.provider !== undefined && !['disabled', 'local', 'runpod'].includes(settings.promptHelper.provider)) {
      return 'Prompt Helper provider must be disabled, local or runpod';
    }

    if (settings.promptHelper.local) {
      if (settings.promptHelper.local.baseUrl !== undefined && typeof settings.promptHelper.local.baseUrl !== 'string') {
        return 'Prompt Helper local baseUrl must be a string';
      }

      if (settings.promptHelper.local.model !== undefined && typeof settings.promptHelper.local.model !== 'string') {
        return 'Prompt Helper local model must be a string';
      }

      if (settings.promptHelper.local.apiKey !== undefined && typeof settings.promptHelper.local.apiKey !== 'string') {
        return 'Prompt Helper local apiKey must be a string';
      }
    }
  }

  if ((settings as any).visionPromptHelper) {
    const visionPromptHelper = (settings as any).visionPromptHelper;
    if (visionPromptHelper.provider !== undefined && !['disabled', 'local', 'runpod'].includes(visionPromptHelper.provider)) {
      return 'Vision Prompt Helper provider must be disabled, local or runpod';
    }

    if (visionPromptHelper.local) {
      if (visionPromptHelper.local.baseUrl !== undefined && typeof visionPromptHelper.local.baseUrl !== 'string') {
        return 'Vision Prompt Helper local baseUrl must be a string';
      }
      if (visionPromptHelper.local.model !== undefined && typeof visionPromptHelper.local.model !== 'string') {
        return 'Vision Prompt Helper local model must be a string';
      }
      if (visionPromptHelper.local.apiKey !== undefined && typeof visionPromptHelper.local.apiKey !== 'string') {
        return 'Vision Prompt Helper local apiKey must be a string';
      }
    }
  }
  
  return null;
}

export const GET = withWorkspaceRoute(GETImpl, 'global');
export const POST = withWorkspaceRoute(POSTImpl, 'global');
