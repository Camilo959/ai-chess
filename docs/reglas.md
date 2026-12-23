# Reglas de trabajo

## Ramas

- `main` siempre funciona. No se trabaja directamente en ella.
- Una rama por etapa: `etapa-<número>-<nombre>`, por ejemplo `etapa-9-interfaz`.
- Arreglos sueltos: `fix-<nombre>`.
- La rama se fusiona en `main` con `git merge --no-ff` cuando pasan todas las
  comprobaciones, y se sube a GitHub.

## Commits

- Formato: `tipo(área): qué cambia`, en español y en presente.
- Tipos: `feat` (nuevo), `fix` (arreglo), `docs`, `test`, `refactor`, `chore`.
- Áreas habituales: `ai`, `backend`, `frontend`, `db`, `deps`.
- Un commit por cambio que se entienda solo.
- **Sin coautores ni firmas de herramientas de IA.**

Ejemplo: `feat(ai): pausa las partidas sin cuota en vez de darlas por perdidas`

## Antes de fusionar

- [ ] `npm run typecheck` y `npm test` en `backend/`
- [ ] `npm run build` en `frontend/`
- [ ] Revisar en el navegador lo que haya cambiado en la interfaz
- [ ] CHANGELOG, `docs/plan.md` y los README al día
- [ ] Ninguna clave en los archivos que se suben (`.env` nunca se sube)

## Pruebas con las IAs reales

- Los tests automáticos nunca llaman a una API real.
- Máximo **15 peticiones por modelo y etapa** en pruebas manuales, con tope en
  el propio script.
- Las partidas de prueba se borran de Supabase al terminar.

## Base de datos

- Los cambios van en `backend/sql/schema.sql` y solo añaden: se puede ejecutar
  las veces que haga falta sin perder datos.
- Se aplican con `npx tsx scripts/migrate-db.ts` y se comprueban con
  `npx tsx scripts/test-db.ts`.

## Decisiones

- Lo que afecte al producto se consulta antes, con una recomendación.
- Lo decidido se anota en [decisiones.md](decisiones.md).
