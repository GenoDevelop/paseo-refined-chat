import React, { useMemo } from "react";
import { Text, Pressable } from "react-native";
import type { ToolCalloutData } from "../../shared/contracts";
import { lineSelector } from "../../shared/file-rpc";
import { displayPath } from "../file-link";
import { isImagePath, type ImageFile } from "../image-file";
import { offsetHunkHeaders } from "./diff-text";
import { ImagePreview } from "./image-preview";
import { SyntaxHighlightBlock } from "./syntax-highlight";
import type { ExtendedThemeTokens } from "./theme-tokens";

interface Props {
  data: ToolCalloutData;
  tokens: ExtendedThemeTokens;
  cwd?: string | null;
  editLine?: number | null;
  imageFile?: ImageFile | null;
  maxLines: number;
  onRevealPath?: (path: string) => void;
}

function targetLine(data: ToolCalloutData, editLine?: number | null) {
  if (data.tool === "read") return data.startLine;
  // A computed patch is relative. Only the daemon knows its absolute location.
  if (data.tool !== "edit" || data.status !== "completed") return;
  if (editLine) return editLine;
  if (data.diffComputed || !data.diff) return;
  const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)/m.exec(data.diff);
  return hunk ? Number(hunk[1]) : undefined;
}

export function FileToolBody({
  data,
  tokens,
  cwd,
  editLine,
  imageFile,
  maxLines,
  onRevealPath,
}: Props) {
  const { filePath, status } = data;
  const edit = data.tool === "edit";
  const filename = filePath ? displayPath(filePath, cwd) : undefined;
  const reveal = useMemo(() => {
    if (!onRevealPath || !filePath) return;
    const line = targetLine(data, editLine);
    const marked = line && lineSelector(filePath) === null ? `${filePath}:${line}` : filePath;
    return () => onRevealPath(marked);
  }, [onRevealPath, filePath, data, editLine]);

  if (
    !edit &&
    status === "completed" &&
    filePath &&
    imageFile !== undefined &&
    isImagePath(filePath)
  ) {
    return <ImagePreview path={filePath} file={imageFile} tokens={tokens} onReveal={reveal} />;
  }

  const diff = edit ? data.diff : undefined;
  const code =
    diff && data.diffComputed && editLine
      ? offsetHunkHeaders(diff, editLine - 1)
      : diff || data.code;
  if (code && code !== data.error) {
    return (
      <SyntaxHighlightBlock
        code={code}
        language={edit ? (diff ? "diff" : "text") : (data.language ?? "text")}
        filename={filename && data.lineRange && !edit ? `${filename} ${data.lineRange}` : filename}
        tokens={tokens}
        showLineNumbers
        startLine={edit ? undefined : data.startLine}
        relativeDiff={edit && data.diffComputed && !editLine}
        maxLines={maxLines}
        onRevealFile={reveal}
        compact
      />
    );
  }

  // With no editor or preview, keep the same path available for inspection.
  const label = {
    fontFamily: tokens.fontUi,
    fontSize: tokens.fs(12),
    color: tokens.foregroundMuted,
  };
  const message =
    data.error || (edit && (status === "failed" || status === "canceled"))
      ? ""
      : status === "running"
        ? edit
          ? "Waiting for changes…"
          : "Waiting for content…"
        : status === "canceled"
          ? "Operation canceled."
          : edit
            ? "No diff returned."
            : "No file content returned.";
  return (
    <>
      {filename &&
        (reveal ? (
          <Pressable
            onPress={reveal}
            accessibilityRole="link"
            accessibilityLabel={filename}
            hitSlop={6}
          >
            <Text style={{ ...label, color: tokens.accent }}>{filename}</Text>
          </Pressable>
        ) : (
          <Text selectable style={label}>
            {filename}
          </Text>
        ))}
      {message ? (
        <Text selectable style={label}>
          {message}
        </Text>
      ) : null}
    </>
  );
}
