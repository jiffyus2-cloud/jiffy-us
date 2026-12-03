import { afterEach, describe, expect, it } from 'vitest';
import { __setPreviewGeneratorForTests, getPhotoPreview } from './photoPreview';

afterEach(() => __setPreviewGeneratorForTests(null));

describe('getPhotoPreview', () => {
  it('genera las vistas previas de una en una (nunca dos originales decodificados a la vez)', async () => {
    let active = 0;
    let maxActive = 0;
    __setPreviewGeneratorForTests(async src => {
      active++;
      maxActive = Math.max(maxActive, active);
      await new Promise(r => setTimeout(r, 5));
      active--;
      return `preview:${src}`;
    });
    const results = await Promise.all(['a', 'b', 'c', 'd'].map(getPhotoPreview));
    expect(results).toEqual(['preview:a', 'preview:b', 'preview:c', 'preview:d']);
    expect(maxActive).toBe(1);
  });

  it('no repite el trabajo para la misma foto', async () => {
    let calls = 0;
    __setPreviewGeneratorForTests(async src => { calls++; return `p:${src}`; });
    await getPhotoPreview('x');
    await getPhotoPreview('x');
    expect(calls).toBe(1);
  });

  it('si falla devuelve la URL original y la cola sigue funcionando', async () => {
    __setPreviewGeneratorForTests(async src => {
      if (src === 'rota') throw new Error('boom');
      return `p:${src}`;
    });
    expect(await getPhotoPreview('rota')).toBe('rota');
    expect(await getPhotoPreview('buena')).toBe('p:buena');
  });
});
