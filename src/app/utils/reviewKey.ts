/**
 * Clave del modo de revisión. La contraseña nunca se guarda ni se envía: se
 * convierte en un id imposible de adivinar (PBKDF2 con sal aleatoria) y lo que
 * se comprueba es si existe `review_keys/{id}` en Firestore.
 */
export const REVIEW_KEY_ITERATIONS = 600_000;
export const REVIEW_PASSWORD_MIN = 10;

const toHex = (bytes: Uint8Array) => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');

export const newReviewSalt = (): string => toHex(crypto.getRandomValues(new Uint8Array(16)));

export async function deriveReviewKey(password: string, salt: string, iterations = REVIEW_KEY_ITERATIONS): Promise<string> {
  const enc = new TextEncoder();
  // NFKC: una «ñ» o una tilde escritas en Mac y en Windows deben dar la misma clave.
  const material = await crypto.subtle.importKey('raw', enc.encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations },
    material,
    256,
  );
  return toHex(new Uint8Array(bits));
}
