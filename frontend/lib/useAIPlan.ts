"use client";

import { useState } from "react";
import { useAccount } from "./account";
import { saveAlias } from "./api";

/** Estado del formulario de AIPlan. `settle` guarda el apodo, si faltaba, antes de jugar. */
export function useAIPlan() {
  const { profile, setProfile } = useAccount();
  const [strategy, setStrategy] = useState("");
  const [alias, setAlias] = useState("");
  const needsAlias = Boolean(profile && !profile.alias);

  return {
    fields: { strategy, onStrategy: setStrategy, alias: needsAlias ? alias : undefined, onAlias: setAlias },
    strategy,
    ready: Boolean(profile && strategy.trim() && (!needsAlias || alias.trim())),
    settle: async () => {
      if (needsAlias) setProfile(await saveAlias(alias));
    },
  };
}
