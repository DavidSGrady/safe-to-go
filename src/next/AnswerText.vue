<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { useAnswer } from './useAnswer'

/** The answer in words, with a tick or a cross so it never rests on colour alone. */
const props = defineProps<{ answer: NonNullable<ReturnType<typeof useAnswer>['value']> }>()

// The time must never be cut off. Android's text size setting enlarges the
// letters without the page knowing, so measure and shrink until the line fits.
const title = ref<HTMLElement | null>(null)
function fit(): void {
  const el = title.value
  if (!el) return
  el.style.fontSize = ''
  for (let i = 0; i < 3 && el.scrollWidth > el.clientWidth; i++) {
    const set = parseFloat(el.style.fontSize || getComputedStyle(el).fontSize)
    el.style.fontSize = `${Math.floor(set * (el.clientWidth / el.scrollWidth) * 0.98)}px`
  }
}
let width = 0
const resized = new ResizeObserver(([e]) => {
  if (e.contentRect.width === width) return
  width = e.contentRect.width
  fit()
})
onMounted(() => {
  if (title.value) resized.observe(title.value)
  void document.fonts?.ready.then(fit)
})
onBeforeUnmount(() => resized.disconnect())
watch(() => props.answer.title, () => void nextTick(fit))
</script>

<template>
  <div class="answer">
    <p v-if="answer.badge" class="badge" :class="{ can: answer.can }">
      <svg viewBox="0 0 20 20" aria-hidden="true"><path :d="answer.can ? 'M4.5 10.5l3.8 3.8 7.2-8' : 'M5.5 5.5l9 9M14.5 5.5l-9 9'" /></svg>
      {{ answer.badge }}
    </p>
    <h1 ref="title">{{ answer.title }}</h1>
    <p v-if="answer.sub" class="sub">{{ answer.sub }}</p>
    <p v-if="answer.level" class="sub level">{{ answer.level }}</p>
  </div>
</template>

<style scoped>
.badge {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 5px 13px 5px 9px;
  border-radius: 99px;
  background: var(--no);
  color: #fff;
  font-weight: 600;
}
.badge.can {
  background: var(--go);
}
.badge svg {
  width: 19px;
  height: 19px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}
h1 {
  margin-top: 12px !important;
  font-size: var(--answer-size, clamp(2.3rem, 11.6vw, 3.6rem));
  font-weight: 600;
  line-height: 1.02;
  letter-spacing: -0.04em !important;
  text-wrap: balance;
  /* Large letters carry more air on their left: line them up with the text. */
  margin-left: -0.04em !important;
}
.sub {
  margin-top: 10px !important;
  font-size: 1.06rem;
  line-height: 1.4;
}
.level {
  margin-top: 2px !important;
  opacity: 0.85;
}
h1 + .level {
  margin-top: 10px !important;
}
@media (min-width: 800px) {
  .sub {
    font-size: 1.25rem;
  }
  .sub:not(.level) {
    margin-top: 14px !important;
  }
}
</style>
