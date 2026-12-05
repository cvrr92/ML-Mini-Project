/* Main Entry Point — Bootstrap, API Probe, Controls, Keyboard Shortcuts & Subscriptions */

import { fetchSchema, probeLatency } from './api.js';
import { flushLazyCharts } from './charts.js';
import { renderPlannerView } from './planner.js';
import { initRouter, navigate } from './router.js';
import {
  applyThemeToDom,
  getState,
  setLang,
  setRole,
  setTheme,
  subscribe
} from './state.js';
import {
  applyI18n,
  bindDashboardControls,
  bindGlobalOverlays,
  buildPrintReport,
  closeAllModals,
  closeStudentDrawer,
  initHeroVisuals,
  initUploadWizard,
  loadAndAnalyzeSample,
  openCommandPalette,
  openStudentDrawer,
  prefersReducedMotion,
  renderAuditView,
  renderDashboard,
  renderStudentPage,
  showGlobalError,
  showToast
} from './ui.js';
import { renderWhatIfView } from './whatif.js';

let gChordActive = false;
let gChordTimer = null;
let firstRouteDone = false;

async function checkApiAndSchema() {
  const chip = document.getElementById('api-health-chip');
  const chipText = document.getElementById('api-health-text');
  const retryBtn = document.getElementById('api-retry-btn');
  const latencyVal = document.getElementById('stat-latency-val');
  const runtimeVal = document.getElementById('stat-runtime-val');
  const thresholdVal = document.getElementById('stat-threshold-val');

  try {
    const st = getState();
    const [{ data: health, probeInferenceMs }, schema] = await Promise.all([
      probeLatency(st.role),
      fetchSchema(st.role).catch(() => null)
    ]);

    st.health = health;
    st.schema = schema;
    st.apiOffline = false;
    st.probeLatency = probeInferenceMs;

    const ok = health.status === 'ok';
    chip?.classList.remove('ok', 'bad');
    chip?.classList.add(ok ? 'ok' : 'bad');
    retryBtn?.classList.add('hidden');
    showGlobalError('');

    if (chipText) {
      chipText.replaceChildren();
      const prefix = document.createElement('span');
      prefix.className = 'hide-xs-text';
      prefix.textContent = ok ? 'API online · ' : 'Models ';
      const suffix = document.createTextNode(ok ? String(health.risk_model || 'onnx').toUpperCase() : 'not loaded');
      chipText.append(prefix, suffix);
    }
    if (latencyVal) {
      latencyVal.textContent = probeInferenceMs
        ? `${probeInferenceMs.inferenceMs.toFixed(1)} ms inference (${probeInferenceMs.roundTripMs} ms RTT)`
        : 'Ready on CPU';
    }
    if (runtimeVal) {
      runtimeVal.textContent = `Runs on CPU · ${health.risk_model.toUpperCase()}`;
    }
    if (thresholdVal && health.high_risk_threshold) {
      thresholdVal.textContent = `${health.high_risk_threshold} high-risk cutoff`;
    }
  } catch (err) {
    const st = getState();
    st.apiOffline = true;
    chip?.classList.remove('ok');
    chip?.classList.add('bad');
    if (chipText) chipText.textContent = 'API offline';
    if (latencyVal) latencyVal.textContent = 'Offline — start FastAPI';
    retryBtn?.classList.remove('hidden');
    showGlobalError(err.message, { isOffline: true, onRetry: checkApiAndSchema });
  }
}

function syncHeaderControls(st) {
  const roleDesktop = document.getElementById('role-select');
  const roleMobile = document.getElementById('role-select-mobile');
  if (roleDesktop) roleDesktop.value = st.role;
  if (roleMobile) roleMobile.value = st.role;

  const langBtn = document.getElementById('lang-toggle-btn');
  if (langBtn) langBtn.textContent = st.lang.toUpperCase();

  const themeBtn = document.getElementById('theme-cycle-btn');
  if (themeBtn) {
    const icons = { auto: '◐', light: '☀', dark: '☾' };
    const iconSpan = themeBtn.querySelector('span[aria-hidden="true"]');
    if (iconSpan) {
      iconSpan.textContent = icons[st.theme] || '◐';
    } else {
      themeBtn.textContent = icons[st.theme] || '◐';
    }
    themeBtn.title = `Theme: ${st.theme} (click to cycle)`;
  }

  const cohortBadge = document.getElementById('nav-cohort-count');
  if (cohortBadge) {
    cohortBadge.textContent = String(st.cohort.length);
    cohortBadge.classList.toggle('hidden', st.cohort.length === 0);
  }

  const plannerCount = Object.keys(st.planner || {}).length;
  const plannerBadge = document.getElementById('nav-planner-count');
  if (plannerBadge) {
    plannerBadge.textContent = String(plannerCount);
    plannerBadge.classList.toggle('hidden', plannerCount === 0);
  }
}

function showRoute(route, param) {
  const st = getState();
  st.route = route;
  st.routeParam = param;
  if (!st.activeDrawerId || route !== 'dashboard') {
    closeStudentDrawer();
  }

  document.querySelectorAll('.route-view').forEach((sec) => {
    const match = sec.getAttribute('data-route') === route;
    sec.classList.toggle('hidden', !match);
    if (match && firstRouteDone) {
      sec.classList.remove('route-enter');
      void sec.offsetWidth;
      sec.classList.add('route-enter');
    }
  });
  firstRouteDone = true;

  document.querySelectorAll('[data-nav]').forEach((link) => {
    const isCurrent = link.getAttribute('data-nav') === route;
    link.classList.toggle('active', isCurrent);
    if (isCurrent) {
      link.setAttribute('aria-current', 'page');
    } else {
      link.removeAttribute('aria-current');
    }
  });

  // Close mobile drawer when navigating
  const mobPanel = document.getElementById('mobile-nav-panel');
  const mobBtn = document.getElementById('mobile-menu-btn');
  if (mobPanel && !mobPanel.classList.contains('hidden')) {
    mobPanel.classList.add('hidden');
    mobBtn?.setAttribute('aria-expanded', 'false');
  }

  if (route === 'dashboard') {
    renderDashboard();
  } else if (route === 'student') {
    renderStudentPage(param);
  } else if (route === 'whatif') {
    renderWhatIfView({
      onLoadSample: () => loadAndAnalyzeSample({ goToDashboard: false }).then(() => renderWhatIfView({ onShowError: showGlobalError })),
      onShowError: (m) => showGlobalError(m)
    });
  } else if (route === 'planner') {
    renderPlannerView({
      onOpenStudent: (id) => openStudentDrawer(id),
      onToast: showToast
    });
  } else if (route === 'audit') {
    renderAuditView();
  }

  if (window.scrollY > 0) {
    window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  }
}

function initFaq() {
  document.querySelectorAll('.faq-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const expanded = btn.getAttribute('aria-expanded') === 'true';
      const panelId = btn.getAttribute('aria-controls');
      const panel = panelId ? document.getElementById(panelId) : null;
      btn.setAttribute('aria-expanded', expanded ? 'false' : 'true');
      const plus = btn.querySelector('span[aria-hidden="true"]');
      if (plus) plus.textContent = expanded ? '+' : '−';
      if (panel) panel.classList.toggle('hidden', expanded);
    });
  });
}

function initKeyboardShortcuts() {
  document.addEventListener('keydown', (e) => {
    const tag = (e.target?.tagName || '').toLowerCase();
    const typing = tag === 'input' || tag === 'textarea' || tag === 'select';

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      openCommandPalette();
      return;
    }

    if (e.key === 'Escape') {
      closeAllModals();
      return;
    }

    if (typing) return;

    if (e.key === '?') {
      e.preventDefault();
      document.getElementById('shortcuts-modal')?.classList.remove('hidden');
      return;
    }

    const k = e.key.toLowerCase();
    if (k === 'g') {
      gChordActive = true;
      window.clearTimeout(gChordTimer);
      gChordTimer = window.setTimeout(() => { gChordActive = false; }, 1200);
      return;
    }

    if (gChordActive) {
      gChordActive = false;
      const map = { h: 'home', d: 'dashboard', w: 'whatif', p: 'planner', a: 'audit' };
      if (map[k]) {
        e.preventDefault();
        navigate(map[k]);
      }
    }
  });
}

function boot() {
  const st = getState();
  applyThemeToDom(st.theme);
  if (st.lang !== 'en') applyI18n(st.lang);
  syncHeaderControls(st);

  // Theme media query auto-sync
  if (window.matchMedia) {
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
      if (getState().theme === 'auto') {
        applyThemeToDom('auto');
        if (getState().route === 'dashboard' && getState().cohort.length) {
          renderDashboard();
        }
      }
    });
  }

  // Controls
  document.getElementById('theme-cycle-btn')?.addEventListener('click', () => {
    const order = ['auto', 'light', 'dark'];
    const next = order[(order.indexOf(getState().theme) + 1) % order.length];
    setTheme(next);
    showToast(`Theme set to ${next}.`, 'info', 2000);
  });

  const handleLangToggle = () => {
    const next = getState().lang === 'en' ? 'hi' : 'en';
    setLang(next);
    applyI18n(next);
    showToast(next === 'hi' ? 'भाषा हिंदी में बदली गई।' : 'Language switched to English.', 'info', 2200);
  };
  document.getElementById('lang-toggle-btn')?.addEventListener('click', handleLangToggle);
  document.getElementById('lang-toggle-mobile')?.addEventListener('click', handleLangToggle);

  const handleRoleChange = (val) => {
    setRole(val);
    showToast(`Simulated role: ${val}.`, 'info', 2200);
  };
  document.getElementById('role-select')?.addEventListener('change', (e) => handleRoleChange(e.target.value));
  document.getElementById('role-select-mobile')?.addEventListener('change', (e) => handleRoleChange(e.target.value));

  document.getElementById('mobile-menu-btn')?.addEventListener('click', () => {
    const panel = document.getElementById('mobile-nav-panel');
    const btn = document.getElementById('mobile-menu-btn');
    if (!panel) return;
    const isHidden = panel.classList.toggle('hidden');
    btn?.setAttribute('aria-expanded', isHidden ? 'false' : 'true');
  });

  document.getElementById('api-retry-btn')?.addEventListener('click', checkApiAndSchema);
  window.addEventListener('beforeprint', () => {
    flushLazyCharts();
    buildPrintReport(getState());
  });

  initHeroVisuals();
  initUploadWizard();
  bindDashboardControls();
  bindGlobalOverlays();
  initFaq();
  initKeyboardShortcuts();

  subscribe((curr, topic) => {
    syncHeaderControls(curr);
    if (topic === 'theme' && curr.route === 'dashboard' && curr.cohort.length) {
      renderDashboard();
    }
    if (topic === 'theme' && curr.route === 'audit' && curr.auditData) {
      renderAuditView();
    }
    if (['cohort', 'filters', 'watchlist', 'presets', 'compare', 'lang'].includes(topic) && curr.route === 'dashboard') {
      renderDashboard();
    }
    if (topic === 'planner' && curr.route === 'planner') {
      renderPlannerView({ onOpenStudent: openStudentDrawer, onToast: showToast });
    }
    if (topic === 'role' && curr.route === 'audit') {
      renderAuditView();
    }
  });

  initRouter(({ route, param }) => showRoute(route, param));
  window.setTimeout(() => checkApiAndSchema(), 350);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}
