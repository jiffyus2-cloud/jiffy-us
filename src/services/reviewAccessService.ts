import { doc, getDocFromServer, writeBatch } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { deriveReviewKey, newReviewSalt, REVIEW_KEY_ITERATIONS } from '../app/utils/reviewKey';

/**
 * Contraseña del modo de revisión, comprobada por las reglas de Firestore:
 * `review_keys` no se puede listar, así que solo quien sabe la contraseña conoce
 * el id que existe. `review_access/config` (la sal) solo se puede crear una vez;
 * para cambiar la contraseña hay que borrar ambos en la consola de Firebase.
 */
export interface ReviewAccessConfig {
  salt: string;
  iterations: number;
}

const configRef = () => doc(db, 'review_access', 'config');

/** `null` si todavía no se ha creado la contraseña. */
export async function getReviewAccessConfig(): Promise<ReviewAccessConfig | null> {
  const snap = await getDocFromServer(configRef());
  return snap.exists() ? (snap.data() as ReviewAccessConfig) : null;
}

export async function createReviewPassword(password: string): Promise<void> {
  const salt = newReviewSalt();
  const key = await deriveReviewKey(password, salt, REVIEW_KEY_ITERATIONS);
  const createdAt = new Date().toISOString();
  // Los dos a la vez: con la config sola, nadie podría entrar nunca.
  const batch = writeBatch(db);
  batch.set(doc(db, 'review_keys', key), { createdAt });
  batch.set(configRef(), { salt, iterations: REVIEW_KEY_ITERATIONS, createdAt });
  await batch.commit();
}

export async function checkReviewPassword(password: string, config: ReviewAccessConfig): Promise<boolean> {
  const key = await deriveReviewKey(password, config.salt, config.iterations);
  return (await getDocFromServer(doc(db, 'review_keys', key))).exists();
}
