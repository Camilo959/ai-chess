# Login y claves propias

Se entra con GitHub a través de Supabase Auth. Supabase solo se usa para eso: las
partidas las sirve siempre el backend.

## Quién puede hacer qué

| Acción | Quién |
|---|---|
| Ver partidas, torneos y estadísticas; mover los dos colores a mano | Cualquiera |
| Empezar una partida con IAs | Quien tenga sesión, dentro de su límite diario |
| Mover, rendirse, reanudar o detener una partida con IAs | Solo quien la empezó |
| Enfrentar tu IA a la de otra persona | Quien tenga sesión y apodo; cada lado, dentro de su límite |
| Rendirse en esa partida | Cada persona, por su lado. Nadie puede pararla ni reanudarla |
| Torneos y partidas sin dueño (las anteriores al login) | El administrador |

- **Límite diario**: 2 partidas por persona con la cuota del servidor
  (`DAILY_GAMES_PER_USER`). Vuelve a cero a las 00:00 UTC, las 19:00 en Colombia.
  Reanudar una partida no vuelve a contar.
- **Claves propias**: si la persona guardó la de todos los servicios que usa la
  partida, juega con ellas y sin límite. Si le falta una, esa la pone el servidor y
  la partida cuenta.
- **Tu IA contra la de otra persona**: cada lado va aparte. Quien tiene la clave de su
  modelo la usa solo para su IA; a quien no la tiene, le cuenta como una de sus partidas.
- **Administrador**: el usuario de GitHub de `ADMIN_GITHUB_LOGIN`. Juega sin límite.

## Configurarlo (unos 5 minutos)

`TU_REF` es el identificador del proyecto de Supabase: sale en su dirección,
`supabase.com/dashboard/project/TU_REF`.

1. **GitHub**, en [Developer settings](https://github.com/settings/developers):
   *New OAuth App*.
   - Application name: `AI Chess`
   - Homepage URL: `http://localhost:3001`
   - Authorization callback URL: `https://TU_REF.supabase.co/auth/v1/callback`
   - *Register application* y después *Generate a new client secret*. Deja la página
     abierta: el secreto solo se ve una vez.
2. **Supabase**, en *Authentication → Sign In / Providers → GitHub*: actívalo, pega
   el Client ID y el Client Secret, y guarda.
3. **Supabase**, en *Authentication → URL Configuration*:
   - Site URL: `http://localhost:3001`
   - Redirect URLs: añade `http://localhost:3001/**`
4. **`backend/.env`**:
   - `SUPABASE_URL=https://TU_REF.supabase.co`
   - `ADMIN_GITHUB_LOGIN=` tu usuario de GitHub
   - `USER_KEYS_SECRET=` lo que imprima
     `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`
5. **`frontend/.env.local`**:
   - `NEXT_PUBLIC_SUPABASE_URL=https://TU_REF.supabase.co`
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=` la *Publishable key* de
     *Settings → API Keys* (empieza por `sb_publishable_`)
6. Aplica el esquema con `npx tsx scripts/migrate-db.ts` desde `backend/` y reinicia
   los dos servidores.

Al desplegar hay que añadir el dominio definitivo en los pasos 1 y 3.

## Cómo está protegido

- El backend comprueba la firma de cada sesión con las claves públicas del proyecto
  (`/auth/v1/.well-known/jwks.json`). El proyecto debe firmar con ES256 o RS256, no
  con el secreto antiguo (HS256).
- Quién es administrador se lee de `auth.identities`. Los datos de `user_metadata`
  no sirven: cada usuario puede cambiar los suyos.
- Solo valen cuentas de GitHub. Con registro por correo bastaría crear cuentas para
  saltarse el límite.
- Las claves de API se cifran con AES-256-GCM y nunca salen del backend. Si se pierde
  o se cambia `USER_KEYS_SECRET`, dejan de poder leerse y hay que guardarlas otra vez.
- La clave pública de Supabase está en el navegador, así que todas las tablas tienen
  RLS activado y ninguna política: su API no puede leer ni escribir nada. Una tabla
  nueva debe llevar también `enable row level security`; lo comprueba
  `scripts/test-db.ts`.
- Sin `SUPABASE_URL`, el backend cierra todo lo que gasta cuota (503
  `LOGIN_DISABLED`).

## Borrar la cuenta

Se hace desde la página de la cuenta, al momento y sin vuelta atrás.

| Se elimina | Queda |
|---|---|
| Usuario, identidad y sesiones de Supabase Auth, con su token de GitHub | Las partidas, sin id, apodo ni estrategia |
| Claves, su lista de uso, apodo y contadores diarios | Hasta el día siguiente, las partidas de hoy con una huella (HMAC con `USER_KEYS_SECRET`) de su id de GitHub |

Las partidas en curso se cierran antes. El borrado de la cuenta va en una sola transacción:
si falla, la cuenta sigue y se puede repetir.
