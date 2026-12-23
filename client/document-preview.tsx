import React, { useEffect, useRef, useState } from "react";
import { Modal, Platform, Pressable, Text, View } from "react-native";
import { useRpc } from "@getpaseo/plugin/client";
import { documentKind, documentRpc } from "../shared/document-rpc";
import { documentBlob, downloadDocument } from "./document-download";
import type { ExtendedThemeTokens } from "./components/theme-tokens";
export function DocumentPreview({ cwd, path, anywhere, tokens, onReveal }: { cwd: string; path: string; anywhere: boolean; tokens: ExtendedThemeTokens; onReveal(): void }) {
  const read = useRpc(documentRpc), version = useRef(0);
  const [info, setInfo] = useState<{ name: string; bytes: number | null; error: string | null } | null>(null);
  const [blob, setBlob] = useState<Blob | null>(null), [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [fullscreen, setFullscreen] = useState(false);
  const pdf = documentKind(path) === "pdf", web = Platform.OS === "web";
  useEffect(() => {
    const ticket = ++version.current; setInfo(null); setBlob(null); setUrl(null); setError(""); setFullscreen(false); setBusy(true);
    read({ cwd, path, anywhere, content: pdf && web }).then(result => {
      if (version.current !== ticket) return;
      setInfo(result);
      if (result.base64 && web) setBlob(documentBlob(result.base64, result.mime));
    }).catch(() => { if (version.current === ticket) setError("Could not load document."); }).finally(() => { if (version.current === ticket) setBusy(false); });
    return () => { version.current++; };
  }, [cwd, path, anywhere, read, pdf, web]);
  useEffect(() => {
    if (!blob || !web || !pdf) return;
    const next = URL.createObjectURL(blob); setUrl(next);
    return () => { URL.revokeObjectURL(next); };
  }, [blob, web, pdf]);
  async function download() {
    if (!web || busy || !info) return;
    const ticket = version.current; setBusy(true); setError("");
    try {
      let file = blob;
      if (!file) { const result = await read({ cwd, path, anywhere, content: true }); if (version.current !== ticket) return; if (result.error || result.base64 === null) throw new Error(result.error || "No document data."); file = documentBlob(result.base64, result.mime); setBlob(file); }
      if (version.current === ticket) downloadDocument(file, info.name);
    } catch (e) { if (version.current === ticket) setError(e instanceof Error ? e.message : "Download failed."); }
    finally { if (version.current === ticket) setBusy(false); }
  }
  const button = (label: string, action: () => void, disabled = false) => <Pressable accessibilityRole="button" disabled={disabled} onPress={action} style={{ borderWidth: 1, borderColor: tokens.border, borderRadius: 6, padding: 8, opacity: disabled ? 0.5 : 1 }}><Text style={{ color: tokens.foreground, fontFamily: tokens.fontUi, fontSize: tokens.fs(12) }}>{label}</Text></Pressable>;
  const preview = (source: string) => React.createElement("iframe", { src: source, title: "PDF preview", style: { border: 0, width: "100%", height: "100%", minHeight: 360, background: tokens.surface0 } });
  return <View style={{ flex: 1, backgroundColor: tokens.surface0 }}>
    <View style={{ padding: 16, gap: 12, borderBottomWidth: 1, borderBottomColor: tokens.border }}>
      <Text style={{ color: tokens.foregroundMuted, fontFamily: tokens.fontUi, fontSize: tokens.fs(11) }}>{pdf ? "PDF document" : "Word document"}</Text>
      <Text selectable style={{ color: tokens.foreground, fontFamily: tokens.fontUi, fontWeight: "600", fontSize: tokens.fs(16) }}>{info?.name || path.split(/[\\/]/).pop()}</Text>
      {info?.bytes !== null && info?.bytes !== undefined && <Text style={{ color: tokens.foregroundMuted }}>{info.bytes < 1048576 ? (info.bytes / 1024).toFixed(1) + " KB" : (info.bytes / 1048576).toFixed(2) + " MB"}</Text>}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {web && button(busy ? "Loading..." : "Download", () => void download(), busy || !info || !!info.error)}
        {web && pdf && url && button("Fullscreen", () => setFullscreen(true))}
        {button("Show in file manager", onReveal)}
      </View>
      {(error || info?.error) && <Text accessibilityLiveRegion="polite" style={{ color: tokens.danger }}>{error || info?.error}</Text>}
      {!web && <Text style={{ color: tokens.foregroundMuted }}>Document preview and downloads are available in Paseo desktop or web. The file manager action refers to the connected computer.</Text>}
      {web && !pdf && <Text style={{ color: tokens.foregroundMuted }}>Download this document to open it in Word or another compatible application.</Text>}
      {web && pdf && <Text style={{ color: tokens.foregroundMuted }}>If your browser cannot display the PDF, use Download.</Text>}
    </View>
    {web && pdf && url && <View style={{ flex: 1 }}>{preview(url)}</View>}
    {busy && !url && <Text style={{ padding: 16, color: tokens.foregroundMuted }}>Loading document...</Text>}
    {web && pdf && url && fullscreen && <Modal visible animationType="fade" onRequestClose={() => setFullscreen(false)}>
      <View style={{ flex: 1, backgroundColor: tokens.surface0 }}><View style={{ padding: 8, alignItems: "flex-end" }}>{button("Close fullscreen", () => setFullscreen(false))}</View><View style={{ flex: 1 }}>{preview(url)}</View></View>
    </Modal>}
  </View>;
}
