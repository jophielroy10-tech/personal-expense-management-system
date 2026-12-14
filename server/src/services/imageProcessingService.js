import { Jimp, JimpMime } from 'jimp';
import { AppError } from '../middleware/errorMiddleware.js';
import { validateScannerFileInput } from '../validators/scannerValidator.js';

const MAX_DIMENSION_PX = 2200;
const OPTIMIZE_SIZE_THRESHOLD_BYTES = 2.5 * 1024 * 1024;

function readJpegExifOrientation(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 16 || buffer[0] !== 0xff || buffer[1] !== 0xd8) {
    return 1;
  }
  let offset = 2;
  while (offset + 4 < buffer.length) {
    if (buffer[offset] !== 0xff) break;
    const marker = buffer[offset + 1];
    if (marker === 0xda || marker === 0xd9) break;
    const segLen = buffer.readUInt16BE(offset + 2);
    if (segLen < 2) break;
    if (marker === 0xe1 && offset + 12 < buffer.length && buffer.subarray(offset + 4, offset + 10).toString('ascii') === 'Exif\0\0') {
      const tiffStart = offset + 10;
      const littleEndian = buffer.subarray(tiffStart, tiffStart + 2).toString('ascii') === 'II';
      const readU16 = (pos) => (littleEndian ? buffer.readUInt16LE(pos) : buffer.readUInt16BE(pos));
      const readU32 = (pos) => (littleEndian ? buffer.readUInt32LE(pos) : buffer.readUInt32BE(pos));
      if (tiffStart + 8 < buffer.length) {
        const ifdOffset = tiffStart + readU32(tiffStart + 4);
        if (ifdOffset + 2 < buffer.length) {
          const entries = readU16(ifdOffset);
          for (let i = 0; i < entries; i += 1) {
            const entryPos = ifdOffset + 2 + i * 12;
            if (entryPos + 12 <= buffer.length && readU16(entryPos) === 0x0112) {
              const orientation = readU16(entryPos + 8);
              return orientation >= 1 && orientation <= 8 ? orientation : 1;
            }
          }
        }
      }
      break;
    }
    offset += 2 + segLen;
  }
  return 1;
}

function readPngDimensions(buffer) {
  // IHDR chunk starts at byte 8 (4 len + 4 'IHDR' + 4 width + 4 height)
  if (buffer.length < 24 || buffer.subarray(12, 16).toString('ascii') !== 'IHDR') {
    return null;
  }
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  if (width <= 0 || height <= 0 || width > 30000 || height > 30000) {
    return null;
  }
  return { width, height };
}

function readJpegDimensions(buffer) {
  let offset = 2;
  while (offset + 8 < buffer.length) {
    if (buffer[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = buffer[offset + 1];
    // SOF0..SOF3, SOF5..SOF7, SOF9..SOF11, SOF13..SOF15
    if (
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf)
    ) {
      const height = buffer.readUInt16BE(offset + 5);
      const width = buffer.readUInt16BE(offset + 7);
      if (width > 0 && height > 0) {
        return { width, height };
      }
      return null;
    }
    if (marker === 0xd9 || marker === 0xda) break;
    if (marker >= 0xd0 && marker <= 0xd8) {
      offset += 2;
      continue;
    }
    const segLen = buffer.readUInt16BE(offset + 2);
    if (segLen < 2) break;
    offset += 2 + segLen;
  }
  return null;
}

function readWebpDimensions(buffer) {
  if (buffer.length < 30) return null;
  const chunk = buffer.subarray(12, 16).toString('ascii');
  if (chunk === 'VP8X' && buffer.length >= 30) {
    const width = 1 + buffer.readUIntLE(24, 3);
    const height = 1 + buffer.readUIntLE(27, 3);
    return { width, height };
  }
  if (chunk === 'VP8 ' && buffer.length >= 30) {
    const width = buffer.readUInt16LE(26) & 0x3fff;
    const height = buffer.readUInt16LE(28) & 0x3fff;
    if (width > 0 && height > 0) return { width, height };
  }
  if (chunk === 'VP8L' && buffer.length >= 25) {
    const bits = buffer.readUInt32LE(21);
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >> 14) & 0x3fff) + 1;
    return { width, height };
  }
  return { width: 800, height: 600 };
}

function inspectDocumentIntegrity(buffer, mimeType) {
  if (mimeType === 'application/pdf') {
    const pdfText = buffer.subarray(0, Math.min(buffer.length, 4096)).toString('latin1');
    if (!pdfText.includes('%PDF-')) {
      throw new AppError('Corrupted PDF document.', 400, 'UNREADABLE_IMAGE');
    }
    return { width: null, height: null };
  }

  if (mimeType === 'image/png') {
    const dims = readPngDimensions(buffer);
    if (!dims) {
      throw new AppError('Corrupted or unreadable PNG image header.', 400, 'UNREADABLE_IMAGE');
    }
    return dims;
  }

  if (mimeType === 'image/jpeg') {
    const dims = readJpegDimensions(buffer);
    if (!dims) {
      throw new AppError('Corrupted or unreadable JPEG image.', 400, 'UNREADABLE_IMAGE');
    }
    return dims;
  }

  if (mimeType === 'image/webp') {
    const dims = readWebpDimensions(buffer);
    if (!dims || !dims.width || !dims.height) {
      throw new AppError('Corrupted or unreadable WEBP image.', 400, 'UNREADABLE_IMAGE');
    }
    return dims;
  }

  throw new AppError('Unsupported image format.', 400, 'INVALID_IMAGE_FILE');
}

function applyExifOrientationWithJimp(image, orientation) {
  switch (Number(orientation)) {
    case 2:
      return image.flip({ horizontal: true, vertical: false });
    case 3:
      return image.rotate({ deg: 180 });
    case 4:
      return image.flip({ horizontal: false, vertical: true });
    case 5:
      return image.rotate({ deg: 90 }).flip({ horizontal: true, vertical: false });
    case 6:
      return image.rotate({ deg: 90 });
    case 7:
      return image.rotate({ deg: 270 }).flip({ horizontal: true, vertical: false });
    case 8:
      return image.rotate({ deg: 270 });
    default:
      return image;
  }
}

/**
 * Cross-platform (Linux + Windows) image orientation correction & safe resize via pure-JS Jimp.
 */
async function optimizeRasterImagePortable(buffer, mimeType, orientation = 1) {
  if (mimeType !== 'image/png' && mimeType !== 'image/jpeg') {
    return null;
  }

  try {
    const img = await Jimp.read(buffer);
    applyExifOrientationWithJimp(img, orientation);

    const ratio = Math.min(1, MAX_DIMENSION_PX / Math.max(1, img.width), MAX_DIMENSION_PX / Math.max(1, img.height));
    const targetW = Math.max(1, Math.round(img.width * ratio));
    const targetH = Math.max(1, Math.round(img.height * ratio));

    if (targetW < img.width || targetH < img.height) {
      img.resize({ w: targetW, h: targetH });
    }

    const keepPng = mimeType === 'image/png' && buffer.length <= OPTIMIZE_SIZE_THRESHOLD_BYTES;
    const outputMime = keepPng ? JimpMime.png : JimpMime.jpeg;
    const optimizedBuffer = await img.getBuffer(outputMime, keepPng ? undefined : { quality: 92 });

    return {
      buffer: optimizedBuffer,
      mimeType: outputMime,
      width: img.width,
      height: img.height,
      optimized: true,
    };
  } catch {
    // Preserve already-validated buffer if an edge codec cannot be decoded by Jimp
    return null;
  }
}

/**
 * Validates file type, size, true magic signature, EXIF orientation, dimensions, and optimizes large images portably.
 */
export async function validateAndPrepareDocument({ buffer, mimeType = '', filename = '' }) {
  const { detectedMime, safeFilename, sizeBytes } = validateScannerFileInput({
    buffer,
    declaredMimeType: mimeType,
    filename,
  });

  const dims = inspectDocumentIntegrity(buffer, detectedMime);
  const orientation = detectedMime === 'image/jpeg' ? readJpegExifOrientation(buffer) : 1;

  let finalBuffer = buffer;
  let finalMime = detectedMime;
  let width = dims.width;
  let height = dims.height;
  let optimized = false;

  const needsProcess =
    detectedMime !== 'application/pdf' &&
    detectedMime !== 'image/webp' &&
    (orientation > 1 ||
      (width && width > MAX_DIMENSION_PX) ||
      (height && height > MAX_DIMENSION_PX) ||
      sizeBytes > OPTIMIZE_SIZE_THRESHOLD_BYTES);

  if (needsProcess) {
    const res = await optimizeRasterImagePortable(buffer, detectedMime, orientation);
    if (
      res &&
      (orientation > 1 ||
        res.buffer.length < finalBuffer.length ||
        width > MAX_DIMENSION_PX ||
        height > MAX_DIMENSION_PX)
    ) {
      finalBuffer = res.buffer;
      finalMime = res.mimeType;
      width = res.width;
      height = res.height;
      optimized = true;
    }
  }

  return {
    buffer: finalBuffer,
    mimeType: finalMime,
    originalMimeType: detectedMime,
    originalFilename: safeFilename,
    originalSizeBytes: sizeBytes,
    optimizedSizeBytes: finalBuffer.length,
    width,
    height,
    orientationCorrected: orientation > 1,
    optimized,
  };
}
