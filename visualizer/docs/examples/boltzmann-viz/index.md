---
layout: page
sidebar: false
aside: false
title: Golden Boltzmann Digit Classifier
---

<script setup>
import BoltzmannVizMount from '../../.vitepress/components/BoltzmannVizMount.vue'
</script>

<div style="max-width: 1440px; margin: 0 auto; padding: 8px 14px 24px;">
  <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; flex-wrap: wrap; gap: 8px;">
    <span style="display: inline-flex; align-items: center; gap: 12px; font-size: 0.8rem;">
      <a href="/examples/index" style="color: var(--vp-c-brand-1); text-decoration: none; font-weight: 500;">
        &larr; Interactive Examples
      </a>
      <span style="color: var(--vp-c-divider);">|</span>
      <a href="/examples/boltzmann-viz/guide" style="color: var(--vp-c-brand-1); text-decoration: none; font-weight: 500;">
        Read Architecture Guide &rarr;
      </a>
    </span>
    <span style="font-size: 0.74rem; color: var(--vp-c-text-2);">
      Left-drag to draw &middot; Right-drag (or Erase) to erase &middot; Hover any <strong>?</strong> icon for explanations
    </span>
  </div>
  <BoltzmannVizMount />
</div>
