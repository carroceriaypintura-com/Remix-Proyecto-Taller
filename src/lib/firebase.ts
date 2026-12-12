import { initializeApp } from 'firebase/app';
import {
  getAuth,
  FacebookAuthProvider,
  GoogleAuthProvider,
  signInWithRedirect,
  signInWithPopup,
  AuthProvider,
  getRedirectResult,
  signOut,
  onAuthStateChanged,
  User,
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  collection,
  setDoc,
  onSnapshot,
  query,
  orderBy,
  serverTimestamp,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

// Initialize Firebase App
const app = initializeApp(firebaseConfig);

// Initialize Firestore with specific database ID (CRITICAL REQUIREMENT)
const rawConfig = firebaseConfig as unknown as { firestoreDatabaseId?: string };
const firestoreDatabaseId =
  rawConfig.firestoreDatabaseId ||
  'ai-studio-remixremixremixp-2f705343-c737-41b5-bf0c-61e86a186964';
export const db = getFirestore(app, firestoreDatabaseId);

// Initialize Auth
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
export const facebookProvider = new FacebookAuthProvider();

// Structured Firestore Error Handling as mandated by Firebase skill
export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((p) => ({
          providerId: p.providerId,
          email: p.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// Data Types
export interface StoredReview {
  id: string;
  authorName: string;
  rating: number;
  comment: string;
  vehicle?: string;
  userId: string;
  createdAt: any;
}

// Google Auth Helpers
// El inicio es por redirección (no por ventana emergente): en el celular la
// ventana emergente se quedaba en blanco y se cerraba sola sin dejar entrar.
// El authDomain (firebaseapp.com) es distinto al dominio del sitio, y los
// navegadores modernos bloquean el almacenamiento entre dominios que
// signInWithRedirect necesita: la redirección vuelve sin sesión. La ventana
// emergente no depende de ese almacenamiento; solo si el navegador la
// bloquea se cae a redirección como último recurso.
async function loginWithProvider(provider: AuthProvider): Promise<void> {
  try {
    await signInWithPopup(auth, provider);
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/operation-not-supported-in-this-environment'
    ) {
      await signInWithRedirect(auth, provider);
      return;
    }
    console.error('Sign In error:', err);
    throw err;
  }
}

export async function loginWithGoogle(): Promise<void> {
  await loginWithProvider(googleProvider);
}

// Facebook Auth Helpers (for public reviews; same Firebase project as Google login)
export async function loginWithFacebook(): Promise<void> {
  await loginWithProvider(facebookProvider);
}

// Lee el resultado del inicio por redirección cuando la página vuelve a
// cargar. Si el inicio falló (por ejemplo, se canceló), lanza el error para
// que la pantalla lo muestre. Si no hubo redirección, devuelve null.
export async function consumeRedirectResult(): Promise<User | null> {
  try {
    const result = await getRedirectResult(auth);
    return result?.user ?? null;
  } catch (err) {
    console.error('Redirect Sign In error:', err);
    throw err;
  }
}

export function onAuthChange(callback: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, callback);
}

export async function logoutUser(): Promise<void> {
  await signOut(auth);
}

// Reviews Service
export async function addReview(review: Omit<StoredReview, 'id' | 'createdAt'>): Promise<string> {
  const reviewId = 'rev-' + Date.now().toString(36);
  const path = `reviews/${reviewId}`;
  try {
    const revRef = doc(db, 'reviews', reviewId);
    await setDoc(revRef, {
      ...review,
      id: reviewId,
      createdAt: serverTimestamp(),
    });
    return reviewId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeToReviews(onData: (reviews: StoredReview[]) => void, onError?: (err: Error) => void) {
  const path = 'reviews';
  const q = query(collection(db, path), orderBy('createdAt', 'desc'));
  return onSnapshot(
    q,
    (snapshot) => {
      const items: StoredReview[] = [];
      snapshot.forEach((docSnap) => {
        items.push(docSnap.data() as StoredReview);
      });
      onData(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
      onError?.(error instanceof Error ? error : new Error(String(error)));
    }
  );
}

// Contenido del sitio guardado en Firestore (servicios, precios y
// horario). La lectura es pública porque el sitio lo muestra; si no
// hay nada guardado se usan los valores fijos de content.ts.

export interface ServiceOverride {
  // Id del servicio al que aplica: el número de SERVICES_LIST ('01'..'07')
  // o el id de COMMON_SERVICES del cotizador ('facia', 'pulido', ...).
  id: string;
  // Nombre del servicio (título en la cuadrícula, nombre en el cotizador).
  title?: string;
  // Descripción del servicio (solo servicios del sitio).
  desc?: string;
  // Duración del servicio, por ejemplo "2 - 5 días" (solo sitio).
  time?: string;
  // Rango de precios en MXN (solo cotizador).
  minMxn?: number;
  maxMxn?: number;
}

export interface SiteContentOverride {
  services?: ServiceOverride[];
  hoursWeekday?: string;
  hoursDetailing?: string;
  updatedAt?: any;
}
