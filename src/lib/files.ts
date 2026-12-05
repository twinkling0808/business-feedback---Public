import './polyfills';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { PreparedImage } from '../types';

/**
 * PDF 라이브러리는 용량이 커서 PDF를 올릴 때만 불러옵니다.
 * 구형 아이폰·아이패드(iOS 16 이하)에서도 동작하도록 레거시 빌드를 씁니다.
 */
async function loadPdfjs() {
  const [pdfjs, worker] = await Promise.all([
    import('pdfjs-dist/legacy/build/pdf.mjs'),
    import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  return pdfjs;
}

export const MAX_FILE_BYTES = 15 * 1024 * 1024;
export const MAX_TEXT_CHARS = 30000;
const MAX_IMAGE_SIDE = 1600;
const MAX_PDF_IMAGE_PAGES = 6;
/** 글자가 있는 PDF 도 이 쪽수 이하이면 쪽 모양(그림·구성)을 보도록 이미지로 함께 보냅니다. 이미지 상한(MAX_TOTAL_IMAGES)과 같습니다. */
const MAX_PDF_VISUAL_PAGES = 6;
const MIN_PDF_TEXT_CHARS = 40;

/** 한 번에 첨부할 수 있는 파일 수 */
export const MAX_FILES = 5;
/** 첨부 전체에서 합친 이미지 수 상한. 서버(gas/Code.gs 의 APP.MAX_IMAGES)와 같은 값이어야 합니다. */
export const MAX_TOTAL_IMAGES = 6;

export interface PreparedFile {
  /** PDF에서 추출한 텍스트 (스캔본이면 빈 문자열) */
  text: string;
  images: PreparedImage[];
  /** 학생에게 보여 줄 처리 안내 */
  note: string;
}

export const ACCEPT = {
  'text/plain': ['.txt'],
  'application/pdf': ['.pdf'],
  'image/png': ['.png'],
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/webp': ['.webp'],
};

/** 교수자 일괄 채점에서만 받는 형식: 학생 화면의 ACCEPT 에 텍스트 파일을 더한 것 */
export const BATCH_ACCEPT = {
  ...ACCEPT,
  'application/zip': ['.zip'],
  'application/x-zip-compressed': ['.zip'],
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

/**
 * 올릴 수 없는 파일을 학생이 어떻게 바꿔서 올리면 되는지 알려 줍니다.
 * 한글(HWP)·워드 등은 브라우저에서 내용을 읽을 수 없어, 텍스트를 붙여넣거나 PDF로 저장해야 합니다.
 */
export function unsupportedMessage(filename: string): string {
  const ext = (filename.split('.').pop() ?? '').toLowerCase();
  const howTo = '내용을 복사해서 입력칸에 붙여넣거나, PDF 또는 텍스트(TXT) 파일로 저장해서 첨부해주세요.';
  if (ext === 'hwp' || ext === 'hwpx') return `한글(HWP) 파일은 읽을 수 없습니다. ${howTo}\n(한글 프로그램에서 [파일 → PDF로 저장하기])`;
  if (ext === 'doc' || ext === 'docx') return `워드 파일은 읽을 수 없습니다. ${howTo}\n(워드에서 [파일 → 다른 이름으로 저장 → PDF])`;
  if (ext === 'ppt' || ext === 'pptx' || ext === 'key') return `프레젠테이션 파일은 읽을 수 없습니다. 내용을 복사해서 붙여넣거나, PDF로 저장해서 첨부해주세요.`;
  if (ext === 'xls' || ext === 'xlsx' || ext === 'csv') return `엑셀(표) 파일은 읽을 수 없습니다. 내용을 복사해서 붙여넣거나, PDF로 저장해서 첨부해주세요.`;
  return `이 형식은 읽을 수 없습니다. PDF, 이미지(PNG·JPG·WEBP), 텍스트(TXT) 파일만 첨부할 수 있습니다. ${howTo}`;
}

type Kind = 'pdf' | 'image' | 'text' | 'heic' | null;

/**
 * 파일 종류를 판별합니다. 일부 기기·앱(카카오톡, 삼성 내 파일 등)은 file.type 을 비워 두므로
 * 확장자도 함께 봅니다.
 */
export function kindOf(file: { name: string; type: string }): Kind {
  const ext = (file.name.split('.').pop() ?? '').toLowerCase();
  if (file.type === 'application/pdf' || ext === 'pdf') return 'pdf';
  if (/^image\/(png|jpeg|webp)$/.test(file.type) || ['png', 'jpg', 'jpeg', 'webp'].includes(ext)) return 'image';
  if (/^image\/hei[cf]$/.test(file.type) || ext === 'heic' || ext === 'heif') return 'heic';
  if (file.type === 'text/plain' || ext === 'txt') return 'text';
  return null;
}

export async function prepareFile(file: File): Promise<PreparedFile> {
  if (file.size > MAX_FILE_BYTES) {
    throw new Error('파일이 너무 큽니다. 15MB 이하의 파일을 올려주세요.');
  }
  const kind = kindOf(file);
  if (kind === 'pdf') return preparePdf(file);
  if (kind === 'image') return { text: '', images: [await imageFileToJpeg(file)], note: '이미지를 AI가 직접 읽습니다.' };
  if (kind === 'heic') {
    throw new Error('아이폰 사진 형식(HEIC)은 읽을 수 없습니다. 사진을 JPG로 저장하거나(설정 → 카메라 → 포맷 → 호환성 우선), 화면을 캡처한 이미지를 올려주세요.');
  }
  if (kind === 'text') {
    const text = (await readTextFile(file)).replace(/^\uFEFF/, '').trim();
    if (text.length < 10) throw new Error('텍스트 파일의 내용이 너무 짧거나 비어 있습니다.');
    return { text: text.slice(0, MAX_TEXT_CHARS), images: [], note: `텍스트 ${text.length.toLocaleString()}자를 읽었습니다.` };
  }
  throw new Error(unsupportedMessage(file.name));
}

/** pdf.js 가 돌려주는 글자 조각 (필요한 값만) */
export interface PdfTextItem {
  str?: string;
  /** [a, b, c, d, x, y] — x, y 는 조각의 시작 위치 */
  transform?: number[];
  width?: number;
  hasEOL?: boolean;
}

/**
 * 글자 조각을 이어 붙입니다. 조각마다 공백을 끼우면 글자 모양이 바뀌는 곳이나 줄이 끊긴 곳에서
 * 없던 띄어쓰기가 생기므로(AI가 띄어쓰기 오류로 오해), 조각 사이의 실제 간격과 줄바꿈으로 판단합니다.
 * - 같은 줄에서 앞 조각 끝과 다음 조각 시작 사이가 글자 크기의 약 20%를 넘으면 한 칸 띄웁니다.
 * - 줄이 바뀌면 공백이 아니라 줄바꿈(\n)으로 남깁니다. (줄 끝에서 단어가 끊겼는지는 알 수 없으므로 합치지 않음)
 */
export function joinPdfItems(items: PdfTextItem[]): string {
  let out = '';
  let prev: PdfTextItem | null = null;
  let eol = false;
  for (const it of items) {
    const str = it.str ?? '';
    if (prev && str) {
      const t = it.transform;
      const pt = prev.transform;
      const size = Math.abs(pt?.[3] ?? pt?.[0] ?? 0) || Math.abs(t?.[3] ?? t?.[0] ?? 0) || 10;
      const newLine = eol || prev.hasEOL || (t && pt ? Math.abs(t[5] - pt[5]) > size * 0.6 : false);
      if (newLine) {
        if (!out.endsWith('\n')) out += '\n';
      } else if (t && pt && typeof prev.width === 'number') {
        const gap = t[4] - (pt[4] + prev.width);
        if (gap > size * 0.2 && !/\s$/.test(out) && !/^\s/.test(str)) out += ' ';
      }
    }
    if (str) {
      out += str;
      prev = it;
      eol = false;
    } else if (it.hasEOL) {
      eol = true;
    }
  }
  return out;
}

async function preparePdf(file: File): Promise<PreparedFile> {
  const pdfjs = await loadPdfjs();
  let pdf: PDFDocumentProxy;
  try {
    pdf = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  } catch (e) {
    const name = (e as { name?: string } | null)?.name;
    if (name === 'PasswordException') throw new Error('암호가 걸린 PDF입니다. 암호를 해제한 뒤 다시 올리거나 텍스트를 직접 붙여넣어 주세요.');
    if (name === 'InvalidPDFException' || name === 'FormatError') throw new Error('손상되었거나 PDF가 아닌 파일입니다. 파일을 다시 저장해서 올리거나 텍스트를 직접 붙여넣어 주세요.');
    throw new Error(PDF_UNAVAILABLE);
  }

  let text = '';
  try {
    for (let i = 1; i <= pdf.numPages && text.length <= MAX_TEXT_CHARS; i++) {
      const page = await pdf.getPage(i);
      const content = await page.getTextContent();
      text += joinPdfItems(content.items as PdfTextItem[]) + '\n';
    }
  } catch {
    throw new Error(PDF_UNAVAILABLE);
  }
  text = text.replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

  const hasText = text.length >= MIN_PDF_TEXT_CHARS;
  // 글자가 있는 PDF: 쪽수가 적으면(슬라이드 등) 그림·구성도 평가할 수 있게 쪽 이미지를 함께 보냅니다.
  // 쪽수가 많은 문서는 크레딧을 아끼려고 글자만 보냅니다.
  const withPages = !hasText || pdf.numPages <= MAX_PDF_VISUAL_PAGES;
  const pages = hasText ? pdf.numPages : Math.min(pdf.numPages, MAX_PDF_IMAGE_PAGES);
  const images: PreparedImage[] = [];
  if (withPages) {
    try {
      for (let i = 1; i <= pages; i++) {
        const page = await pdf.getPage(i);
        const base = page.getViewport({ scale: 1 });
        const scale = Math.min(2, MAX_IMAGE_SIDE / Math.max(base.width, base.height));
        const viewport = page.getViewport({ scale });
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('canvas');
        await page.render({ canvas, canvasContext: ctx, viewport }).promise;
        images.push({ mimeType: 'image/jpeg', data: canvasToJpegBase64(canvas) });
      }
    } catch {
      // 글자는 이미 읽었으므로 쪽 이미지 변환만 실패하면 글자만으로 진행합니다. (스캔본은 이미지가 전부라 실패)
      if (!hasText) throw new Error(PDF_UNAVAILABLE);
      images.length = 0;
    }
  }
  if (hasText) {
    const chars = `PDF에서 텍스트 ${text.length.toLocaleString()}자를 읽었습니다.`;
    const note = images.length > 0 ? `${chars} 그림·구성도 볼 수 있게 ${images.length}쪽을 이미지로 함께 보냅니다.` : chars;
    return { text: text.slice(0, MAX_TEXT_CHARS), images, note };
  }
  const more = pdf.numPages > pages ? ` (앞 ${pages}쪽만 사용, 전체 ${pdf.numPages}쪽)` : '';
  return { text: '', images, note: `스캔본 PDF로 보여 이미지로 변환해 보냅니다${more}.` };
}

const PDF_UNAVAILABLE =
  '이 기기·브라우저에서는 PDF를 읽지 못했습니다. 화면을 캡처한 이미지(JPG·PNG)로 올리거나 텍스트를 직접 붙여넣어 주세요. (최신 Chrome·Safari에서는 대부분 읽힙니다)';
const IMAGE_UNREADABLE =
  '이미지를 읽을 수 없습니다. 손상되었거나 지원하지 않는 형식일 수 있습니다. JPG나 PNG로 저장해서 다시 올려주세요.';

/** 캔버스를 JPEG(base64)로 바꿉니다. 메모리가 부족하면 일부 브라우저가 빈 값을 돌려주므로 확인합니다. */
function canvasToJpegBase64(canvas: HTMLCanvasElement): string {
  const url = canvas.toDataURL('image/jpeg', 0.85);
  const data = url.split(',')[1] ?? '';
  if (data.length < 100) throw new Error('canvas-empty');
  return data;
}

function renderJpeg(source: CanvasImageSource, width: number, height: number): PreparedImage {
  if (!width || !height) throw new Error(IMAGE_UNREADABLE);
  const ratio = Math.min(1, MAX_IMAGE_SIDE / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * ratio));
  canvas.height = Math.max(1, Math.round(height * ratio));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('이 브라우저에서는 이미지를 처리할 수 없습니다.');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return { mimeType: 'image/jpeg', data: canvasToJpegBase64(canvas) };
}

/**
 * 이미지를 줄여서 JPEG 로 바꿉니다.
 * <img> 로 먼저 읽는 이유: 휴대폰 사진의 회전 정보(EXIF)를 브라우저가 알아서 반영해, 옆으로 누운 사진이 되는 것을 막습니다.
 * 실패하면 createImageBitmap 으로 한 번 더 시도합니다.
 */
async function imageFileToJpeg(file: File): Promise<PreparedImage> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return renderJpeg(img, img.naturalWidth, img.naturalHeight);
  } catch {
    if (typeof createImageBitmap === 'function') {
      try {
        const bitmap = await createImageBitmap(file);
        try {
          return renderJpeg(bitmap, bitmap.width, bitmap.height);
        } finally {
          bitmap.close?.();
        }
      } catch {
        /* 아래의 안내 문구로 */
      }
    }
    throw new Error(IMAGE_UNREADABLE);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export interface AttachedFile {
  id: string;
  name: string;
  prepared: PreparedFile;
}

export interface CombinedSubmission {
  text: string;
  images: PreparedImage[];
  /** 글자 수 상한 때문에 뒤쪽이 잘렸는지 */
  truncated: boolean;
  /** 직접 입력·파일 글자·이미지 중 실제 내용이 하나라도 있는지 (파일 이름표만 있는 경우는 없음으로 봄) */
  hasContent: boolean;
}

const cleanName = (name: string) => name.replace(/[\r\n]+/g, ' ').trim().slice(0, 80);

/**
 * 직접 입력한 글과 여러 첨부 파일을 하나의 제출물로 합칩니다.
 * 파일이 2개 이상이면 AI가 어느 내용이 어느 파일인지 알 수 있게 파일마다 이름표를 붙입니다.
 * (이미지는 첨부한 순서대로 이어 붙으며, 이름표에 몇 장인지 적습니다.)
 * 파일이 1개 이하이면 예전과 똑같이 이름표 없이 이어 붙입니다.
 */
export function combineSubmission(typed: string, files: AttachedFile[]): CombinedSubmission {
  const labeled = files.length >= 2;
  const parts: string[] = [];
  const t = typed.trim();
  if (t) parts.push(labeled ? `[직접 입력한 내용]\n${t}` : t);
  const images: PreparedImage[] = [];
  files.forEach((f, i) => {
    const body = f.prepared.text.trim();
    const n = f.prepared.images.length;
    images.push(...f.prepared.images);
    if (!labeled) {
      if (body) parts.push(body);
      return;
    }
    const head = `[첨부 ${i + 1}: ${cleanName(f.name)}${n > 0 ? ` — 이미지 ${n}장` : ''}]`;
    parts.push(body ? `${head}\n${body}` : head);
  });
  const joined = parts.join('\n\n');
  const hasContent = t.length > 0 || files.some((f) => f.prepared.text.trim().length > 0) || images.length > 0;
  return { text: joined.slice(0, MAX_TEXT_CHARS), images, truncated: joined.length > MAX_TEXT_CHARS, hasContent };
}
