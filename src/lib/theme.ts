import { computed, ref } from 'vue'

/**
 * Light, dark, or whatever the phone is set to (the default). The styles keep
 * their ordinary `prefers-color-scheme` rules; a chosen theme switches those
 * rules on or off, so new styles follow it without knowing about it.
 */
export type Theme = 'system' | 'light' | 'dark'

const KEY = 'theme'
const phone = window.matchMedia('(prefers-color-scheme: dark)')
const phoneDark = ref(phone.matches)
phone.addEventListener('change', () => (phoneDark.value = phone.matches))

function read(): Theme {
  try {
    const saved = localStorage.getItem(KEY)
    return saved === 'light' || saved === 'dark' ? saved : 'system'
  } catch {
    return 'system'
  }
}

export const theme = ref<Theme>(read())
export const dark = computed(() => (theme.value === 'system' ? phoneDark.value : theme.value === 'dark'))

/** Each dark rule, with the condition it was written with. */
const written = new Map<CSSMediaRule, string>()

function apply(): void {
  // index.html painted the page colour before the styles arrived.
  document.documentElement.style.removeProperty('--page')
  // The browser's own bar: one colour per theme, both the same once chosen.
  const bars = [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')]
  for (const m of bars) {
    m.dataset.own ??= m.content
    const from = theme.value === 'system' ? m : (bars.find((b) => b.media.includes(theme.value)) ?? m)
    m.content = from.dataset.own ?? from.content
  }
  document.documentElement.style.colorScheme = theme.value === 'system' ? '' : theme.value
  for (const sheet of document.styleSheets) {
    let rules: CSSRuleList
    try {
      rules = sheet.cssRules
    } catch {
      continue // Another site's sheet (fonts): nothing of ours in it.
    }
    for (const rule of rules)
      if (rule instanceof CSSMediaRule && /prefers-color-scheme:\s*dark/.test(rule.media.mediaText) && !written.has(rule)) written.set(rule, rule.media.mediaText)
  }
  for (const [rule, own] of written) rule.media.mediaText = theme.value === 'system' ? own : theme.value === 'dark' ? 'all' : 'not all'
}

/** Call once, before the first page is drawn. */
export function startTheme(): void {
  if (theme.value !== 'system') apply()
  // Pages bring their own styles when they are first opened.
  document.head.addEventListener('load', () => theme.value !== 'system' && apply(), true)
}

export function setTheme(next: Theme): void {
  theme.value = next
  try {
    if (next === 'system') localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, next)
  } catch {
    // Storage unavailable: the choice holds for this visit only.
  }
  apply()
}
