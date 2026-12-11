import { describe, expect, it } from 'vitest';
import { imageFilesOf } from './useFileDrop';

describe('imageFilesOf', () => {
  it('acepta lo mismo que el selector de fotos, también sin tipo (HEIC y RAW en Windows)', () => {
    const names = ['a.JPG', 'b.heic', 'c.png', 'd.cr2', 'notas.pdf', 'video.mp4', 'carpeta'];
    expect(imageFilesOf(names.map(n => new File(['x'], n))).map(f => f.name)).toEqual(['a.JPG', 'b.heic', 'c.png', 'd.cr2']);
  });
});
