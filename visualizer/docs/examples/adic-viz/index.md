---
layout: page
sidebar: false
aside: false
title: Adic & Base-φ Pattern Scrubber
---

<script setup>
import AdicPatternScrubber from '../../.vitepress/components/AdicPatternScrubber.vue'
</script>

<div style="max-width: 1580px; margin: 0 auto; padding: 14px 24px 32px;">
  <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px; flex-wrap: wrap; gap: 8px;">
    <a href="/examples/index" style="font-size: 0.84rem; color: var(--vp-c-brand-1); text-decoration: none; font-weight: 500;">
      &larr; Back to Interactive Examples
    </a>
    <span style="font-size: 0.78rem; color: var(--vp-c-text-2);">
      Hover or focus any <strong>?</strong> icon for mathematical &amp; domain notes · Click any carpet row or matrix cell to scrub
    </span>
  </div>
  <AdicPatternScrubber />
</div>
