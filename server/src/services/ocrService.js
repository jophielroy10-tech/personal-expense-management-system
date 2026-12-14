import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import zlib from 'node:zlib';
import { Jimp, JimpMime } from 'jimp';
import { createWorker } from 'tesseract.js';
import { redactSensitiveFinancialStrings } from '../validators/scannerValidator.js';

const execFileAsync = promisify(execFile);

let customOcrHandler = null;
let forcePortableOcrOnly = false;

export function setCustomOcrHandler(handler) {
  customOcrHandler = handler;
}

export function setPortableOcrOnlyModeForTest(enabled) {
  forcePortableOcrOnly = Boolean(enabled);
}

function extractTextFromPdfBuffer(buffer) {
  const raw = buffer.toString('latin1');
  const chunks = [];

  const streamRe = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match;
  while ((match = streamRe.exec(raw)) !== null) {
    const slice = Buffer.from(match[1], 'latin1');
    try {
      const inflated = zlib.inflateSync(slice).toString('latin1');
      chunks.push(inflated);
    } catch {
      chunks.push(match[1]);
    }
  }

  const haystack = chunks.length > 0 ? chunks.join('\n') : raw;
  const extracted = [];
  const tjRe = /\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*Tj/g;
  let tjMatch;
  while ((tjMatch = tjRe.exec(haystack)) !== null) {
    extracted.push(tjMatch[1].replace(/\\([()\\])/g, '$1'));
  }

  const tjArrayRe = /\[([\s\S]*?)\]\s*TJ/g;
  let arrMatch;
  while ((arrMatch = tjArrayRe.exec(haystack)) !== null) {
    const inner = arrMatch[1];
    const parts = [];
    const innerStrRe = /\(([^()\\]*(?:\\.[^()\\]*)*)\)/g;
    let pMatch;
    while ((pMatch = innerStrRe.exec(inner)) !== null) {
      parts.push(pMatch[1].replace(/\\([()\\])/g, '$1'));
    }
    if (parts.length > 0) extracted.push(parts.join(''));
  }

  return extracted.join('\n').trim();
}

function mergeOcrPassOutputs(passMap) {
  const orderedKeys = ['rupeeMasked', 'clean', 'contrast', 'hero'];
  const primaryLines = String(passMap.rupeeMasked || passMap.clean || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const seenNormalized = new Set(primaryLines.map((l) => l.toLowerCase().replace(/\s+/g, ' ')));
  const merged = [...primaryLines];

  for (const key of orderedKeys.slice(1)) {
    const extraLines = String(passMap[key] || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    for (const line of extraLines) {
      const norm = line.toLowerCase().replace(/\s+/g, ' ');
      if (!seenNormalized.has(norm)) {
        seenNormalized.add(norm);
        merged.push(line);
      }
    }
  }

  return merged.join('\n').trim();
}

async function runWindowsWinRtOcr(buffer, mimeType) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pfm-winrt-ocr-'));
  const ext =
    mimeType === 'image/png'
      ? 'png'
      : mimeType === 'image/webp'
        ? 'webp'
        : mimeType === 'application/pdf'
          ? 'pdf'
          : 'jpg';
  const inputPath = path.join(tmpDir, `doc.${ext}`);
  const cleanPassPath = path.join(tmpDir, 'pass_clean.png');
  const contrastPassPath = path.join(tmpDir, 'pass_contrast.png');
  const rupeeMaskedPassPath = path.join(tmpDir, 'pass_rupee_masked.png');
  const heroPassPath = path.join(tmpDir, 'pass_hero.png');
  const rupeeBoxesPath = path.join(tmpDir, 'rupee_boxes.json');

  try {
    fs.writeFileSync(inputPath, buffer);

    const combinedScriptPath = path.join(tmpDir, 'prep_and_ocr.ps1');
    const combinedScript = `
      param($in, $mode, $cleanOut, $contrastOut, $rupeeOut, $heroOut, $boxesOut)
      [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
      $isPdf = $mode -eq 'pdf'
      $canPrepImage = (-not $isPdf) -and ($mode -eq 'png' -or $mode -eq 'jpg')
      $passList = New-Object System.Collections.Generic.List[string]
      $rupeeBoxes = @()

      if ($canPrepImage) {
        try {
          Add-Type -AssemblyName System.Drawing
          $csCode = @"
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

public class PfmOcrPreprocessor {
  public struct Box {
    public int x, y, w, h;
  }

  private static Bitmap TransformBitmap(Image src, int dstW, int dstH, Rectangle srcRect, float[][] matrix) {
    var bmp = new Bitmap(dstW, dstH, PixelFormat.Format32bppArgb);
    using (var g = Graphics.FromImage(bmp)) {
      g.InterpolationMode = InterpolationMode.HighQualityBicubic;
      g.SmoothingMode = SmoothingMode.HighQuality;
      g.PixelOffsetMode = PixelOffsetMode.HighQuality;
      g.CompositingQuality = CompositingQuality.HighQuality;
      using (var attrs = new ImageAttributes()) {
        attrs.SetWrapMode(WrapMode.TileFlipXY);
        if (matrix != null) {
          attrs.SetColorMatrix(new ColorMatrix(matrix));
        }
        g.DrawImage(src, new Rectangle(0, 0, dstW, dstH), srcRect.X, srcRect.Y, srcRect.Width, srcRect.Height, GraphicsUnit.Pixel, attrs);
      }
    }
    return bmp;
  }

  private static bool IsRupeeGlyph(bool[] ink, int strideW, Box b) {
    if (b.h < 14 || b.w < 7) return false;
    double aspect = (double)b.w / b.h;
    if (aspect < 0.34 || aspect > 1.15) return false;

    double[] rowFill = new double[b.h];
    for (int r = 0; r < b.h; r++) {
      int cnt = 0;
      int rowBase = (b.y + r) * strideW + b.x;
      for (int c = 0; c < b.w; c++) {
        if (ink[rowBase + c]) cnt++;
      }
      rowFill[r] = (double)cnt / b.w;
    }

    int topEnd = Math.Max(3, (int)(b.h * 0.30));
    double bar1Max = 0;
    int bar1Row = 0;
    for (int r = 0; r < topEnd; r++) {
      if (rowFill[r] > bar1Max) { bar1Max = rowFill[r]; bar1Row = r; }
    }
    if (bar1Max < 0.56) return false;

    // Walk past the thickness of bar1 to find the genuine valley between bar1 and bar2
    int rCursor = bar1Row + 1;
    int midLimit = Math.Max(rCursor + 3, (int)(b.h * 0.56));
    while (rCursor < midLimit && rowFill[rCursor] >= 0.52) {
      rCursor++;
    }

    double gapBetween = 1.0;
    int bar2Row = -1;
    double bar2Max = 0;
    for (int r = rCursor; r < midLimit && r < b.h; r++) {
      if (rowFill[r] < 0.50) {
        if (bar2Row < 0 && rowFill[r] < gapBetween) {
          gapBetween = rowFill[r];
        }
      } else {
        if (gapBetween <= 0.48 && rowFill[r] > bar2Max) {
          bar2Max = rowFill[r];
          bar2Row = r;
        }
      }
    }
    if (gapBetween > 0.48 || bar2Row < 0 || bar2Max < 0.50) return false;

    // Walk past the thickness of bar2 to find the genuine gap below bar2
    int rAfterBar2 = bar2Row + 1;
    int belowEnd = Math.Min(b.h - 2, Math.Max(rAfterBar2 + 3, (int)(b.h * 0.72)));
    while (rAfterBar2 <= belowEnd && rowFill[rAfterBar2] >= 0.52) {
      rAfterBar2++;
    }
    double gapBelow = 1.0;
    for (int r = rAfterBar2; r <= belowEnd; r++) {
      if (rowFill[r] < gapBelow) gapBelow = rowFill[r];
    }
    if (gapBelow > 0.52) return false;

    int botStart = (int)(b.h * 0.68);
    int leftCols = Math.Max(1, (int)(b.w * 0.24));
    int botLeftInk = 0;
    int botLeftTotal = 0;
    int botRightInk = 0;
    int botFootRightInk = 0;
    double botMaxFill = 0;
    int footStart = (int)(b.h * 0.80);
    for (int r = botStart; r < b.h; r++) {
      if (rowFill[r] > botMaxFill) botMaxFill = rowFill[r];
      int rowBase = (b.y + r) * strideW + b.x;
      for (int c = 0; c < leftCols; c++) {
        botLeftTotal++;
        if (ink[rowBase + c]) botLeftInk++;
      }
      for (int c = Math.Max(1, (int)(b.w * 0.42)); c < b.w; c++) {
        if (ink[rowBase + c]) {
          botRightInk++;
          if (r >= footStart && c >= (int)(b.w * 0.55)) {
            botFootRightInk++;
          }
        }
      }
    }
    if (botLeftTotal > 0 && ((double)botLeftInk / botLeftTotal) > 0.16) return false;
    if (botMaxFill > 0.58) return false;
    if (botRightInk < 2 || botFootRightInk < 2) return false;

    // Require BOTH upper bars to actually span into the right quarter of the glyph (eliminates lowercase 'f')
    int rightSpanCol = Math.Max(1, (int)(b.w * 0.72));
    bool bar1ReachesRight = false;
    bool bar2ReachesRight = false;
    for (int c = rightSpanCol; c < b.w; c++) {
      if (ink[(b.y + bar1Row) * strideW + b.x + c]) bar1ReachesRight = true;
      if (ink[(b.y + bar2Row) * strideW + b.x + c]) bar2ReachesRight = true;
    }
    if (!bar1ReachesRight || !bar2ReachesRight) return false;

    return true;
  }

  public static string PreparePasses(string inPath, string cleanOut, string contrastOut, string rupeeOut, string heroOut) {
    using (var src = Image.FromFile(inPath)) {
      double sumLum = 0, minLum = 255, maxLum = 0;
      using (var thumb = new Bitmap(32, 32)) {
        using (var tg = Graphics.FromImage(thumb)) tg.DrawImage(src, 0, 0, 32, 32);
        for (int y = 0; y < 32; y++) {
          for (int x = 0; x < 32; x++) {
            var px = thumb.GetPixel(x, y);
            double lum = 0.299 * px.R + 0.587 * px.G + 0.114 * px.B;
            sumLum += lum;
            if (lum < minLum) minLum = lum;
            if (lum > maxLum) maxLum = lum;
          }
        }
      }
      double avgLum = sumLum / 1024.0;
      bool isDark = avgLum < 108.0;

      double scale = 1.0;
      if (src.Width < 1400 || src.Height < 900) {
        scale = Math.Min(3.0, Math.Max(1.6, 1600.0 / Math.Max(1, src.Width)));
      }
      int w = Math.Min(2800, Math.Max(1, (int)Math.Round(src.Width * scale)));
      int h = Math.Min(3600, Math.Max(1, (int)Math.Round(src.Height * scale)));
      var fullRect = new Rectangle(0, 0, src.Width, src.Height);

      float[][] invertGray = new float[][] {
        new float[] {-0.299f, -0.299f, -0.299f, 0, 0},
        new float[] {-0.587f, -0.587f, -0.587f, 0, 0},
        new float[] {-0.114f, -0.114f, -0.114f, 0, 0},
        new float[] {0, 0, 0, 1, 0},
        new float[] {1, 1, 1, 0, 1}
      };
      using (var cleanBmp = TransformBitmap(src, w, h, fullRect, isDark ? invertGray : null)) {
        cleanBmp.Save(cleanOut, ImageFormat.Png);
      }

      double range = Math.Max(35.0, maxLum - minLum);
      float gain = (float)Math.Min(3.2, 235.0 / range);
      float bias = isDark
        ? (float)Math.Min(1.2, (maxLum / 255.0) * gain + 0.04)
        : (float)Math.Max(-0.8, -(minLum / 255.0) * gain + 0.03);
      float sign = isDark ? -1f : 1f;
      float[][] contrastMatrix = new float[][] {
        new float[] {sign * 0.299f * gain, sign * 0.299f * gain, sign * 0.299f * gain, 0, 0},
        new float[] {sign * 0.587f * gain, sign * 0.587f * gain, sign * 0.587f * gain, 0, 0},
        new float[] {sign * 0.114f * gain, sign * 0.114f * gain, sign * 0.114f * gain, 0, 0},
        new float[] {0, 0, 0, 1, 0},
        new float[] {bias, bias, bias, 0, 1}
      };

      var detectedBoxes = new List<Box>();
      using (var contrastBmp = TransformBitmap(src, w, h, fullRect, contrastMatrix)) {
        contrastBmp.Save(contrastOut, ImageFormat.Png);

        var rect = new Rectangle(0, 0, w, h);
        var bd = contrastBmp.LockBits(rect, ImageLockMode.ReadWrite, PixelFormat.Format32bppArgb);
        try {
          int byteCount = Math.Abs(bd.Stride) * h;
          byte[] pixels = new byte[byteCount];
          Marshal.Copy(bd.Scan0, pixels, 0, byteCount);

          bool[] ink = new bool[w * h];
          for (int y = 0; y < h; y++) {
            int rowOff = y * bd.Stride;
            for (int x = 0; x < w; x++) {
              int idx = rowOff + x * 4;
              int lum = (pixels[idx + 2] * 30 + pixels[idx + 1] * 59 + pixels[idx] * 11) / 100;
              ink[y * w + x] = lum < 168;
            }
          }

          bool[] visited = new bool[w * h];
          var comps = new List<Box>();
          var qx = new int[w * h];
          var qy = new int[w * h];

          for (int y = 0; y < h; y++) {
            for (int x = 0; x < w; x++) {
              int start = y * w + x;
              if (!ink[start] || visited[start]) continue;
              visited[start] = true;
              int head = 0, tail = 0;
              qx[tail] = x; qy[tail] = y; tail++;
              int minX = x, maxX = x, minY = y, maxY = y;

              while (head < tail) {
                int cx = qx[head]; int cy = qy[head]; head++;
                if (cx < minX) minX = cx; if (cx > maxX) maxX = cx;
                if (cy < minY) minY = cy; if (cy > maxY) maxY = cy;
                for (int dy = -1; dy <= 1; dy++) {
                  int ny = cy + dy;
                  if (ny < 0 || ny >= h) continue;
                  for (int dx = -1; dx <= 1; dx++) {
                    int nx = cx + dx;
                    if (nx < 0 || nx >= w) continue;
                    int nIdx = ny * w + nx;
                    if (ink[nIdx] && !visited[nIdx]) {
                      visited[nIdx] = true;
                      qx[tail] = nx; qy[tail] = ny; tail++;
                    }
                  }
                }
              }

              int cw = maxX - minX + 1;
              int ch = maxY - minY + 1;
              if (cw >= 3 && ch >= 5 && cw < w * 0.4 && ch < h * 0.4) {
                comps.Add(new Box { x = minX, y = minY, w = cw, h = ch });
              }
            }
          }

          foreach (var c in comps) {
            if (!IsRupeeGlyph(ink, w, c)) continue;
            bool hasRightNeighbor = false;
            int maxGap = Math.Max(8, (int)(c.h * 1.45));
            foreach (var n in comps) {
              if (n.x > c.x + c.w - 2 && n.x <= c.x + c.w + maxGap) {
                int overlapTop = Math.Max(c.y - 3, n.y);
                int overlapBot = Math.Min(c.y + c.h + 3, n.y + n.h);
                if (overlapBot > overlapTop && n.h >= c.h * 0.5) {
                  hasRightNeighbor = true;
                  break;
                }
              }
            }
            if (!hasRightNeighbor) continue;

            detectedBoxes.Add(c);
            int py0 = Math.Max(0, c.y);
            int py1 = Math.Min(h - 1, c.y + c.h - 1);
            int px0 = Math.Max(0, c.x);
            int px1 = Math.Min(w - 1, c.x + c.w - 1);
            for (int y = py0; y <= py1; y++) {
              int rowOff = y * bd.Stride;
              for (int x = px0; x <= px1; x++) {
                int idx = rowOff + x * 4;
                pixels[idx] = 255;
                pixels[idx + 1] = 255;
                pixels[idx + 2] = 255;
                pixels[idx + 3] = 255;
              }
            }
          }

          Marshal.Copy(pixels, 0, bd.Scan0, byteCount);
        } finally {
          contrastBmp.UnlockBits(bd);
        }

        if (detectedBoxes.Count > 0) {
          contrastBmp.Save(rupeeOut, ImageFormat.Png);
        }
      }

      if (src.Height >= 220 && src.Width >= 160) {
        int cropH = Math.Max(120, (int)Math.Round(src.Height * 0.62));
        var heroRect = new Rectangle(0, 0, src.Width, cropH);
        double hs = Math.Min(3.2, Math.Max(1.6, 1700.0 / Math.Max(1, src.Width)));
        int hw = Math.Min(2800, (int)Math.Round(src.Width * hs));
        int hh = Math.Min(2400, (int)Math.Round(cropH * hs));
        using (var heroBmp = TransformBitmap(src, hw, hh, heroRect, contrastMatrix)) {
          heroBmp.Save(heroOut, ImageFormat.Png);
        }
      }

      var sb = new System.Text.StringBuilder("[");
      for (int i = 0; i < detectedBoxes.Count; i++) {
        var b = detectedBoxes[i];
        if (i > 0) sb.Append(",");
        sb.Append("{\\"x\\":").Append(b.x).Append(",\\"y\\":").Append(b.y).Append(",\\"w\\":").Append(b.w).Append(",\\"h\\":").Append(b.h).Append("}");
      }
      sb.Append("]");
      return sb.ToString();
    }
  }
}
"@
          Add-Type -TypeDefinition $csCode -ReferencedAssemblies System.Drawing
          $jsonBoxes = [PfmOcrPreprocessor]::PreparePasses($in, $cleanOut, $contrastOut, $rupeeOut, $heroOut)
          if ($jsonBoxes -and $jsonBoxes -ne '[]') {
            $rupeeBoxes = ConvertFrom-Json $jsonBoxes
          }
          if (Test-Path $rupeeOut) { $passList.Add("rupeeMasked|$rupeeOut") }
          if (Test-Path $cleanOut) { $passList.Add("clean|$cleanOut") }
          if (Test-Path $contrastOut) { $passList.Add("contrast|$contrastOut") }
          if (Test-Path $heroOut) { $passList.Add("hero|$heroOut") }
        } catch {}
      }

      if ($passList.Count -eq 0) {
        $passList.Add("clean|$in")
      }

      Add-Type -AssemblyName System.Runtime.WindowsRuntime
      $asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
        $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1'
      })[0]
      function Await($op, $type) {
        $net = $asTaskGeneric.MakeGenericMethod($type)
        $t = $net.Invoke($null, @($op))
        $t.Wait(-1) | Out-Null
        return $t.Result
      }
      $null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType=WindowsRuntime]
      $null = [Windows.Media.Ocr.OcrEngine, Windows.Media.Ocr, ContentType=WindowsRuntime]
      $eng = $null
      try {
        $inLang = New-Object Windows.Globalization.Language('en-IN')
        if ([Windows.Media.Ocr.OcrEngine]::IsLanguageSupported($inLang)) {
          $eng = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($inLang)
        }
      } catch {}
      if ($null -eq $eng) {
        $eng = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
      }
      if ($null -eq $eng) {
        $enLang = New-Object Windows.Globalization.Language('en-US')
        $eng = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($enLang)
      }

      foreach ($entry in $passList) {
        $parts = $entry -split '\\|', 2
        $passKey = $parts[0]
        $filePath = $parts[1]
        if (-not (Test-Path $filePath)) { continue }
        $fs = [System.IO.File]::OpenRead($filePath)
        try {
          $ras = [System.IO.WindowsRuntimeStreamExtensions]::AsRandomAccessStream($fs)
          if ($isPdf) {
            $null = [Windows.Data.Pdf.PdfDocument, Windows.Data.Pdf, ContentType=WindowsRuntime]
            $pdfDoc = Await ([Windows.Data.Pdf.PdfDocument]::LoadFromStreamAsync($ras)) ([Windows.Data.Pdf.PdfDocument])
            $page = $pdfDoc.GetPage(0)
            $mem = New-Object Windows.Storage.Streams.InMemoryRandomAccessStream
            $action = $page.RenderToStreamAsync($mem)
            $asTaskAction = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
              $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction'
            })[0]
            $tAction = $asTaskAction.Invoke($null, @($action))
            $tAction.Wait(-1) | Out-Null
            $mem.Seek(0)
            $dec = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($mem)) ([Windows.Graphics.Imaging.BitmapDecoder])
            $mem.Dispose()
          } else {
            $dec = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($ras)) ([Windows.Graphics.Imaging.BitmapDecoder])
          }
          $sbmp = Await ($dec.GetSoftwareBitmapAsync([Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8, [Windows.Graphics.Imaging.BitmapAlphaMode]::Premultiplied)) ([Windows.Graphics.Imaging.SoftwareBitmap])
          $res = Await ($eng.RecognizeAsync($sbmp)) ([Windows.Media.Ocr.OcrResult])
          Write-Output ("===PASS:" + $passKey + "===")
          foreach ($line in $res.Lines) {
            if ($passKey -eq 'rupeeMasked' -and $rupeeBoxes.Count -gt 0) {
              $wordTokens = @()
              foreach ($w in $line.Words) {
                $rect = $w.BoundingRect
                $wordTxt = $w.Text
                $matchedRupee = $false
                foreach ($rb in $rupeeBoxes) {
                  $boxRight = [double]$rb.x + [double]$rb.w
                  $dx = [double]$rect.X - $boxRight
                  $vTop = [Math]::Max([double]$rb.y - 4.0, [double]$rect.Y)
                  $vBot = [Math]::Min([double]$rb.y + [double]$rb.h + 4.0, [double]$rect.Y + [double]$rect.Height)
                  if ($vBot -gt $vTop -and $dx -ge -4.0 -and $dx -le ([Math]::Max(18.0, [double]$rb.h * 2.0))) {
                    if ($wordTxt -match '^[-–—]?([0-9][0-9,]*(?:\\.[0-9]+)?)$') {
                      $wordTxt = $Matches[1]
                      $matchedRupee = $true
                      break
                    }
                  }
                }
                if ($matchedRupee) { $wordTokens += (([string][char]0x20B9) + $wordTxt) } else { $wordTokens += $wordTxt }
              }
              Write-Output ($wordTokens -join ' ')
            } else {
              Write-Output $line.Text
            }
          }
          $ras.Dispose()
        } finally {
          $fs.Dispose()
        }
      }
    `;
    fs.writeFileSync(combinedScriptPath, `\uFEFF${combinedScript}`, 'utf8');

    const modeArg = mimeType === 'application/pdf' ? 'pdf' : mimeType === 'image/png' ? 'png' : mimeType === 'image/jpeg' ? 'jpg' : 'webp';
    const { stdout } = await execFileAsync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        combinedScriptPath,
        inputPath,
        modeArg,
        cleanPassPath,
        contrastPassPath,
        rupeeMaskedPassPath,
        heroPassPath,
        rupeeBoxesPath,
      ],
      { timeout: 30000 }
    );

    const passMap = { rupeeMasked: '', clean: '', contrast: '', hero: '' };
    let currentKey = 'clean';
    for (const rawLine of String(stdout || '').split(/\r?\n/)) {
      const markerMatch = rawLine.match(/^===PASS:(rupeeMasked|clean|contrast|hero)===$/);
      if (markerMatch) {
        currentKey = markerMatch[1];
        continue;
      }
      passMap[currentKey] += `${rawLine}\n`;
    }

    return mergeOcrPassOutputs(passMap);
  } catch {
    return '';
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function isRupeeGlyphRgba(ink, strideW, b) {
  if (b.h < 14 || b.w < 7) return false;
  const aspect = b.w / b.h;
  if (aspect < 0.34 || aspect > 1.15) return false;

  const rowFill = new Float64Array(b.h);
  for (let r = 0; r < b.h; r += 1) {
    let cnt = 0;
    const rowBase = (b.y + r) * strideW + b.x;
    for (let c = 0; c < b.w; c += 1) {
      if (ink[rowBase + c]) cnt += 1;
    }
    rowFill[r] = cnt / b.w;
  }

  const topEnd = Math.max(3, Math.floor(b.h * 0.3));
  let bar1Max = 0;
  let bar1Row = 0;
  for (let r = 0; r < topEnd; r += 1) {
    if (rowFill[r] > bar1Max) {
      bar1Max = rowFill[r];
      bar1Row = r;
    }
  }
  if (bar1Max < 0.56) return false;

  let rCursor = bar1Row + 1;
  const midLimit = Math.max(rCursor + 3, Math.floor(b.h * 0.56));
  while (rCursor < midLimit && rowFill[rCursor] >= 0.52) {
    rCursor += 1;
  }

  let gapBetween = 1.0;
  let bar2Row = -1;
  let bar2Max = 0;
  for (let r = rCursor; r < midLimit && r < b.h; r += 1) {
    if (rowFill[r] < 0.5) {
      if (bar2Row < 0 && rowFill[r] < gapBetween) {
        gapBetween = rowFill[r];
      }
    } else if (gapBetween <= 0.48 && rowFill[r] > bar2Max) {
      bar2Max = rowFill[r];
      bar2Row = r;
    }
  }
  if (gapBetween > 0.48 || bar2Row < 0 || bar2Max < 0.5) return false;

  let rAfterBar2 = bar2Row + 1;
  const belowEnd = Math.min(b.h - 2, Math.max(rAfterBar2 + 3, Math.floor(b.h * 0.72)));
  while (rAfterBar2 <= belowEnd && rowFill[rAfterBar2] >= 0.52) {
    rAfterBar2 += 1;
  }
  let gapBelow = 1.0;
  for (let r = rAfterBar2; r <= belowEnd; r += 1) {
    if (rowFill[r] < gapBelow) gapBelow = rowFill[r];
  }
  if (gapBelow > 0.52) return false;

  const botStart = Math.floor(b.h * 0.68);
  const leftCols = Math.max(1, Math.floor(b.w * 0.24));
  let botLeftInk = 0;
  let botLeftTotal = 0;
  let botRightInk = 0;
  let botFootRightInk = 0;
  let botMaxFill = 0;
  const footStart = Math.floor(b.h * 0.8);

  for (let r = botStart; r < b.h; r += 1) {
    if (rowFill[r] > botMaxFill) botMaxFill = rowFill[r];
    const rowBase = (b.y + r) * strideW + b.x;
    for (let c = 0; c < leftCols; c += 1) {
      botLeftTotal += 1;
      if (ink[rowBase + c]) botLeftInk += 1;
    }
    for (let c = Math.max(1, Math.floor(b.w * 0.42)); c < b.w; c += 1) {
      if (ink[rowBase + c]) {
        botRightInk += 1;
        if (r >= footStart && c >= Math.floor(b.w * 0.55)) {
          botFootRightInk += 1;
        }
      }
    }
  }
  if (botLeftTotal > 0 && botLeftInk / botLeftTotal > 0.16) return false;
  if (botMaxFill > 0.58) return false;
  if (botRightInk < 2 || botFootRightInk < 2) return false;

  const rightSpanCol = Math.max(1, Math.floor(b.w * 0.72));
  let bar1ReachesRight = false;
  let bar2ReachesRight = false;
  for (let c = rightSpanCol; c < b.w; c += 1) {
    if (ink[(b.y + bar1Row) * strideW + b.x + c]) bar1ReachesRight = true;
    if (ink[(b.y + bar2Row) * strideW + b.x + c]) bar2ReachesRight = true;
  }
  return bar1ReachesRight && bar2ReachesRight;
}

function detectAndMaskRupeeGlyphsInJimp(image) {
  const w = image.width;
  const h = image.height;
  const data = image.bitmap.data;
  const ink = new Uint8Array(w * h);
  for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
    const lum = (data[i] * 30 + data[i + 1] * 59 + data[i + 2] * 11) / 100;
    ink[p] = lum < 168 ? 1 : 0;
  }

  const visited = new Uint8Array(w * h);
  const qx = new Int32Array(w * h);
  const qy = new Int32Array(w * h);
  const comps = [];

  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const start = y * w + x;
      if (!ink[start] || visited[start]) continue;
      visited[start] = 1;
      let head = 0;
      let tail = 0;
      qx[tail] = x;
      qy[tail] = y;
      tail += 1;
      let minX = x;
      let maxX = x;
      let minY = y;
      let maxY = y;

      while (head < tail) {
        const cx = qx[head];
        const cy = qy[head];
        head += 1;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        for (let dy = -1; dy <= 1; dy += 1) {
          const ny = cy + dy;
          if (ny < 0 || ny >= h) continue;
          for (let dx = -1; dx <= 1; dx += 1) {
            const nx = cx + dx;
            if (nx < 0 || nx >= w) continue;
            const nIdx = ny * w + nx;
            if (ink[nIdx] && !visited[nIdx]) {
              visited[nIdx] = 1;
              qx[tail] = nx;
              qy[tail] = ny;
              tail += 1;
            }
          }
        }
      }

      const cw = maxX - minX + 1;
      const ch = maxY - minY + 1;
      if (cw >= 3 && ch >= 5 && cw < w * 0.4 && ch < h * 0.4) {
        comps.push({ x: minX, y: minY, w: cw, h: ch });
      }
    }
  }

  const detectedBoxes = [];
  for (const c of comps) {
    if (!isRupeeGlyphRgba(ink, w, c)) continue;
    const maxGap = Math.max(8, Math.floor(c.h * 1.45));
    const hasRightNeighbor = comps.some((n) => {
      if (n.x > c.x + c.w - 2 && n.x <= c.x + c.w + maxGap) {
        const overlapTop = Math.max(c.y - 3, n.y);
        const overlapBot = Math.min(c.y + c.h + 3, n.y + n.h);
        return overlapBot > overlapTop && n.h >= c.h * 0.5;
      }
      return false;
    });
    if (!hasRightNeighbor) continue;

    detectedBoxes.push(c);
    for (let py = c.y; py < c.y + c.h && py < h; py += 1) {
      for (let px = c.x; px < c.x + c.w && px < w; px += 1) {
        const idx = (py * w + px) * 4;
        data[idx] = 255;
        data[idx + 1] = 255;
        data[idx + 2] = 255;
        data[idx + 3] = 255;
      }
    }
  }

  return detectedBoxes;
}

const TESSERACT_ENG_TRAINEDDATA_URL =
  'https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz';

/**
 * Ensure English LSTM traineddata exists locally in cacheDir before spawning
 * tesseract.js worker threads (prevents worker thread leaks when offline).
 */
async function ensureEnglishTrainedDataCached(cacheDir) {
  const targetPath = path.join(cacheDir, 'eng.traineddata');
  try {
    const stat = fs.statSync(targetPath);
    if (stat.isFile() && stat.size > 100_000) {
      return targetPath;
    }
  } catch {
    // Cache miss; attempt fetch below.
  }

  const response = await fetch(TESSERACT_ENG_TRAINEDDATA_URL, {
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} downloading OCR language data`);
  }

  const gzipped = Buffer.from(await response.arrayBuffer());
  const rawTrainedData = zlib.gunzipSync(gzipped);
  if (rawTrainedData.length < 100_000) {
    throw new Error('Downloaded OCR language data is incomplete');
  }

  const tmpPath = `${targetPath}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmpPath, rawTrainedData);
  try {
    fs.renameSync(tmpPath, targetPath);
  } catch (renameErr) {
    fs.rmSync(tmpPath, { force: true });
    if (!fs.existsSync(targetPath)) {
      throw renameErr;
    }
  }
  return targetPath;
}

async function runPortableTesseractOcr(buffer, mimeType) {
  if (mimeType === 'image/webp') {
    return {
      rawText: '',
      ocrEngine: 'tesseract-js-webp-unsupported',
      errorReason:
        'Local WEBP OCR without an AI Vision key is unavailable on this platform. Upload PNG/JPEG or configure GEMINI_API_KEY.',
    };
  }

  const cacheDir = process.env.TESSDATA_CACHE_DIR?.trim()
    ? path.resolve(process.env.TESSDATA_CACHE_DIR.trim())
    : path.join(os.tmpdir(), 'pfm-tessdata');
  fs.mkdirSync(cacheDir, { recursive: true });

  let worker = null;
  let timeoutId = null;

  try {
    await ensureEnglishTrainedDataCached(cacheDir);

    const baseImg = await Jimp.read(buffer);
    const data = baseImg.bitmap.data;
    let sumLum = 0;
    let sampleCount = 0;
    const stepX = Math.max(1, Math.floor(baseImg.width / 32));
    const stepY = Math.max(1, Math.floor(baseImg.height / 32));
    for (let y = 0; y < baseImg.height; y += stepY) {
      for (let x = 0; x < baseImg.width; x += stepX) {
        const idx = (y * baseImg.width + x) * 4;
        sumLum += 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
        sampleCount += 1;
      }
    }
    const isDarkMode = sampleCount > 0 && sumLum / sampleCount < 108;

    if (baseImg.width < 1400 || baseImg.height < 900) {
      const scale = Math.min(2.6, Math.max(1.5, 1500 / Math.max(1, baseImg.width)));
      baseImg.resize({
        w: Math.min(2600, Math.round(baseImg.width * scale)),
        h: Math.min(3400, Math.round(baseImg.height * scale)),
      });
    }

    if (isDarkMode) {
      baseImg.invert();
    }
    baseImg.greyscale().normalize().contrast(0.28);

    const cleanPngBuffer = await baseImg.getBuffer(JimpMime.png);
    const maskedClone = baseImg.clone();
    const rupeeBoxes = detectAndMaskRupeeGlyphsInJimp(maskedClone);
    const maskedPngBuffer =
      rupeeBoxes.length > 0 ? await maskedClone.getBuffer(JimpMime.png) : null;

    let rejectWorkerError;
    const workerErrorPromise = new Promise((_, reject) => {
      rejectWorkerError = reject;
    });

    const ocrTask = (async () => {
      worker = await createWorker('eng', 1, {
        cachePath: cacheDir,
        logger: () => {},
        errorHandler: (err) => {
          const wrapped = err instanceof Error ? err : new Error(String(err || 'OCR worker error'));
          if (rejectWorkerError) rejectWorkerError(wrapped);
        },
      });

      const passMap = { rupeeMasked: '', clean: '' };
      if (maskedPngBuffer) {
        const maskedResult = await worker.recognize(
          maskedPngBuffer,
          {},
          { text: true, blocks: true }
        );
        const recognizedLines =
          Array.isArray(maskedResult?.data?.lines) && maskedResult.data.lines.length > 0
            ? maskedResult.data.lines
            : (maskedResult?.data?.blocks || [])
                .flatMap((block) => block.paragraphs || [])
                .flatMap((para) => para.lines || []);
        const linesOut = [];
        for (const line of recognizedLines) {
          const words = line.words || [];
          const tokens = words.map((word) => {
            const box = word.bbox;
            let text = String(word.text || '').trim();
            const matched = box && rupeeBoxes.some((rb) => {
              const dx = box.x0 - (rb.x + rb.w);
              const vTop = Math.max(rb.y - 4, box.y0);
              const vBot = Math.min(rb.y + rb.h + 4, box.y1);
              return (
                vBot > vTop &&
                dx >= -8 &&
                dx <= Math.max(22, rb.h * 2.2) &&
                /^[-–—]?([0-9][0-9,]*(?:\.[0-9]+)?)$/.test(text)
              );
            });
            if (matched) {
              text = `₹${text.replace(/^[-–—]/, '')}`;
            }
            return text;
          });
          if (tokens.length > 0) linesOut.push(tokens.join(' '));
        }
        passMap.rupeeMasked = linesOut.join('\n') || maskedResult?.data?.text || '';
      }

      const cleanResult = await worker.recognize(cleanPngBuffer, {}, { text: true });
      passMap.clean = cleanResult?.data?.text || '';

      return mergeOcrPassOutputs(passMap);
    })();

    const timeoutPromise = new Promise((_, reject) => {
      timeoutId = setTimeout(
        () => reject(new Error('Portable OCR engine timed out after 25s')),
        25000
      );
    });

    const rawText = await Promise.race([ocrTask, workerErrorPromise, timeoutPromise]);
    return {
      rawText,
      ocrEngine: 'tesseract-js-portable',
      errorReason: null,
    };
  } catch (err) {
    return {
      rawText: '',
      ocrEngine: 'tesseract-js-unavailable',
      errorReason: `Portable local OCR fallback unavailable (${err.message || 'initialization failed'}). Configure GEMINI_API_KEY or review fields manually.`,
    };
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
    if (worker) {
      await worker.terminate().catch(() => {});
    }
  }
}

export async function extractTextFromDocumentBuffer({ buffer, mimeType, hint = '' }) {
  if (customOcrHandler) {
    return customOcrHandler({ buffer, mimeType, hint });
  }

  const useWindowsNative = process.platform === 'win32' && !forcePortableOcrOnly;

  if (mimeType === 'application/pdf') {
    const pdfText = extractTextFromPdfBuffer(buffer);
    if (pdfText && pdfText.length >= 4) {
      return { rawText: pdfText, ocrEngine: 'pdf-text-extractor' };
    }
    if (useWindowsNative) {
      const renderedPdfText = await runWindowsWinRtOcr(buffer, mimeType);
      return { rawText: renderedPdfText, ocrEngine: 'windows-winrt-pdf-ocr' };
    }
    return {
      rawText: '',
      ocrEngine: 'pdf-image-linux-requires-vision',
      errorReason:
        'Scanned image-only PDFs without embedded text require AI Vision (configure GEMINI_API_KEY) or upload a PNG/JPEG image.',
    };
  }

  if (useWindowsNative && mimeType !== 'image/webp') {
    const ocrText = await runWindowsWinRtOcr(buffer, mimeType);
    if (ocrText) {
      return { rawText: ocrText, ocrEngine: 'windows-winrt-ocr' };
    }
    // Check portable OCR only if WinRT returned nothing and WEBP/edge case isn't intentional blank
    return { rawText: '', ocrEngine: 'windows-winrt-ocr' };
  }

  return runPortableTesseractOcr(buffer, mimeType);
}

const MONTH_MAP = {
  jan: '01', january: '01',
  feb: '02', february: '02',
  mar: '03', march: '03',
  apr: '04', april: '04',
  may: '05',
  jun: '06', june: '06',
  jul: '07', july: '07',
  aug: '08', august: '08',
  sep: '09', sept: '09', september: '09',
  oct: '10', october: '10',
  nov: '11', november: '11',
  dec: '12', december: '12',
};

function parseDateFromText(text) {
  const isoMatch = text.match(/\b(20\d{2})[-/](\d{1,2})[-/](\d{1,2})\b/);
  if (isoMatch) {
    const m = isoMatch[2].padStart(2, '0');
    const d = isoMatch[3].padStart(2, '0');
    if (Number(m) >= 1 && Number(m) <= 12 && Number(d) >= 1 && Number(d) <= 31) {
      return `${isoMatch[1]}-${m}-${d}`;
    }
  }

  const dmyMatch = text.match(/\b(\d{1,2})[-/](\d{1,2})[-/](20\d{2})\b/);
  if (dmyMatch) {
    const p1 = Number(dmyMatch[1]);
    const p2 = Number(dmyMatch[2]);
    let day = p1;
    let month = p2;
    if (p2 > 12 && p1 <= 12) {
      month = p1;
      day = p2;
    }
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${dmyMatch[3]}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  const namedDmy = text.match(/\b(\d{1,2})\s+([A-Za-z]{3,9})[,\s]+(20\d{2})\b/);
  if (namedDmy && MONTH_MAP[namedDmy[2].toLowerCase()]) {
    return `${namedDmy[3]}-${MONTH_MAP[namedDmy[2].toLowerCase()]}-${namedDmy[1].padStart(2, '0')}`;
  }

  const namedMdy = text.match(/\b([A-Za-z]{3,9})\s+(\d{1,2})[,\s]+(20\d{2})\b/);
  if (namedMdy && MONTH_MAP[namedMdy[1].toLowerCase()]) {
    return `${namedMdy[3]}-${MONTH_MAP[namedMdy[1].toLowerCase()]}-${namedMdy[2].padStart(2, '0')}`;
  }

  return null;
}

function parseTimeFromText(text) {
  const m = text.match(/\b(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?\b/i);
  if (!m) return null;
  let hh = Number(m[1]);
  const mm = m[2];
  const meridiem = m[3]?.toUpperCase();
  if (meridiem === 'PM' && hh < 12) hh += 12;
  if (meridiem === 'AM' && hh === 12) hh = 0;
  if (hh < 0 || hh > 23 || Number(mm) > 59) return null;
  return `${String(hh).padStart(2, '0')}:${mm}`;
}

export function suggestCategoryNameFromText(text, userCategories = [], txType = 'EXPENSE') {
  const lower = String(text || '').toLowerCase();

  if (txType === 'INCOME' || txType === 'REFUND') {
    const incomeCats = userCategories.filter((c) => c.type === 'income');
    const incomeRules = [
      { keywords: ['salary', 'payroll', 'stipend', 'wages', 'paycheck'], preferred: ['Salary'] },
      { keywords: ['freelance', 'consulting', 'project fee', 'gig', 'client'], preferred: ['Freelancing'] },
      { keywords: ['business', 'invoice', 'sales', 'settlement', 'merchant payout'], preferred: ['Business'] },
      { keywords: ['allowance', 'pocket money', 'gift', 'parents'], preferred: ['Allowance'] },
      { keywords: ['refund', 'cashback', 'reversal', 'credited back', 'received', 'transfer'], preferred: ['Other income'] },
    ];
    for (const rule of incomeRules) {
      if (rule.keywords.some((kw) => lower.includes(kw))) {
        for (const target of rule.preferred) {
          const matchUser = incomeCats.find((c) => c.name.toLowerCase() === target.toLowerCase());
          if (matchUser) return matchUser.name;
        }
        return rule.preferred[0];
      }
    }
    return incomeCats.find((c) => c.name.toLowerCase() === 'other income')?.name || incomeCats[0]?.name || 'Other income';
  }

  const expenseCats = userCategories.filter((c) => c.type === 'expense');
  const rules = [
    {
      keywords: ['grocery', 'groceries', 'supermarket', 'kirana', 'milk', 'vegetable', 'vegetables', 'fruits', 'bread', 'rice', 'oil', 'atta', 'sugar', 'egg', 'paneer', 'curd', 'dmart', 'bigbasket', 'blinkit', 'zepto', 'mega mart'],
      preferred: ['Groceries', 'Food'],
    },
    {
      keywords: ['restaurant', 'cafe', 'coffee', 'tea', 'dinner', 'lunch', 'breakfast', 'snacks', 'biryani', 'pizza', 'burger', 'swiggy', 'zomato', 'bakery', 'hotel', 'canteen', 'food'],
      preferred: ['Food'],
    },
    {
      keywords: ['petrol', 'diesel', 'fuel', 'hpcl', 'bpcl', 'iocl', 'shell', 'gas station', 'ev charge'],
      preferred: ['Fuel', 'Transportation'],
    },
    {
      keywords: ['bus', 'metro', 'auto', 'rickshaw', 'uber', 'ola', 'rapido', 'cab', 'taxi', 'train', 'irctc', 'flight', 'toll', 'parking', 'transport'],
      preferred: ['Transportation'],
    },
    {
      keywords: ['pharmacy', 'medical', 'medicine', 'clinic', 'hospital', 'doctor', 'apollo', 'pharmeasy', '1mg', 'health', 'lab', 'diagnostic', 'tablet'],
      preferred: ['Medical', 'Healthcare'],
    },
    {
      keywords: ['book', 'tuition', 'college', 'school', 'course', 'udemy', 'coursera', 'exam', 'stationery', 'pen', 'notebook', 'education'],
      preferred: ['Education'],
    },
    {
      keywords: ['electricity', 'water bill', 'gas bill', 'broadband', 'wifi', 'recharge', 'airtel', 'jio', 'vi ', 'postpaid', 'prepaid', 'bescom', 'tneb', 'mseb', 'bill', 'utility'],
      preferred: ['Bills'],
    },
    {
      keywords: ['rent', 'landlord', 'maintenance', 'lease', 'pg ', 'hostel'],
      preferred: ['Rent'],
    },
    {
      keywords: ['movie', 'cinema', 'pvr', 'inox', 'netflix', 'spotify', 'prime video', 'hotstar', 'ticket', 'game', 'concert'],
      preferred: ['Entertainment'],
    },
    {
      keywords: ['salon', 'haircut', 'shampoo', 'soap', 'cosmetic', 'skincare', 'barber', 'personal care'],
      preferred: ['Personal Care', 'Shopping'],
    },
    {
      keywords: ['amazon', 'flipkart', 'myntra', 'ajio', 'mall', 'store', 'clothes', 'shoes', 'shirt', 'electronics', 'shopping', 'order'],
      preferred: ['Shopping'],
    },
  ];

  for (const rule of rules) {
    if (rule.keywords.some((kw) => lower.includes(kw))) {
      for (const target of rule.preferred) {
        const matchUser = expenseCats.find((c) => c.name.toLowerCase() === target.toLowerCase());
        if (matchUser) return matchUser.name;
      }
      return rule.preferred[0];
    }
  }

  return expenseCats.find((c) => c.name.toLowerCase() === 'other expenses')?.name || 'Other expenses';
}

function detectDocumentType(lowerText, lineCount) {
  if (/google\s*pay|\bgpay\b/.test(lowerText)) return 'GPAY_SCREENSHOT';
  if (/\bphone\s*pe\b/.test(lowerText)) return 'PHONEPE_SCREENSHOT';
  if (/\bpaytm\b/.test(lowerText)) return 'PAYTM_SCREENSHOT';
  if (
    /\b(a\/c|account|debited|credited|imps|neft|rtgs|available balance|hdfc|icici|sbi|axis bank|kotak|utr\s*no)\b/.test(
      lowerText
    ) &&
    !/\border\s*(placed|total|id)\b/.test(lowerText)
  ) {
    return 'BANK_TRANSACTION';
  }
  if (/\b(amazon|flipkart|myntra|swiggy|zomato|order\s*(placed|total|id))\b/.test(lowerText)) {
    return 'ONLINE_SHOPPING_ORDER';
  }
  if (/\b(a\/c|account|debited|credited|imps|neft|rtgs|available balance|bank)\b/.test(lowerText)) {
    return 'BANK_TRANSACTION';
  }
  if (/\bupi\b|\bvpa\b|\butr\b|upi transaction id/.test(lowerText)) {
    return 'UPI_TRANSACTION';
  }
  if (/\b(restaurant|cafe|waiter|table\s*no|dine|cgst|sgst)\b/.test(lowerText)) {
    return 'RESTAURANT_BILL';
  }
  if (/\b(grocery|supermarket|kirana|fresh mart|dmart)\b/.test(lowerText)) {
    return 'GROCERY_BILL';
  }
  if (/payment\s*(confirmation|receipt|successful)/.test(lowerText)) {
    return 'PAYMENT_CONFIRMATION';
  }
  if (/\b(gstin|invoice|tax invoice|cash memo|pos|store)\b/.test(lowerText)) {
    return 'SHOP_BILL';
  }
  if (lineCount >= 2 && !/gstin|tax invoice|pos/.test(lowerText)) {
    return 'HANDWRITTEN_NOTE';
  }
  return 'PRINTED_RECEIPT';
}

function detectPaymentStatus(lowerText) {
  if (/\b(failed|declined|unsuccessful|rejected|could not be processed|payment failed|transaction failed)\b/.test(lowerText)) {
    return 'FAILED';
  }
  if (/\b(pending|processing|in progress|awaiting|payment pending|transaction pending)\b/.test(lowerText)) {
    return 'PENDING';
  }
  if (/\b(cancelled|canceled|voided)\b/.test(lowerText)) {
    return 'CANCELLED';
  }
  if (
    /\b(completed|success|successful|paid successfully|payment done|paid to|debited|credited|total|order confirmed|delivered|money received|refund received|refunded)\b/.test(
      lowerText
    ) ||
    /(?:^|\n)\s*paid\s*(?:\r?\n|$)/i.test(lowerText) ||
    /^\s*(?:paid|sent|received)\s+(?:₹|₨|rs\.?|inr)/im.test(lowerText)
  ) {
    return 'SUCCESS';
  }
  return 'UNKNOWN';
}

function detectTransactionType(lowerText, sanitizedText) {
  // 1. Check REFUND before generic INCOME so "Refund received ₹200" classifies accurately as REFUND
  if (
    /\b(refund|refunded|refund received|reversal|credited back)\b/.test(lowerText) ||
    /\b(cashback\s*(?:received|credited)|you\s*received\s*cashback)\b/.test(lowerText)
  ) {
    return 'REFUND';
  }

  // 2. Incoming money detection ("From Rajesh Roy" + "Received ₹1" / "Completed", "Money received", "Credited to", etc.)
  const hasFromPartyLine =
    /(?:^|\n)\s*(?:received\s+)?from\s+(?!a\/c\b|account\b|\d)[A-Za-z][A-Za-z0-9\s.&'-]{1,50}(?:\r?\n|$)/i.test(
      sanitizedText
    );
  const hasOutgoingKeywords = /\b(paid to|sent to|you paid|debited|invoice|gstin|bill|order total|tax invoice)\b/i.test(
    lowerText
  );
  const hasReceivedAmount = /(?:^|\n|\b)received\s*(?:₹|₨|rs\.?|inr|from|:)?\s*[0-9]/i.test(sanitizedText);
  if (
    /\b(money received|payment received|received from|you received|credited to|amount credited|salary credited|deposited)\b/.test(
      lowerText
    ) ||
    (hasFromPartyLine && !hasOutgoingKeywords) ||
    hasReceivedAmount
  ) {
    return 'INCOME';
  }

  // 3. Outgoing money / Expense / Bill
  if (
    /\b(paid to|sent to|you paid|debited|spent|purchase|order total|total amount|grand total|bill|payable|milk|bread|vegetables|snacks|bus|petrol|food)\b/.test(
      lowerText
    ) ||
    /(?:^|\n)\s*paid\s*(?:\r?\n|$)/i.test(lowerText) ||
    /(?:^|\n)\s*(?:paid|sent)\s+(?:to\b|₹|₨|rs\.?|inr|[0-9])/im.test(sanitizedText) ||
    /\b(?:payment\s*(?:failed|pending|successful))\b/.test(lowerText)
  ) {
    return 'EXPENSE';
  }

  return 'UNKNOWN';
}

function detectPaymentMethod(docType, lowerText) {
  if (['GPAY_SCREENSHOT', 'PHONEPE_SCREENSHOT', 'PAYTM_SCREENSHOT', 'UPI_TRANSACTION'].includes(docType) || /\bupi\b/.test(lowerText)) {
    return 'UPI';
  }
  if (docType === 'BANK_TRANSACTION' || /\b(neft|imps|rtgs|net\s*banking|bank transfer)\b/.test(lowerText)) {
    return 'Bank transfer';
  }
  if (/credit\s*card/.test(lowerText)) return 'Credit card';
  if (/debit\s*card|\batm\b/.test(lowerText)) return 'Debit card';
  if (/\bcash\b/.test(lowerText)) return 'Cash';
  if (docType === 'HANDWRITTEN_NOTE' || docType === 'HANDWRITTEN_BILL') return 'Cash';
  return 'UPI';
}

function extractReferenceNumber(text) {
  const refPatterns = [
    /(?:upi\s*(?:transaction|txn)?\s*id|transaction\s*id|txn\s*id|utr\s*(?:no|number)?|ref(?:\.|erence)?\s*(?:no|id|number)?|order\s*id)\s*[:#-]?\s*([A-Za-z0-9-]{6,40})/i,
  ];
  for (const re of refPatterns) {
    const m = text.match(re);
    if (m?.[1]) {
      return m[1].trim();
    }
  }
  return null;
}

function extractMerchant(lines, lowerText) {
  for (const line of lines) {
    const partyMatch = line.match(
      /^(?:paid\s+to|sent\s+to|to|merchant|store|received\s+from|from)\b\s*[:\-]?\s*(.+)$/i
    );
    if (partyMatch?.[1] && partyMatch[1].trim().length >= 2) {
      const cleaned = partyMatch[1]
        .replace(/[|]+/g, ' ')
        .replace(/\s+(?:₹|₨|rs\.?|inr)\s*[0-9,]+.*$/i, '')
        .replace(/\s+on\s+\d{1,4}[-/]\d{1,2}[-/]\d{1,4}.*$/i, '')
        .replace(/\b(?:completed|successful|failed|pending)\b/gi, '')
        .trim();
      if (cleaned.length >= 2 && !/^(?:₹|₨|rs\.?|inr)?\s*[\d,]+(?:\.\d+)?$/i.test(cleaned)) {
        return cleaned.slice(0, 80);
      }
    }
  }

  for (const line of lines.slice(0, 4)) {
    const clean = line.trim();
    if (
      clean.length >= 3 &&
      clean.length <= 60 &&
      !/^(?:date|time|upi|transaction|txn|utr|ref|order)\b/i.test(clean) &&
      !/\d/.test(clean) &&
      !/google pay|phone\s*pe|paytm|payment|successful|completed|failed|pending|money received|refund/i.test(clean)
    ) {
      return clean;
    }
  }

  if (lowerText.includes('amazon')) return 'Amazon';
  if (lowerText.includes('flipkart')) return 'Flipkart';
  if (lowerText.includes('swiggy')) return 'Swiggy';
  if (lowerText.includes('zomato')) return 'Zomato';
  return null;
}

/**
 * Detects OCR leading-zero corruption on multi-digit integers (e.g., "050.00", "0250").
 * Preserves legitimate leading-zero decimals ("0.50") and single zero ("0", "0.00").
 */
export function isLeadingZeroCorruptedToken(numStr) {
  const cleaned = String(numStr || '').trim().replace(/,/g, '');
  return /^0\d/.test(cleaned);
}

/**
 * Parses Indian (1,25,000.50) and Western (25,000.50) money numerals strictly.
 */
export function parseMoneyNumber(numStr, { allowZero = false } = {}) {
  const cleaned = String(numStr || '').trim();
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})*,\d{3})(?:\.\d{1,2})?$/.test(cleaned)) {
    return null;
  }
  if (isLeadingZeroCorruptedToken(cleaned)) {
    return null;
  }
  const value = Number(cleaned.replace(/,/g, ''));
  if (!Number.isFinite(value) || value < 0 || value >= 100000000) {
    return null;
  }
  if (value === 0 && !allowZero) {
    return null;
  }
  return Number(value.toFixed(2));
}

function normalizeOcrCurrencySpacing(text) {
  return String(text || '')
    // Repair spaced commas inside Indian/Western currency numbers: "₹ 1, 250" -> "₹ 1,250"
    .replace(/(\d)\s*,\s+(\d{2,3}\b)/g, '$1,$2')
    // Repair spaced decimals before 2-digit paise: "₹450 . 00" -> "₹450.00"
    .replace(/(\d)\s+\.\s*(\d{2})(?!\d)/g, '$1.$2')
    .replace(/(\d)\.\s+(\d{2})(?!\d)/g, '$1.$2')
    // Repair comma-misread-as-decimal right before final 2 digits in currency-prefixed number: "₹1,250,50" -> "₹1,250.50"
    .replace(/((?:₹|₨|rs\.?|inr)\s*[\d,]+,\d{3}),(\d{2})\b/gi, '$1.$2');
}

function stripNonAmountTokens(line) {
  return normalizeOcrCurrencySpacing(line)
    // UPI VPAs (e.g. rahul99@okicici)
    .replace(/\b[A-Za-z0-9._-]+@[A-Za-z0-9]+\b/g, ' ')
    // Indian phone numbers (+91 98765 43210, 9876543210)
    .replace(/(?:\+91[\s-]*)?(?:0[\s-]*)?[6-9]\d{4}[\s-]?\d{5}\b/g, ' ')
    .replace(/(?:\+\d{1,3}[\s-]*)?\b\d{10,13}\b/g, ' ')
    // Masked card/account digits
    .replace(/\b(?:a\/c|acct|account|card|ending\s*in)\s*(?:no\.?|number)?\s*[:#*-]*\s*[xX*\d]{3,16}\b/gi, ' ')
    .replace(/[*xX]{2,}\d{3,6}\b/g, ' ')
    // Dates and times
    .replace(/\b20\d{2}[-/]\d{1,2}[-/]\d{1,2}\b/g, ' ')
    .replace(/\b\d{1,2}[-/]\d{1,2}[-/](?:20\d{2}|\d{2})\b/g, ' ')
    .replace(/\b\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*[\s,]+20\d{2}\b/gi, ' ')
    .replace(/\b\d{1,2}:\d{2}(?::\d{2})?\s*(?:am|pm)?\b/gi, ' ')
    // Explicit UTR / Reference / Order / Invoice IDs
    .replace(
      /\b(?:upi\s*(?:transaction|txn)?\s*id|transaction\s*id|txn\s*id|utr\s*(?:no|number)?|ref(?:\.|erence)?\s*(?:no|id|number)?|order\s*(?:id|no)|inv(?:oice)?\s*(?:no|#))\s*[:#-]?\s*[A-Za-z0-9/-]+/gi,
      ' '
    )
    // Bare long reference numbers (8+ digits with no currency indicator/decimals/commas)
    .replace(/(?<![₹₨.\d,])\b\d{8,}\b/g, ' ')
    .trim();
}

function extractInrOrCurrencyMentions(cleanedLine) {
  const mentions = [];
  const numPattern = '((?:\\d{1,3}(?:,\\d{3})+|\\d{1,2}(?:,\\d{2})*,\\d{3}|\\d+)(?:\\.\\d{1,2})?)';

  // 1. Prefix INR symbols: ₹1,000, ₹ 100, ₨ 500, Rs. 500, INR 100, रु 250
  const prefixInrRe = new RegExp(`(?:₹|₨|रु\\.?|\\brs\\.?|\\binr)\\s*${numPattern}(?!\\d)`, 'gi');
  let m;
  while ((m = prefixInrRe.exec(cleanedLine)) !== null) {
    const val = parseMoneyNumber(m[1]);
    if (val !== null) {
      mentions.push({
        amount: val,
        currency: 'INR',
        currencySymbol: '₹',
        explicitCurrency: true,
        raw: m[0].trim(),
      });
    }
  }

  // 2. Suffix INR indicators: 100 INR, 1,250.00 INR, 100/-, 500/-, 100 ₹
  const suffixInrRe = new RegExp(`(?<![\\d.,])${numPattern}\\s*(?:₹|₨|\\/\\-|\\b(?:inr|rs\\.?)\\b)`, 'gi');
  while ((m = suffixInrRe.exec(cleanedLine)) !== null) {
    const val = parseMoneyNumber(m[1]);
    if (val !== null && !mentions.some((x) => x.amount === val)) {
      mentions.push({
        amount: val,
        currency: 'INR',
        currencySymbol: '₹',
        explicitCurrency: true,
        raw: m[0].trim(),
      });
    }
  }

  // 3. Explicit non-INR currency (only if no INR matched in same span)
  const foreignRe = new RegExp(`(\\$|€|£|\\bUSD\\b|\\bEUR\\b|\\bGBP\\b)\\s*${numPattern}`, 'gi');
  while ((m = foreignRe.exec(cleanedLine)) !== null) {
    const val = parseMoneyNumber(m[2]);
    if (val !== null) {
      const symRaw = m[1].toUpperCase();
      const map = { $: 'USD', USD: 'USD', '€': 'EUR', EUR: 'EUR', '£': 'GBP', GBP: 'GBP' };
      const symChar = { USD: '$', EUR: '€', GBP: '£' };
      const curr = map[symRaw] || 'USD';
      mentions.push({
        amount: val,
        currency: curr,
        currencySymbol: symChar[curr] || symRaw,
        explicitCurrency: true,
        raw: m[0].trim(),
      });
    }
  }

  return mentions;
}

function isBalanceDistractorLine(lowerLine) {
  return /\b(?:available\s*bal(?:ance)?|avl\.?\s*bal(?:ance)?|closing\s*bal(?:ance)?|opening\s*bal(?:ance)?|current\s*bal(?:ance)?|wallet\s*bal(?:ance)?|updated\s*bal(?:ance)?|account\s*bal(?:ance)?)\b/i.test(
    lowerLine
  );
}

function isPromoCashbackDistractorLine(lowerLine) {
  if (/\b(?:refund|cashback\s*(?:received|credited))\b/i.test(lowerLine)) {
    return false;
  }
  return /\b(?:cashback|you\s*(?:won|earned|saved)|reward\s*(?:won|earned|points)?|scratch\s*card|coupon|discount\s*(?:applied|of)|save\s*up\s*to|flat\s*(?:₹|rs\.?|inr)?\s*\d+\s*off)\b/i.test(
    lowerLine
  );
}

function detectLeadingZeroCorruptedTokens(lines) {
  const corrupted = [];
  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = String(lines[i] || '').trim();
    if (!rawLine) continue;
    const lowerLine = rawLine.toLowerCase();
    if (isBalanceDistractorLine(lowerLine) || isPromoCashbackDistractorLine(lowerLine)) {
      continue;
    }
    const cleanedLine = stripNonAmountTokens(rawLine);
    if (!cleanedLine) continue;

    const re = /(?:₹|₨|रु\.?|rs\.?|inr|\$|€|£)?\s*(?<![.\d,])\b(0\d[\d,]*(?:\.\d{1,2})?)\b/gi;
    let m;
    while ((m = re.exec(cleanedLine)) !== null) {
      corrupted.push({
        raw: m[0].trim(),
        numericToken: m[1].trim(),
        lineIndex: i,
      });
    }
  }
  return corrupted;
}

function getSummaryLineBasePriority(line) {
  const s = String(line || '').trim().toLowerCase();
  if (
    /^(?:grand\s*total|final\s*total|net\s*total|net\s*payable|total\s*payable|amount\s*payable|amount\s*paid|total\s*amount|bill\s*total|order\s*total)\b/.test(
      s
    )
  ) {
    return { tier: 'final_total', priority: 120 };
  }
  if (/^total\b/.test(s)) {
    return { tier: 'total', priority: 100 };
  }
  if (/^(?:paid(?!\s+to)|received(?!\s+from)|sent(?!\s+to)|payable)\b/.test(s)) {
    return { tier: 'action_summary', priority: 80 };
  }
  if (/^(?:sub\s*total|subtotal)\b/.test(s)) {
    return { tier: 'subtotal', priority: 55 };
  }
  return null;
}

function parseLineItemsAndTotal(lines, userCategories) {
  const items = [];
  const summaryCandidates = [];
  const uncertainFields = new Set();

  const summaryKeywordRe =
    /^(?:grand\s*total|final\s*total|net\s*total|net\s*payable|total\s*payable|amount\s*payable|total|amount\s*paid|total\s*amount|bill\s*total|order\s*total|sub\s*total|subtotal|paid(?!\s+to)|received(?!\s+from)|sent(?!\s+to)|payable)\b/i;
  const ignoreLineRe =
    /^(?:date|time|upi|transaction|txn|utr|ref|order\s*id|status|gst|cgst|sgst|tax|discount|payment|paid\s+to|received\s+from|from\b|debited|credited)\b/i;
  const endsWithDateOrTimeRe =
    /(?:\b\d{4}[-/]\d{1,2}[-/]\d{1,2}|\b\d{1,2}[-/]\d{1,2}[-/]\d{2,4}|\b\d{1,2}:\d{2}(?::\d{2})?\s*(?:am|pm)?)\s*$/i;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line) continue;
    const lowerLine = line.toLowerCase();

    if (isBalanceDistractorLine(lowerLine) || isPromoCashbackDistractorLine(lowerLine)) {
      continue;
    }

    if (/\?\?|~\s*\d|\bapprox\b|\bunclear\b|[\d]+\?/i.test(line)) {
      const labelGuess = line.split(/[-:₹Rs]/i)[0]?.trim() || 'Item';
      uncertainFields.add('items');
      items.push({
        name: labelGuess.slice(0, 80),
        amount: null,
        category: suggestCategoryNameFromText(labelGuess, userCategories),
        uncertain: true,
      });
      continue;
    }

    const cleanedLine = stripNonAmountTokens(line);
    if (summaryKeywordRe.test(line)) {
      const meta = getSummaryLineBasePriority(line) || { tier: 'total', priority: 90 };
      const mentions = extractInrOrCurrencyMentions(cleanedLine);
      if (mentions.length > 0) {
        summaryCandidates.push({
          amount: mentions[0].amount,
          currency: mentions[0].currency,
          currencySymbol: mentions[0].currencySymbol,
          explicitCurrency: true,
          tier: meta.tier,
          priority: meta.priority + 25,
          lineIndex: i,
        });
      } else {
        const bareEnd = cleanedLine.match(/([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s*$/);
        const val = bareEnd ? parseMoneyNumber(bareEnd[1]) : null;
        if (val !== null) {
          summaryCandidates.push({
            amount: val,
            currency: 'INR',
            currencySymbol: null,
            explicitCurrency: false,
            tier: meta.tier,
            priority: meta.priority,
            lineIndex: i,
          });
        }
      }
      continue;
    }

    if (ignoreLineRe.test(line) || endsWithDateOrTimeRe.test(line)) continue;

    // Handwritten / receipt itemized lines:
    // Supports "Milk - ₹40", "Bread - 35/-", "Vegetables Rs. 120", "Coffee ₹ 45.50", "Snacks 50 INR", "Rice 250"
    const itemMatch = cleanedLine.match(
      /^([A-Za-z][A-Za-z0-9\s&/().'-]{1,70}?)\s*(?:[-–:=]|\s)\s*(?:₹|₨|रु\.?|rs\.?|inr)?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s*(?:₹|\/-|inr|rs\.?)?\s*$/i
    );
    if (itemMatch) {
      const itemName = itemMatch[1]
        .replace(/\b(?:rs|inr)\.?$/i, '')
        .replace(/[-–:]+$/, '')
        .trim();
      const amount = parseMoneyNumber(itemMatch[2]);
      if (itemName && amount !== null && amount < 10000000) {
        items.push({
          name: itemName,
          amount,
          category: suggestCategoryNameFromText(itemName, userCategories),
          uncertain: false,
        });
      }
    }
  }

  summaryCandidates.sort((a, b) => b.priority - a.priority || a.lineIndex - b.lineIndex);
  const bestSummary = summaryCandidates[0] || null;
  const explicitCompetingSummaries = summaryCandidates.filter(
    (c) =>
      bestSummary &&
      c.tier !== 'subtotal' &&
      bestSummary.tier !== 'subtotal' &&
      c.explicitCurrency &&
      bestSummary.explicitCurrency &&
      Math.abs(c.amount - bestSummary.amount) > 0.01 &&
      c.priority >= 100
  );

  return {
    items,
    explicitTotal: bestSummary ? bestSummary.amount : null,
    explicitTotalCurrency: bestSummary ? bestSummary.currency : 'INR',
    explicitTotalSymbol: bestSummary ? bestSummary.currencySymbol : null,
    summaryCompeting: explicitCompetingSummaries.length > 0,
    uncertainFields,
  };
}

function extractBestConfirmationAmount(lines) {
  const candidates = [];
  const contextNearbyRe =
    /\b(completed|success|successful|payment successful|money received|paid to|received from|from\b|payment failed|payment pending|failed|pending|total amount|amount paid|refund)\b/i;

  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i].trim();
    if (!rawLine) continue;
    const lowerLine = rawLine.toLowerCase();

    if (isBalanceDistractorLine(lowerLine) || isPromoCashbackDistractorLine(lowerLine)) {
      continue;
    }

    const cleanedLine = stripNonAmountTokens(rawLine);
    if (!cleanedLine) continue;

    const prevLine = i > 0 ? lines[i - 1].toLowerCase() : '';
    const nextLine = i + 1 < lines.length ? lines[i + 1].toLowerCase() : '';
    const nearConfirmation = contextNearbyRe.test(prevLine) || contextNearbyRe.test(nextLine);

    const mentions = extractInrOrCurrencyMentions(cleanedLine);
    for (const mention of mentions) {
      let score = 50;

      // Primary action line ("Paid ₹450.00", "Sent ₹450", "Received ₹1", "Refund received ₹200", "Total Amount ₹2,500")
      if (
        /\b(?:amount\s*paid|total\s*amount|grand\s*total|order\s*total|debited\s*(?:by|for)?|credited\s*(?:by|with)?|refund(?:\s*received)?|payment\s*(?:failed|pending)|paid|sent|received)\b/i.test(
          lowerLine
        )
      ) {
        score += 55;
      }

      // Isolated hero currency line ("₹1", "₹1,250.50", "Rs. 500")
      const remainder = cleanedLine.replace(mention.raw, '').replace(/[:\-|]/g, '').trim();
      if (remainder.length === 0) {
        score += nearConfirmation ? 50 : 30;
      } else if (nearConfirmation) {
        score += 20;
      }

      // Small tax/fee/subtotal sublines lose priority against main final total
      if (/\b(?:cgst|sgst|igst|tax|fee|charges?|tip|delivery|sub\s*total|subtotal)\b/i.test(lowerLine)) {
        score -= 35;
      }

      candidates.push({
        amount: mention.amount,
        currency: mention.currency,
        currencySymbol: mention.currencySymbol,
        explicitCurrency: true,
        isSubLine: /\b(?:cgst|sgst|igst|tax|fee|charges?|tip|delivery|sub\s*total|subtotal|discount)\b/i.test(lowerLine),
        ambiguous: false,
        score,
        lineIndex: i,
      });
    }

    // Careful fallback if no explicit ₹/Rs/INR/₹-suffix matched on this line:
    // 1. Action keyword + numeric amount on the same line (e.g. "Paid 100", "Received 1", "Total Amount 1,000")
    // 2. Garbled non-digit symbol prefix (e.g. "?1", "¥100") or bare isolated hero number strictly next to confirmation status
    if (mentions.length === 0) {
      const actionNumMatch = cleanedLine.match(
        /\b(?:paid|sent|received|refund(?:\s*received)?|amount\s*paid|total\s*amount|grand\s*total|payment\s*(?:failed|pending))\s+([1-9][0-9,]*(?:\.[0-9]{1,2})?)\b/i
      );
      if (actionNumMatch) {
        const val = parseMoneyNumber(actionNumMatch[1]);
        if (val !== null && val < 10000000) {
          candidates.push({
            amount: val,
            currency: 'INR',
            currencySymbol: null,
            explicitCurrency: false,
            ambiguous: false,
            score: 42,
            lineIndex: i,
          });
        }
      } else if (nearConfirmation) {
        const symbolGarbledMatch = cleanedLine.match(
          /^([?¥€£~•*]{1,2})\s*([1-9][0-9,]*(?:\.[0-9]{1,2})?)$/
        );
        if (symbolGarbledMatch) {
          const val = parseMoneyNumber(symbolGarbledMatch[2]);
          if (val !== null) {
            candidates.push({
              amount: val,
              currency: 'INR',
              currencySymbol: null,
              explicitCurrency: false,
              ambiguous: true,
              score: 30,
              lineIndex: i,
            });
          }
        } else if (/^[1-9][0-9,]*(?:\.[0-9]{1,2})?$/.test(cleanedLine)) {
          const val = parseMoneyNumber(cleanedLine);
          if (val !== null && val < 1000000) {
            candidates.push({
              amount: val,
              currency: 'INR',
              currencySymbol: null,
              explicitCurrency: false,
              ambiguous: false,
              score: 25,
              lineIndex: i,
            });
          }
        }
      }
    }
  }

  if (candidates.length === 0) {
    return null;
  }

  candidates.sort((a, b) => b.score - a.score || a.lineIndex - b.lineIndex);
  const top = candidates[0];
  const competing = candidates.some(
    (c, idx) =>
      idx > 0 &&
      !c.isSubLine &&
      !top.isSubLine &&
      c.explicitCurrency &&
      top.explicitCurrency &&
      Math.abs(c.amount - top.amount) > 0.01 &&
      c.score >= 85 &&
      c.score >= top.score - 15
  );
  return { ...top, competing };
}

function deriveClassification(transactionType, paymentStatus) {
  if (paymentStatus === 'FAILED') return 'FAILED';
  if (paymentStatus === 'PENDING') return 'PENDING';
  if (paymentStatus === 'CANCELLED') return 'CANCELLED';
  if (transactionType === 'REFUND') return 'REFUND';
  if (transactionType === 'INCOME') return 'INCOME';
  if (transactionType === 'EXPENSE') return 'EXPENSE';
  return 'UNKNOWN';
}

/**
 * Parses raw OCR / PDF text deterministically into the structured receipt schema.
 */
export function parseFinancialDocumentText(rawText, userCategories = []) {
  const sanitizedText = redactSensitiveFinancialStrings(String(rawText || '').trim());
  const lines = sanitizedText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const lower = sanitizedText.toLowerCase();

  const documentType = detectDocumentType(lower, lines.length);
  const transactionType = detectTransactionType(lower, sanitizedText);
  const paymentStatus = detectPaymentStatus(lower);
  const classification = deriveClassification(transactionType, paymentStatus);
  const paymentMethod = detectPaymentMethod(documentType, lower);
  const extractedDate = parseDateFromText(sanitizedText);
  const extractedTime = parseTimeFromText(sanitizedText);
  const referenceNumber = extractReferenceNumber(sanitizedText);
  const merchantOrSender = extractMerchant(lines, lower);

  const isMultiItemCandidate =
    documentType === 'HANDWRITTEN_NOTE' ||
    documentType === 'HANDWRITTEN_BILL' ||
    documentType === 'PRINTED_RECEIPT' ||
    documentType === 'SHOP_BILL' ||
    documentType === 'RESTAURANT_BILL' ||
    documentType === 'GROCERY_BILL';

  const {
    items,
    explicitTotal,
    explicitTotalCurrency,
    explicitTotalSymbol,
    summaryCompeting = false,
    uncertainFields,
  } = isMultiItemCandidate
    ? parseLineItemsAndTotal(lines, userCategories)
    : {
        items: [],
        explicitTotal: null,
        explicitTotalCurrency: 'INR',
        explicitTotalSymbol: null,
        summaryCompeting: false,
        uncertainFields: new Set(),
      };

  const validItemsSum = items.reduce(
    (acc, it) => acc + (Number.isFinite(it.amount) ? it.amount : 0),
    0
  );

  const corruptedTokens = detectLeadingZeroCorruptedTokens(lines);
  const rankedHeadline = extractBestConfirmationAmount(lines);

  let mainAmount = null;
  let currency = 'INR';
  let currencySymbol = '₹';
  let amountConf = 0.96;
  let currencyConf = 1.0;

  if (explicitTotal !== null) {
    mainAmount = explicitTotal;
    currency = explicitTotalCurrency || 'INR';
    currencySymbol = explicitTotalSymbol || (currency === 'INR' ? '₹' : currencySymbol);
    if (!explicitTotalSymbol) {
      currencyConf = 0.72;
    }
  } else if (rankedHeadline && (items.length <= 1 || rankedHeadline.score >= 85)) {
    mainAmount = rankedHeadline.amount;
    currency = rankedHeadline.currency || 'INR';
    currencySymbol = rankedHeadline.currencySymbol;
    if (!rankedHeadline.explicitCurrency) {
      currencyConf = 0.55;
      amountConf = rankedHeadline.ambiguous ? 0.58 : 0.74;
      uncertainFields.add('currency');
      if (rankedHeadline.ambiguous) {
        uncertainFields.add('amount');
      }
    }
  } else if (validItemsSum > 0) {
    mainAmount = Number(validItemsSum.toFixed(2));
    currency = 'INR';
    currencySymbol = /₹|₨|rs\.?|inr|\/-/i.test(sanitizedText) ? '₹' : null;
    if (!currencySymbol) {
      currencyConf = 0.75;
    }
  } else if (rankedHeadline) {
    mainAmount = rankedHeadline.amount;
    currency = rankedHeadline.currency;
    currencySymbol = rankedHeadline.currencySymbol;
  }

  // Recognize legitimate explicit zero-rupee totals (e.g. "Total ₹0.00") if not leading-zero corrupted
  if (mainAmount === null && corruptedTokens.length === 0) {
    for (const rawLine of lines) {
      const zeroMatch = stripNonAmountTokens(rawLine).match(
        /(?:₹|₨|रु\.?|rs\.?|inr)\s*(0(?:\.0{1,2})?)\b|\b(0(?:\.0{1,2})?)\s*(?:₹|\/-|\b(?:inr|rs\.?)\b)/i
      );
      if (zeroMatch) {
        const z = parseMoneyNumber(zeroMatch[1] || zeroMatch[2], { allowZero: true });
        if (z === 0) {
          mainAmount = 0;
          currency = 'INR';
          currencySymbol = '₹';
          amountConf = 0.9;
          break;
        }
      }
    }
  }

  let amountStatus = 'CONFIRMED';
  const hasMultipleCompetingTotals =
    summaryCompeting ||
    Boolean(rankedHeadline?.competing) ||
    (explicitTotal !== null && items.length >= 2 && Math.abs(explicitTotal - validItemsSum) > 1);

  if (mainAmount === null) {
    uncertainFields.add('amount');
    if (corruptedTokens.length > 0) {
      amountStatus = 'POTENTIALLY_CORRUPTED';
      amountConf = 0.25;
      currencyConf = Math.min(currencyConf, 0.55);
    } else {
      amountStatus = 'UNRECOGNIZED';
      amountConf = 0.15;
      currencyConf = 0.2;
      currencySymbol = null;
    }
  } else if (hasMultipleCompetingTotals) {
    amountStatus = 'MULTIPLE_CANDIDATES';
    uncertainFields.add('amount');
    amountConf = Math.min(amountConf, 0.62);
  } else if (uncertainFields.has('amount')) {
    amountStatus = corruptedTokens.length > 0 ? 'POTENTIALLY_CORRUPTED' : 'UNRECOGNIZED';
  } else if (corruptedTokens.length > 0) {
    // Clean explicit currency total recovered alongside a corrupted secondary pass
    amountConf = Math.min(amountConf, 0.8);
  }

  const requiresUserConfirmation =
    amountStatus !== 'CONFIRMED' || uncertainFields.has('amount') || amountConf < 0.75;

  if (!extractedDate) {
    uncertainFields.add('date');
  }

  const txTypeConf =
    transactionType === 'UNKNOWN' && paymentStatus === 'UNKNOWN'
      ? 0.45
      : transactionType !== 'UNKNOWN'
        ? 0.96
        : 0.75;

  const category = suggestCategoryNameFromText(
    `${merchantOrSender || ''} ${sanitizedText}`,
    userCategories,
    transactionType
  );

  let description = merchantOrSender ? `${merchantOrSender}` : null;
  if (transactionType === 'REFUND' && merchantOrSender) {
    description = `Refund from ${merchantOrSender}`;
  } else if (transactionType === 'REFUND') {
    description = 'Refund received';
  } else if (transactionType === 'INCOME' && merchantOrSender) {
    description = `Received from ${merchantOrSender}`;
  } else if (transactionType === 'INCOME') {
    description = 'Money received';
  } else if (documentType === 'HANDWRITTEN_NOTE' && items.length > 0) {
    description = `Handwritten expense note (${items.length} item${items.length > 1 ? 's' : ''})`;
  } else if (!description && items.length > 0) {
    description = items.map((i) => i.name).slice(0, 3).join(', ');
  } else if (!description && sanitizedText.length > 0) {
    description = lines[0].slice(0, 80);
  }

  let confidence = (amountConf * 0.45 + currencyConf * 0.25 + txTypeConf * 0.3);
  if (!sanitizedText || sanitizedText.length < 4) {
    confidence = 0.15;
  } else {
    if (uncertainFields.has('amount')) confidence -= 0.18;
    if (uncertainFields.has('date')) confidence -= 0.08;
    if (uncertainFields.has('items')) confidence -= 0.14;
    if (!merchantOrSender && items.length === 0) confidence -= 0.08;
  }
  confidence = Math.max(0.1, Math.min(0.99, Number(confidence.toFixed(2))));

  return {
    documentType,
    transactionType,
    paymentStatus,
    classification,
    merchant: merchantOrSender,
    merchantOrSender,
    description,
    amount: mainAmount,
    amountStatus,
    requiresUserConfirmation,
    currency,
    currencySymbol,
    date: extractedDate,
    time: extractedTime,
    category,
    paymentMethod,
    referenceNumber,
    items,
    confidence,
    confidenceDetails: {
      amount: Number(amountConf.toFixed(2)),
      currency: Number(currencyConf.toFixed(2)),
      transactionType: Number(txTypeConf.toFixed(2)),
    },
    uncertainFields: Array.from(uncertainFields),
    rawTextSummary: sanitizedText.slice(0, 1200),
  };
}
