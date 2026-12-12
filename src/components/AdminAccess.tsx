import { lazy, Suspense, useEffect, useState } from 'react';
import { onIdTokenChanged } from 'firebase/auth';
import { auth, consumeRedirectResult, loginWithEmail, loginWithGoogle, logoutUser, requireAdministrator } from '../lib/firebase';

const GoogleWorkspaceHub = lazy(() => import('./GoogleWorkspaceHub'));

export default function AdminAccess() {
  const [status, setStatus] = useState<'checking' | 'signed-out' | 'denied' | 'allowed'>('checking');
  const [error, setError] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    const robots = document.createElement('meta');
    robots.name = 'robots';
    robots.content = 'noindex, nofollow';
    document.head.appendChild(robots);
    // Si se vuelve de Google por redirección, aquí se recoge el error.
    consumeRedirectResult().catch((err: unknown) => {
      const code = (err as { code?: string })?.code;
      setError(`No se pudo iniciar sesión. Intenta nuevamente.${code ? ` (${code})` : ''}`);
    });
    let generation = 0;
    const stop = onIdTokenChanged(auth, async user => {
      const current = ++generation;
      setStatus('checking');
      if (!user) { setStatus('signed-out'); return; }
      try {
        await requireAdministrator();
        if (generation === current) setStatus('allowed');
      } catch {
        if (generation === current) setStatus('denied');
      }
    });
    return () => { generation++; stop(); robots.remove(); };
  }, []);

  async function signInWithEmail(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    setSending(true);
    try { await loginWithEmail(email, password); }
    catch (err) {
      const code = (err as { code?: string })?.code;
      const messages: Record<string, string> = {
        'auth/invalid-credential': 'Correo o contraseña incorrectos.',
        'auth/wrong-password': 'Correo o contraseña incorrectos.',
        'auth/user-not-found': 'Correo o contraseña incorrectos.',
        'auth/invalid-email': 'Escribe un correo válido.',
        'auth/user-disabled': 'Esta cuenta está inhabilitada.',
        'auth/too-many-requests': 'Demasiados intentos. Espera unos minutos y vuelve a intentar.',
        'auth/network-request-failed': 'No hubo conexión. Revisa tu internet e intenta otra vez.',
        'auth/operation-not-allowed': 'El acceso con correo no está habilitado.',
      };
      setError(messages[code ?? ''] ?? `No se pudo iniciar sesión. Intenta nuevamente.${code ? ` (${code})` : ''}`);
    } finally { setSending(false); }
  }

  async function signIn() {
    setError('');
    try { await loginWithGoogle(); }
    catch (err) {
      const code = (err as { code?: string })?.code;
      setError(`No se pudo iniciar sesión. Intenta nuevamente.${code ? ` (${code})` : ''}`);
    }
  }

  return (
    <main className="min-h-screen bg-[#07090c] text-white p-6 flex items-center justify-center">
      {status === 'allowed' ? (
        <Suspense fallback={<p>Cargando administración…</p>}>
          <GoogleWorkspaceHub isOpen onClose={() => { window.location.href = '/'; }} />
        </Suspense>
      ) : (
        <section className="max-w-md space-y-5 rounded-2xl border border-white/10 p-6">
          <h1 className="text-2xl font-bold">Acceso privado</h1>
          {status === 'checking' && <p>Verificando permisos…</p>}
          {status === 'signed-out' && <>
            <p>Solo el propietario y las personas autorizadas pueden ingresar.</p>
            <form className="space-y-3" onSubmit={signInWithEmail}>
              <label className="block space-y-1">
                <span>Correo</span>
                <input
                  className="w-full rounded-xl border border-white/15 bg-white/5 px-4 py-3 text-white placeholder:text-white/40"
                  type="email" autoComplete="username" required
                  placeholder="correo@ejemplo.com"
                  value={email} onChange={event => setEmail(event.target.value)}
                />
              </label>
              <label className="block space-y-1">
                <span>Contraseña</span>
                <input
                  className="w-full rounded-xl border border-white/15 bg-white/5 px-4 py-3 text-white placeholder:text-white/40"
                  type="password" autoComplete="current-password" required
                  placeholder="Tu contraseña"
                  value={password} onChange={event => setPassword(event.target.value)}
                />
              </label>
              <button className="action-pill action-blue w-full" type="submit" disabled={sending}>
                {sending ? 'Entrando…' : 'Entrar con correo'}
              </button>
            </form>
            <p className="text-center text-white/50">o</p>
            <button className="action-pill action-blue w-full" onClick={signIn}>Iniciar sesión con Google</button>
          </>}
          {status === 'denied' && <>
            <p role="alert">Tu cuenta no tiene permisos de administración.</p>
            <button className="action-pill action-blue" onClick={() => { void logoutUser(); }}>Cerrar sesión</button>
          </>}
          {error && <p role="alert">{error}</p>}
          <a className="block underline" href="/">Volver al sitio público</a>
        </section>
      )}
    </main>
  );
}
