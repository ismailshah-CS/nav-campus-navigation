// Live Face Detection helper for Visitor Selfie Gate.
// Uses native browser FaceDetector API when available, with an offline YCbCr + facial-structure fallback.
(function (root) {
  let nativeDetector = null;
  let nativeFailed = false;

  if (typeof root.FaceDetector === 'function') {
    try {
      nativeDetector = new root.FaceDetector({ fastMode: true, maxDetectedFaces: 2 });
    } catch {
      nativeDetector = null;
    }
  }

  const workCanvas = document.createElement('canvas');
  workCanvas.width = 160;
  workCanvas.height = 120;
  const workCtx = workCanvas.getContext('2d', { willReadFrequently: true });

  function detectFallbackFromVideo(videoEl) {
    const W = workCanvas.width;
    const H = workCanvas.height;
    workCtx.drawImage(videoEl, 0, 0, W, H);
    const imgData = workCtx.getImageData(0, 0, W, H).data;

    // Central face oval bounds
    const cx = W / 2;
    const cy = H * 0.48;
    const rx = W * 0.24;
    const ry = H * 0.34;

    let ovalPixels = 0;
    let skinPixels = 0;
    let lumSum = 0;
    let lumSqSum = 0;
    let upperLumSum = 0;
    let upperCount = 0;
    let midLumSum = 0;
    let midCount = 0;

    let minX = W;
    let maxX = 0;
    let minY = H;
    let maxY = 0;

    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const norm = Math.pow((x - cx) / rx, 2) + Math.pow((y - cy) / ry, 2);
        if (norm > 1) continue;

        const idx = (y * W + x) * 4;
        const r = imgData[idx];
        const g = imgData[idx + 1];
        const b = imgData[idx + 2];

        // YCbCr skin-tone & luminance check
        const Y = 0.299 * r + 0.587 * g + 0.114 * b;
        const Cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
        const Cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;

        ovalPixels++;
        lumSum += Y;
        lumSqSum += Y * Y;

        // Upper-oval (eyes/brows) vs mid-oval (nose/cheeks) for basic facial feature contrast
        const relY = (y - (cy - ry)) / (2 * ry);
        if (relY >= 0.22 && relY <= 0.45) {
          upperLumSum += Y;
          upperCount++;
        } else if (relY > 0.45 && relY <= 0.72) {
          midLumSum += Y;
          midCount++;
        }

        if (Y > 45 && Cb >= 77 && Cb <= 129 && Cr >= 132 && Cr <= 176) {
          skinPixels++;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }

    if (ovalPixels === 0) return { detected: false, reason: 'No camera frame.' };

    const meanY = lumSum / ovalPixels;
    const variance = Math.max(0, lumSqSum / ovalPixels - meanY * meanY);
    const stdDev = Math.sqrt(variance);
    const skinRatio = skinPixels / ovalPixels;
    const upperMean = upperCount ? upperLumSum / upperCount : meanY;
    const midMean = midCount ? midLumSum / midCount : meanY;

    // Reject dark/covered camera, flat walls (low stdDev), or insufficient centered face skin region
    if (meanY < 40) {
      return { detected: false, reason: 'Too dark — face not visible.' };
    }
    if (stdDev < 12) {
      return { detected: false, reason: 'No face features detected — look at the camera.' };
    }
    if (skinRatio < 0.22) {
      return { detected: false, reason: 'Position your face inside the frame.' };
    }
    // Check that eyes/brow band isn't completely uniform with cheeks
    if (Math.abs(midMean - upperMean) < 1.5 && stdDev < 18) {
      return { detected: false, reason: 'Look directly at the camera.' };
    }

    const scaleX = videoEl.videoWidth / W;
    const scaleY = videoEl.videoHeight / H;
    return {
      detected: true,
      method: 'fallback',
      box: {
        x: minX * scaleX,
        y: minY * scaleY,
        width: Math.max(40, (maxX - minX) * scaleX),
        height: Math.max(40, (maxY - minY) * scaleY),
      },
    };
  }

  async function detectFaceInVideo(videoEl) {
    if (!videoEl || !videoEl.videoWidth || !videoEl.videoHeight || videoEl.readyState < 2) {
      return { detected: false, reason: 'Starting camera…' };
    }

    if (nativeDetector && !nativeFailed) {
      try {
        const faces = await nativeDetector.detect(videoEl);
        if (faces && faces.length > 0) {
          const box = faces[0].boundingBox;
          return {
            detected: true,
            method: 'native',
            box: { x: box.x, y: box.y, width: box.width, height: box.height },
          };
        }
        return { detected: false, reason: 'No face detected — look at the camera.' };
      } catch {
        nativeFailed = true;
      }
    }

    return detectFallbackFromVideo(videoEl);
  }

  root.NAV_FACE_DETECT = { detectFaceInVideo };
})(window);
