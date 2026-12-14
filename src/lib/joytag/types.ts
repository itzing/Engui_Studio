export type JoyTagTarget = { kind: 'gallery' | 'jobs'; targetId: string; outputId: string };
export type JoyTagScore = { tag: string; score: number };
export type JoyTagResult = { modelRevision: string; device: 'cuda'; inferenceMs: number; scores: JoyTagScore[] };
export type JoyTagView = { id: string; status: string; result: JoyTagResult | null; errorCode: string | null; durationMs: number | null; createdAt: string; stale: boolean };
export const JOYTAG_REVISION = '6b7f16331a6ccf0fdce37d5a9564715f6e772b22';
export const JOYTAG_ERRORS = {
  INVALID_INPUT: 'The JoyTag request is invalid.',
  NOT_FOUND: 'This image or video result is unavailable in this workspace.',
  BUSY: 'Another visual test is running. Wait for it to finish or cancel it first.',
  REQUEST_CONFLICT: 'This request key belongs to a different source. Refresh before retrying.',
  MEDIA_UNAVAILABLE: 'The image or video cover could not be prepared.',
  MODEL_UNAVAILABLE: 'The local JoyTag GPU runtime is unavailable.',
  INVALID_OUTPUT: 'JoyTag returned an invalid result. No result was saved.',
  INTERRUPTED: 'The server restarted or the task was interrupted. Run JoyTag again.',
  TIMEOUT: 'JoyTag did not finish in time.',
  FAILED: 'JoyTag could not complete this request.',
} as const;
export type JoyTagCode = keyof typeof JOYTAG_ERRORS;
export class JoyTagError extends Error { constructor(public code: JoyTagCode, public status = 400) { super(code); } }
export function joyTagCode(error: unknown): JoyTagCode {
  const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
  return Object.hasOwn(JOYTAG_ERRORS, code) ? code as JoyTagCode : 'FAILED';
}
export const joyTagErrorMessage = (code: string | null) => JOYTAG_ERRORS[code as JoyTagCode] || JOYTAG_ERRORS.FAILED;
export const pendingJoyTag = (status: string) => status === 'queued' || status === 'running';
