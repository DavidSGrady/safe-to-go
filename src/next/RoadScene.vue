<script setup lang="ts">
import { computed } from 'vue'

/**
 * Låningsvejen from the side, with the water at its real height against the
 * road: over it, you see the road is gone; under it, you see it is dry.
 * Decorative: the words next to it say the same.
 */
const props = defineProps<{ level: number; limit: number; can: boolean | null; night: boolean }>()

const ROAD = 214
/** Pixels per cm, flattened at both ends so extreme tides stay in the picture. */
const waterY = computed(() => {
  const over = props.level - props.limit
  return ROAD + (over > 0 ? -Math.min(26, 9 + over * 0.22) : Math.min(42, 7 + -over * 0.34))
})
/** The gaps between the poles hold the mill and the houses: move one, move both. */
const POLES = Array.from({ length: 9 }, (_, i) => 196 + i * 118)
const wave = (y: number, a: number, len: number): string => {
  let d = `M-${len * 2} ${y}`
  for (let x = -len * 2; x < 1800; x += len) d += `q${len / 4} ${-a} ${len / 2} 0t${len / 2} 0`
  return `${d}V320H-${len * 2}Z`
}
</script>

<template>
  <svg class="scene" :class="{ night, can: can === true }" viewBox="0 0 1200 270" preserveAspectRatio="xMinYMax slice" aria-hidden="true">
    <defs>
      <linearGradient id="nv-beam">
        <stop offset="0" stop-color="#ffe9a8" stop-opacity="0.6" />
        <stop offset="1" stop-color="#ffe9a8" stop-opacity="0" />
      </linearGradient>
    </defs>
    <!-- Mandø on the horizon: the mill, the village huddled together, one farm. -->
    <g class="island">
      <path d="M215 214C330 212 410 194 540 191S900 193 1700 189V230H215Z" />
      <g transform="translate(492 193)">
        <path d="M-13 0L-8-41H8L13 0ZM-9-40q9-13 18 0ZM-16-15h32v3h-32Z" />
        <g transform="translate(0 -44) rotate(20)">
          <path v-for="r in 4" :key="r" :transform="`rotate(${r * 90})`" d="M-1 0V-32H1V0ZM1-31H7V-9H1Z" />
        </g>
      </g>
      <path d="M562 193v-9l6-11h23l6 11v9ZM600 193v-8l5-9h19l5 9v8ZM633 193v-10l6-11h17l6 11v10ZM716 193v-9l6-10h28l6 10v9Z" />
      <circle cx="704" cy="184" r="8" /><circle cx="768" cy="185" r="7" /><path d="M703 184h2v10h-2zM767 185h2v9h-2z" />
      <g class="windows"><path d="M574 185h4v4h-4zM646 184h4v4h-4zM731 185h4v4h-4z" /></g>
    </g>
    <path class="far-sea" d="M0 212H1700V300H0Z" />
    <path class="flat" d="M0 228C160 222 300 236 480 230S900 224 1200 232V300H0Z" />
    <!-- The road on its bank. -->
    <path class="bank" d="M-10 214H1210V250H-10Z" />
    <path class="bank-low" d="M-10 236q40-8 80 0t80 0 80 0 80 0 80 0 80 0 80 0 80 0 80 0 80 0 80 0 80 0 80 0 80 0 80 0 80 0V300H-10Z" />
    <path class="road" d="M150 214H1210" />
    <g class="poles">
      <template v-for="x in POLES" :key="x">
        <path class="edge" :d="`M${x} 215V177`" /><path :d="`M${x} 215V177`" /><path class="top" :d="`M${x} 187V177`" />
      </template>
    </g>
    <path class="wave back" :d="wave(waterY - 3, 5, 150)" />
    <path class="wave front" :d="wave(waterY + 3, 6, 200)" />
    <!-- The mainland dyke: always above the water, so a waiting car waits dry. -->
    <g class="mainland">
      <path class="dyke" d="M-300 180H112C140 180 150 212 184 214V217C210 226 226 262 250 320H-300Z" />
      <path class="road" d="M-300 180H112C140 180 150 212 184 214" />
    </g>
    <g class="car">
      <path class="beam" d="M67-9L150-20V13L67-3Z" fill="url(#nv-beam)" />
      <path class="body" d="M0-7c0-5 2-7 7-8l7-1 8-9c2-2 4-3 7-3h17c3 0 5 1 7 3l7 10c5 1 7 3 7 7v5c0 2-1 3-3 3H3c-2 0-3-1-3-3z" />
      <path class="glass" d="M19-16l6-7c1-1 2-2 4-2h6v9zM38-25h7c2 0 3 1 4 2l5 7H38z" />
      <circle cx="15" cy="0" r="6.5" /><circle cx="52" cy="0" r="6.5" />
      <circle class="hub" cx="15" cy="0" r="2.4" /><circle class="hub" cx="52" cy="0" r="2.4" />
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
  /* How far the mainland and the island move to suit the width. */
  --shift: 0px;
  display: block;
  width: 100%;
  height: 100%;
}
.night {
  --island: #0b1a24;
  --far: #1f4252;
  --flat: #3a4344;
  --bank: #39413d;
  --bank-low: #2f3835;
  --road: #79868a;
  --dyke: #2c4236;
  --water: #1f5a70;
}
.island {
  fill: var(--island);
}
.windows {
  fill: none;
}
.night .windows {
  fill: #ffd98a;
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
  stroke: #fff;
  stroke-width: 3.5;
}
.poles .edge {
  stroke: #46504e;
  stroke-width: 6;
  opacity: 0.6;
}
.poles .top {
  stroke: #d8452f;
}
.mainland {
  transform: translateX(var(--shift));
}
.car {
  transform: translate(calc(26px + var(--shift)), 170px) scale(1.1);
}
.body {
  fill: #d8452f;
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
  opacity: 0;
}
.night .beam {
  opacity: 1;
}
/* When the road is open the car sets off; otherwise it waits on the shore. */
.can .car {
  animation: drive var(--drive, 13s) -6s linear infinite;
}
@keyframes drive {
  from {
    transform: translate(-90px, 170px) scale(1.1);
  }
  13% {
    transform: translate(calc(70px + var(--shift)), 170px) scale(1.1);
  }
  20% {
    transform: translate(calc(160px + var(--shift)), 204px) scale(1.1);
  }
  to {
    transform: translate(var(--shore, 760px), 204px) scale(1.1);
  }
}
.wave {
  fill: var(--water);
}
.back {
  opacity: 0.45;
  animation: drift-back 11s linear infinite;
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
@keyframes drift-back {
  to {
    transform: translateX(150px);
  }
}
/* Wide: the waiting car stands under the headline, the island opposite it. */
@media (min-width: 800px) {
  .scene {
    --shift: 110px;
    --drive: 22s;
    --shore: 1290px;
  }
  .island {
    transform: translateX(472px);
  }
  .poles path:nth-child(-n + 3) {
    display: none;
  }
}
@media (prefers-reduced-motion: reduce) {
  .can .car {
    animation: none;
    transform: translate(calc(230px + var(--shift)), 204px) scale(1.1);
  }
  .wave {
    animation: none;
  }
}
</style>
