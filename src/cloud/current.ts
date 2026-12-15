/**
 * The Cloud part open in this page (/p/<id>), if any (owner, 2026-12-15): for Save to Cloud and
 * the tab title. Set by main.tsx before the package opens.
 */
import type { Brand } from '../branding/brand';

export interface OpenCloudPart {
  id: string;
  title: string;
  folderTitle?: string;
  mine: boolean;
  /** The package's own branding, and the project's branding shown over it (same object as in the store). */
  ownBrand?: Brand;
  projectBrand?: Brand;
}

let current: OpenCloudPart | null = null;

export const openCloudPart = (): OpenCloudPart | null => current;
export function setOpenCloudPart(part: OpenCloudPart | null): void {
  current = part;
}

/** The tab title for a Cloud part: "Project - Part", or the part's name outside a project (owner). */
export function cloudTabTitle(): string | null {
  if (!current) return null;
  return current.folderTitle ? `${current.folderTitle} - ${current.title}` : current.title;
}
