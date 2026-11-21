/**
 * Web-only direct PDF Blob generator using html2canvas-pro + pure A4 JPEG PDF-1.4 writer
 * (zero external PDF library dependencies that break Metro Web bundling).
 */
import html2canvas from "html2canvas-pro";

const CONTAINER_ID = "__st_mobile_pdf_render";

export interface PdfJpegPageInput {
  jpegBytes: Uint8Array;
  widthPx: number;
  heightPx: number;
}

function asciiBytes(text: string): Uint8Array {
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) {
    bytes[i] = text.charCodeAt(i) & 0xff;
  }
  return bytes;
}

function dataUrlToBytes(dataUrl: string): Uint8Array {
  const base64 = dataUrl.split(",")[1] || "";
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i) & 0xff;
  }
  return bytes;
}

export function buildA4PdfBytesFromJpegPages(pages: PdfJpegPageInput[]): Uint8Array {
  const safePages: PdfJpegPageInput[] =
    pages.length > 0 ? pages : [{ jpegBytes: new Uint8Array(0), widthPx: 794, heightPx: 1123 }];

  const chunks: Uint8Array[] = [];
  let byteLength = 0;
  const pushBytes = (chunk: Uint8Array) => {
    chunks.push(chunk);
    byteLength += chunk.length;
  };
  const pushAscii = (text: string) => pushBytes(asciiBytes(text));

  // PDF 1.4 Header + binary marker
  pushBytes(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  const A4_W = 595.28;
  const A4_H = 841.89;
  const totalObjs = 2 + safePages.length * 3;
  const offsets: number[] = new Array(totalObjs + 1).fill(0);
  const pageRefs = safePages.map((_, idx) => `${3 + idx * 3 + 2} 0 R`).join(" ");

  offsets[1] = byteLength;
  pushAscii("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

  offsets[2] = byteLength;
  pushAscii(`2 0 obj\n<< /Type /Pages /Kids [ ${pageRefs} ] /Count ${safePages.length} >>\nendobj\n`);

  safePages.forEach((page, idx) => {
    const imgObjId = 3 + idx * 3;
    const contentObjId = imgObjId + 1;
    const pageObjId = imgObjId + 2;
    const wPx = Math.max(1, Math.round(page.widthPx || 794));
    const hPx = Math.max(1, Math.round(page.heightPx || 1123));

    offsets[imgObjId] = byteLength;
    pushAscii(
      `${imgObjId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${wPx} /Height ${hPx} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.jpegBytes.length} >>\nstream\n`
    );
    pushBytes(page.jpegBytes);
    pushAscii("\nendstream\nendobj\n");

    const rawDrawH = (hPx * A4_W) / wPx;
    const fitScale = rawDrawH > A4_H ? A4_H / rawDrawH : 1;
    const drawW = A4_W * fitScale;
    const drawH = rawDrawH * fitScale;
    const drawX = (A4_W - drawW) / 2;
    const drawY = A4_H - drawH;
    const streamCmd = `q\n${drawW.toFixed(2)} 0 0 ${drawH.toFixed(2)} ${drawX.toFixed(2)} ${drawY.toFixed(2)} cm\n/Im0 Do\nQ\n`;
    const streamBytes = asciiBytes(streamCmd);

    offsets[contentObjId] = byteLength;
    pushAscii(`${contentObjId} 0 obj\n<< /Length ${streamBytes.length} >>\nstream\n`);
    pushBytes(streamBytes);
    pushAscii("endstream\nendobj\n");

    offsets[pageObjId] = byteLength;
    pushAscii(
      `${pageObjId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4_W} ${A4_H}] /Resources << /XObject << /Im0 ${imgObjId} 0 R >> >> /Contents ${contentObjId} 0 R >>\nendobj\n`
    );
  });

  const xrefOffset = byteLength;
  pushAscii(`xref\n0 ${totalObjs + 1}\n`);
  pushAscii("0000000000 65535 f \n");
  for (let objId = 1; objId <= totalObjs; objId++) {
    pushAscii(`${String(offsets[objId]).padStart(10, "0")} 00000 n \n`);
  }
  pushAscii(`trailer\n<< /Size ${totalObjs + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

  const merged = new Uint8Array(byteLength);
  let cursor = 0;
  for (const chunk of chunks) {
    merged.set(chunk, cursor);
    cursor += chunk.length;
  }
  return merged;
}

const FORBIDDEN_PDF_TAGS =
  "script, iframe, object, embed, link, meta, base, form, svg, math, style, template, audio, video";
const SAFE_PDF_IMG_SRC_RE = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=\r\n]+$/i;

export function sanitizeScopedCss(rawCss: string): string {
  return rawCss
    .replace(/@import\b[^;]*(?:;|$)/gi, "")
    .replace(/expression\s*\([^)]*\)/gi, "none")
    .replace(/url\(\s*(?!['"]?data:image\/(?:png|jpeg|gif|webp);base64,)[^)]*\)/gi, "none")
    .replace(/html\s*,\s*body\s*\{[^}]*\}/gi, "")
    .replace(/\*\s*\{/g, `#${CONTAINER_ID} * {`);
}

export function sanitizePdfDomNode(root: HTMLElement): void {
  if (!root) return;
  Array.from(root.querySelectorAll?.(FORBIDDEN_PDF_TAGS) || []).forEach((el) => el.remove());

  const elements: Element[] = [
    root,
    ...Array.from(root.querySelectorAll?.("*") || []),
  ];
  for (const el of elements) {
    const tag = String(el.tagName || "").toLowerCase();
    for (const attr of Array.from(el.attributes || [])) {
      const name = attr.name.toLowerCase();
      if (
        name.startsWith("on") ||
        name === "srcdoc" ||
        name === "formaction" ||
        name === "srcset" ||
        name === "poster" ||
        name === "background"
      ) {
        el.removeAttribute(attr.name);
      } else if (name === "src" || name === "href" || name === "xlink:href") {
        const allowImg = tag === "img" && name === "src" && SAFE_PDF_IMG_SRC_RE.test(attr.value.trim());
        if (!allowImg) el.removeAttribute(attr.name);
      } else if (name === "style") {
        const cleanedStyle = attr.value.replace(/url\([^)]*\)|expression\([^)]*\)|@import\b[^;]*/gi, "");
        if (cleanedStyle !== attr.value) el.setAttribute(attr.name, cleanedStyle);
      }
    }
  }
}

function buildScopedStyles(parsedDoc: Document): string {
  const rawCss = Array.from(parsedDoc.querySelectorAll("style"))
    .map((styleEl) => styleEl.textContent || "")
    .join("\n");

  return sanitizeScopedCss(rawCss);
}

async function waitForImages(root: HTMLElement): Promise<void> {
  const imgs = Array.from(root.querySelectorAll("img"));
  await Promise.all(
    imgs.map(async (img) => {
      if (!img.complete) {
        await new Promise<void>((resolve) => {
          img.addEventListener("load", () => resolve(), { once: true });
          img.addEventListener("error", () => resolve(), { once: true });
        });
      }
      if (typeof img.decode === "function") {
        await img.decode().catch(() => {});
      }
    })
  );
}

export async function generateSuratTugasPdfBlobWeb(html: string): Promise<Blob | null> {
  if (typeof document === "undefined" || typeof DOMParser === "undefined") {
    return null;
  }

  document.getElementById(CONTAINER_ID)?.remove();

  const parsedDoc = new DOMParser().parseFromString(html, "text/html");
  const container = document.createElement("div");
  container.id = CONTAINER_ID;
  Object.assign(container.style, {
    position: "fixed",
    left: "-99999px",
    top: "0",
    width: "210mm",
    background: "#ffffff",
    fontFamily: "'Bookman Old Style', 'Georgia', serif",
    zIndex: "-1",
    pointerEvents: "none",
  });

  const scopedStyle = document.createElement("style");
  scopedStyle.textContent = buildScopedStyles(parsedDoc);
  container.appendChild(scopedStyle);

  const pageCards = Array.from(parsedDoc.querySelectorAll(".page-card"));
  const captureTargets: HTMLElement[] = [];

  if (pageCards.length > 0) {
    for (const card of pageCards) {
      sanitizePdfDomNode(card as HTMLElement);
      const imported = document.importNode(card, true) as HTMLElement;
      imported.style.boxShadow = "none";
      imported.style.margin = "0";
      container.appendChild(imported);
      captureTargets.push(imported);
    }
  } else {
    sanitizePdfDomNode(parsedDoc.body);
    const fallbackPage = document.createElement("div");
    fallbackPage.style.width = "210mm";
    fallbackPage.style.background = "#ffffff";
    Array.from(parsedDoc.body.childNodes).forEach((node) => {
      fallbackPage.appendChild(document.importNode(node, true));
    });
    container.appendChild(fallbackPage);
    captureTargets.push(fallbackPage);
  }

  document.body.appendChild(container);

  try {
    await waitForImages(container);

    const pages: PdfJpegPageInput[] = [];
    for (const target of captureTargets) {
      const canvas = await html2canvas(target, {
        scale: 2,
        useCORS: true,
        allowTaint: false,
        backgroundColor: "#ffffff",
        logging: false,
        windowWidth: target.scrollWidth || undefined,
      });

      const dataUrl = canvas.toDataURL("image/jpeg", 0.96);
      pages.push({
        jpegBytes: dataUrlToBytes(dataUrl),
        widthPx: canvas.width || 794,
        heightPx: canvas.height || 1123,
      });
    }

    const pdfBytes = buildA4PdfBytesFromJpegPages(pages);
    return new Blob([pdfBytes.buffer as ArrayBuffer], { type: "application/pdf" });
  } finally {
    container.remove();
  }
}
