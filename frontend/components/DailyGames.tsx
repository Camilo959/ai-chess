import Link from "next/link";
import type { Profile } from "@/lib/api";
import { formatWhen } from "@/lib/labels";

/** Partidas que quedan hoy con la cuota del servidor. Nada si esta no cuenta en el límite. */
export default function DailyGames({ profile, left }: { profile: Profile | null; left: number | undefined }) {
  if (!profile?.daily || left === undefined) return null;
  return (
    <p className="muted">
      {left === 0
        ? `Ya jugaste tus partidas de hoy. Tendrás más ${formatWhen(profile.daily.resetsAt)}, o sigue sin límite `
        : `${left === 1 ? "Te queda 1 partida" : `Te quedan ${left} partidas`} hoy. Sin límite `}
      <Link href="/account">con tus claves</Link>.
    </p>
  );
}
