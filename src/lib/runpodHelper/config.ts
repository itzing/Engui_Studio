import { prisma } from '@/lib/prisma';
import EncryptionService from '@/lib/encryptionService';
import { decodeMasterKey } from '@/lib/secureTransport';
export const HELPER_MODEL = 'qwen3-vl-helper';
export const HELPER_ALIAS = 'qwen3-vl-32b-abliterated-q8';
export class HelperError extends Error {
  constructor(public code: string, public status = 503) { super(`RunPod Helper: ${code}. No automatic retry or fallback was attempted.`); }
}
export async function helperConfig() {
  const rows = await prisma.userSetting.findMany({ where: { userId: 'user-with-settings', OR: [
    { serviceName: 'runpod', configKey: { in: ['apiKey','fieldEncKeyB64','endpoints.qwen3-vl-helper'] } },
    { serviceName: 's3', configKey: { in: ['endpointUrl','bucketName','accessKeyId','secretAccessKey','region'] } },
  ] } });
  const encryption = new EncryptionService();
  const settings = Object.fromEntries(rows.map(row => [row.serviceName+'.'+row.configKey, row.isEncrypted ? encryption.decrypt(row.configValue) : row.configValue]));
  const endpointId = settings['runpod.endpoints.qwen3-vl-helper'];
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(endpointId || '') || !settings['runpod.apiKey']) throw new HelperError('NOT_CONFIGURED',400);
  let masterKey: Buffer;
  try { masterKey = decodeMasterKey(settings['runpod.fieldEncKeyB64']); } catch { throw new HelperError('ENCRYPTION_NOT_CONFIGURED',400); }
  if (!settings['s3.endpointUrl']?.startsWith('https://') || !settings['s3.bucketName'] || !settings['s3.accessKeyId'] || !settings['s3.secretAccessKey']) throw new HelperError('STORAGE_NOT_CONFIGURED',400);
  return { endpointId, apiKey: settings['runpod.apiKey'], masterKey,
    storage: { endpoint: settings['s3.endpointUrl'], bucket: settings['s3.bucketName'], region: (settings['s3.region'] || 'us-east-1').toLowerCase(), credentials: { accessKeyId: settings['s3.accessKeyId'], secretAccessKey: settings['s3.secretAccessKey'] } } };
}
export type HelperConfig = Awaited<ReturnType<typeof helperConfig>>;
export async function providerRequest(config: HelperConfig, endpointId: string, path: string, body?: unknown) {
  let response: Response;
  try { response = await fetch(`https://api.runpod.ai/v2/${encodeURIComponent(endpointId)}/${path}`, {
    method: body === undefined ? 'GET' : 'POST', cache: 'no-store', signal: AbortSignal.timeout(30000),
    headers: { Authorization: `Bearer ${config.apiKey}`, 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }); } catch { throw new HelperError('PROVIDER_UNREACHABLE'); }
  if (!response.ok) { await response.body?.cancel(); throw new HelperError('PROVIDER_HTTP_'+response.status); }
  try { return await response.json(); } catch { throw new HelperError('INVALID_PROVIDER_RESPONSE',502); }
}
export async function testHelperConnection() {
  const config = await helperConfig();
  await providerRequest(config,config.endpointId,'health'); // No paid inference.
}
