import { afterEach, describe, expect, it } from 'vitest';
import { __setPreviewGeneratorForTests, forgetPhotoPreview, getPhotoPreview, releasePhotoPreview } from './photoPreview';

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

  it('las fotos que ya salieron de pantalla dejan la cola; las que siguen a la vista, no', async () => {
    const made: string[] = [];
    __setPreviewGeneratorForTests(async src => {
      made.push(src);
      await new Promise(r => setTimeout(r, 2));
      return `p:${src}`;
    });
    const first = getPhotoPreview('1');
    void getPhotoPreview('2');
    void getPhotoPreview('3');
    void getPhotoPreview('3'); // en dos marcos a la vez
    const last = getPhotoPreview('4');
    releasePhotoPreview('1'); // ya empezada: termina
    releasePhotoPreview('2');
    releasePhotoPreview('3'); // el otro marco la sigue queriendo
    expect(await first).toBe('p:1');
    expect(await last).toBe('p:4');
    expect(made).toEqual(['1', '3', '4']);
    expect(await getPhotoPreview('2')).toBe('p:2'); // si vuelve a hacer falta, se hace
  });

  it('si falla devuelve la URL original y la cola sigue funcionando', async () => {
    __setPreviewGeneratorForTests(async src => {
      if (src === 'rota') throw new Error('boom');
      return `p:${src}`;
    });
    expect(await getPhotoPreview('rota')).toBe('rota');
    expect(await getPhotoPreview('buena')).toBe('p:buena');
  });

  it('un fallo no queda en caché: la siguiente petición lo reintenta', async () => {
    let calls = 0;
    __setPreviewGeneratorForTests(async src => {
      if (++calls === 1) throw new Error('sin red');
      return `p:${src}`;
    });
    expect(await getPhotoPreview('x')).toBe('x');
    expect(await getPhotoPreview('x')).toBe('p:x');
  });

  it('una copia que no se pudo pintar se rehace, sin que soltar la vieja cancele la nueva', async () => {
    let calls = 0;
    __setPreviewGeneratorForTests(async src => `p${++calls}:${src}`);
    const old = getPhotoPreview('x');
    forgetPhotoPreview('x', await old);
    await Promise.resolve();
    const fresh = getPhotoPreview('x');
    releasePhotoPreview('x', old);
    expect(await fresh).toBe('p2:x');
  });
});
