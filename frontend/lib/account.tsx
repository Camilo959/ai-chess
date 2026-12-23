"use client";

import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { getProfile, type Profile } from "./api";
import * as auth from "./auth";

interface Account {
  /** null: sin sesión. undefined: aún no se sabe. */
  userId: string | null | undefined;
  /** Llega un poco después que userId; null si no hay sesión o el backend no responde. */
  profile: Profile | null;
  error: string | null;
  signIn: () => void;
  signOut: () => void;
  /** Vuelve a pedir el perfil. */
  refresh: () => Promise<void>;
  setProfile: (profile: Profile) => void;
}

const AccountContext = createContext<Account | null>(null);

/** Quién tiene la sesión, para toda la web. */
export function AccountProvider({ children }: { children: ReactNode }) {
  const [userId, setUserId] = useState<string | null>();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState<string | null>(null);

  const path = usePathname();

  useEffect(() => auth.watchSession(setUserId, setError), []);

  const refresh = useCallback(async () => {
    if (!userId) return setProfile(null);
    try {
      const next = await getProfile();
      if (next.id === userId) setProfile(next);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error inesperado");
    }
  }, [userId]);

  // También al cambiar de página: empezar una partida gasta una de las de hoy.
  useEffect(() => {
    void refresh();
  }, [refresh, path]);

  const signIn = useCallback(() => {
    setError(null);
    auth.signIn().catch(() => setError("No se pudo abrir el inicio de sesión de GitHub."));
  }, []);
  const signOut = useCallback(() => {
    setError(null);
    auth.signOut().catch(() => setError("No se pudo cerrar la sesión. Comprueba tu conexión."));
  }, []);

  return (
    <AccountContext value={{ userId, profile: userId ? profile : null, error, signIn, signOut, refresh, setProfile }}>
      {children}
    </AccountContext>
  );
}

export function useAccount(): Account {
  const account = useContext(AccountContext);
  if (!account) throw new Error("useAccount fuera de AccountProvider");
  return account;
}
