import { initializeApp, getApps } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import { getStorage } from 'firebase/storage';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID
};

// Inicializa Firebase
const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApps()[0];
const auth = getAuth(app);
const db = getFirestore(app);
const storage = getStorage(app);
// Por defecto Firebase reintenta cada subida hasta 10 min y cada operación 2 min:
// con mala red el botón "Guardar borrador" parecía trabado. Mejor fallar antes
// (el guardado se aborta entero y el diseño sigue intacto) y dejar reintentar.
storage.maxUploadRetryTime = 2 * 60 * 1000;
storage.maxOperationRetryTime = 60 * 1000;

export { app, auth, db, storage };