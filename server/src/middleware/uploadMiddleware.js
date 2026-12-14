import express from 'express';
import { AppError } from '../middleware/errorMiddleware.js';

const MAX_MULTIPART_BODY_BYTES = 11 * 1024 * 1024; // 11 MB raw envelope limit for 10 MB file

const rawBinaryMiddleware = express.raw({
  type: ['image/*', 'application/pdf', 'application/octet-stream'],
  limit: '11mb',
});

function parseMultipartBuffer(rawBuffer, boundary) {
  const boundaryDelimiter = Buffer.from(`--${boundary}`, 'latin1');
  const crlf = Buffer.from('\r\n', 'latin1');
  const doubleCrlf = Buffer.from('\r\n\r\n', 'latin1');

  const files = [];
  const fields = {};

  let pos = rawBuffer.indexOf(boundaryDelimiter);
  while (pos !== -1) {
    let partStart = pos + boundaryDelimiter.length;
    // Closing boundary "--<boundary>--"
    if (rawBuffer.subarray(partStart, partStart + 2).toString('latin1') === '--') {
      break;
    }
    if (rawBuffer.subarray(partStart, partStart + 2).equals(crlf)) {
      partStart += 2;
    }

    const headerEnd = rawBuffer.indexOf(doubleCrlf, partStart);
    if (headerEnd === -1) break;

    const headerText = rawBuffer.subarray(partStart, headerEnd).toString('utf8');
    const bodyStart = headerEnd + 4;
    const nextBoundary = rawBuffer.indexOf(boundaryDelimiter, bodyStart);
    if (nextBoundary === -1) break;

    // Trim trailing CRLF before next boundary
    let bodyEnd = nextBoundary;
    if (bodyEnd >= bodyStart + 2 && rawBuffer.subarray(bodyEnd - 2, bodyEnd).equals(crlf)) {
      bodyEnd -= 2;
    }

    const partBody = rawBuffer.subarray(bodyStart, bodyEnd);
    const nameMatch = headerText.match(/name="([^"]+)"/i);
    const filenameMatch = headerText.match(/filename="([^"]*)"/i);
    const ctMatch = headerText.match(/^content-type:\s*([^\r\n;]+)/im);

    const fieldName = nameMatch?.[1] || 'file';
    if (filenameMatch) {
      files.push({
        fieldName,
        originalFilename: filenameMatch[1] || 'receipt',
        mimeType: ctMatch?.[1]?.trim().toLowerCase() || 'application/octet-stream',
        buffer: Buffer.from(partBody),
      });
    } else {
      fields[fieldName] = partBody.toString('utf8').trim();
    }

    pos = nextBoundary;
  }

  return { files, fields };
}

/**
 * Supports multipart/form-data uploads cleanly alongside raw binary and JSON base64 uploads.
 */
export function parseScannerUpload(req, res, next) {
  const contentType = String(req.get('content-type') || '');

  if (/^multipart\/form-data/i.test(contentType)) {
    const boundaryMatch = contentType.match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
    const boundary = boundaryMatch?.[1] || boundaryMatch?.[2];
    if (!boundary) {
      return next(new AppError('Malformed multipart upload boundary.', 400, 'INVALID_UPLOAD_BODY'));
    }

    const chunks = [];
    let totalBytes = 0;
    let aborted = false;

    req.on('data', (chunk) => {
      if (aborted) return;
      totalBytes += chunk.length;
      if (totalBytes > MAX_MULTIPART_BODY_BYTES) {
        aborted = true;
        req.pause();
        return next(
          new AppError(
            'Uploaded file exceeds the 10 MB size limit.',
            413,
            'FILE_TOO_LARGE'
          )
        );
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (aborted) return;
      try {
        const combined = Buffer.concat(chunks);
        const parsed = parseMultipartBuffer(combined, boundary);
        req.uploadedFile =
          parsed.files.find((f) => ['receipt', 'image', 'file'].includes(f.fieldName)) ||
          parsed.files[0] ||
          null;
        req.uploadFields = parsed.fields;
        return next();
      } catch {
        return next(
          new AppError('Unable to parse multipart file upload.', 400, 'INVALID_UPLOAD_BODY')
        );
      }
    });

    req.on('error', next);
    return undefined;
  }

  return rawBinaryMiddleware(req, res, (err) => {
    if (err?.type === 'entity.too.large' || err?.status === 413) {
      return res.status(413).json({
        success: false,
        error: {
          code: 'FILE_TOO_LARGE',
          message: 'Uploaded file exceeds the 10 MB size limit.',
        },
      });
    }
    return next(err);
  });
}
