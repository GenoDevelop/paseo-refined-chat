import React, { useEffect, useRef, useState } from "react";
import { Image, Modal, Platform, Pressable, Text, View } from "react-native";
import { useRpc } from "@getpaseo/plugin/client";
import { ScrollView } from "@getpaseo/plugin/client/react-native";
import { ImageViewer } from "./components/image-viewer";
import { documentKind, documentRpc, pdfPageRpc, type PdfPage } from "../shared/document-rpc";
import { documentBlob, downloadDocument } from "./document-download";
import { PanelButton, PanelState, panelText, formatBytes } from "./components/panel-ui";
import type { ExtendedThemeTokens } from "./components/theme-tokens";

interface Props {
  cwd: string;
  path: string;
  anywhere: boolean;
  tokens: ExtendedThemeTokens;
  header(actions: React.ReactNode, info: string): React.ReactNode;
}

export function DocumentPreview(props: Props) {
  if (Platform.OS !== "web" && documentKind(props.path) === "pdf") {
    return <MobilePdf key={JSON.stringify([props.cwd, props.path, props.anywhere])} {...props} />;
  }
  return <DocumentFile {...props} />;
}

function MobilePdf({ cwd, path, anywhere, tokens, header }: Props) {
  const read = useRpc(pdfPageRpc);
  const [page, setPage] = useState(1);
  const [retry, setRetry] = useState(0);
  const [current, setCurrent] = useState<(PdfPage & { page: number }) | null>(null);
  const [error, setError] = useState("");
  const [full, setFull] = useState(false);
  const [busy, setBusy] = useState(true);
  useEffect(() => {
    let active = true;
    setBusy(true);
    setError("");
    setFull(false);
    read({ cwd, path, anywhere, page })
      .then(
        (result) => {
          if (!active) return;
          if (result.error || !result.dataUri) setError(result.error || "Page unavailable.");
          else setCurrent({ ...result, page });
        },
        () => {
          if (active) setError("Cannot load this page. Check your connection.");
        },
      )
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [read, cwd, path, anywhere, page, retry]);
  const name = path.split(/[\\/]/).pop() || "PDF";
  const label = current ? name + " · " + current.page + " / " + current.pages : name;
  return (
    <>
      {header(
        <>
          <PanelButton
            tokens={tokens}
            icon="ChevronLeft"
            label="Previous page"
            iconOnly
            disabled={busy || page <= 1}
            onPress={() => setPage(page - 1)}
          />
          <Text style={panelText(tokens, 12)}>
            {page} / {current?.pages ?? "…"}
          </Text>
          <PanelButton
            tokens={tokens}
            icon="ChevronRight"
            label="Next page"
            iconOnly
            disabled={busy || !current || page >= current.pages}
            onPress={() => setPage(page + 1)}
          />
          <PanelButton
            tokens={tokens}
            icon="Maximize2"
            label="Full screen"
            disabled={busy || !current?.dataUri || !!error}
            onPress={() => setFull(true)}
          />
          {error && (
            <PanelButton
              tokens={tokens}
              icon="RefreshCw"
              label="Retry"
              onPress={() => setRetry((v) => v + 1)}
            />
          )}
        </>,
        "PDF",
      )}
      {busy || error ? (
        <ScrollView style={{ flex: 1, minHeight: 0 }}>
          <PanelState
            tokens={tokens}
            loading={busy}
            error={!!error}
            title={busy ? "Rendering page…" : "Page unavailable"}
            detail={error || undefined}
          />
        </ScrollView>
      ) : current?.dataUri ? (
        <Pressable
          style={{ flex: 1, minHeight: 0, margin: 8 }}
          accessibilityRole="button"
          accessibilityLabel={"Enlarge " + label}
          onPress={() => setFull(true)}
        >
          <Image
            source={{ uri: current.dataUri }}
            style={{ width: "100%", height: "100%" }}
            resizeMode="contain"
            onError={() => setError("Could not display the page.")}
          />
        </Pressable>
      ) : null}
      {full && current?.dataUri && (
        <ImageViewer
          visible
          uri={current.dataUri}
          width={current.width}
          height={current.height}
          label={label}
          onClose={() => setFull(false)}
        />
      )}
    </>
  );
}

function DocumentFile({ cwd, path, anywhere, tokens, header }: Props) {
  const read = useRpc(documentRpc);
  const version = useRef(0);
  const [info, setInfo] = useState<{
    name: string;
    bytes: number | null;
    error: string | null;
  } | null>(null);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [fullscreen, setFullscreen] = useState(false);
  const pdf = documentKind(path) === "pdf";
  const web = Platform.OS === "web";

  useEffect(() => {
    const ticket = ++version.current;
    setInfo(null);
    setBlob(null);
    setUrl(null);
    setError("");
    setFullscreen(false);
    setBusy(false);
    read({ cwd, path, anywhere, content: pdf && web })
      .then((result) => {
        if (version.current !== ticket) return;
        const { name, bytes, error } = result;
        // Do not retain both a multi-megabyte base64 string and its decoded blob.
        setInfo({ name, bytes, error });
        if (result.base64 && web && !error) setBlob(documentBlob(result.base64, result.mime));
      })
      .catch(() => {
        if (version.current === ticket) setError("Could not load the document.");
      });
    return () => {
      version.current++;
    };
  }, [cwd, path, anywhere, read, pdf, web]);

  useEffect(() => {
    if (!blob || !web || !pdf) return;
    const next = URL.createObjectURL(blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [blob, web, pdf]);

  async function download() {
    if (!web || busy || !info || info.error) return;
    const ticket = version.current;
    setBusy(true);
    setError("");
    try {
      let file = blob;
      if (!file) {
        const result = await read({ cwd, path, anywhere, content: true });
        if (version.current !== ticket) return;
        if (result.error || result.base64 === null)
          throw new Error(result.error || "No document data.");
        file = documentBlob(result.base64, result.mime);
        setBlob(file);
      }
      downloadDocument(file, info.name);
    } catch (e) {
      if (version.current === ticket) setError(e instanceof Error ? e.message : "Download failed.");
    } finally {
      if (version.current === ticket) setBusy(false);
    }
  }

  const meta = [pdf ? "PDF" : "Word", info?.bytes != null ? formatBytes(info.bytes) : ""]
    .filter(Boolean)
    .join(" · ");
  const preview = (src: string) =>
    React.createElement("iframe", {
      src,
      title: "PDF preview",
      style: {
        display: "block",
        border: 0,
        width: "100%",
        height: "100%",
        minHeight: 0,
        background: tokens.surface0,
      },
    });
  const actions = web && info && !info.error && (
    <>
      <PanelButton
        tokens={tokens}
        icon="Download"
        label={busy ? "Downloading…" : "Download"}
        disabled={busy}
        onPress={() => void download()}
      />
      {pdf && url && (
        <PanelButton
          tokens={tokens}
          icon="Maximize2"
          label="Full screen"
          onPress={() => setFullscreen(true)}
        />
      )}
    </>
  );

  return (
    <>
      {header(actions, meta)}
      {error && info ? (
        <Text
          accessibilityRole="alert"
          style={[panelText(tokens, 12, tokens.danger), { padding: 10 }]}
        >
          {error}
        </Text>
      ) : null}
      {url && web && pdf ? (
        <View style={{ flex: 1, minHeight: 0 }}>{preview(url)}</View>
      ) : (
        <ScrollView style={{ flex: 1, minHeight: 0 }}>
          {info?.error || (!info && error) ? (
            <PanelState
              tokens={tokens}
              error
              title="Document unavailable"
              detail={info?.error || error}
            />
          ) : !info ? (
            <PanelState tokens={tokens} loading title="Reading document…" />
          ) : !web ? (
            <PanelState
              tokens={tokens}
              title="Open on your computer"
              detail="Open Word files on the connected computer or download them using Paseo in a browser."
            />
          ) : !pdf ? (
            <PanelState
              tokens={tokens}
              title="Word document"
              detail="Download the file to open it in Word or a compatible app."
            />
          ) : blob ? (
            <PanelState tokens={tokens} loading title="Preparing preview…" />
          ) : (
            <PanelState
              tokens={tokens}
              title="Preview unavailable"
              detail="Download the PDF to read it on this device."
            />
          )}
        </ScrollView>
      )}
      {web && pdf && url && fullscreen && (
        <Modal visible animationType="none" onRequestClose={() => setFullscreen(false)}>
          <View style={{ flex: 1, backgroundColor: tokens.surface0 }}>
            <View style={{ flexDirection: "row", alignItems: "center", padding: 10, gap: 8 }}>
              <Text numberOfLines={1} style={[panelText(tokens, 13), { flex: 1 }]}>
                {info?.name}
              </Text>
              <PanelButton
                tokens={tokens}
                icon="Minimize2"
                label="Close"
                accessibilityLabel="Close fullscreen"
                onPress={() => setFullscreen(false)}
              />
            </View>
            <View style={{ flex: 1, minHeight: 0 }}>{preview(url)}</View>
          </View>
        </Modal>
      )}
    </>
  );
}
