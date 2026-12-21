<script setup lang="ts">
import { computed } from 'vue'

/**
 * Låningsvejen from the side, with the water at its real height against the
 * road: over it, you see the road is gone; under it, you see it is dry.
 * Decorative: the words next to it say the same.
 */
const props = defineProps<{ level: number | null; limit: number; can: boolean | null; night: boolean }>()

const ROAD = 214
/** Pixels per cm, flattened at both ends so extreme tides stay in the picture. */
const waterY = computed(() => {
  if (props.level === null) return ROAD + 30
  const over = props.level - props.limit
  return ROAD + (over > 0 ? -Math.min(26, 9 + over * 0.22) : Math.min(42, 7 + -over * 0.34))
})
const POLES = Array.from({ length: 9 }, (_, i) => 196 + i * 118)
const wave = (y: number, a: number, len: number): string => {
  let d = `M-${len * 2} ${y}`
  for (let x = -len * 2; x < 1800; x += len) d += `q${len / 4} ${-a} ${len / 2} 0t${len / 2} 0`
  return `${d}V320H-${len * 2}Z`
}
</script>

<template>
  <svg class="scene" :class="{ night, can: can === true }" viewBox="0 0 1200 300" preserveAspectRatio="xMinYMax slice" aria-hidden="true">
    <!-- The island on the horizon: low dyke, the mill, a few roofs. -->
    <g class="island">
      <path d="M330 208C400 197 470 191 560 190S900 193 1200 188V230H330Z" />
      <g transform="translate(-22 0)"><path d="M500 192l5-38h18l5 38zM504 155q10-11 20 0z" />
      <path class="sails" d="M514 152l-24-24M514 152l24-24M514 152l-24 24M514 152l24 24" /></g>
      <path transform="translate(-24 0)" d="M556 191v-14l12-9 12 9v14zM588 191v-11l13-10 13 10v11zM640 191v-12l10-8 10 8v12zM720 191v-10l11-8 11 8v10zM770 191v-13l12-9 12 9v13z" />
    </g>
    <path class="far-sea" d="M0 212H1200V300H0Z" />
    <path class="flat" d="M0 228C160 222 300 236 480 230S900 224 1200 232V300H0Z" />
    <!-- The road on its bank. -->
    <path class="bank" d="M-10 214H1210V250H-10Z" />
    <path class="bank-low" d="M-10 236q40-8 80 0t80 0 80 0 80 0 80 0 80 0 80 0 80 0 80 0 80 0 80 0 80 0 80 0 80 0 80 0 80 0V300H-10Z" />
    <path class="road" d="M-10 214H1210" />
    <g class="poles">
      <path v-for="x in POLES" :key="x" :d="`M${x} 216V177`" />
      <path v-for="x in POLES" :key="'t' + x" class="top" :d="`M${x} 186V177`" />
    </g>
    <path class="wave back" :d="wave(waterY - 3, 5, 150)" />
    <path class="wave front" :d="wave(waterY + 3, 6, 200)" />
    <!-- The mainland dyke: always above the water, so a waiting car waits dry. -->
    <path class="dyke" d="M-10 180H112C140 180 150 212 184 214V217C210 226 226 262 250 320H-10Z" />
    <path class="road" d="M-10 180H112C140 180 150 212 184 214" />
    <g class="car">
      <path class="body" d="M0-7c0-5 2-7 7-8l7-1 8-9c2-2 4-3 7-3h17c3 0 5 1 7 3l7 10c5 1 7 3 7 7v5c0 2-1 3-3 3H3c-2 0-3-1-3-3z" />
      <path class="glass" d="M19-16l6-7c1-1 2-2 4-2h6v9zM38-25h7c2 0 3 1 4 2l5 7H38z" />
      <circle cx="15" cy="0" r="6.5" /><circle cx="52" cy="0" r="6.5" />
      <circle class="hub" cx="15" cy="0" r="2.4" /><circle class="hub" cx="52" cy="0" r="2.4" />
      <path class="beam" d="M67-8l70-9v24z" />
    </g>
  </svg>
</template>

<style scoped>
.scene {
  --island: #6f8f86;
  --far: #b4d3da;
  --flat: #cdbf9c;
  --bank: #8d8567;
  --bank-low: #a59a78;
  --road: #46504e;
  --dyke: #7f9a5e;
  --water: #3b8aa0;
  --car: #d8452f;
  display: block;
  width: 100%;
  height: 100%;
}
.night {
  --island: #1d3440;
  --far: #1f4252;
  --flat: #3a4344;
  --bank: #39413d;
  --bank-low: #2f3835;
  --road: #79868a;
  --dyke: #2c4236;
  --water: #1f5a70;
  --car: #d8452f;
}
.island path {
  fill: var(--island);
}
.island .sails {
  fill: none;
  stroke: var(--island);
  stroke-width: 3;
}
.far-sea {
  fill: var(--far);
}
.flat {
  fill: var(--flat);
}
.bank {
  fill: var(--bank);
}
.bank-low {
  fill: var(--bank-low);
}
.dyke {
  fill: var(--dyke);
}
.road {
  fill: none;
  stroke: var(--road);
  stroke-width: 6;
}
.poles path {
  stroke: #e9ece8;
  stroke-width: 3.5;
  stroke-linecap: round;
}
.poles .top {
  stroke: #d8452f;
}
.car {
  transform: translate(26px, 170px) scale(1.1);
}
.body {
  fill: var(--car);
}
.glass {
  fill: #dcecf0;
}
.night .glass {
  fill: #8fb0ba;
}
.car circle {
  fill: #20292a;
}
.car .hub {
  fill: #b9c4c3;
}
.beam {
  fill: #ffe9a8;
  opacity: 0;
}
.night .beam {
  opacity: 0.32;
}
/* When the road is open the car sets off; otherwise it waits on the shore. */
.can .car {
  animation: drive var(--drive, 22s) -6s linear infinite;
}
@keyframes drive {
  from {
    transform: translate(-90px, 170px) scale(1.1);
  }
  13% {
    transform: translate(70px, 170px) scale(1.1);
  }
  20% {
    transform: translate(160px, 204px) scale(1.1);
  }
  to {
    transform: translate(var(--shore, 1220px), 204px) scale(1.1);
  }
}
.wave {
  fill: var(--water);
}
.back {
  opacity: 0.45;
  animation: drift 11s linear infinite;
}
.front {
  opacity: 0.82;
  animation: drift 8s linear infinite reverse;
}
@keyframes drift {
  to {
    transform: translateX(200px);
  }
}
.back {
  animation-name: drift-back;
}
@keyframes drift-back {
  to {
    transform: translateX(150px);
  }
}
/* On a phone only the first half of the road is in the picture. */
@media (max-width: 799px) {
  .scene {
    --shore: 760px;
    --drive: 13s;
  }
}
@media (prefers-reduced-motion: reduce) {
  .can .car {
    animation: none;
    transform: translate(230px, 204px) scale(1.1);
  }
  .wave {
    animation: none;
  }
}
</style>
