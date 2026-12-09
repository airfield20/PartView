/**
 * File bytes for the open document, keyed by manifest file id.
 * Kept beside the store rather than in it, so store state stays plain serializable data.
 * Memory only: nothing here is ever written to browser storage.
 */
const content = new Map<string, Blob>();

export const fileContent = {
  set(id: string, blob: Blob): void {
    content.set(id, blob);
  },
  get(id: string): Blob | undefined {
    return content.get(id);
  },
  delete(id: string): void {
    content.delete(id);
  },
  clear(): void {
    content.clear();
  },
};
