import React from "react";
import * as UI from "@getpaseo/plugin/client/ui";

// Older hosts without HtmlFrame still provide the raw source reader.
type Frame = React.ComponentType<{
  html: string;
  fill: boolean;
  onError(event: { type: string }): void;
}>;
export const NativeHtmlFrame = (UI as { HtmlFrame?: Frame }).HtmlFrame;

/** Keep active HTML in an opaque sandbox, without host access; external subresources are blocked. */
export function htmlPreviewDocument(html: string): string {
  const policy =
    "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'; object-src 'none'";
  return `<!doctype html><meta http-equiv="Content-Security-Policy" content="${policy}">${html}`;
}
export function HtmlPreview({ html }: { html: string }) {
  return React.createElement("iframe", {
    title: "HTML preview",
    srcDoc: htmlPreviewDocument(html),
    sandbox: "allow-scripts",
    referrerPolicy: "no-referrer",
    style: {
      display: "block",
      border: 0,
      width: "100%",
      height: "100%",
      minHeight: 0,
      backgroundColor: "white",
    },
  });
}
