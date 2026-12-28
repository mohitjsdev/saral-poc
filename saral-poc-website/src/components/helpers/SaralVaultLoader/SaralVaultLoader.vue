<template>
  <div
    class="saral-vault-loader"
    :class="{ 'saral-vault-loader--compact': compact }"
    role="status"
    aria-live="polite"
    :aria-label="title || t('saral.loader.ariaLabel')"
  >
    <div class="vault-stage">
      <!-- Ambient blue glow underneath the floating 3D vault -->
      <div class="vault-floor-glow" />

      <!-- 3 tilted orbital rings representing Saral's 3 security clusters converging -->
      <div class="orbit-ring orbit-ring--one">
        <span class="orbit-node orbit-node--one" />
      </div>
      <div class="orbit-ring orbit-ring--two">
        <span class="orbit-node orbit-node--two" />
      </div>
      <div class="orbit-ring orbit-ring--three">
        <span class="orbit-node orbit-node--three" />
      </div>

      <!-- Central floating 3D cryptographic vault cube -->
      <div class="vault-float">
        <div class="vault-cube">
          <div class="vault-face vault-face--front">
            <span class="vault-emblem">S</span>
          </div>
          <div class="vault-face vault-face--back">
            <span class="vault-emblem">S</span>
          </div>
          <div class="vault-face vault-face--right">
            <span class="vault-grid" />
          </div>
          <div class="vault-face vault-face--left">
            <span class="vault-grid" />
          </div>
          <div class="vault-face vault-face--top">
            <span class="vault-diamond" />
          </div>
          <div class="vault-face vault-face--bottom">
            <span class="vault-diamond" />
          </div>
          <div class="vault-core" />
        </div>
      </div>
    </div>

    <div class="vault-meta">
      <div class="vault-title text_1--text">{{ title || t('saral.loader.title') }}</div>
      <div class="vault-progress">
        <div class="vault-progress-bar" />
      </div>
      <transition name="vault-text-fade" mode="out-in">
        <div :key="statusIndex" class="vault-subtitle text_3--text">{{ activeSubtitle }}</div>
      </transition>
      <div v-if="hint" class="vault-hint text_3--text">{{ hint }}</div>
    </div>
  </div>
</template>

<script>
export default {
  name: 'SaralVaultLoader',
  props: {
    title: {
      type: String,
      default: '',
    },
    subtitles: {
      type: Array,
      default: () => [],
    },
    hint: {
      type: String,
      default: '',
    },
    compact: {
      type: Boolean,
      default: false,
    },
  },
  data() {
    return {
      statusIndex: 0,
      statusTimer: null,
    }
  },
  computed: {
    displaySubtitles() {
      if (this.subtitles && this.subtitles.length > 0) return this.subtitles
      return [this.t('saral.loader.step1'), this.t('saral.loader.step2'), this.t('saral.loader.step3')]
    },
    activeSubtitle() {
      if (this.displaySubtitles.length === 0) return this.t('saral.common.loading')
      return this.displaySubtitles[this.statusIndex % this.displaySubtitles.length]
    },
  },
  mounted() {
    if (this.displaySubtitles.length > 1) {
      this.statusTimer = window.setInterval(() => {
        this.statusIndex = (this.statusIndex + 1) % this.displaySubtitles.length
      }, 1800)
    }
  },
  beforeDestroy() {
    if (this.statusTimer) {
      window.clearInterval(this.statusTimer)
      this.statusTimer = null
    }
  },
}
</script>

<style lang="scss" scoped>
.saral-vault-loader {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-height: calc(100vh - 140px);
  width: 100%;
  padding: 40px 16px;
  user-select: none;

  &--compact {
    min-height: 0;
    padding: 8px 12px 4px;

    .vault-stage {
      width: 184px;
      height: 184px;
      transform: scale(0.86);
      margin: -10px 0 -8px;
    }

    .vault-meta {
      margin-top: 4px;
    }
  }
}

.vault-stage {
  position: relative;
  width: 220px;
  height: 220px;
  display: flex;
  align-items: center;
  justify-content: center;
  perspective: 920px;
  transform-style: preserve-3d;
}

.vault-floor-glow {
  position: absolute;
  bottom: 18px;
  width: 132px;
  height: 36px;
  border-radius: 50%;
  background: radial-gradient(ellipse at center, rgba(31, 111, 240, 0.42) 0%, rgba(11, 92, 214, 0.16) 45%, rgba(31, 111, 240, 0) 75%);
  filter: blur(6px);
  animation: vault-shadow-pulse 3.2s ease-in-out infinite;
}

.vault-float {
  position: relative;
  width: 82px;
  height: 82px;
  transform-style: preserve-3d;
  animation: vault-float 3.2s ease-in-out infinite;
}

.vault-cube {
  position: relative;
  width: 100%;
  height: 100%;
  transform-style: preserve-3d;
  animation: vault-spin 9s linear infinite;
}

.vault-face {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 14px;
  border: 1.5px solid rgba(91, 157, 255, 0.52);
  background: linear-gradient(145deg, rgba(31, 111, 240, 0.34), rgba(11, 92, 214, 0.62));
  box-shadow: inset 0 0 22px rgba(91, 157, 255, 0.22), 0 0 24px rgba(31, 111, 240, 0.28);
  backface-visibility: visible;
  backdrop-filter: blur(4px);
}

.theme--light .vault-face {
  border-color: rgba(11, 92, 214, 0.42);
  background: linear-gradient(145deg, rgba(31, 111, 240, 0.2), rgba(11, 92, 214, 0.38));
  box-shadow: inset 0 0 18px rgba(31, 111, 240, 0.18), 0 0 20px rgba(11, 92, 214, 0.18);
}

.vault-face--front {
  transform: translateZ(41px);
}
.vault-face--back {
  transform: rotateY(180deg) translateZ(41px);
}
.vault-face--right {
  transform: rotateY(90deg) translateZ(41px);
}
.vault-face--left {
  transform: rotateY(-90deg) translateZ(41px);
}
.vault-face--top {
  transform: rotateX(90deg) translateZ(41px);
}
.vault-face--bottom {
  transform: rotateX(-90deg) translateZ(41px);
}

.vault-core {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 26px;
  height: 26px;
  margin-top: -13px;
  margin-left: -13px;
  border-radius: 50%;
  background: radial-gradient(circle, #9ac3ff 0%, #1f6ff0 55%, rgba(11, 92, 214, 0) 100%);
  box-shadow: 0 0 26px rgba(154, 195, 255, 0.72);
  transform: translateZ(0);
  animation: vault-core-pulse 2.2s ease-in-out infinite;
}

.vault-emblem {
  font-size: 34px;
  font-weight: 800;
  letter-spacing: 1px;
  color: #eaf1ff;
  text-shadow: 0 0 14px rgba(154, 195, 255, 0.75);
}

.theme--light .vault-emblem {
  color: #0b5cd6;
  text-shadow: 0 0 10px rgba(31, 111, 240, 0.3);
}

.vault-grid {
  width: 34px;
  height: 34px;
  border-radius: 8px;
  border: 1.5px solid rgba(154, 195, 255, 0.45);
  box-shadow: inset 0 0 10px rgba(154, 195, 255, 0.2);
}

.theme--light .vault-grid {
  border-color: rgba(11, 92, 214, 0.4);
}

.vault-diamond {
  width: 24px;
  height: 24px;
  border: 1.5px solid rgba(154, 195, 255, 0.55);
  transform: rotate(45deg);
}

.theme--light .vault-diamond {
  border-color: rgba(11, 92, 214, 0.45);
}

/* 3 Orbital rings representing Saral's 3-cluster security architecture */
.orbit-ring {
  position: absolute;
  width: 176px;
  height: 176px;
  border-radius: 50%;
  border: 1.5px solid rgba(31, 111, 240, 0.32);
  transform-style: preserve-3d;
  pointer-events: none;
}

.theme--light .orbit-ring {
  border-color: rgba(11, 92, 214, 0.24);
}

.orbit-ring--one {
  border-top-color: rgba(154, 195, 255, 0.78);
  animation: orbit-spin-1 4.4s linear infinite;
}

.orbit-ring--two {
  width: 196px;
  height: 196px;
  border-right-color: rgba(91, 157, 255, 0.72);
  animation: orbit-spin-2 5.6s linear infinite;
}

.orbit-ring--three {
  width: 156px;
  height: 156px;
  border-bottom-color: rgba(31, 111, 240, 0.85);
  animation: orbit-spin-3 3.8s linear infinite reverse;
}

.orbit-node {
  position: absolute;
  top: -5px;
  left: 50%;
  width: 10px;
  height: 10px;
  margin-left: -5px;
  border-radius: 50%;
  background: #9ac3ff;
  box-shadow: 0 0 12px 3px rgba(91, 157, 255, 0.75);
}

.orbit-node--two {
  background: #5b9dff;
  width: 9px;
  height: 9px;
  margin-left: -4.5px;
  top: -4.5px;
}

.orbit-node--three {
  background: #1f6ff0;
  box-shadow: 0 0 12px 3px rgba(31, 111, 240, 0.85);
}

.theme--light .orbit-node {
  background: #0b5cd6;
  box-shadow: 0 0 10px 2px rgba(31, 111, 240, 0.55);
}

.vault-meta {
  display: flex;
  flex-direction: column;
  align-items: center;
  margin-top: 12px;
  min-width: 220px;
}

.vault-title {
  font-size: 16px;
  font-weight: 700;
  letter-spacing: 0.3px;
  margin-bottom: 10px;
}

.vault-progress {
  position: relative;
  width: 180px;
  height: 3px;
  border-radius: 999px;
  background: rgba(31, 111, 240, 0.16);
  overflow: hidden;
  margin-bottom: 10px;
}

.vault-progress-bar {
  position: absolute;
  top: 0;
  left: -45%;
  width: 45%;
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, rgba(31, 111, 240, 0), #1f6ff0, #9ac3ff, rgba(31, 111, 240, 0));
  animation: vault-shimmer 1.6s ease-in-out infinite;
}

.vault-subtitle {
  font-size: 12px;
  font-weight: 500;
  min-height: 18px;
  text-align: center;
}

.vault-hint {
  margin-top: 8px;
  font-size: 11px;
  opacity: 0.78;
  text-align: center;
  max-width: 280px;
  line-height: 1.45;
}

.vault-text-fade-enter-active,
.vault-text-fade-leave-active {
  transition: opacity 0.28s ease, transform 0.28s ease;
}

.vault-text-fade-enter {
  opacity: 0;
  transform: translateY(4px);
}

.vault-text-fade-leave-to {
  opacity: 0;
  transform: translateY(-4px);
}

@keyframes vault-spin {
  0% {
    transform: rotateX(-24deg) rotateY(0deg) rotateZ(0deg);
  }
  50% {
    transform: rotateX(22deg) rotateY(180deg) rotateZ(8deg);
  }
  100% {
    transform: rotateX(-24deg) rotateY(360deg) rotateZ(0deg);
  }
}

@keyframes vault-float {
  0%,
  100% {
    transform: translate3d(0, 6px, 0);
  }
  50% {
    transform: translate3d(0, -10px, 0);
  }
}

@keyframes vault-shadow-pulse {
  0%,
  100% {
    transform: scale(1.06);
    opacity: 0.72;
  }
  50% {
    transform: scale(0.84);
    opacity: 0.42;
  }
}

@keyframes vault-core-pulse {
  0%,
  100% {
    transform: scale(0.92);
    opacity: 0.75;
  }
  50% {
    transform: scale(1.22);
    opacity: 1;
  }
}

@keyframes orbit-spin-1 {
  0% {
    transform: rotateX(68deg) rotateY(18deg) rotateZ(0deg);
  }
  100% {
    transform: rotateX(68deg) rotateY(18deg) rotateZ(360deg);
  }
}

@keyframes orbit-spin-2 {
  0% {
    transform: rotateX(62deg) rotateY(-46deg) rotateZ(0deg);
  }
  100% {
    transform: rotateX(62deg) rotateY(-46deg) rotateZ(360deg);
  }
}

@keyframes orbit-spin-3 {
  0% {
    transform: rotateX(74deg) rotateY(58deg) rotateZ(0deg);
  }
  100% {
    transform: rotateX(74deg) rotateY(58deg) rotateZ(360deg);
  }
}

@keyframes vault-shimmer {
  0% {
    left: -45%;
  }
  100% {
    left: 100%;
  }
}

@media (prefers-reduced-motion: reduce) {
  .vault-cube,
  .vault-float,
  .orbit-ring--one,
  .orbit-ring--two,
  .orbit-ring--three,
  .vault-progress-bar {
    animation: none;
  }

  .vault-cube {
    transform: rotateX(-24deg) rotateY(32deg);
  }

  .orbit-ring--one {
    transform: rotateX(68deg) rotateY(18deg);
  }

  .orbit-ring--two {
    transform: rotateX(62deg) rotateY(-46deg);
  }

  .orbit-ring--three {
    transform: rotateX(74deg) rotateY(58deg);
  }

  .vault-progress-bar {
    left: 0;
    width: 100%;
    opacity: 0.65;
  }
}
</style>
