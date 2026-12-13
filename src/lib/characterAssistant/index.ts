import { randomUUID } from 'node:crypto';
import { transport } from '@/lib/runpodHelper/providers';
import type { HelperContext } from '@/lib/runpodHelper/client';
import { HELPER_ALIAS } from '@/lib/runpodHelper/config';
import { LocalCharacterAssistantProvider } from './localProvider';
import type { CharacterAssistantProvider, CharacterAssistantSettings } from './types';

export function getCharacterAssistantProvider(settings: CharacterAssistantSettings, context?: HelperContext): CharacterAssistantProvider {
  const provider = settings?.provider || 'disabled';

  if (provider === 'disabled') {
    throw new Error('Character Assistant provider is disabled');
  }

  if (provider === 'runpod') return new LocalCharacterAssistantProvider({baseUrl:'http://unused.invalid',model:HELPER_ALIAS},transport(context || {requestKey:randomUUID()},'character'));
  if (provider === 'local') {
    return new LocalCharacterAssistantProvider(settings.local);
  }

  throw new Error(`Unsupported Character Assistant provider: ${provider}`);
}

export * from './types';
