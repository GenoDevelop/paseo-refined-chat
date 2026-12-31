import type { PluginClientContext } from "@getpaseo/plugin/client";
import { stripSelector } from "../shared/file-rpc";
import { parseFileLink, siblingPath } from "./file-link";

export const FILE_PREVIEW_PANEL_ID = "file-preview";
export interface PreviewTarget {
  cwd: string;
  path: string;
  anchor?: string;
  /** A jump in an already open file needs a fresh layout but no disk read. */
  fileId: number;
  seq: number;
  restoreY?: number;
}
interface Navigation {
  current: PreviewTarget;
  trail: PreviewTarget[];
}

let opener: PluginClientContext["openPanel"] | null = null;
let sequence = 0;
const workspaces = new Map<string, Navigation>();
const listeners = new Set<() => void>();

export function subscribeToPreviews(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
export function previewFor(workspaceId: string): Navigation | null {
  return workspaces.get(workspaceId) ?? null;
}
function publish(workspaceId: string, navigation: Navigation) {
  workspaces.set(workspaceId, navigation);
  listeners.forEach((listener) => listener());
}
export function registerPanelOpener(open: PluginClientContext["openPanel"] | null) {
  opener = open;
  if (!open) {
    workspaces.clear();
    listeners.forEach((listener) => listener());
  }
}

/** Pressing a path in chat starts a fresh trail in just that workspace. */
export function openFilePreview(workspaceId: string, cwd: string, path: string): boolean {
  if (!opener) return false;
  const seq = ++sequence;
  publish(workspaceId, { current: { cwd, path, seq, fileId: seq }, trail: [] });
  opener(FILE_PREVIEW_PANEL_ID, { workspaceId, location: "explorer" });
  return true;
}

/** A handler retained by a previous render cannot move the replacement file. */
export function followFileLink(
  workspaceId: string,
  from: PreviewTarget,
  href: string,
  scrollY: number,
) {
  const navigation = previewFor(workspaceId);
  if (navigation?.current !== from) return;
  const link = parseFileLink(href);
  if (!link) return;
  const here = stripSelector(from.path);
  const linked =
    link.path === null
      ? here
      : /^sandbox:/i.test(href.trim())
        ? link.path
        : siblingPath(here, link.path);
  const absolute = (value: string) => {
    const full = /^(?:[a-z]:[\\/]|[\\/~])/i.test(value)
      ? value
      : from.cwd.replace(/[\\/]+$/, "") + "/" + value;
    return /^[a-z]:[\\/]/i.test(full) ? full.replace(/\\/g, "/").toLowerCase() : full;
  };
  const same = absolute(linked) === absolute(here);
  const path = same ? here : linked;
  const seq = ++sequence;
  publish(workspaceId, {
    current: {
      cwd: from.cwd,
      path: link.line === null ? path : path + ":" + link.line,
      anchor: link.anchor ?? undefined,
      seq,
      fileId: same ? from.fileId : seq,
    },
    trail: same ? navigation.trail : [...navigation.trail, { ...from, restoreY: scrollY }],
  });
}

export function previousFile(workspaceId: string, from: PreviewTarget) {
  const navigation = previewFor(workspaceId);
  if (navigation?.current !== from) return;
  const previous = navigation.trail[navigation.trail.length - 1];
  if (!previous) return;
  const seq = ++sequence;
  publish(workspaceId, {
    current: { ...previous, seq, fileId: seq },
    trail: navigation.trail.slice(0, -1),
  });
}
