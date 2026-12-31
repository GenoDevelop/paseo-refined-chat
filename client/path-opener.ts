import { useCallback } from "react";
import { useAgent, useRpc } from "@getpaseo/plugin/client";
import { fileKindRpc, revealPathRpc } from "../shared/file-rpc";
import type { PathKind } from "./components/markdown/file-path";
import { openFilePreview } from "./file-navigation";
import { isArchivePath } from "./sandbox-path";

/**
 * What pressing a path does: a file goes to the side panel when the setting
 * says so, anything else to the file manager. A folder has nothing to read,
 * and the panel itself says why it cannot show a file, so only a file goes
 * there. Without a known `kind` (a tool card's path) the disk is asked.
 */
export function usePathOpener(
  cwd: string | undefined | null,
  workspaceId: string | undefined | null,
  pathOpens: string,
): (path: string, kind?: PathKind) => void {
  const revealPath = useRpc(revealPathRpc);
  const fileKind = useRpc(fileKindRpc);
  return useCallback(
    (path: string, kind?: PathKind) => {
      const reveal = () => void revealPath({ cwd: cwd ?? "", path }).catch(() => {});
      const canPreview = pathOpens === "panel" && workspaceId && cwd && !isArchivePath(path);
      const show = () => (canPreview && openFilePreview(workspaceId, cwd, path)) || reveal();
      if (kind === "file") return show();
      // `~/.gitconfig` or `C:\work\Makefile` reads like a folder: no trailing
      // separator and no extension to tell. Only the disk knows, so ask first.
      if (canPreview && !/[\\/]$/.test(path.trim())) {
        fileKind({ cwd, path }).then(
          (answer) => (answer.kind === "file" ? show() : reveal()),
          reveal,
        );
        return;
      }
      reveal();
    },
    [cwd, fileKind, pathOpens, revealPath, workspaceId],
  );
}

/** Resolve plan and outline links against the conversation that owns the text. */
export function useAgentPathOpener(agentId: string, pathOpens: string) {
  const cwd = useAgent(agentId, (agent) => agent.cwd);
  const workspaceId = useAgent(agentId, (agent) => agent.workspaceId);
  const open = usePathOpener(cwd, workspaceId, pathOpens);
  return cwd ? open : null;
}
