import type { ProductType } from '../components/ProductSelection';

/**
 * Lectura del diseño guardado en un pedido (`orders/{id}`) para abrirlo en el
 * editor. La comparten el editor (Creator) y el modo de revisión, para que los
 * dos muestren exactamente lo mismo.
 */
export const detectProductType = (order: any): ProductType => {
  const productTypeStr = String(order.productType || order.product?.type || order.product?.id || order.product?.name || '').toLowerCase();
  return productTypeStr.includes('calendar') || productTypeStr.includes('calendario') ? 'calendar' : 'album';
};

export const buildDesignDataFromOrder = (order: any, detectedType: ProductType) => {
  const photos = detectedType === 'album'
    ? (order.pages?.map((p: any) => p.images || []) || [])
    : (order.photos || []);

  // Reconstruir photoCrops desde pages[i].crops (fuente de verdad) con fallback al campo raíz
  let photoCrops: Record<string, any> = {};
  if (detectedType === 'album' && order.pages?.length) {
    order.pages.forEach((page: any, i: number) => {
      const crops = page.crops || {};
      Object.keys(crops).forEach(j => {
        photoCrops[`${i}-${j}`] = crops[Number(j)];
      });
    });
  } else {
    photoCrops = order.photoCrops || {};
  }
  // Completar con el campo raíz si alguna clave falta
  const rootCrops = order.photoCrops || {};
  Object.keys(rootCrops).forEach(k => {
    if (!photoCrops[k]) photoCrops[k] = rootCrops[k];
  });

  // Construir fileSignatures placeholder desde pages para habilitar detección de duplicados
  const fileSignatures = detectedType === 'album'
    ? (order.pages?.map((p: any) => (p.images || []).map((url: string) => url || '')) || [])
    : [];

  return {
    photos,
    photoCrops,
    fileSignatures,
    textBoxSlots: order.textBoxSlots || {},
    pageLayouts: order.pageLayouts || {},
    pageLayoutVariants: order.pageLayoutVariants || {},
    photoDrawer: detectedType === 'album' && Array.isArray(order.photoDrawer) ? (order.photoDrawer as string[]) : null,
    customization: order.customization,
    coverData: order.coverData,
  };
};

/** Pedidos con la marca `'uploaded'` en vez de la foto de portada: la foto real está en `coverData`. */
export const restoreAlbumCover = (customization: any, coverData: any) => {
  if (
    customization?.coverContent?.coverImage !== 'uploaded' ||
    !coverData?.image ||
    coverData.image === 'uploaded'
  ) return customization;
  return {
    ...customization,
    coverContent: { ...customization.coverContent, coverImage: coverData.image },
  };
};
