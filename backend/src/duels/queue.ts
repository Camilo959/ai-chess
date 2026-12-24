/**
 * Los cambios de una misma partida, de uno en uno: dos peticiones a la vez leerían
 * la misma versión y una pisaría a la otra.
 */
export function createQueues() {
  const queues = new Map<string, Promise<void>>()

  return function locked<T>(gameId: string, task: () => Promise<T>): Promise<T> {
    const run = (queues.get(gameId) ?? Promise.resolve()).then(task)
    const settled = run.then(() => {}, () => {})
    queues.set(gameId, settled)
    void settled.then(() => {
      if (queues.get(gameId) === settled) queues.delete(gameId)
    })
    return run
  }
}
