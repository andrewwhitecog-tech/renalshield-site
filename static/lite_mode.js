(function () {
  'use strict';
  const KEY = 'renalshield_lite_mode_v1';
  const MODES = new Set(['auto', 'lite', 'full']);
  const root = document.documentElement;
  let mode = readMode();

  function readMode() {
    try { const value = localStorage.getItem(KEY); return MODES.has(value) ? value : 'auto'; }
    catch (_) { return 'auto'; }
  }
  function autoSignals() {
    const reasons = [];
    const connection = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    if (connection && connection.saveData === true) reasons.push('Save-Data');
    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) reasons.push('reduced motion');
    if (Number.isFinite(navigator.deviceMemory) && navigator.deviceMemory <= 4) reasons.push('device memory');
    if (Number.isFinite(navigator.hardwareConcurrency) && navigator.hardwareConcurrency <= 4) reasons.push('processor capacity');
    return reasons;
  }
  function active() { return mode === 'lite' || (mode === 'auto' && autoSignals().length > 0); }
  function syncDeferredMedia() {
    const lite = active();
    document.querySelectorAll('img[data-heavy]').forEach((image) => {
      if (lite) image.removeAttribute('src');
      else if (!image.getAttribute('src') && image.dataset.src) image.src = image.dataset.src;
    });
    document.querySelectorAll('video[data-src]').forEach((video) => {
      if (lite && video.dataset.liteLoaded !== 'true') {
        video.pause(); video.removeAttribute('src'); video.removeAttribute('poster'); video.load();
      } else if (video.dataset.liteLoaded === 'true' && !video.getAttribute('src')) {
        video.src = video.dataset.src;
        if (video.dataset.poster) video.poster = video.dataset.poster;
        video.load();
      }
    });
  }
  function updateControls() {
    const lite = active(); const reasons = autoSignals();
    document.querySelectorAll('[data-lite-toggle]').forEach((button) => {
      button.setAttribute('aria-pressed', lite ? 'true' : 'false');
      button.textContent = mode === 'auto' ? `Lite: Auto${lite ? ' (on)' : ''}` : `Lite: ${mode === 'lite' ? 'On' : 'Off'}`;
      button.title = mode === 'auto' && reasons.length ? `Auto enabled by ${reasons.join(', ')}` : 'Cycle Auto, On, and Off';
    });
    document.querySelectorAll('[data-lite-status]').forEach((status) => {
      status.textContent = lite ? `Lite mode active${reasons.length && mode === 'auto' ? `: ${reasons.join(', ')}` : ''}. Heavy media and decorative effects are deferred.` : 'Full presentation active. Heavy media loads only when its section is used.';
    });
  }
  function applyMode() {
    root.dataset.lite = active() ? 'true' : 'false';
    root.dataset.litePreference = mode;
    root.dataset.reducedMotion = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches ? 'true' : 'false';
    updateControls(); syncDeferredMedia();
    document.dispatchEvent(new CustomEvent('renalshield:litechange', {detail: {mode, active: active()}}));
  }
  function setMode(next) {
    mode = MODES.has(next) ? next : 'auto';
    try { localStorage.setItem(KEY, mode); } catch (_) {}
    applyMode();
  }
  function cycleMode() { setMode(mode === 'auto' ? 'lite' : mode === 'lite' ? 'full' : 'auto'); }

  document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('[data-lite-toggle]').forEach((button) => button.addEventListener('click', cycleMode));
    document.querySelectorAll('[data-lite-load]').forEach((button) => button.addEventListener('click', () => {
      const media = document.getElementById(button.dataset.liteLoad);
      if (!media || !media.dataset.src) return;
      media.dataset.liteLoaded = 'true'; media.src = media.dataset.src;
      if (media.dataset.poster) media.poster = media.dataset.poster;
      media.load(); button.hidden = true;
    }));
    applyMode();
  });
  window.addEventListener('storage', (event) => { if (event.key === KEY) { mode = readMode(); applyMode(); } });
  if (window.matchMedia) {
    const motionMql = matchMedia('(prefers-reduced-motion: reduce)');
    if (motionMql.addEventListener) {
      motionMql.addEventListener('change', applyMode);
    } else if (motionMql.addListener) {
      motionMql.addListener(applyMode);
    }
  }
  const connection = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  if (connection && connection.addEventListener) connection.addEventListener('change', applyMode);
  window.RenalShieldLite = Object.freeze({active, getMode: () => mode, setMode, apply: applyMode});
  root.dataset.lite = active() ? 'true' : 'false'; root.dataset.litePreference = mode;
}());
