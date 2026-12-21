/** Mismo correo que `isOwner()` en firestore.rules y `OwnerGuard` en el backend. */
export const OWNER_EMAIL = 'jiffyus2@gmail.com';

export const isOwnerEmail = (email: string | null | undefined): boolean =>
  (email || '').toLowerCase() === OWNER_EMAIL;
