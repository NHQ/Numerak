---
layout: page
sidebar: false
aside: false
title: S³ Polyhedral Manifold Studio (WebGPU)
---

<script setup>
import PolyhedraVizMount from '../../.vitepress/components/PolyhedraVizMount.vue'
</script>

<div style="max-width: 1520px; margin: 0 auto; padding: 8px 14px 24px;">
  <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; flex-wrap: wrap; gap: 8px;">
    <span style="display: inline-flex; align-items: center; gap: 12px; font-size: 0.8rem;">
      <a href="/examples/index" style="color: var(--vp-c-brand-1); text-decoration: none; font-weight: 500;">
        &larr; Interactive Examples
      </a>
      <span style="color: var(--vp-c-divider);">|</span>
      <a href="/examples/polyhedra-viz/guide" style="color: var(--vp-c-brand-1); text-decoration: none; font-weight: 500;">
        Architecture Guide &rarr;
      </a>
    </span>
    <span style="font-size: 0.74rem; color: var(--vp-c-text-2);">
      Native S³ Polyhedral Manifold SDFs · 12 Convex/Concave/Star/Polygonal-Torus Modes · Hurwitz H₄ SO(4) Rotor · 84B Pure-Gloat Wire
    </span>
  </div>
  <PolyhedraVizMount />
</div>
