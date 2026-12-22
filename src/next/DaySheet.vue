<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import DayLevels from './DayLevels.vue'
import type { Crossings } from './useCrossings'
import type { Levels } from './useLevels'
import type { PlanDay, Slot } from './usePlan'

/**
 * One day of the calendar, opened up: when you can leave, how high the water is
 * then, and the curve. Slides up from the bottom on a phone, where the thumb is.
 */
const props = defineProps<{ model: Crossings; levels: Levels; plan: PlanDay[]; offset: number; picked: number | null }>()
const emit = defineEmits<{ close: []; go: [offset: number] }>()
const { t } = useI18n()
const { live, now, levelAt, time, signed, dayLabel, ruleText } = props.model

const today = computed(() => props.plan[props.offset])
const at = (cm: number | null | undefined): string => (cm == null ? '' : t('nv.at', { cm: signed(cm) }))
const rows = computed(() =>
  today.value.slots.map((s: Slot) => {
    // A slot's key is when its window opens, which can be the day before.
    const open = s.key <= now.value
    const before = !open && s.key < today.value.day.start
    return {
      ...s,
      picked: s.key === props.picked && today.value.slots.length > 1,
      fromText: open ? (s.from ?? t('nv.now')) : time(s.key),
      fromNote: [before && dayLabel(s.key), at(open ? live.value?.level : levelAt(s.key))].filter(Boolean).join(', '),
      toNote: [s.toDay, s.to && t('nv.at', { cm: s.toLevel }), s.unsure && t('nv.unsure')].filter(Boolean).join(', '),
    }
  }),
)
const spans = computed(() => today.value.slots.map((s) => ({ start: s.start, end: s.end, unsure: s.unsure })))

const dialog = ref<HTMLDialogElement | null>(null)
onMounted(() => {
  dialog.value?.showModal()
  document.documentElement.style.overflow = 'hidden'
})
onBeforeUnmount(() => (document.documentElement.style.overflow = ''))

// --- Pull it down to put it away ---
const pull = ref(0)
let from: number | null = null
function grab(e: PointerEvent) {
  if (e.pointerType !== 'touch' || (e.target as Element).closest('button')) return
  from = e.clientY
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
}
function drag(e: PointerEvent) {
  if (from !== null) pull.value = Math.max(0, e.clientY - from)
}
function drop() {
  if (pull.value > 80) dialog.value?.close()
  else pull.value = 0
  from = null
}
</script>

<template>
  <dialog
    ref="dialog"
    class="sheet"
    aria-labelledby="sheet-title"
    :class="{ held: pull > 0 }"
    :style="{ transform: pull ? `translateY(${pull}px)` : undefined }"
    @close="emit('close')"
    @click.self="dialog?.close()"
  >
    <div class="inner">
      <header @pointerdown="grab" @pointermove="drag" @pointerup="drop" @pointercancel="drop">
        <h2 id="sheet-title" aria-live="polite">{{ today.day.name }} <span>{{ today.day.date }}</span></h2>
        <button type="button" :disabled="offset === 0" :aria-label="t('nv.dayBefore')" @click="emit('go', offset - 1)">
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3L5 8l5 5" /></svg>
        </button>
        <button type="button" :disabled="offset === plan.length - 1" :aria-label="t('nv.dayAfter')" @click="emit('go', offset + 1)">
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3l5 5-5 5" /></svg>
        </button>
        <button type="button" autofocus :aria-label="t('nv.shut')" @click="dialog?.close()">
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 3.5l9 9M12.5 3.5l-9 9" /></svg>
        </button>
      </header>
      <div class="content">
        <p v-if="!rows.length" class="nothing">{{ t(today.empty) }}</p>
        <template v-for="r in rows" :key="r.key">
          <p v-if="r.allDay" class="trip"><b>{{ t('nv.allDay') }}</b></p>
          <p v-else class="trip" :class="{ picked: r.picked }">
            <span>{{ t('nv.colFrom') }} <b>{{ r.fromText }}</b> <small>{{ r.fromNote }}</small></span>
            <span>{{ t('nv.colTo') }} <b>{{ r.to ?? t('nv.unknownEnd') }}</b> <small>{{ r.toNote }}</small></span>
          </p>
        </template>
        <h3>{{ t('nv.water') }}</h3>
        <DayLevels :key="offset" :model="model" :levels="levels" :offset="offset" :spans="spans" explain />
        <p class="small">{{ ruleText }} <template v-if="rows.some((r) => r.unsure)">{{ t('nv.unsureNote') }}</template></p>
      </div>
    </div>
  </dialog>
</template>

<style scoped>
.sheet {
  width: 100%;
  max-width: 560px;
  max-height: 92dvh;
  margin: auto auto 0;
  padding: 0;
  overflow: hidden;
  border: 0;
  border-radius: 16px 16px 0 0;
  background: var(--page);
  color: var(--text-primary);
  transition: transform 0.2s ease-out;
}
.sheet[open] {
  display: flex;
  animation: rise 0.26s cubic-bezier(0.2, 0.8, 0.2, 1);
}
.sheet.held {
  transition: none;
}
.sheet::backdrop {
  background: rgb(8 20 18 / 0.5);
}
@keyframes rise {
  from {
    transform: translateY(100%);
  }
}
.inner {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
}
header {
  display: flex;
  align-items: center;
  padding: 12px 10px 6px 20px;
  touch-action: none;
}
h2 {
  flex: 1;
  font-size: clamp(1.15rem, 5.6vw, 1.4rem);
  white-space: nowrap;
  font-weight: 600;
  letter-spacing: -0.02em !important;
}
h2 span {
  color: var(--ink-soft);
  font-weight: 400;
}
header button {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  padding: 0;
  border: 0;
  background: none;
  cursor: pointer;
}
header button:disabled {
  opacity: 0.25;
  cursor: default;
}
header svg {
  width: 20px;
  height: 20px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.content {
  padding: 0 20px calc(20px + env(safe-area-inset-bottom));
  overflow-y: auto;
  overscroll-behavior: contain;
}
.trip {
  display: grid;
  grid-template-columns: 1fr 1fr;
  margin: 0 -10px !important;
  padding: 8px 10px 10px;
  border-radius: 8px;
  color: var(--ink-soft);
  font-size: 0.92rem;
}
.trip.picked {
  background: color-mix(in srgb, var(--go) 12%, var(--page));
}
.trip b {
  display: block;
  color: var(--go-ink);
  font-size: 1.9rem;
  font-weight: 600;
  line-height: 1.15;
  letter-spacing: -0.03em;
}
.trip small {
  font-size: inherit;
}
.nothing {
  padding: 8px 0;
  color: var(--ink-soft);
}
h3 {
  padding: 14px 0 8px;
  font-size: 1.06rem;
  font-weight: 600;
}
.small {
  padding-top: 4px;
  color: var(--ink-soft);
  font-size: 0.9rem;
}
@media (prefers-color-scheme: dark) {
  /* Dark on dark needs an edge. */
  .sheet {
    box-shadow: 0 0 0 1px var(--border);
  }
}
@media (min-width: 800px) {
  .sheet {
    margin: auto;
    border-radius: 16px;
  }
  @keyframes rise {
    from {
      opacity: 0;
      transform: translateY(16px);
    }
  }
}
@media (prefers-reduced-motion: reduce) {
  .sheet[open] {
    animation: none;
  }
  .sheet {
    transition: none;
  }
}
</style>
