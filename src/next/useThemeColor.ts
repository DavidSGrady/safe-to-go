import { onBeforeUnmount, watch, type Ref } from 'vue'

/** Let the phone's status bar take the colour of `el` while `key` changes, and hand it back afterwards. */
export function useThemeColor(el: Ref<HTMLElement | null>, key: () => unknown): void {
  const metas = [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')]
  const original = metas.map((m) => m.content)
  watch(
    [el, key],
    () => {
      if (!el.value) return
      const color = getComputedStyle(el.value).backgroundColor
      metas.forEach((m) => (m.content = color))
    },
    { flush: 'post' },
  )
  onBeforeUnmount(() => metas.forEach((m, i) => (m.content = original[i])))
}
