/**
 * Global motion layer: smooth scroll (Lenis) + GSAP ScrollTrigger reveals.
 * ES modules run once per page, so every section script that imports this
 * shares the same Lenis instance and ScrollTrigger setup.
 */
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';

gsap.registerPlugin(ScrollTrigger);

export const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export let lenis: Lenis | null = null;

if (!prefersReducedMotion) {
  lenis = new Lenis({ lerp: 0.11, smoothWheel: true, autoRaf: false });
  lenis.on('scroll', ScrollTrigger.update);
  gsap.ticker.add((time) => lenis?.raf(time * 1000));
  gsap.ticker.lagSmoothing(0);
}

/** Smoothly scroll to an in-page anchor, honouring the fixed nav. */
export function scrollToHash(hash: string) {
  const target = hash === '#top' ? document.body : document.querySelector<HTMLElement>(hash);
  if (!target) return;
  const offset = -(document.querySelector('.nav')?.getBoundingClientRect().height ?? 72) - 8;
  if (lenis) lenis.scrollTo(target, { offset, duration: 1.2 });
  else target.scrollIntoView({ behavior: prefersReducedMotion ? 'auto' : 'smooth' });
}

document.addEventListener('click', (event) => {
  const link = (event.target as HTMLElement).closest<HTMLAnchorElement>('a[href^="#"]');
  if (!link) return;
  const hash = link.getAttribute('href');
  if (!hash || hash === '#') return;
  if (hash !== '#top' && !document.querySelector(hash)) return;
  event.preventDefault();
  scrollToHash(hash);
  history.replaceState(null, '', hash === '#top' ? location.pathname : hash);
});

function initReveals() {
  if (prefersReducedMotion) return;

  gsap.utils.toArray<HTMLElement>('[data-reveal]').forEach((el) => {
    gsap.from(el, {
      y: 32,
      opacity: 0,
      duration: 1,
      ease: 'power3.out',
      delay: Number(el.dataset.revealDelay || 0),
      // Drop the inline styles afterwards so CSS hover/active transforms work.
      clearProps: 'transform,opacity',
      scrollTrigger: { trigger: el, start: 'top 88%', once: true },
    });
  });

  gsap.utils.toArray<HTMLElement>('[data-reveal-stagger]').forEach((group) => {
    const children = Array.from(group.children) as HTMLElement[];
    if (!children.length) return;
    gsap.from(children, {
      y: 26,
      opacity: 0,
      duration: 0.9,
      ease: 'power3.out',
      stagger: 0.08,
      clearProps: 'transform,opacity',
      scrollTrigger: { trigger: group, start: 'top 87%', once: true },
    });
  });
}

function initCounters() {
  gsap.utils.toArray<HTMLElement>('[data-count]').forEach((el) => {
    const end = Number(el.dataset.count || 0);
    if (prefersReducedMotion || end === 0) {
      el.textContent = String(end);
      return;
    }
    const state = { v: 0 };
    el.textContent = '0';
    gsap.to(state, {
      v: end,
      duration: 1.6,
      ease: 'power2.out',
      scrollTrigger: { trigger: el, start: 'top 92%', once: true },
      onUpdate: () => {
        el.textContent = String(Math.round(state.v));
      },
    });
  });
}

/**
 * Run `fn` after every module script on the page has executed (DOMContentLoaded).
 * ScrollTriggers are refreshed in creation order, so triggers that sit below a
 * pinned section must be created after that pin exists.
 */
export function afterSectionsReady(fn: () => void) {
  if (document.readyState === 'complete') fn();
  else window.addEventListener('DOMContentLoaded', fn, { once: true });
}

afterSectionsReady(() => {
  initReveals();
  initCounters();
  ScrollTrigger.refresh();
});

// Layout can shift once web fonts load: re-measure every trigger.
document.fonts?.ready.then(() => ScrollTrigger.refresh());
window.addEventListener('load', () => ScrollTrigger.refresh());

export { gsap, ScrollTrigger };
