// Shared admission for manual visual tests in this server process.
const state = globalThis as typeof globalThis & { enguiManualVisionOwner?: string };
export function reserveVisionTask(owner: string) {
  if (state.enguiManualVisionOwner) return false;
  state.enguiManualVisionOwner = owner; return true;
}
export function releaseVisionTask(owner: string) {
  if (state.enguiManualVisionOwner === owner) delete state.enguiManualVisionOwner;
}
