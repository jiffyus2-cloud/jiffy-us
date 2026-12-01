import { describe, it, expect, vi, afterEach } from 'vitest';
import { parseDuration, pickerUrl, createPickerSession, sortByCaptureDate } from './googlePhotosPicker';

describe('Google Fotos picker', () => {
  it('parseDuration lee la duración de Google ("5s", "1799.5s")', () => {
    expect(parseDuration('5s', 0)).toBe(5000);
    expect(parseDuration('1799.5s', 0)).toBe(1799500);
    expect(parseDuration(undefined, 3000)).toBe(3000);
    expect(parseDuration('raro', 3000)).toBe(3000);
  });

  it('pickerUrl añade /autoclose sin duplicar la barra', () => {
    expect(pickerUrl({ id: 'a', pickerUri: 'https://photos.google.com/picker/abc' }))
      .toBe('https://photos.google.com/picker/abc/autoclose');
    expect(pickerUrl({ id: 'a', pickerUri: 'https://photos.google.com/picker/abc/' }))
      .toBe('https://photos.google.com/picker/abc/autoclose');
  });

  it('sortByCaptureDate ordena por fecha; empate por nombre; sin fecha al final', () => {
    const item = (id: string, createTime?: string, filename?: string) =>
      ({ id, createTime, mediaFile: { baseUrl: 'u', filename } });
    const out = sortByCaptureDate([
      item('sinFecha1'),
      item('c', '2024-03-01T10:00:00Z', 'c.jpg'),
      item('a', '2023-12-25T08:00:00Z', 'a.jpg'),
      item('img10', '2024-01-01T00:00:00Z', 'IMG_10.jpg'),
      item('img2', '2024-01-01T00:00:00Z', 'IMG_2.jpg'),
      item('sinFecha2', 'no-es-fecha'),
    ]);
    expect(out.map(i => i.id)).toEqual(['a', 'img2', 'img10', 'c', 'sinFecha1', 'sinFecha2']);
  });

  afterEach(() => vi.unstubAllGlobals());

  it("createPickerSession limita las fotos solo si se pide (portada = 1)", async () => {
    const bodies: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
      bodies.push(String(init.body));
      return new Response(JSON.stringify({ id: "s", pickerUri: "u" }), { status: 200 });
    }));
    await createPickerSession("tok", 1);
    await createPickerSession("tok");
    expect(JSON.parse(bodies[0])).toEqual({ pickingConfig: { maxItemCount: "1" } });
    expect(JSON.parse(bodies[1])).toEqual({});
  });
});
