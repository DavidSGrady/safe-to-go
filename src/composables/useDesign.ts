import { ref } from 'vue'

/**
 * Which front-page design the visitor picked from the Design menu:
 * `classic` (the current page) or `new` (the bottom-dock day view, beta).
 *
 * Kept in localStorage like the language and station choice: a setting the
 * visitor asked for, written only when they pick one. Nothing is stored for
 * visitors who never open the menu, and nothing is sent anywhere.
 */
export type Design = 'classic' | 'new'

const KEY = 'design'

function read(): Design {
  try {
    return localStorage.getItem(KEY) === 'new' ? 'new' : 'classic'
  } catch {
    return 'classic'
  }
}

// Module-level so every component sees the same choice.
const design = ref<Design>(read())

export function useDesign() {
  function setDesign(d: Design): void {
    design.value = d
    // Pads the static FAQ below #app clear of the new design's bottom dock.
    document.documentElement.classList.toggle('design-new', d === 'new')
    try {
      localStorage.setItem(KEY, d)
    } catch {
      // Private mode or storage disabled: the choice holds for this visit only.
    }
  }
  return { design, setDesign }
}
