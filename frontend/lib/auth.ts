import { AuthClient } from "@supabase/auth-js";

/**
 * Sesión con GitHub a través de Supabase Auth. Supabase solo se usa para entrar:
 * los datos los sirve siempre el backend, que comprueba el token de la sesión.
 * La clave es la pública ("publishable"): puede estar en el navegador.
 */
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

export const loginAvailable = Boolean(url && key);

let client: InstanceType<typeof AuthClient> | undefined;

/** Solo en el navegador. Al crearse completa el inicio de sesión si se vuelve de GitHub. */
function auth() {
  client ??= new AuthClient({
    url: `${url}/auth/v1`,
    headers: { apikey: key! },
    storageKey: "ai-chess-session",
    flowType: "pkce",
    detectSessionInUrl: true,
    persistSession: true,
    autoRefreshToken: true,
  });
  return client;
}

/** Avisa del id de quien tiene la sesión (null: nadie), ahora y cada vez que cambie. */
export function watchSession(onUser: (id: string | null) => void, onError: (message: string) => void): () => void {
  if (!loginAvailable) {
    onUser(null);
    return () => {};
  }
  const { data } = auth().onAuthStateChange((_event, session) => onUser(session?.user.id ?? null));
  void auth().initialize().then(({ error }) => {
    if (!error) return;
    onError("No se completó el inicio de sesión con GitHub. Inténtalo otra vez.");
    window.history.replaceState(null, "", window.location.pathname); // sin el error, para poder recargar
  });
  return () => data.subscription.unsubscribe();
}

/** Token para el backend, renovado si había caducado. undefined sin sesión. */
export async function sessionToken(): Promise<string | undefined> {
  if (!loginAvailable) return undefined;
  const { data } = await auth().getSession();
  return data.session?.access_token;
}

/** Lleva a GitHub y vuelve a esta misma página. */
export async function signIn(): Promise<void> {
  const { error } = await auth().signInWithOAuth({
    provider: "github",
    options: { redirectTo: window.location.origin + window.location.pathname },
  });
  if (error) throw error;
}

/** Cierra la sesión de este navegador; las de otros dispositivos siguen. */
export async function signOut(): Promise<void> {
  const { error } = await auth().signOut({ scope: "local" });
  if (error) throw error;
}
