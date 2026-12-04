import { describe, it, expect } from 'vitest';
import { isVideoFile, videoFrameFileName } from './videoFrame';

describe('isVideoFile', () => {
  it('reconoce los .MOV del iPhone por tipo o por extensión', () => {
    expect(isVideoFile({ name: 'IMG_0001.MOV', type: 'video/quicktime' })).toBe(true);
    expect(isVideoFile({ name: 'IMG_0001.MOV', type: '' })).toBe(true);
    expect(isVideoFile({ name: 'clip.mp4', type: 'video/mp4' })).toBe(true);
    expect(isVideoFile({ name: 'sin-extension', type: 'video/quicktime' })).toBe(true);
  });

  it('no toca las fotos', () => {
    expect(isVideoFile({ name: 'IMG_0001.HEIC', type: 'image/heic' })).toBe(false);
    expect(isVideoFile({ name: 'foto.jpg', type: 'image/jpeg' })).toBe(false);
    expect(isVideoFile({ name: 'raro.mov', type: 'image/jpeg' })).toBe(false);
  });
});

describe('videoFrameFileName', () => {
  it('cambia la extensión del video por .jpg', () => {
    expect(videoFrameFileName('IMG_0001.MOV')).toBe('IMG_0001.jpg');
    expect(videoFrameFileName('clip.mp4')).toBe('clip.jpg');
    expect(videoFrameFileName('sin-extension')).toBe('sin-extension.jpg');
  });
});
