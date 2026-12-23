export function documentBlob(base64: string, mime: string): Blob {
  const binary = atob(base64), bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}
export function downloadDocument(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob), link = document.createElement("a");
  try { link.href = url; link.download = name; document.body.appendChild(link); link.click(); }
  finally { link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
}
