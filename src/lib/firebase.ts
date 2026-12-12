import { initializeApp } from 'firebase/app';
import {
  getAuth,
  FacebookAuthProvider,
  GoogleAuthProvider,
  signInWithRedirect,
  signInWithPopup,
  signInWithEmailAndPassword,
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
  deleteDoc,
  onSnapshot,
  query,
  orderBy,
  updateDoc,
  serverTimestamp,
  getDocFromServer,
} from 'firebase/firestore';
import { isOwner, canUseAdministration } from './adminPolicy';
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
export interface StoredQuote {
  id: string;
  clientName: string;
  clientPhone: string;
  clientEmail?: string;
  vehicleMake: string;
  vehicleModel: string;
  vehicleYear: string;
  serviceType: string;
  description: string;
  estimatedRange: string;
  status: 'recibida' | 'en_revision' | 'presupuestada' | 'en_taller' | 'entregada';
  userId: string;
  adminNotes?: string;
  // Fotos adjuntas desde el cotizador web (hallazgos 2.1 y 2.2): se
  // guardan junto con la cotización porque el proyecto no tiene
  // Firebase Storage activado. `photoUrls` queda reservado para cuando
  // las fotos vivan en un alojamiento con URL pública.
  photoUrls?: string[];
  photoData?: string[];
  photoCount?: number;
  photoStorage?: 'inline' | 'none';
  source?: string;
  createdAt: any;
  updatedAt: any;
}

export interface StoredReview {
  id: string;
  authorName: string;
  rating: number;
  comment: string;
  vehicle?: string;
  userId: string;
  createdAt: any;
}

// Mensaje entrante de WhatsApp guardado por el webhook de Meta.
// `timestamp` es la hora del mensaje según Meta (segundos desde epoch);
// `receivedAt` es cuando lo guardó el servidor.
export interface StoredWhatsappMessage {
  id: string;
  wamid: string;
  from: string;
  type: string;
  text: string;
  timestamp: number;
  status: 'nuevo' | 'leido' | 'contestado';
  receivedAt: any;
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

// Puerta de correo y contraseña del panel: el inicio con Google falla
// antes de abrir el selector (auth/internal-error), así que el dueño
// entra con su correo del taller y una contraseña creada en la consola
// de Firebase. No hay registro público: solo inicia sesión.
export async function loginWithEmail(email: string, password: string): Promise<void> {
  await signInWithEmailAndPassword(auth, email.trim(), password);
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

// UI checks improve behavior; deployed Firestore rules remain the security boundary.
export async function requireAdministrator(): Promise<User> {
  const user = auth.currentUser;
  if (!user) throw new Error('Acceso no autorizado.');
  if (isOwner(user)) return user;
  const membership = await getDocFromServer(doc(db, 'admins', user.uid));
  if (auth.currentUser?.uid !== user.uid || !canUseAdministration(user, membership.exists())) {
    throw new Error('Acceso no autorizado.');
  }
  return user;
}

// Quotes Service
export async function saveQuote(quote: Omit<StoredQuote, 'id' | 'createdAt' | 'updatedAt'>): Promise<string> {
  await requireAdministrator();
  const quoteId = 'cot-' + Date.now().toString(36) + '-' + Math.random().toString(36).substring(2, 6);
  const path = `quotes/${quoteId}`;
  try {
    const quoteRef = doc(db, 'quotes', quoteId);
    await setDoc(quoteRef, {
      ...quote,
      id: quoteId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return quoteId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeToQuotes(onData: (quotes: StoredQuote[]) => void, onError?: (err: Error) => void) {
  let disposed = false;
  let unsubscribe = () => {};
  requireAdministrator().then(() => {
    if (disposed) return;
    unsubscribe = onSnapshot(
      query(collection(db, 'quotes'), orderBy('createdAt', 'desc')),
      snapshot => onData(snapshot.docs.map(item => item.data() as StoredQuote)),
      error => onError?.(error)
    );
  }).catch(error => { if (!disposed) { onData([]); onError?.(error); } });
  return () => { disposed = true; unsubscribe(); };
}

export async function updateQuoteStatus(quoteId: string, newStatus: StoredQuote['status'], adminNotes?: string) {
  await requireAdministrator();
  const path = `quotes/${quoteId}`;
  try {
    const updatePayload: Record<string, any> = {
      status: newStatus,
      updatedAt: serverTimestamp(),
    };
    if (adminNotes !== undefined) updatePayload.adminNotes = adminNotes;
    await updateDoc(doc(db, 'quotes', quoteId), updatePayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// Borrar una cotización (solo admin). Sirve para quitar solicitudes de
// prueba o spam del panel.
export async function deleteQuote(quoteId: string) {
  await requireAdministrator();
  const path = `quotes/${quoteId}`;
  try {
    await deleteDoc(doc(db, 'quotes', quoteId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeToWhatsappMessages(onData: (messages: StoredWhatsappMessage[]) => void, onError?: (err: Error) => void) {
  let disposed = false;
  let unsubscribe = () => {};
  requireAdministrator().then(() => {
    if (disposed) return;
    unsubscribe = onSnapshot(
      query(collection(db, 'whatsapp_messages'), orderBy('timestamp', 'desc')),
      snapshot => onData(snapshot.docs.map(item => item.data() as StoredWhatsappMessage)),
      error => onError?.(error)
    );
  }).catch(error => { if (!disposed) { onData([]); onError?.(error); } });
  return () => { disposed = true; unsubscribe(); };
}

export async function updateWhatsappMessageStatus(messageId: string, newStatus: StoredWhatsappMessage['status']) {
  await requireAdministrator();
  const path = `whatsapp_messages/${messageId}`;
  try {
    await updateDoc(doc(db, 'whatsapp_messages', messageId), {
      status: newStatus,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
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

// ---- Herramientas del administrador (/administracion) ----
// Fotos y videos de la galería y el contenido editable del sitio
// (servicios, precios y horario) viven en colecciones propias. Solo el
// admin puede escribir; la lectura es pública porque el sitio las
// muestra. Las reglas de Firestore son el límite real de seguridad;
// requireAdministrator() es solo una comprobación previa en la interfaz.
// Mientras las reglas nuevas no estén publicadas en la consola de
// Firebase, estas escrituras fallan con permiso denegado.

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

export interface StoredGalleryPhoto {
  id: string;
  imageData: string;
  title: string;
  createdAt: any;
  createdBy?: string;
}

export async function saveGalleryPhoto(imageData: string, title: string): Promise<string> {
  const user = await requireAdministrator();
  const photoId = 'gal-' + Date.now().toString(36) + '-' + Math.random().toString(36).substring(2, 6);
  const path = `gallery_photos/${photoId}`;
  try {
    await setDoc(doc(db, 'gallery_photos', photoId), {
      id: photoId,
      imageData,
      title,
      createdAt: serverTimestamp(),
      createdBy: user.email ?? user.uid,
    });
    return photoId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteGalleryPhoto(photoId: string) {
  await requireAdministrator();
  const path = `gallery_photos/${photoId}`;
  try {
    await deleteDoc(doc(db, 'gallery_photos', photoId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeToGalleryPhotosAdmin(onData: (photos: StoredGalleryPhoto[]) => void, onError?: (err: Error) => void) {
  let disposed = false;
  let unsubscribe = () => {};
  requireAdministrator().then(() => {
    if (disposed) return;
    unsubscribe = onSnapshot(
      query(collection(db, 'gallery_photos'), orderBy('createdAt', 'desc')),
      snapshot => onData(snapshot.docs.map(item => item.data() as StoredGalleryPhoto)),
      error => onError?.(error)
    );
  }).catch(error => { if (!disposed) { onData([]); onError?.(error); } });
  return () => { disposed = true; unsubscribe(); };
}

export interface StoredWorkshopVideo {
  id: string;
  url: string;
  title: string;
  createdAt: any;
  createdBy?: string;
}

export async function saveWorkshopVideo(url: string, title: string): Promise<string> {
  const user = await requireAdministrator();
  const videoId = 'vid-' + Date.now().toString(36) + '-' + Math.random().toString(36).substring(2, 6);
  const path = `workshop_videos/${videoId}`;
  try {
    await setDoc(doc(db, 'workshop_videos', videoId), {
      id: videoId,
      url,
      title,
      createdAt: serverTimestamp(),
      createdBy: user.email ?? user.uid,
    });
    return videoId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteWorkshopVideo(videoId: string) {
  await requireAdministrator();
  const path = `workshop_videos/${videoId}`;
  try {
    await deleteDoc(doc(db, 'workshop_videos', videoId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeToWorkshopVideosAdmin(onData: (videos: StoredWorkshopVideo[]) => void, onError?: (err: Error) => void) {
  let disposed = false;
  let unsubscribe = () => {};
  requireAdministrator().then(() => {
    if (disposed) return;
    unsubscribe = onSnapshot(
      query(collection(db, 'workshop_videos'), orderBy('createdAt', 'desc')),
      snapshot => onData(snapshot.docs.map(item => item.data() as StoredWorkshopVideo)),
      error => onError?.(error)
    );
  }).catch(error => { if (!disposed) { onData([]); onError?.(error); } });
  return () => { disposed = true; unsubscribe(); };
}

// Guarda el contenido editable del sitio (servicios, precios y horario)
// en un solo documento: site_content/general. Solo se guardan los valores
// que difieren de los fijos de content.ts.
export async function saveSiteContent(data: Omit<SiteContentOverride, 'updatedAt'>): Promise<void> {
  await requireAdministrator();
  const path = 'site_content/general';
  try {
    await setDoc(doc(db, 'site_content', 'general'), {
      ...data,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// Borra el documento de contenido editable: el sitio vuelve a mostrar
// los valores fijos de content.ts.
export async function deleteSiteContent(): Promise<void> {
  await requireAdministrator();
  const path = 'site_content/general';
  try {
    await deleteDoc(doc(db, 'site_content', 'general'));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
