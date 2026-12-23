import React, { useEffect, useState } from "react";
import { Image, Pressable, Text, View } from "react-native";
import { useRpc } from "@getpaseo/plugin/client";
import { imageRpc, MAX_IMAGE_BYTES } from "../../shared/image-rpc";
import type { PromptImageFile } from "../prompt-images";
import type { ExtendedThemeTokens } from "./theme-tokens";
import { ImageViewer } from "./image-viewer";
import type { ImageFile } from "../image-file";
export function PromptAttachment({ file, tokens }: { file: PromptImageFile; tokens: ExtendedThemeTokens }) {
  const read = useRpc(imageRpc), [result, setResult] = useState<ImageFile | null>(null), [expanded, setExpanded] = useState(false);
  useEffect(() => {
    let stale = false; setResult(null); setExpanded(false);
    if (file.size > MAX_IMAGE_BYTES) { setResult({ dataUri: null, width: null, height: null, bytes: file.size, error: "Image exceeds 3 MB preview limit" }); return; }
    read({ cwd: "", path: file.path, mimeType: file.mimeType }).then(value => { if (!stale) setResult(value); }, () => { if (!stale) setResult({ dataUri: null, width: null, height: null, bytes: file.size, error: "Image unavailable on the connected computer" }); });
    return () => { stale = true; };
  }, [read, file.path, file.mimeType, file.size]);
  const details = result ? [result.width && result.height ? `${result.width} x ${result.height} px` : null, `${((result.bytes ?? file.size) / 1024).toFixed(1)} KB`].filter(Boolean).join(" | ") : undefined;
  return <View style={{ maxWidth: 130, gap: 3 }}>
    <Pressable accessibilityRole="button" accessibilityLabel={`Enlarge ${file.fileName}`} disabled={!result?.dataUri} onPress={() => setExpanded(true)}>
      {result?.dataUri ? <Image source={{ uri: result.dataUri }} style={{ width: 96, height: 72, borderRadius: 6, backgroundColor: tokens.userBorder }} resizeMode="contain" />
        : <View style={{ width: 96, minHeight: 72, justifyContent: "center", padding: 6, borderRadius: 6, backgroundColor: tokens.userBorder }}><Text style={{ color: tokens.userTextMuted, fontSize: tokens.fs(10) }}>{result?.error || "Loading image..."}</Text></View>}
    </Pressable>
    <Text numberOfLines={1} style={{ color: tokens.userTextMuted, fontSize: tokens.fs(10) }}>{file.fileName}</Text>
    {expanded && result?.dataUri && <ImageViewer visible uri={result.dataUri} label={file.fileName} details={details} width={result.width} height={result.height} onClose={() => setExpanded(false)} />}
  </View>;
}
