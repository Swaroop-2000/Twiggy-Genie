/**
 * Client-side attachment helpers for Genie Chat (zero backend or DB changes).
 * - Compresses images to data:image/jpeg;base64,... for lightweight preview & payload prep
 * - Reads text-based documents (.txt, .csv, .json, .md) directly in the browser so Genie
 *   can immediately answer questions about their contents
 */

const TEXT_DOC_EXT_RE = /\.(txt|csv|tsv|json|md)$/i;
const BINARY_DOC_EXT_RE = /\.(pdf|docx|xlsx)$/i;
const MAX_TEXT_CHARS = 3200;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB raw limit
const MAX_DOC_BYTES = 15 * 1024 * 1024; // 15 MB raw limit

export function isReadableTextDoc(fileName = "") {
  return TEXT_DOC_EXT_RE.test(String(fileName));
}

export function isServerExtractDoc(fileName = "") {
  return BINARY_DOC_EXT_RE.test(String(fileName));
}

export function compressImageFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read image."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Selected file is not a valid image."));
      img.onload = () => {
        const maxSide = 960;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(String(reader.result || ""));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        try {
          resolve(canvas.toDataURL("image/jpeg", 0.55));
        } catch {
          resolve(String(reader.result || ""));
        }
      };
      img.src = String(reader.result || "");
    };
    reader.readAsDataURL(file);
  });
}

export async function processSelectedFiles(fileList, kind = "image", extractFn = null) {
  const files = Array.from(fileList || []);
  const created = [];
  const errors = [];

  for (const file of files) {
    if (kind === "image") {
      if (!String(file.type || "").startsWith("image/")) {
        errors.push(`"${file.name}" is not a supported image.`);
        continue;
      }
      if (file.size > MAX_IMAGE_BYTES) {
        errors.push(`"${file.name}" exceeds 10 MB.`);
        continue;
      }
      try {
        const dataUrl = await compressImageFile(file);
        created.push({
          id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          type: "image",
          name: file.name || "Photo.jpg",
          uri: dataUrl,
          size: file.size,
        });
      } catch (err) {
        errors.push(err.message);
      }
    } else {
      if (file.size > MAX_DOC_BYTES) {
        errors.push(`"${file.name}" exceeds 15 MB.`);
        continue;
      }
      let textPreview = null;
      if (isReadableTextDoc(file.name)) {
        try {
          const rawText = await file.text();
          textPreview = rawText.trim().slice(0, MAX_TEXT_CHARS);
        } catch {
          textPreview = null;
        }
      } else if (isServerExtractDoc(file.name) && extractFn) {
        try {
          const extracted = await extractFn(file);
          textPreview = (extracted?.text || "").trim().slice(0, MAX_TEXT_CHARS) || null;
        } catch (err) {
          errors.push(err?.message || `Could not read "${file.name}".`);
        }
      }
      created.push({
        id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        type: "document",
        name: file.name || "Document",
        uri: "",
        textContent: textPreview,
        size: file.size,
      });
    }
  }

  return { created, errors };
}

export function formatAttachmentsForPrompt(userText, attachments = []) {
  if (!attachments.length) return userText;
  const imageNames = attachments.filter((a) => a.type === "image").map((a) => a.name);
  const docParts = [];

  for (const a of attachments.filter((x) => x.type === "document")) {
    if (a.textContent) {
      docParts.push(`Document "${a.name}" contents:\n\`\`\`\n${a.textContent}\n\`\`\``);
    } else if (a.error) {
      docParts.push(
        `[Attached document: "${a.name}" — extraction failed (${a.error}). Let the user know clearly.]`
      );
    } else {
      docParts.push(
        `[Attached document: "${a.name}" — no readable text could be extracted; it may be a scanned or image-based PDF. Suggest uploading an image/screenshot or a text-selectable PDF.]`
      );
    }
  }

  const lines = [];
  if (userText) lines.push(userText);
  if (imageNames.length) {
    lines.push(`[Attached image(s): ${imageNames.join(", ")}]`);
  }
  if (docParts.length) {
    lines.push(docParts.join("\n\n"));
  }
  return lines.join("\n\n");
}
