import { onBeforeUnmount, onMounted, watch, type Ref } from 'vue'
import { dark as darkPage } from './theme'

interface Native {
  Plugins?: { SystemBars?: { setStyle(o: { style: 'DARK' | 'LIGHT' }): Promise<void> }; HomeWidgets?: { behindClock?(o: { color: string }): Promise<void> } }
}

/**
 * Phone app only: keeps the phone's clock and battery readable. They sit on the
 * sky, which is dark at night whatever the phone's theme, and on the page once
 * the sky has scrolled away. Pages without a sky call it with nothing.
 */
export function useStatusBar(sky?: Ref<HTMLElement | null>, night?: Ref<boolean>): void {
  // Older Android web views can't draw behind the clock: there it sits on the
  // phone's own light or dark background instead of the sky.
  const chrome = Number(/Android.*Chrome\/(\d+)/.exec(navigator.userAgent)?.[1] ?? Infinity)
  const behindClock = chrome >= 140
  let last = ''
  function update(): void {
    const onSky = !!sky?.value && sky.value.getBoundingClientRect().bottom > 40
    const dark = onSky && behindClock ? !!night?.value : darkPage.value
    const look = `${dark} ${darkPage.value}`
    if (look === last) return
    last = look
    const native = (window as unknown as { Capacitor?: Native }).Capacitor
    // Capacitor names the style after the background, not the text.
    const bars = native?.Plugins
    // Where the page can't draw behind the clock, what is there gets the page's own colour.
    void Promise.resolve(bars?.SystemBars?.setStyle({ style: dark ? 'DARK' : 'LIGHT' }))
      .then(() => bars?.HomeWidgets?.behindClock?.({ color: darkPage.value ? '#101513' : '#f7f8f6' }))
      .catch(() => {})
  }
  if (night) watch(night, update)
  watch(darkPage, update, { flush: 'post' })
  onMounted(() => {
    update()
    window.addEventListener('scroll', update, { passive: true })
  })
  onBeforeUnmount(() => {
    window.removeEventListener('scroll', update)
  })
}
