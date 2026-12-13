import { withWorkspaceRoute } from '@/lib/workspaces/route';
import { NextRequest, NextResponse } from 'next/server';
import SettingsService from '@/lib/settingsService';
import { getVisionPromptHelperProvider, VisionPromptHelperSettings } from '@/lib/visionPromptHelper';
import { ensureHelperMode } from '@/lib/helperMode';

const settingsService = new SettingsService();
const userId = 'user-with-settings';

async function POSTImpl(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const savedSettings = await settingsService.getSettings(userId);

    const current = ((savedSettings.settings as any).visionPromptHelper || {}) as VisionPromptHelperSettings;
    const effectiveSettings: VisionPromptHelperSettings = {
      ...current,
      ...(body || {}),
      local: {
        ...(current.local || {}),
        ...(body?.local || {}),
      },
    };

    if (effectiveSettings.local?.apiKey?.includes('*')) effectiveSettings.local.apiKey = savedSettings.settings.visionPromptHelper?.local?.apiKey;
    if (effectiveSettings.provider === 'local') await ensureHelperMode('vision');
    const provider = getVisionPromptHelperProvider(effectiveSettings);
    await provider.testConnection();

    return NextResponse.json({ success: true, message: 'Vision Prompt Helper connection successful' });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Vision Prompt Helper test failed';
    const status = /disabled|required/i.test(message) ? 400 : 500;
    return NextResponse.json({ success: false, error: message }, { status });
  }
}

export const POST = withWorkspaceRoute(POSTImpl, 'content');
