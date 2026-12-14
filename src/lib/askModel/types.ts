export type AskTarget = { kind: 'gallery' | 'jobs'; targetId: string; outputId: string };
export type AskView = { id: string; modelKey: string; question: string; answer: string | null; status: string; errorCode: string | null; createdAt: string; durationMs: number | null; stale: boolean };
export const ASK_ERRORS = {
  INVALID_INPUT: 'Enter a question of 1–4000 characters and select an available model.',
  NOT_FOUND: 'This image or video result is unavailable in this workspace.',
  BUSY: 'Another visual test is running. Wait for it to finish or cancel it first.',
  REQUEST_CONFLICT: 'This request was already used with different inputs. Refresh before retrying.',
  MEDIA_UNAVAILABLE: 'The local image or video cover could not be prepared.',
  INPUT_TOO_LARGE: 'The question and image exceed this model’s context. Shorten the question.',
  INVALID_OUTPUT: 'The model returned an empty, invalid or truncated answer. No complete answer was saved.',
  INTERRUPTED: 'The server restarted or the task was interrupted. Run again manually; it was not automatically resubmitted.',
  TIMEOUT: 'The model did not finish in time.',
  MODEL_DISABLED: 'Configure and enable the selected helper in Settings.',
  MODEL_UNAVAILABLE: 'The selected model is unavailable. Check its connection in Settings.',
  SUBMISSION_UNKNOWN: 'RunPod acceptance could not be confirmed. No automatic retry was made. Check the provider before running again.',
  FAILED: 'The request failed. No technical logs contain the question or answer.',
} as const;
export type AskCode = keyof typeof ASK_ERRORS;
export function askErrorMessage(code: string | null) { return ASK_ERRORS[code as AskCode] || ASK_ERRORS.FAILED; }
export const pendingAsk = (status: string) => ['queued', 'running'].includes(status);
