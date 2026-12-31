import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Image, Pressable, Text, View, Platform } from "react-native";
import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { useRpc } from "@getpaseo/plugin/client";
import { Icon, ScrollView } from "@getpaseo/plugin/client/react-native";
import { ImageViewer } from "./components/image-viewer";
import {
  Actions,
  Panel,
  PanelButton,
  PanelHeader,
  PanelState,
  formatBytes,
  panelText,
} from "./components/panel-ui";
import { isImagePath, useImageFile, type ImageFile } from "./image-file";
import { displayPath } from "./file-link";
import {
  FileLinkContext,
  ImageBaseContext,
  MarkdownView,
} from "./components/markdown/markdown-view";
import { SyntaxHighlightBlock } from "./components/syntax-highlight";
import {
  buildThemeTokens,
  radius,
  type ExtendedThemeTokens as Tokens,
} from "./components/theme-tokens";
import {
  lineSelector,
  readFileRpc,
  revealPathRpc,
  stripSelector,
  MAX_PREVIEW_BYTES,
} from "../shared/file-rpc";
import { MAX_IMAGE_BYTES } from "../shared/image-rpc";
import { documentKind } from "../shared/document-rpc";
import { useEnhancerPreferences } from "./preferences";
import { HtmlPreview, NativeHtmlFrame, htmlPreviewDocument } from "./html-preview";
import { DocumentPreview } from "./document-preview";
import {
  followFileLink,
  previousFile,
  previewFor,
  subscribeToPreviews,
  type PreviewTarget,
} from "./file-navigation";
export { FILE_PREVIEW_PANEL_ID, openFilePreview, registerPanelOpener } from "./file-navigation";

const MARKDOWN_PADDING = 16;
const REFUSALS = {
  outside:
    "Outside the project folder. Use the file manager or review access in Advanced settings.",
  binary: "This file is not a text document. Use the file manager to view it.",
  large: "This file exceeds the " + MAX_PREVIEW_BYTES / 1024 / 1024 + " MB text preview limit.",
  missing: "The file could not be found.",
} as const;

type Load = { text: string } | { error: string };

export function FilePreviewPanel({ theme, workspaceId }: PluginWorkspacePanelProps) {
  const preferences = useEnhancerPreferences();
  const tokens = useMemo(
    () => buildThemeTokens(theme.colors, preferences),
    [theme.colors, preferences],
  );
  const navigation = useSyncExternalStore(
    subscribeToPreviews,
    () => previewFor(workspaceId),
    () => null,
  );
  return (
    <Panel tokens={tokens}>
      {navigation ? (
        <OpenFile
          key={navigation.current.fileId + "/" + preferences.previewOutsideProject}
          workspaceId={workspaceId}
          current={navigation.current}
          hasBack={navigation.trail.length > 0}
          tokens={tokens}
          anywhere={preferences.previewOutsideProject}
        />
      ) : (
        <ScrollView>
          <PanelState
            tokens={tokens}
            title="No file selected"
            detail="Choose a file in a reply or tool card to preview it here."
          />
        </ScrollView>
      )}
    </Panel>
  );
}

interface OpenFileProps {
  workspaceId: string;
  current: PreviewTarget;
  hasBack: boolean;
  tokens: Tokens;
  anywhere: boolean;
}

/** One mounted reader per file. Late results, zoom and HTML consent never transfer to a different file. */
function OpenFile({ workspaceId, current, hasBack, tokens, anywhere }: OpenFileProps) {
  const { cwd, path } = current;
  const name = stripSelector(path);
  const isImage = isImagePath(name);
  const doc = documentKind(name);
  const isMarkdown = /\.(md|markdown|mdx)$/i.test(name);
  const isHtml = /\.html?$/i.test(name);
  const readFile = useRpc(readFileRpc);
  const revealPath = useRpc(revealPathRpc);
  const [load, setLoad] = useState<Load | null>(null);
  const [rendered, setRendered] = useState(isMarkdown);
  const [enlarged, setEnlarged] = useState(false);
  const [revealError, setRevealError] = useState(false);
  const [revealing, setRevealing] = useState(false);
  const image = useImageFile(isImage ? name : undefined, cwd);
  const scrollY = useRef(0);

  useEffect(() => {
    if (isImage || doc) return;
    let stale = false;
    readFile({ cwd, path: name, anywhere }).then(
      (result) => {
        if (stale) return;
        setLoad(
          result.text !== null
            ? { text: result.text }
            : { error: REFUSALS[result.reason ?? "missing"] },
        );
      },
      () => {
        if (!stale) setLoad({ error: "Could not read the file from the connected computer." });
      },
    );
    return () => {
      stale = true;
    };
  }, [cwd, name, isImage, doc, anywhere, readFile]);

  const reveal = async () => {
    setRevealing(true);
    setRevealError(false);
    try {
      const result = await revealPath({ cwd, path: name });
      setRevealError(!result.revealed || !!result.error);
    } catch {
      setRevealError(true);
    } finally {
      setRevealing(false);
    }
  };
  const follow = useCallback(
    (href: string) => {
      followFileLink(workspaceId, current, href, scrollY.current);
    },
    [workspaceId, current],
  );

  function header(actions?: React.ReactNode, info?: string) {
    const display = displayPath(name, cwd);
    const cut = Math.max(display.lastIndexOf("/"), display.lastIndexOf("\\"));
    const filename = display.slice(cut + 1) || name;
    const directory = cut < 0 ? "" : display.slice(0, cut + 1);
    const line = lineSelector(path);
    const location = current.anchor ? "#" + current.anchor : line ? "Line " + line : "";
    const meta = [info, location, directory].filter(Boolean).join(" · ");
    const icon = isImage ? "Image" : isMarkdown || doc ? "FileText" : "FileCode";
    return (
      <PanelHeader tokens={tokens}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 9 }}>
          <View
            style={{
              width: 32,
              height: 34,
              borderRadius: radius.block,
              backgroundColor: tokens.accentBg,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Icon name={icon} size={18} color={tokens.accent} />
          </View>
          <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
            <Text
              selectable
              accessibilityLabel={name}
              numberOfLines={2}
              ellipsizeMode="middle"
              style={[panelText(tokens, 14), { fontWeight: "600" }]}
            >
              {filename}
            </Text>
            {meta ? (
              <Text
                selectable
                numberOfLines={1}
                ellipsizeMode="middle"
                style={panelText(tokens, 11, tokens.foregroundMuted)}
              >
                {meta}
              </Text>
            ) : null}
          </View>
        </View>
        <Actions>
          {hasBack && (
            <PanelButton
              tokens={tokens}
              icon="ArrowLeft"
              label="Back"
              onPress={() => previousFile(workspaceId, current)}
            />
          )}
          {actions}
          <PanelButton
            tokens={tokens}
            icon="FolderOpen"
            label="Show in folder"
            accessibilityLabel="Show in file manager"
            disabled={revealing}
            onPress={() => void reveal()}
          />
        </Actions>
        {revealError && (
          <Text accessibilityRole="alert" style={panelText(tokens, 12, tokens.danger)}>
            Could not show this file on the connected computer.
          </Text>
        )}
      </PanelHeader>
    );
  }

  if (doc)
    return (
      <DocumentPreview cwd={cwd} path={name} anywhere={anywhere} tokens={tokens} header={header} />
    );

  if (isImage)
    return (
      <>
        {header(
          image?.dataUri && (
            <PanelButton
              tokens={tokens}
              icon="Maximize2"
              label="Full screen"
              onPress={() => setEnlarged(true)}
            />
          ),
          image
            ? [
                image.width && image.height ? image.width + " × " + image.height : "",
                image.bytes ? formatBytes(image.bytes) : "",
              ]
                .filter(Boolean)
                .join(" · ")
            : "",
        )}
        <PictureBody
          file={image}
          caption={name}
          tokens={tokens}
          enlarged={enlarged}
          onClose={() => setEnlarged(false)}
          onOpen={() => setEnlarged(true)}
        />
      </>
    );

  const canRender = isMarkdown || (isHtml && (Platform.OS === "web" || !!NativeHtmlFrame));
  const ready = load && "text" in load;
  return (
    <>
      {header(
        canRender && ready && (
          <PanelButton
            tokens={tokens}
            icon={rendered ? "Code" : "Eye"}
            label={rendered ? "Source" : "Preview"}
            accessibilityLabel={rendered ? "Show raw source" : "Render preview"}
            onPress={() => setRendered((value) => !value)}
          />
        ),
      )}
      {!load ? (
        <ScrollView>
          <PanelState tokens={tokens} loading title="Reading file…" />
        </ScrollView>
      ) : "error" in load ? (
        <ScrollView>
          <PanelState tokens={tokens} error title="File unavailable" detail={load.error} />
        </ScrollView>
      ) : isHtml && rendered ? (
        <View style={{ flex: 1, minHeight: 0 }}>
          {Platform.OS === "web" ? (
            <HtmlPreview html={load.text} />
          ) : NativeHtmlFrame ? (
            <NativeHtmlFrame
              fill
              html={htmlPreviewDocument(load.text)}
              onError={({ type }) => {
                if (type === "load") setRendered(false);
              }}
            />
          ) : null}
        </View>
      ) : (
        <FileText
          key={current.seq + "/" + rendered}
          current={current}
          markdown={rendered}
          text={load.text}
          tokens={tokens}
          follow={follow}
          scrollY={scrollY}
        />
      )}
    </>
  );
}

function FileText({
  current,
  markdown,
  text,
  tokens,
  follow,
  scrollY,
}: {
  current: PreviewTarget;
  markdown: boolean;
  text: string;
  tokens: Tokens;
  follow(href: string): void;
  scrollY: React.MutableRefObject<number>;
}) {
  const preferences = useEnhancerPreferences();
  const name = stripSelector(current.path);
  const line = lineSelector(current.path) ?? undefined;
  const scroller = useRef<React.ElementRef<typeof ScrollView>>(null);
  const viewport = useRef(0);
  const position = useRef<number | undefined>(current.restoreY);
  const scrolled = useRef(false);

  // The target and viewport can lay out in either order. Never drag a reader
  // back to a highlighted line when they resize the panel later.
  const scroll = useCallback(() => {
    if (
      scrolled.current ||
      !viewport.current ||
      position.current === undefined ||
      !scroller.current
    )
      return;
    const y = Math.max(
      0,
      position.current - (current.restoreY === undefined ? viewport.current / 3 : 0),
    );
    scroller.current.scrollTo({ y, animated: false });
    scrollY.current = y;
    scrolled.current = true;
  }, [current.restoreY, scrollY]);
  const onPosition = useCallback(
    (y: number) => {
      if (current.restoreY === undefined) position.current = y + (markdown ? MARKDOWN_PADDING : 0);
      scroll();
    },
    [current.restoreY, markdown, scroll],
  );

  const cut = Math.max(name.lastIndexOf("/"), name.lastIndexOf("\\"));
  const folder = cut === -1 ? "" : name.slice(0, cut);
  const base = /^([a-zA-Z]:[\\/]|[\\/])/.test(name)
    ? folder
    : folder
      ? current.cwd + "/" + folder
      : current.cwd;
  return (
    <ScrollView
      ref={scroller}
      style={{ flex: 1, minHeight: 0 }}
      scrollEventThrottle={32}
      onLayout={(event) => {
        if (!viewport.current) scrollY.current = 0;
        viewport.current = event.nativeEvent.layout.height;
        scroll();
      }}
      onScroll={(event) => {
        scrollY.current = event.nativeEvent.contentOffset.y;
      }}
    >
      {markdown ? (
        <View style={{ padding: MARKDOWN_PADDING }}>
          <ImageBaseContext.Provider value={base}>
            <FileLinkContext.Provider value={follow}>
              <MarkdownView
                text={text}
                tokens={tokens}
                variant={preferences.markdownVariant}
                marks={preferences.highlightMarks}
                line={line}
                anchor={current.anchor}
                onLinePosition={onPosition}
              />
            </FileLinkContext.Provider>
          </ImageBaseContext.Provider>
        </View>
      ) : (
        <SyntaxHighlightBlock
          code={text}
          filename={name}
          tokens={tokens}
          showLineNumbers
          compact
          highlightLine={line}
          onHighlightPosition={onPosition}
        />
      )}
    </ScrollView>
  );
}

/** The whole picture, fitted to the panel's width; pressing it opens it full screen. */
function PictureBody({
  file,
  caption,
  tokens,
  enlarged,
  onOpen,
  onClose,
}: {
  file: ImageFile | null;
  caption: string;
  tokens: Tokens;
  enlarged: boolean;
  onOpen(): void;
  onClose(): void;
}) {
  if (file === null)
    return (
      <ScrollView>
        <PanelState tokens={tokens} loading title="Reading image…" />
      </ScrollView>
    );
  if (file.dataUri === null) {
    const limit = MAX_IMAGE_BYTES / 1024 / 1024;
    const message =
      file.bytes && file.bytes > MAX_IMAGE_BYTES
        ? "This image exceeds the " + limit + " MB preview limit. Use the file manager to view it."
        : (file.error ?? "The image could not be read.");
    return (
      <ScrollView>
        <PanelState tokens={tokens} error title="Image unavailable" detail={message} />
      </ScrollView>
    );
  }
  const ratio = file.width && file.height ? file.width / file.height : 1;
  const details = [
    file.width && file.height ? `${file.width} × ${file.height}` : null,
    file.bytes ? formatBytes(file.bytes) : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16, gap: 8 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${caption}. Full screen`}
        onPress={onOpen}
      >
        <Image
          source={{ uri: file.dataUri }}
          style={{ width: "100%", aspectRatio: ratio, borderRadius: radius.block }}
          resizeMode="contain"
        />
      </Pressable>
      <ImageViewer
        visible={enlarged}
        uri={file.dataUri}
        label={caption}
        details={details || undefined}
        width={file.width}
        height={file.height}
        onClose={onClose}
      />
    </ScrollView>
  );
}
