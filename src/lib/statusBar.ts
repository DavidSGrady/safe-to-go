import { onBeforeUnmount, onMounted, watch, type Ref } from 'vue'

interface Native {
  Plugins?: { SystemBars?: { setStyle(o: { style: 'DARK' | 'LIGHT' }): Promise<void> } }
}

/**
 * Phone app only: keeps the phone's clock and battery readable. They sit on the
 * sky, which is dark at night whatever the phone's theme, and on the page once
 * the sky has scrolled away. Pages without a sky call it with nothing.
 */
export function useStatusBar(sky?: Ref<HTMLElement | null>, night?: Ref<boolean>): void {
  const darkTheme = window.matchMedia('(prefers-color-scheme: dark)')
  // Older Android web views can't draw behind the clock: there it sits on the
  // phone's own light or dark background instead of the sky.
  const chrome = Number(/Android.*Chrome\/(\d+)/.exec(navigator.userAgent)?.[1] ?? Infinity)
  const behindClock = chrome >= 140
  let last: boolean | null = null
  function update(): void {
    const onSky = !!sky?.value && sky.value.getBoundingClientRect().bottom > 40
    const dark = onSky && behindClock ? !!night?.value : darkTheme.matches
    if (dark === last) return
    last = dark
    const native = (window as unknown as { Capacitor?: Native }).Capacitor
    // Capacitor names the style after the background, not the text.
    void native?.Plugins?.SystemBars?.setStyle({ style: dark ? 'DARK' : 'LIGHT' })?.catch(() => {})
  }
  if (night) watch(night, update)
  onMounted(() => {
    update()
    window.addEventListener('scroll', update, { passive: true })
    darkTheme.addEventListener('change', update)
  })
  onBeforeUnmount(() => {
    window.removeEventListener('scroll', update)
    darkTheme.removeEventListener('change', update)
  })
}
