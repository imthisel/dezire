import { useMemo, useSyncExternalStore } from 'react'
import { create as zustandCreate, createStore, type StateCreator, type StoreApi } from 'zustand'
import { shallow } from 'zustand/shallow'

/*
 * Every store in the app is made with this `create`, never with zustand's own.
 *
 * With zustand's, a selector that builds a new list or object each time (`(s) => s.items.filter(…)`) redraws forever
 * until React gives up and takes the screen down. Here a selector runs once per change of the store, and a result with
 * the same contents as the last one counts as the same, so any selector is safe.
 */

/** Lists and plain objects are compared by what's in them; anything else (dates, sets, an account…) only by being the same one. */
const isPlain = (v: unknown) => Array.isArray(v) || (!!v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype)
const alike = (a: unknown, b: unknown) => Object.is(a, b) || (isPlain(a) && isPlain(b) && shallow(a, b))

function useStable<S, T>(api: StoreApi<S>, pick: (s: S) => T): T {
  const get = useMemo(() => {
    let last: { state: S; value: T } | null = null
    return () => {
      const state = api.getState()
      if (!last || last.state !== state) {
        const next = pick(state)
        last = { state, value: last && alike(last.value, next) ? last.value : next }
      }
      return last.value
    }
  }, [api, pick])
  return useSyncExternalStore(api.subscribe, get, get)
}

const itself = <S>(s: S) => s

const build = (init: StateCreator<unknown>) => {
  const api = createStore(init)
  const useBound = (pick: (s: unknown) => unknown = itself) => useStable(api, pick)
  return Object.assign(useBound, api)
}

/** Same use as zustand's `create`: `create<State>()(…)` or `create<State>(…)`. */
export const create = ((init?: StateCreator<unknown>) => (init ? build(init) : build)) as unknown as typeof zustandCreate
