// One document, one page. No file paths or URLs from the document reach the worker.
const { parentPort, workerData } = require("node:worker_threads");
const { crc32, deflateSync, inflateSync } = require("node:zlib");
// The build embeds PDFium's CommonJS entry and its compressed WASM in the worker.
const { PDFiumLibrary } = exports;

function integer(n) {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
}
function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]);
  return Buffer.concat([integer(data.length), body, integer(crc32(body))]);
}

// Encode opaque RGBA as RGB scanlines. The pixel budget bounds the response
// even for photographs where lossless compression can save very little.
function png({ width, height, data }) {
  const line = 1 + 3 * width;
  const pixels = Buffer.alloc(height * line);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = 4 * (width * y + x),
        j = y * line + 1 + 3 * x;
      pixels[j] = data[i];
      pixels[j + 1] = data[i + 1];
      pixels[j + 2] = data[i + 2];
    }
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", Buffer.concat([integer(width), integer(height), Buffer.from([8, 2, 0, 0, 0])])),
    chunk("IDAT", deflateSync(pixels, { level: 3 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

async function draw() {
  const wasmBinary = inflateSync(Buffer.from(workerData.wasm, "base64"));
  const library = await PDFiumLibrary.init({ wasmBinary });
  try {
    const doc = await library.loadDocument(workerData.bytes);
    try {
      const pages = doc.getPageCount();
      if (workerData.page < 1 || workerData.page > pages) throw Error("Page not found");
      const page = doc.getPage(workerData.page - 1);
      const { originalWidth: w, originalHeight: h } = page.getOriginalSize();
      if (!(w > 0 && h > 0 && Number.isFinite(w + h))) throw Error("Invalid page");
      const scale = Math.min(1920 / Math.max(w, h), Math.sqrt(1000000 / (w * h)));
      const width = Math.max(1, Math.floor(w * scale)),
        height = Math.max(1, Math.floor(h * scale));
      if (width > 1920 || height > 1920 || width * height > 1000000) throw Error("Invalid raster");
      const image = await page.render({ width, height, render: "bitmap", renderFormFields: false });
      const result = png(image);
      parentPort.postMessage({
        pages,
        width,
        height,
        dataUri: "data:image/png;base64," + result.toString("base64"),
        error: null,
      });
    } finally {
      doc.destroy();
    }
  } finally {
    library.destroy();
  }
}
draw().catch(() => parentPort.postMessage(null));
