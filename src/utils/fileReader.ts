import type { MessageAttachment } from '../types';

const TEXT_EXTENSIONS = ['.txt', '.md', '.markdown', '.csv', '.tsv', '.json', '.log'];
const MAX_BINARY_BYTES = 10 * 1024 * 1024; // 10 MB for PDFs & images
const MAX_TEXT_BYTES = 1024 * 1024; // 1 MB for text/CSV documents
const MAX_TEXT_CHARS = 120_000;

export function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function isImageMime(mimeType: string): boolean {
  return mimeType.startsWith('image/');
}

export function getAttachmentKindLabel(mimeType: string, name: string): string {
  const lowerName = name.toLowerCase();
  if (mimeType === 'application/pdf' || lowerName.endsWith('.pdf')) return 'PDF Document';
  if (mimeType === 'text/csv' || lowerName.endsWith('.csv')) return 'CSV Spreadsheet';
  if (mimeType === 'text/tab-separated-values' || lowerName.endsWith('.tsv')) return 'TSV Table';
  if (mimeType === 'application/json' || lowerName.endsWith('.json')) return 'JSON File';
  if (mimeType === 'text/markdown' || lowerName.endsWith('.md') || lowerName.endsWith('.markdown')) {
    return 'Markdown';
  }
  if (mimeType.startsWith('text/') || lowerName.endsWith('.txt')) return 'Text File';
  if (mimeType.startsWith('image/')) return 'Image';
  return 'Document';
}

export async function readAttachedFile(
  file: File
): Promise<{ attachment?: MessageAttachment; error?: string }> {
  const lowerName = file.name.toLowerCase();
  const mimeType = file.type || '';

  const isImage = mimeType.startsWith('image/');
  const isPdf = mimeType === 'application/pdf' || lowerName.endsWith('.pdf');
  const isTextDoc =
    mimeType.startsWith('text/') ||
    mimeType === 'application/json' ||
    TEXT_EXTENSIONS.some((ext) => lowerName.endsWith(ext));

  if (!isImage && !isPdf && !isTextDoc) {
    return {
      error: `Unsupported file type (${file.name}). Upload an image, PDF, CSV, TXT, Markdown, or JSON file.`,
    };
  }

  if (isTextDoc && !isPdf && !isImage) {
    if (file.size > MAX_TEXT_BYTES) {
      return { error: `"${file.name}" exceeds the 1 MB limit for text and CSV files.` };
    }
    try {
      const rawText = await file.text();
      const normalizedMime =
        mimeType ||
        (lowerName.endsWith('.csv')
          ? 'text/csv'
          : lowerName.endsWith('.json')
            ? 'application/json'
            : lowerName.endsWith('.md') || lowerName.endsWith('.markdown')
              ? 'text/markdown'
              : 'text/plain');
      return {
        attachment: {
          name: file.name,
          mimeType: normalizedMime,
          data: '',
          textContent: rawText.slice(0, MAX_TEXT_CHARS),
          sizeBytes: file.size,
        },
      };
    } catch {
      return { error: `Could not read "${file.name}".` };
    }
  }

  if (file.size > MAX_BINARY_BYTES) {
    return { error: `"${file.name}" exceeds the 10 MB limit for PDF and image files.` };
  }

  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      const base64 = result.split(',')[1] ?? '';
      const resolvedMime = isPdf ? 'application/pdf' : mimeType || 'image/png';
      resolve({
        attachment: {
          name: file.name || (isPdf ? 'document.pdf' : 'image.png'),
          mimeType: resolvedMime,
          data: base64,
          sizeBytes: file.size,
          ...(isImage ? { previewUrl: result } : {}),
        },
      });
    };
    reader.onerror = () => {
      resolve({ error: `Could not read "${file.name}".` });
    };
    reader.readAsDataURL(file);
  });
}
