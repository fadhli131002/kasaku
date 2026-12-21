// FR-RCP-01: Client-side image compression (max longest side 1600px, JPEG quality 0.8)
// Re-encoding via Canvas also strips EXIF location metadata before upload (PRD 9.5).

export async function compressReceiptImage(
  file: File,
  maxDimension = 1600,
  quality = 0.8
): Promise<Blob> {
  const bitmap = await loadImageElement(file);
  const { naturalWidth: w, naturalHeight: h } = bitmap;

  let targetW = w;
  let targetH = h;
  const longest = Math.max(w, h);
  if (longest > maxDimension) {
    const ratio = maxDimension / longest;
    targetW = Math.round(w * ratio);
    targetH = Math.round(h * ratio);
  }

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Peramban tidak mendukung pengolahan gambar canvas.');
  }

  // Fill white background in case source PNG/WebP has alpha transparency
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.drawImage(bitmap, 0, 0, targetW, targetH);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Gagal mengompres foto struk.'));
          return;
        }
        resolve(blob);
      },
      'image/jpeg',
      quality
    );
  });
}

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Berkas gambar tidak dapat dibaca. Pilih foto lain.'));
    };
    img.src = url;
  });
}
