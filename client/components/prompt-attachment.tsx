import React, { useEffect, useState } from "react";
import { Image, Pressable, Text, View } from "react-native";
import { useRpc } from "@getpaseo/plugin/client";
import { imageRpc, MAX_IMAGE_BYTES } from "../../shared/image-rpc";
import type { PromptImageFile } from "../prompt-images";
import { captionTint, radius, type ExtendedThemeTokens } from "./theme-tokens";
import { ImageViewer } from "./image-viewer";
import type { ImageFile } from "../image-file";

/** Pasted and uploaded images share the same target, framing and viewer. */
export function PromptThumbnail({
  uri,
  label,
  action,
  tokens,
  details,
  width,
  height,
}: {
  uri: string;
  label: string;
  action: string;
  tokens: ExtendedThemeTokens;
  details?: string;
  width?: number | null;
  height?: number | null;
}) {
  const [unreadable, setUnreadable] = useState<string>();
  const [preview, setPreview] = useState<string | null>(null);
  // An inline image can be replaced at the same position while its viewer is open.
  useEffect(() => {
    setPreview(null);
    setUnreadable(undefined);
  }, [uri]);
  if (unreadable === uri)
    return (
      <Text
        style={{
          width: 96,
          maxWidth: "100%",
          padding: 6,
          fontSize: tokens.fs(11),
          color: tokens.userTextMuted,
        }}
      >
        Image unavailable
      </Text>
    );
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={action}
        onPress={() => setPreview(uri)}
        style={({
          pressed,
          hovered,
          focused,
        }: {
          pressed: boolean;
          hovered?: boolean;
          focused?: boolean;
        }) => ({
          width: 96,
          maxWidth: "100%",
          aspectRatio: 4 / 3,
          borderRadius: radius.block,
          borderWidth: 1,
          borderColor:
            hovered || focused || pressed ? captionTint(tokens, tokens.accent) : tokens.userBorder,
          backgroundColor: tokens.surfaceCode,
          overflow: "hidden",
          opacity: pressed ? 0.8 : 1,
        })}
      >
        <Image
          source={{ uri }}
          onError={() => {
            setPreview(null);
            setUnreadable(uri);
          }}
          style={{ width: "100%", height: "100%" }}
          resizeMode="contain"
          accessibilityLabel={label}
        />
      </Pressable>
      {preview === uri && (
        <ImageViewer
          visible
          uri={uri}
          label={label}
          details={details}
          width={width}
          height={height}
          onClose={() => setPreview(null)}
        />
      )}
    </>
  );
}

export function PromptAttachment({
  file,
  tokens,
}: {
  file: PromptImageFile;
  tokens: ExtendedThemeTokens;
}) {
  const read = useRpc(imageRpc);
  const [result, setResult] = useState<ImageFile | null>(null);
  const tooLarge = file.size > MAX_IMAGE_BYTES;
  useEffect(() => {
    let stale = false;
    setResult(null);
    if (tooLarge) return;
    read({ cwd: "", path: file.path, mimeType: file.mimeType }).then(
      (value) => {
        if (!stale) setResult(value);
      },
      () => {
        if (!stale)
          setResult({
            dataUri: null,
            width: null,
            height: null,
            bytes: file.size,
            error: "Image unavailable on the connected computer",
          });
      },
    );
    return () => {
      stale = true;
    };
  }, [read, file.path, file.mimeType, file.size, tooLarge]);

  if (tooLarge || !result?.dataUri) {
    const message = tooLarge
      ? "Image exceeds 3 MB preview limit"
      : result
        ? result.error || "Image unavailable"
        : "Loading image…";
    return (
      <View
        style={{
          width: 96,
          maxWidth: "100%",
          minHeight: 72,
          justifyContent: "center",
          padding: 6,
          borderRadius: radius.block,
          backgroundColor: tokens.surfaceCode,
        }}
      >
        <Text
          style={{
            color: tokens.userTextMuted,
            fontFamily: tokens.fontUi,
            fontSize: tokens.fs(10),
          }}
        >
          {message}
        </Text>
      </View>
    );
  }
  const details = [
    result.width && result.height ? `${result.width} × ${result.height} px` : null,
    `${((result.bytes ?? file.size) / 1024).toFixed(1)} KB`,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <PromptThumbnail
      uri={result.dataUri}
      label={file.fileName}
      action={`Enlarge ${file.fileName}`}
      tokens={tokens}
      details={details}
      width={result.width}
      height={result.height}
    />
  );
}
