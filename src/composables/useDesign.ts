import { ref } from 'vue'

/**
 * Which front page the visitor picked from the menu: `classic` (the standard
 * page), `new` (the bottom-dock day view), `short` (one sentence, a picture
 * and the times) or `calendar` (the week).
 *
 * Kept in localStorage like the language and station choice: a setting the
 * visitor asked for, written only when they pick one. Nothing is stored for
 * visitors who never open the menu, and the stored choice is never sent
 * anywhere (picking one is counted, as a bare total).
 */
export type Design = 'classic' | 'new' | 'short' | 'calendar'

const KEY = 'design'
const ALL: Design[] = ['classic', 'new', 'short', 'calendar']

function read(): Design {
  try {
    return ALL.find((d) => d === localStorage.getItem(KEY)) ?? 'classic'
  } catch {
    return 'classic'
  }
}

// Module-level so every component sees the same choice.
const design = ref<Design>(read())

/** The diagram, for this visit only: the remembered choice stays as it is. */
export function showDiagram(): void {
  if (design.value === 'short' || design.value === 'calendar') design.value = 'classic'
}

export function useDesign() {
  function setDesign(d: Design): void {
    design.value = d
    try {
      localStorage.setItem(KEY, d)
    } catch {
      // Private mode or storage disabled: the choice holds for this visit only.
    }
  }
  return { design, setDesign }
}
