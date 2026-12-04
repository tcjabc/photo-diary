// Photo processing for meal entries: decode (honouring EXIF orientation),
// scale down, re-encode as JPEG. Produces a display photo and a thumbnail.
//
// Only the two outputs are ever stored. Re-encoding through a canvas also
// drops EXIF metadata, including GPS location, so the original File (and
// its location data) never reaches IndexedDB or a backup.
//
// Run this BEFORE the IndexedDB put: db.transaction() can't wait on async
// work.

const FULL = { maxEdge: 1600, quality: 0.8 };
const THUMB = { maxEdge: 360, quality: 0.7 };

// JPEG has no alpha: transparent areas (screenshots, PNGs) become white
// instead of black. Image data, not a UI colour.
const JPEG_BACKGROUND = '#ffffff';

// Decodes the file upright. Prefers createImageBitmap with
// imageOrientation 'from-image'; older WebKit rejects that option value, so
// fall back to an <img>, which applies EXIF orientation in current
// browsers. Returns { source, width, height, release }.
async function decode(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        release: () => bitmap.close(),
      };
    } catch {
      // Unsupported option or format: try the <img> path.
    }
  }

  const url = URL.createObjectURL(file);
  const img = new Image();
  img.decoding = 'async';
  const release = () => {
    img.removeAttribute('src');
    URL.revokeObjectURL(url);
  };
  try {
    img.src = url;
    await img.decode();
  } catch (err) {
    release();
    throw new Error(`Could not decode image (${file.type || 'unknown type'})`);
  }
  return { source: img, width: img.naturalWidth, height: img.naturalHeight, release };
}

// Draws `source` scaled so its longest edge is at most `maxEdge`.
function drawScaled(source, width, height, maxEdge) {
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = JPEG_BACKGROUND;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

function toJpeg(canvas, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Could not encode JPEG'))),
      'image/jpeg',
      quality,
    );
  });
}

// WebKit holds canvas backing memory until the size is reset.
function freeCanvas(canvas) {
  if (!canvas) return;
  canvas.width = 0;
  canvas.height = 0;
}

// file: a File/Blob from <input type="file">.
// Resolves to { photoBlob, thumbBlob } (both image/jpeg).
export async function processPhoto(file) {
  const decoded = await decode(file);
  let full = null;
  let thumb = null;
  try {
    try {
      full = drawScaled(decoded.source, decoded.width, decoded.height, FULL.maxEdge);
    } finally {
      decoded.release(); // free the full-resolution decode as early as possible
    }
    const photoBlob = await toJpeg(full, FULL.quality);
    // Thumbnail from the already-scaled canvas: far less memory than
    // decoding the original twice.
    thumb = drawScaled(full, full.width, full.height, THUMB.maxEdge);
    const thumbBlob = await toJpeg(thumb, THUMB.quality);
    return { photoBlob, thumbBlob };
  } finally {
    freeCanvas(full);
    freeCanvas(thumb);
  }
}
