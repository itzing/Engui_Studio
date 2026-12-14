import { spawn } from 'node:child_process';
import path from 'node:path';
import { remoteChat, type HelperContext, type TagTestBody } from '@/lib/runpodHelper/client';
import { helperConfig, HELPER_ALIAS } from '@/lib/runpodHelper/config';
import { prisma } from '@/lib/prisma';
import EncryptionService from '@/lib/encryptionService';
import { ensureHelperMode } from '@/lib/helperMode';
import type { TagDefinition } from '@/lib/tagDictionary/types';
import { PreviewError } from './core';
import type { Verdict } from './types';
import { DEFAULT_TAG_MODEL, tagModel, TAG_MODELS } from './models';
export type VisionConfig = { baseUrl: string; model: string; apiKey: string; provider?: 'local' | 'runpod'; context?: HelperContext; profileId?: string };
export async function visionConfig(modelKey: string = DEFAULT_TAG_MODEL): Promise<VisionConfig> {
  const profile = tagModel(modelKey);
  if (!profile) throw new PreviewError('INVALID_MODELS');
  if (modelKey === 'qwen3-vl-32b-runpod') { await helperConfig(); return { baseUrl: '', model: HELPER_ALIAS, apiKey: '', provider: 'runpod', profileId: modelKey }; }
  // Read only these settings; the general settings loader logs config fragments.
  const rows = await prisma.userSetting.findMany({ where: { userId: 'user-with-settings', serviceName: 'visionPromptHelper', configKey: { in: ['provider', 'local.baseUrl', 'local.model', 'local.apiKey'] } } });
  const encryption = new EncryptionService();
  const values = Object.fromEntries(rows.map(row => [row.configKey, row.isEncrypted ? encryption.decrypt(row.configValue) : row.configValue]));
  if (!['local','runpod'].includes(values.provider) || !values['local.model']) throw new PreviewError('MODEL_DISABLED');
  const baseUrl = (values['local.baseUrl'] || '').replace(/\/+$/, '');
  // This integration intentionally uses the installed local vision service only.
  if (!['http://127.0.0.1:8013', 'http://localhost:8013'].includes(baseUrl)) throw new PreviewError('MODEL_UNAVAILABLE');
  return { baseUrl, model: profile.engineId, apiKey: values['local.apiKey'] || '', profileId: modelKey };
}
export async function prepareVision(signal?: AbortSignal): Promise<void> {
  signal?.throwIfAborted();
  // Cancellation also ends the test while the existing helper is still starting.
  let onAbort: (() => void) | undefined;
  try {
    await new Promise<void>((resolve, reject) => {
      onAbort = () => reject(new PreviewError('MODEL_UNAVAILABLE', 503));
      signal?.addEventListener('abort', onAbort, { once: true });
      void ensureHelperMode('vision').then(resolve, () => reject(new PreviewError('MODEL_UNAVAILABLE', 503)));
    });
  } finally { if (onAbort) signal?.removeEventListener('abort', onAbort); }
}
export async function loadVisionModel(config: VisionConfig, signal: AbortSignal): Promise<void> {
  const pendingLoad = new AbortController();
  const loadingSignal = AbortSignal.any([signal, pendingLoad.signal, AbortSignal.timeout(180_000)]);
  const request = async (path: string, body?: unknown) => {
    loadingSignal.throwIfAborted();
    const response = await fetch(config.baseUrl + path, { method: body ? 'POST' : 'GET', signal: loadingSignal, cache: 'no-store',
      headers: { 'Content-Type': 'application/json', ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}) });
    if (!response.ok) { await response.body?.cancel(); throw new PreviewError('MODEL_UNAVAILABLE', 503); }
    return response.json();
  };
  try {
    let requested = false;
    let loadFailed = false;
    const deadline = Date.now() + 180_000;
    while (Date.now() < deadline) {
      const models = await request('/models');
      const model = Array.isArray(models.data) ? models.data.find((entry: { id?: string }) => entry.id === config.model) : undefined;
      if (!model) throw new PreviewError('MODEL_UNAVAILABLE', 503);
      if (model.status?.value === 'loaded' || model.status?.value === 'sleeping') return;
      if (loadFailed || (requested && model.status?.failed)) throw new PreviewError('MODEL_UNAVAILABLE', 503);
      if (!requested && model.status?.value === 'unloaded') {
        requested = true;
        // Some router versions keep this HTTP request open until ready. Poll status independently
        // so a child startup failure is surfaced promptly instead of waiting for the HTTP timeout.
        void request('/models/load', { model: config.model }).catch(() => { loadFailed = true; });
      }
      await new Promise<void>((resolve, reject) => {
        const finish = () => { loadingSignal.removeEventListener('abort', abort); resolve(); };
        const timer = setTimeout(finish, 300);
        const abort = () => { clearTimeout(timer); loadingSignal.removeEventListener('abort', abort); reject(new PreviewError('MODEL_UNAVAILABLE', 503)); };
        loadingSignal.addEventListener('abort', abort, { once: true });
        if (loadingSignal.aborted) abort();
      });
    }
    throw new PreviewError('MODEL_UNAVAILABLE', 503);
  } catch (error) {
    if (signal.aborted) throw error;
    throw new PreviewError('MODEL_UNAVAILABLE', 503);
  } finally { pendingLoad.abort(); }
}
export type TagTestResult = { version: 2; decisions: Record<string, {visual: Verdict; prompt: Verdict}>; metrics: {visualPasses: number; promptPasses: number; maxBatchTags: number; contextTokens: number} };
async function localTagTest(job: TagTestBody, config: VisionConfig, signal: AbortSignal): Promise<unknown> {
  signal.throwIfAborted();
  const profileId = config.profileId || TAG_MODELS.find(profile => profile.engineId === config.model)?.id;
  if (!profileId || profileId === 'qwen3-vl-32b-runpod') throw new PreviewError('INVALID_MODELS');
  return new Promise((resolve, reject) => {
    // Payload stays on stdin/stdout pipes, never argv, files or technical logs.
    const child = spawn('python3', ['-I', path.join(process.cwd(), 'workers/runpod-helper/tag_test.py')], {stdio: ['pipe', 'pipe', 'ignore']});
    let output = ''; let settled = false;
    const finish = (error?: Error, value?: unknown) => {
      if (settled) return; settled = true; clearTimeout(timer); signal.removeEventListener('abort', abort);
      if (error) { child.kill('SIGKILL'); reject(error); } else resolve(value);
    };
    const abort = () => finish(new PreviewError('TIMEOUT'));
    const timer = setTimeout(abort, 810_000); timer.unref?.();
    signal.addEventListener('abort', abort, {once: true});
    if (signal.aborted) { abort(); return; }
    child.on('error', () => finish(new PreviewError('MODEL_UNAVAILABLE', 503)));
    child.stdin.on('error', () => finish(new PreviewError('MODEL_UNAVAILABLE', 503)));
    child.stdout.on('data', chunk => { output += chunk.toString(); if (output.length > 128000) finish(new PreviewError('INVALID_OUTPUT', 502)); });
    child.on('close', code => {
      if (settled) return;
      try {
        if (code !== 0) throw new Error();
        const data = JSON.parse(output);
        if (!data.ok) {
          const allowed = ['INPUT_TOO_LARGE','INVALID_OUTPUT','MODEL_UNAVAILABLE','TIMEOUT','MEDIA_UNAVAILABLE'];
          finish(new PreviewError(allowed.includes(data.code) ? data.code : 'UNAVAILABLE')); return;
        }
        finish(undefined, data.result);
      } catch { finish(new PreviewError('INVALID_OUTPUT', 502)); }
    });
    child.stdin.end(JSON.stringify({job, profileId, apiKey: config.apiKey}));
  });
}
export function parseTagTestResult(raw: unknown, tags: TagDefinition[], evidence: {image?: string; prompt?: string}): TagTestResult {
  const value = raw as TagTestResult;
  if (!value || value.version !== 2 || !value.decisions || Array.isArray(value.decisions) || Object.keys(value.decisions).length !== tags.length) throw new PreviewError('INVALID_OUTPUT', 502);
  for (const [i, tag] of tags.entries()) {
    const decision = value.decisions['T'+i];
    if (!decision || Object.keys(decision).sort().join() !== 'prompt,visual') throw new PreviewError('INVALID_OUTPUT', 502);
    for (const kind of ['visual', 'prompt'] as const) {
      const checked = tag.source !== (kind === 'visual' ? 'prompt' : 'visual') && !!evidence[kind === 'visual' ? 'image' : 'prompt'];
      if (!(checked ? ['yes','no','unclear'] : ['not_checked']).includes(decision[kind])) throw new PreviewError('INVALID_OUTPUT', 502);
    }
  }
  if (!value.metrics || Object.keys(value.metrics).sort().join() !== 'contextTokens,maxBatchTags,promptPasses,visualPasses' || Object.values(value.metrics).some(n => !Number.isInteger(n) || n < 0) || value.metrics.contextTokens < 1 || value.metrics.maxBatchTags > 100 || value.metrics.visualPasses + value.metrics.promptPasses > 200) throw new PreviewError('INVALID_OUTPUT', 502);
  return value;
}
export async function recognizeTagTest(config: VisionConfig, tags: TagDefinition[], evidence: {image?: string; prompt?: string}, signal: AbortSignal): Promise<{visual: Map<string,Verdict>; prompt: Map<string,Verdict>}> {
  signal.throwIfAborted();
  const job: TagTestBody = {operation: 'tag_test_v2', tags: tags.map((tag,i) => ({id: 'T'+i, label: tag.name, definition: tag.description, source: tag.source})), ...evidence};
  let raw: unknown;
  try {
    if (config.provider === 'runpod') {
      const reply = await remoteChat(job, {...config.context!, signal}, 'tag-test-v2');
      if (reply.choices[0]?.finish_reason !== 'stop') throw new PreviewError('INVALID_OUTPUT', 502);
      raw = JSON.parse(reply.choices[0].message.content);
    } else raw = await localTagTest(job, config, signal);
  } catch (error) {
    if (error instanceof PreviewError || signal.aborted) throw error;
    const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
    throw new PreviewError(['INPUT_TOO_LARGE','INVALID_OUTPUT','TIMEOUT','MEDIA_UNAVAILABLE'].includes(code) ? code : 'MODEL_UNAVAILABLE', 502);
  }
  const result = parseTagTestResult(raw, tags, evidence);
  return {visual: new Map(tags.map((tag,i) => [tag.id,result.decisions['T'+i].visual])), prompt: new Map(tags.map((tag,i) => [tag.id,result.decisions['T'+i].prompt]))};
}
