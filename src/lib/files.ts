import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { PreparedImage } from '../types';

/** PDF 라이브러리는 용량이 커서 PDF를 올릴 때만 불러옵니다. */
async function loadPdfjs() {
  const [pdfjs, worker] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  return pdfjs;
}

export const MAX_FILE_BYTES = 15 * 1024 * 1024;
export const MAX_TEXT_CHARS = 30000;
const MAX_IMAGE_SIDE = 1600;
const MAX_PDF_IMAGE_PAGES = 4;
const MIN_PDF_TEXT_CHARS = 40;

export interface PreparedFile {
  /** PDF에서 추출한 텍스트 (스캔본이면 빈 문자열) */
  text: string;
  images: PreparedImage[];
  /** 학생에게 보여 줄 처리 안내 */
  note: string;
}

export const ACCEPT = {
  'application/pdf': ['.pdf'],
  'image/png': ['.png'],
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/webp': ['.webp'],
};

/** 교수자 일괄 채점에서만 받는 형식: 학생 화면의 ACCEPT 에 텍스트 파일을 더한 것 */
export const BATCH_ACCEPT = {
  ...ACCEPT,
  'text/plain': ['.txt'],
};

/** 텍스트 파일을 읽습니다. 윈도우 메모장의 옛 한글 인코딩(CP949/EUC-KR)도 자동으로 처리합니다. */
export async function readTextFile(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder('euc-kr').decode(buf);
  }
}

export async function prepareFile(file: File): Promise<PreparedFile> {
  if (file.size > MAX_FILE_BYTES) {
    throw new Error('파일이 너무 큽니다. 15MB 이하의 파일을 올려주세요.');
  }
  if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
    return preparePdf(file);
  }
  if (/^image\/(png|jpeg|webp)$/.test(file.type)) {
    return { text: '', images: [await imageFileToJpeg(file)], note: '이미지를 AI가 직접 읽습니다.' };
  }
  if (file.type === 'text/plain' || /\.txt$/i.test(file.name)) {
    const text = (await readTextFile(file)).replace(/^\uFEFF/, '').trim();
    if (text.length < 10) throw new Error('텍스트 파일의 내용이 너무 짧거나 비어 있습니다.');
    return { text: text.slice(0, MAX_TEXT_CHARS), images: [], note: `텍스트 ${text.length.toLocaleString()}자를 읽었습니다.` };
  }
  throw new Error('PDF, PNG, JPG, WEBP, TXT 파일만 올릴 수 있습니다. 한글(HWP)·워드·PPT 파일은 PDF로 저장해서 올려주세요.');
}

async function preparePdf(file: File): Promise<PreparedFile> {
  const pdfjs = await loadPdfjs();
  let pdf: PDFDocumentProxy;
  try {
    pdf = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  } catch {
    throw new Error('PDF를 열 수 없습니다. 암호가 걸렸거나 손상된 파일일 수 있습니다. 암호를 해제하거나 텍스트를 직접 붙여넣어 주세요.');
  }

  let text = '';
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    text += content.items.map((it) => ('str' in it ? it.str : '')).join(' ') + '\n';
  }
  text = text.replace(/[ \t]+/g, ' ').trim();

  if (text.length >= MIN_PDF_TEXT_CHARS) {
    return { text: text.slice(0, MAX_TEXT_CHARS), images: [], note: `PDF에서 텍스트 ${text.length.toLocaleString()}자를 읽었습니다.` };
  }

  // 스캔본 PDF: 앞쪽 몇 쪽을 이미지로 변환해서 보냅니다.
  const images: PreparedImage[] = [];
  const pages = Math.min(pdf.numPages, MAX_PDF_IMAGE_PAGES);
  for (let i = 1; i <= pages; i++) {
    const page = await pdf.getPage(i);
    const base = page.getViewport({ scale: 1 });
    const scale = Math.min(2, MAX_IMAGE_SIDE / Math.max(base.width, base.height));
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('이 브라우저에서는 PDF를 이미지로 변환할 수 없습니다.');
    await page.render({ canvas, canvasContext: ctx, viewport }).promise;
    images.push({ mimeType: 'image/jpeg', data: canvas.toDataURL('image/jpeg', 0.85).split(',')[1] });
  }
  const more = pdf.numPages > pages ? ` (앞 ${pages}쪽만 사용, 전체 ${pdf.numPages}쪽)` : '';
  return { text: '', images, note: `스캔본 PDF로 보여 이미지로 변환해 보냅니다${more}.` };
}

async function imageFileToJpeg(file: File): Promise<PreparedImage> {
  const bitmap = await createImageBitmap(file);
  const ratio = Math.min(1, MAX_IMAGE_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
  canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('이 브라우저에서는 이미지를 처리할 수 없습니다.');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return { mimeType: 'image/jpeg', data: canvas.toDataURL('image/jpeg', 0.85).split(',')[1] };
}
