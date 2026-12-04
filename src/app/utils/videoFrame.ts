/**
 * Videos cortos de la cámara del iPhone (Live Photos / clips .MOV) que llegan
 * al selector de fotos. No sirven tal cual para el álbum ni para el PDF, así
 * que se toma el primer fotograma y se guarda como JPEG.
 */

const VIDEO_EXT = /\.(mov|mp4|m4v|qt|3gp)$/i;

/** ¿El archivo es un video (por tipo o, si iOS no da tipo, por extensión)? */
export function isVideoFile(file: { name: string; type: string }): boolean {
  if (file.type) {
    if (file.type.startsWith('video/')) return true;
    if (file.type.startsWith('image/')) return false;
  }
  return VIDEO_EXT.test(file.name);
}

/** Nombre del JPEG resultante: IMG_1234.MOV → IMG_1234.jpg */
export function videoFrameFileName(name: string): string {
  return VIDEO_EXT.test(name) ? name.replace(VIDEO_EXT, '.jpg') : `${name}.jpg`;
}

const FRAME_TIMEOUT_MS = 20_000;

function waitForEvent(target: HTMLVideoElement, event: string, timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { cleanup(); reject(new Error(`timeout esperando ${event}`)); }, timeoutMs);
    const onOk = () => { cleanup(); resolve(); };
    const onErr = () => { cleanup(); reject(new Error(`el video no se pudo leer (${event})`)); };
    const cleanup = () => {
      clearTimeout(timer);
      target.removeEventListener(event, onOk);
      target.removeEventListener('error', onErr);
    };
    target.addEventListener(event, onOk, { once: true });
    target.addEventListener('error', onErr, { once: true });
  });
}

/**
 * Extrae el primer fotograma del video como JPEG (lado mayor ≤ maxDim).
 * Lanza un error si el navegador no sabe decodificar el video.
 */
export async function extractFirstVideoFrame(file: File, maxDim: number): Promise<File> {
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.setAttribute('playsinline', '');
  video.setAttribute('webkit-playsinline', '');
  video.preload = 'auto';

  const canvas = document.createElement('canvas');
  try {
    const metadata = waitForEvent(video, 'loadedmetadata', FRAME_TIMEOUT_MS);
    video.src = url;
    video.load();
    await metadata;

    if (!video.videoWidth || !video.videoHeight) throw new Error('el video no tiene imagen');

    // Safari en iOS no pinta nada en el lienzo hasta que el video tiene un
    // fotograma decodificado: se fuerza buscando un instante mínimo (0 no
    // dispara «seeked» si ya está en 0).
    if (video.readyState < 2 /* HAVE_CURRENT_DATA */) {
      const seeked = waitForEvent(video, 'seeked', FRAME_TIMEOUT_MS);
      video.currentTime = 0.001;
      try {
        await seeked;
      } catch {
        // Último intento: reproducir en silencio hasta tener un fotograma.
        const playing = waitForEvent(video, 'timeupdate', FRAME_TIMEOUT_MS);
        await video.play().catch(() => undefined);
        await playing;
        video.pause();
      }
    }

    let w = video.videoWidth;
    let h = video.videoHeight;
    if (w > maxDim || h > maxDim) {
      if (w > h) { h = Math.round(h * maxDim / w); w = maxDim; }
      else { w = Math.round(w * maxDim / h); h = maxDim; }
    }
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('sin lienzo 2D');
    ctx.drawImage(video, 0, 0, w, h);

    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.9));
    if (!blob || blob.size === 0) throw new Error('no se pudo generar el JPEG del fotograma');
    return new File([blob], videoFrameFileName(file.name), {
      type: 'image/jpeg',
      lastModified: file.lastModified,
    });
  } finally {
    video.pause();
    video.removeAttribute('src');
    video.load(); // suelta el decodificador (iOS no lo libera solo)
    URL.revokeObjectURL(url);
    canvas.width = 0;
    canvas.height = 0;
  }
}
