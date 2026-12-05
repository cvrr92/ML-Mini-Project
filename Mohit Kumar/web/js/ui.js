/* UI Engine — Safe DOM Builders, Upload Wizard, Dashboard, Profile, Audit, Exports, Palette, Tour */

import { fetchAuditCsv, fetchAuditJson, fetchSampleCsv, predictCsvFile } from './api.js';
import {
  clearLazyQueue,
  renderAttendanceMidtermScatter,
  renderEquityCheckBars,
  renderGlobalImportanceChart,
  renderGradeDistribution,
  renderHeatmap,
  renderRiskDonut,
  renderRiskGaugeSvg,
  renderRiskHistogram,
  renderShapWaterfall,
  renderStudentRadar,
  RISK_COLORS,
  sparklineSvg
} from './charts.js';
import {
  buildNarrative,
  getFeatureMeta,
  getSupportiveActions,
  I18N,
  t,
  TIER_GLYPH
} from './labels.js';
import { addStudentToPlanner } from './planner.js';
import { navigate } from './router.js';
import {
  applyFilterPreset,
  deleteFilterPreset,
  getFilteredCohort,
  getState,
  resetFilters,
  saveFilterPreset,
  setCohortData,
  setLang,
  setRole,
  setTheme,
  toggleCompareStudent,
  toggleWatchlist,
  updateFilters
} from './state.js';
import { openStudentInWhatIf } from './whatif.js';

const DEFAULT_RANGES = {
  age: [15, 60],
  previous_sem_gpa: [0, 10],
  attendance_pct: [0, 100],
  study_hours_weekly: [0, 100],
  lms_logins_weekly: [0, 200],
  discussion_posts: [0, 200],
  assignment_timeliness_ratio: [0, 1],
  midterm_score: [0, 100],
  sleep_hours: [0, 24]
};

const REQUIRED_COLUMNS_FALLBACK = [
  'age',
  'previous_sem_gpa',
  'attendance_pct',
  'study_hours_weekly',
  'lms_logins_weekly',
  'discussion_posts',
  'assignment_timeliness_ratio',
  'midterm_score',
  'sleep_hours',
  'gender',
  'parent_education',
  'tutoring',
  'extracurricular'
];

const NUMERIC_COLUMNS_FALLBACK = [
  'age',
  'previous_sem_gpa',
  'attendance_pct',
  'study_hours_weekly',
  'lms_logins_weekly',
  'discussion_posts',
  'assignment_timeliness_ratio',
  'midterm_score',
  'sleep_hours'
];

let pendingUpload = null; // { file, rawRows, valid }
let tourIdx = 0;
let tourActive = false;
let lastDrawerTrigger = null;

const loadedScripts = new Map();

function loadExternalScript(src) {
  if (loadedScripts.has(src)) return loadedScripts.get(src);
  const p = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      loadedScripts.delete(src);
      reject(new Error(`Failed to load ${src}`));
    };
    document.head.appendChild(s);
  });
  loadedScripts.set(src, p);
  return p;
}

export async function ensurePapa() {
  if (typeof window.Papa !== 'undefined') return window.Papa;
  await loadExternalScript('https://cdnjs.cloudflare.com/ajax/libs/PapaParse/5.4.1/papaparse.min.js');
  return window.Papa;
}

async function ensureConfetti() {
  if (typeof window.confetti !== 'undefined') return window.confetti;
  await loadExternalScript('https://cdn.jsdelivr.net/npm/canvas-confetti@1.9.3/dist/confetti.browser.min.js');
  return window.confetti;
}

async function ensureGsap() {
  if (typeof window.gsap === 'undefined') {
    await loadExternalScript('https://cdnjs.cloudflare.com/ajax/libs/gsap/3.12.5/gsap.min.js');
  }
  if (typeof window.ScrollTrigger === 'undefined') {
    await loadExternalScript('https://cdnjs.cloudflare.com/ajax/libs/gsap/3.12.5/ScrollTrigger.min.js');
  }
}

export function prefersReducedMotion() {
  return Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}

export function esc(val) {
  return String(val ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[ch]));
}

export function showToast(message, tone = 'info', duration = 3800) {
  const stack = document.getElementById('toast-stack');
  if (!stack) return;
  const toast = document.createElement('div');
  toast.className = `toast ${tone}`;
  const msg = document.createElement('span');
  msg.textContent = message;
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'btn btn-ghost btn-sm';
  close.style.padding = '2px 6px';
  close.setAttribute('aria-label', 'Dismiss notification');
  close.textContent = '✕';
  close.addEventListener('click', () => toast.remove());
  toast.append(msg, close);
  stack.appendChild(toast);
  window.setTimeout(() => toast.remove(), duration);
}

export function showGlobalError(message, { isOffline = false, onRetry = null } = {}) {
  const banner = document.getElementById('global-error-banner');
  const title = document.getElementById('global-error-title');
  const msgEl = document.getElementById('global-error-msg');
  const retryBtn = document.getElementById('global-error-retry');
  if (!banner || !msgEl) return;

  if (!message) {
    banner.classList.add('hidden');
    return;
  }
  title.textContent = isOffline ? 'API connection unavailable' : 'Unable to process request';
  msgEl.textContent = message;
  if (isOffline && onRetry) {
    retryBtn.classList.remove('hidden');
    retryBtn.onclick = onRetry;
  } else {
    retryBtn.classList.add('hidden');
  }
  banner.classList.remove('hidden');
}

export function applyI18n(lang) {
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    if (key && I18N[lang]?.[key]) {
      el.textContent = t(lang, key);
    }
  });
}

/* ==========================================================================
   Hero Particles, Mock Score Count-Up & GSAP ScrollTrigger Story
   ========================================================================== */
export function initHeroVisuals() {
  const scoreEl = document.getElementById('hero-mock-score');
  if (scoreEl) {
    scoreEl.textContent = '0.89';
  }

  let particlesStarted = false;
  const startParticles = () => {
    if (particlesStarted || prefersReducedMotion()) return;
    particlesStarted = true;
    initParticlesCanvas();
  };

  let gsapStarted = false;
  const startGsap = () => {
    if (gsapStarted || prefersReducedMotion()) return;
    gsapStarted = true;
    ensureGsap()
      .then(() => initGsapScrollStory())
      .catch(() => {});
  };

  window.addEventListener('scroll', () => { startParticles(); startGsap(); }, { once: true, passive: true });
  window.addEventListener('pointermove', startParticles, { once: true, passive: true });
  window.addEventListener('pointerdown', startParticles, { once: true, passive: true });
}

function initParticlesCanvas() {
  const canvas = document.getElementById('hero-particles');
  if (!canvas || prefersReducedMotion()) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  let width = 0;
  let height = 0;
  let rafId = 0;
  let lastFrame = 0;
  let visible = true;
  const count = window.innerWidth < 720 ? 12 : 18;
  const dots = Array.from({ length: count }, () => ({
    x: Math.random(),
    y: Math.random(),
    vx: (Math.random() - 0.5) * 0.00045,
    vy: (Math.random() - 0.5) * 0.00045,
    r: 1.5 + Math.random() * 1.6
  }));

  const resize = () => {
    const rect = canvas.getBoundingClientRect();
    width = canvas.width = Math.max(1, Math.floor(rect.width));
    height = canvas.height = Math.max(1, Math.floor(rect.height));
  };
  resize();
  window.addEventListener('resize', resize, { passive: true });

  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => {
      visible = Boolean(entries[0]?.isIntersecting);
    });
    io.observe(canvas);
  }

  const draw = (now) => {
    rafId = requestAnimationFrame(draw);
    if (!visible || document.hidden || getState().route !== 'home') return;
    if (now - lastFrame < 40) return; // ~25 fps cap keeps CPU light
    lastFrame = now;

    ctx.clearRect(0, 0, width, height);
    for (let i = 0; i < dots.length; i += 1) {
      const a = dots[i];
      a.x += a.vx;
      a.y += a.vy;
      if (a.x < 0 || a.x > 1) a.vx *= -1;
      if (a.y < 0 || a.y > 1) a.vy *= -1;

      const ax = a.x * width;
      const ay = a.y * height;

      ctx.beginPath();
      ctx.arc(ax, ay, a.r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(224, 231, 255, 0.55)';
      ctx.fill();

      for (let j = i + 1; j < dots.length; j += 1) {
        const b = dots[j];
        const dx = ax - b.x * width;
        const dy = ay - b.y * height;
        const distSq = dx * dx + dy * dy;
        if (distSq < 13225) {
          const alpha = ((1 - Math.sqrt(distSq) / 115) * 0.25).toFixed(3);
          ctx.beginPath();
          ctx.moveTo(ax, ay);
          ctx.lineTo(b.x * width, b.y * height);
          ctx.strokeStyle = `rgba(165, 180, 252, ${alpha})`;
          ctx.lineWidth = 1;
          ctx.stroke();
        }
      }
    }
  };
  rafId = requestAnimationFrame(draw);
  window.addEventListener('beforeunload', () => cancelAnimationFrame(rafId));
}

function initGsapScrollStory() {
  if (prefersReducedMotion() || !window.gsap || !window.ScrollTrigger) return;
  window.gsap.registerPlugin(window.ScrollTrigger);

  window.gsap.fromTo(
    '#scroll-story .story-step',
    { y: 18, opacity: 0.92 },
    {
      scrollTrigger: { trigger: '#scroll-story', start: 'top 90%', once: true },
      y: 0,
      opacity: 1,
      duration: 0.45,
      stagger: 0.06,
      ease: 'power3.out',
      clearProps: 'transform,opacity'
    }
  );

  window.gsap.fromTo(
    '#feature-bento .card',
    { y: 16, opacity: 0.92 },
    {
      scrollTrigger: { trigger: '#feature-bento', start: 'top 90%', once: true },
      y: 0,
      opacity: 1,
      duration: 0.42,
      stagger: 0.05,
      ease: 'power3.out',
      clearProps: 'transform,opacity'
    }
  );
}

/* ==========================================================================
   Upload & Pre-Flight Schema Validation Wizard
   ========================================================================== */
function setStepper(step) {
  [1, 2, 3].forEach((n) => {
    const el = document.getElementById(`step-${n}`);
    if (!el) return;
    el.classList.remove('active', 'done');
    if (n < step) el.classList.add('done');
    if (n === step) el.classList.add('active');
  });
}

export function initUploadWizard() {
  const dropzone = document.getElementById('csv-dropzone');
  const fileInput = document.getElementById('csv-file-input');
  const browseBtn = document.getElementById('browse-csv-btn');
  const dropSampleBtn = document.getElementById('drop-sample-btn');
  const wizardSampleBtn = document.getElementById('wizard-sample-btn');
  const heroDemoBtn = document.getElementById('hero-demo-btn');
  const heroUploadBtn = document.getElementById('hero-upload-btn');
  const dashEmptySample = document.getElementById('dash-empty-sample');

  if (browseBtn && fileInput) {
    browseBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      fileInput.click();
    });
  }
  if (dropzone && fileInput) {
    dropzone.addEventListener('click', (e) => {
      if (!e.target.closest('button,a')) fileInput.click();
    });
    dropzone.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        fileInput.click();
      }
    });
    ['dragover', 'dragleave', 'drop'].forEach((evtName) => {
      dropzone.addEventListener(evtName, (e) => {
        e.preventDefault();
        dropzone.classList.toggle('dragover', evtName === 'dragover');
        if (evtName === 'drop' && e.dataTransfer?.files?.[0]) {
          handleSelectedFile(e.dataTransfer.files[0]);
        }
      });
    });
  }
  if (fileInput) {
    fileInput.addEventListener('change', () => {
      if (fileInput.files?.[0]) {
        handleSelectedFile(fileInput.files[0]);
        fileInput.value = '';
      }
    });
  }

  [dropSampleBtn, wizardSampleBtn, heroDemoBtn, dashEmptySample].forEach((btn) => {
    if (btn) btn.addEventListener('click', () => loadAndAnalyzeSample());
  });

  if (heroUploadBtn) {
    heroUploadBtn.addEventListener('click', () => {
      document.getElementById('upload-section')?.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    });
  }
}

export async function handleSelectedFile(file, { autoAnalyzeIfValid = false } = {}) {
  showGlobalError('');
  const valPanel = document.getElementById('validation-panel');
  if (!valPanel) return;

  if (!file) return;
  const maxMb = getState().health?.max_upload_mb ?? 5;
  const isCsvExt = file.name.toLowerCase().endsWith('.csv');
  const isCsvMime = !file.type || file.type.includes('csv') || file.type === 'text/plain' || file.type === 'application/vnd.ms-excel';

  if (!isCsvExt || !isCsvMime) {
    setStepper(1);
    renderValidationError(valPanel, `Unsupported file “${file.name}”. Please choose a UTF-8 .csv file.`);
    return;
  }
  if (file.size === 0) {
    setStepper(1);
    renderValidationError(valPanel, `“${file.name}” is empty. Download the starter template CSV or load the synthetic sample.`);
    return;
  }
  if (file.size > maxMb * 1024 * 1024) {
    setStepper(1);
    renderValidationError(valPanel, `“${file.name}” is larger than ${maxMb} MB. Please split the cohort below ${maxMb} MB.`);
    return;
  }
  try {
    await ensurePapa();
  } catch {
    renderValidationError(valPanel, 'CSV parser library failed to load. Check network access and refresh.');
    return;
  }

  window.Papa.parse(file, {
    header: true,
    skipEmptyLines: 'greedy',
    complete(parsed) {
      const headers = parsed.meta?.fields || [];
      const rows = parsed.data || [];
      const schema = getState().schema;
      const reqCols = schema
        ? [...schema.numeric_features, ...schema.categorical_features]
        : REQUIRED_COLUMNS_FALLBACK;
      const numCols = schema?.numeric_features || NUMERIC_COLUMNS_FALLBACK;
      const ranges = schema?.valid_ranges || DEFAULT_RANGES;

      const missingCols = reqCols.filter((c) => !headers.includes(c));
      const maxRows = getState().health?.max_rows ?? 5000;
      const tooManyRows = rows.length > maxRows;
      const emptyRows = rows.length === 0;

      const nonNumericErrors = [];
      let outOfRangeCount = 0;
      const badCells = new Set();

      rows.forEach((row, rIdx) => {
        numCols.forEach((col) => {
          if (!headers.includes(col)) return;
          const raw = row[col];
          if (raw === undefined || raw === null || String(raw).trim() === '') return;
          const num = Number(raw);
          if (!Number.isFinite(num)) {
            if (nonNumericErrors.length < 5) {
              nonNumericErrors.push(`Row ${rIdx + 1}, column “${col}”: “${raw}” is not numeric`);
            }
            badCells.add(`${rIdx}:${col}`);
            return;
          }
          const range = ranges[col];
          if (range && (num < range[0] || num > range[1])) {
            outOfRangeCount += 1;
            badCells.add(`${rIdx}:${col}`);
          }
        });
      });

      const valid = !missingCols.length && !emptyRows && !tooManyRows && !nonNumericErrors.length;
      pendingUpload = { file, rawRows: rows, valid };
      setStepper(2);

      renderValidationResult(valPanel, {
        file,
        headers,
        reqCols,
        rows,
        missingCols,
        emptyRows,
        tooManyRows,
        maxRows,
        nonNumericErrors,
        outOfRangeCount,
        badCells,
        valid
      });

      if (valid && autoAnalyzeIfValid) {
        runCohortAnalysis(file, rows);
      }
    },
    error(err) {
      setStepper(1);
      renderValidationError(valPanel, `Could not parse CSV: ${err?.message || 'Malformed file'}`);
    }
  });
}

function renderValidationError(container, message) {
  container.replaceChildren();
  container.classList.remove('hidden');
  const box = document.createElement('div');
  box.className = 'alert-banner error';
  box.style.margin = '0';

  const left = document.createElement('div');
  left.style.display = 'flex';
  left.style.gap = '12px';
  left.style.alignItems = 'center';
  left.innerHTML = `<svg width="42" height="42" viewBox="0 0 48 48" fill="none" aria-hidden="true"><circle cx="24" cy="24" r="20" fill="rgba(244,63,94,0.16)" stroke="var(--risk-high)" stroke-width="2"/><path d="M18 18L30 30M30 18L18 30" stroke="var(--risk-high)" stroke-width="2.5" stroke-linecap="round"/></svg>`;
  const text = document.createElement('div');
  const strong = document.createElement('strong');
  strong.textContent = 'Pre-flight validation blocked this file';
  const p = document.createElement('p');
  p.style.fontSize = 'var(--text-sm)';
  p.textContent = message;
  text.append(strong, p);
  left.appendChild(text);
  box.appendChild(left);
  container.appendChild(box);
}

function renderValidationResult(container, info) {
  container.replaceChildren();
  container.classList.remove('hidden');

  const summary = document.createElement('div');
  summary.className = `alert-banner ${info.valid ? (info.outOfRangeCount ? 'warn' : 'info') : 'error'}`;
  summary.style.margin = '0';

  const left = document.createElement('div');
  const heading = document.createElement('strong');
  heading.textContent = info.valid
    ? `${info.file.name} · ${info.rows.length.toLocaleString()} student row(s) ready`
    : `${info.file.name} · Schema check found issues`;
  const sub = document.createElement('p');
  sub.style.fontSize = 'var(--text-xs)';
  sub.style.marginTop = '4px';

  if (info.missingCols.length) {
    sub.textContent = `Missing required columns: ${info.missingCols.join(', ')}.`;
  } else if (info.emptyRows) {
    sub.textContent = 'CSV contains headers but zero data rows.';
  } else if (info.tooManyRows) {
    sub.textContent = `File has ${info.rows.length} rows; server maximum is ${info.maxRows}.`;
  } else if (info.nonNumericErrors.length) {
    sub.textContent = info.nonNumericErrors.join(' · ');
  } else if (info.outOfRangeCount > 0) {
    sub.textContent = `All required columns present. ${info.outOfRangeCount} cell(s) fall outside schema bounds and will be safely clipped by the server.`;
  } else {
    sub.textContent = 'All 13 required feature columns and numeric ranges look clean.';
  }
  left.append(heading, sub);

  const actionWrap = document.createElement('div');
  actionWrap.style.display = 'flex';
  actionWrap.style.gap = '8px';
  actionWrap.style.flexWrap = 'wrap';

  const runBtn = document.createElement('button');
  runBtn.type = 'button';
  runBtn.className = 'btn btn-primary';
  runBtn.disabled = !info.valid;
  runBtn.textContent = info.valid ? 'Run risk analysis →' : 'Fix CSV to analyse';
  runBtn.addEventListener('click', () => {
    if (pendingUpload?.valid) {
      runCohortAnalysis(pendingUpload.file, pendingUpload.rawRows);
    }
  });
  actionWrap.appendChild(runBtn);

  summary.append(left, actionWrap);
  container.appendChild(summary);

  // Column checklist
  const checklistCard = document.createElement('div');
  checklistCard.className = 'card';
  checklistCard.style.padding = 'var(--space-4)';
  const clTitle = document.createElement('div');
  clTitle.style.fontSize = 'var(--text-xs)';
  clTitle.style.fontWeight = '700';
  clTitle.style.color = 'var(--ink-muted)';
  clTitle.textContent = 'Schema column checklist';

  const badges = document.createElement('div');
  badges.className = 'schema-checklist';

  const hasId = info.headers.includes('student_id_hash');
  const idBadge = document.createElement('span');
  idBadge.className = `col-badge ${hasId ? 'ok' : 'opt'}`;
  idBadge.textContent = `${hasId ? '✓' : '○'} student_id_hash (optional)`;
  badges.appendChild(idBadge);

  info.reqCols.forEach((col) => {
    const ok = info.headers.includes(col);
    const b = document.createElement('span');
    b.className = `col-badge ${ok ? 'ok' : 'miss'}`;
    b.textContent = `${ok ? '✓' : '✕'} ${col}`;
    badges.appendChild(b);
  });

  checklistCard.append(clTitle, badges);
  container.appendChild(checklistCard);

  // 5-row escaped preview table
  if (info.rows.length) {
    const previewWrap = document.createElement('div');
    previewWrap.className = 'table-wrap';
    previewWrap.style.maxHeight = '240px';
    const table = document.createElement('table');
    table.className = 'data-table';

    const thead = document.createElement('thead');
    const hr = document.createElement('tr');
    const previewCols = info.headers.slice(0, 8);
    previewCols.forEach((col) => {
      const th = document.createElement('th');
      th.textContent = col;
      hr.appendChild(th);
    });
    thead.appendChild(hr);

    const tbody = document.createElement('tbody');
    info.rows.slice(0, 5).forEach((row, rIdx) => {
      const tr = document.createElement('tr');
      tr.style.cursor = 'default';
      previewCols.forEach((col) => {
        const td = document.createElement('td');
        const val = row[col];
        td.textContent = val === undefined || val === null || val === '' ? '— (imputed)' : String(val);
        if (info.badCells.has(`${rIdx}:${col}`)) {
          td.style.color = 'var(--risk-high-ink)';
          td.style.background = 'var(--risk-high-bg)';
          td.style.fontWeight = '700';
        }
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });

    table.append(thead, tbody);
    previewWrap.appendChild(table);
    container.appendChild(previewWrap);
  }
}

export async function loadAndAnalyzeSample({ goToDashboard = true } = {}) {
  try {
    const [blob] = await Promise.all([fetchSampleCsv(), ensurePapa()]);
    const file = new File([blob], 'sample_students.csv', { type: 'text/csv' });
    await new Promise((resolve) => {
      window.Papa.parse(file, {
        header: true,
        skipEmptyLines: 'greedy',
        complete: async (parsed) => {
          pendingUpload = { file, rawRows: parsed.data || [], valid: true };
          await runCohortAnalysis(file, parsed.data || [], { goToDashboard });
          resolve();
        },
        error: () => resolve()
      });
    });
  } catch (err) {
    showGlobalError(err.message);
  }
}

async function runCohortAnalysis(file, rawRows, { goToDashboard = true } = {}) {
  const animPanel = document.getElementById('analyzing-panel');
  const progressFill = document.getElementById('analyzing-progress');
  const progressPct = document.getElementById('analyzing-pct');
  const reduced = prefersReducedMotion();

  setStepper(3);
  showGlobalError('');

  if (animPanel) {
    animPanel.classList.remove('hidden');
    if (progressFill) progressFill.style.width = reduced ? '100%' : '35%';
    if (progressPct) progressPct.textContent = reduced ? '100%' : '35%';
  }

  const minDelay = reduced ? 0 : 600;
  const started = performance.now();

  try {
    const apiPromise = predictCsvFile(file, getState().role, { explain: true, topK: 5 });
    if (!reduced && progressFill) {
      window.setTimeout(() => {
        progressFill.style.width = '78%';
        if (progressPct) progressPct.textContent = '78%';
      }, 180);
    }

    const { data, roundTripMs } = await apiPromise;
    const elapsed = performance.now() - started;
    if (elapsed < minDelay) {
      await new Promise((r) => window.setTimeout(r, minDelay - elapsed));
    }

    if (progressFill) progressFill.style.width = '100%';
    if (progressPct) progressPct.textContent = '100%';

    setCohortData({
      file,
      fileName: file.name,
      rawRows,
      results: data.results || [],
      inferenceMs: data.inference_ms || 0,
      roundTripMs
    });

    if (!reduced) {
      ensureConfetti()
        .then((fn) => fn && fn({ particleCount: 42, spread: 58, origin: { y: 0.72 }, disableForReducedMotion: true }))
        .catch(() => {});
    }

    showToast(`Scored ${data.n_students} students in ${data.inference_ms.toFixed(1)} ms.`, 'ok');
    if (goToDashboard) {
      navigate('dashboard');
    }
  } catch (err) {
    setStepper(2);
    showGlobalError(err.message, { isOffline: Boolean(err.isOffline) });
  } finally {
    if (animPanel) {
      window.setTimeout(() => animPanel.classList.add('hidden'), reduced ? 0 : 250);
    }
  }
}

/* ==========================================================================
   Dashboard Rendering, KPIs, Filters, Presets, Exports & Print
   ========================================================================== */
export function renderDashboard() {
  const st = getState();
  const emptyEl = document.getElementById('dash-empty');
  const contentEl = document.getElementById('dash-content');
  const metaEl = document.getElementById('dash-meta');
  const exportBtn = document.getElementById('dash-export-btn');
  const printBtn = document.getElementById('dash-print-btn');
  const copyBtn = document.getElementById('dash-copy-btn');
  const compareBtn = document.getElementById('dash-compare-btn');

  if (!st.cohort.length) {
    emptyEl?.classList.remove('hidden');
    contentEl?.classList.add('hidden');
    if (exportBtn) exportBtn.disabled = true;
    if (printBtn) printBtn.disabled = true;
    if (copyBtn) copyBtn.disabled = true;
    if (compareBtn) {
      compareBtn.disabled = true;
      compareBtn.textContent = 'Compare selected (0/2)';
    }
    return;
  }

  emptyEl?.classList.add('hidden');
  contentEl?.classList.remove('hidden');
  if (exportBtn) exportBtn.disabled = false;
  if (printBtn) printBtn.disabled = false;
  if (copyBtn) copyBtn.disabled = false;
  if (compareBtn) {
    compareBtn.disabled = st.compareIds.length < 2;
    compareBtn.textContent = `Compare selected (${st.compareIds.length}/2)`;
  }

  if (metaEl) {
    metaEl.textContent = `${st.fileName} · ${st.cohort.length} students · model ${st.inferenceMs.toFixed(1)} ms · round trip ${st.roundTripMs} ms`;
  }

  const filtered = getFilteredCohort();
  const threshold = st.health?.high_risk_threshold ?? 0.81;

  renderKpis(st.cohort, st.inferenceMs, st.lang);
  syncFilterControls(st, filtered.length);
  renderPresetsBar(st);

  clearLazyQueue();
  renderRiskDonut(
    document.getElementById('chart-risk-donut'),
    document.getElementById('summary-risk-donut'),
    filtered,
    {
      onSelectTier: (tier) => updateFilters({ tier: st.filters.tier === tier ? '' : tier })
    }
  );
  renderGradeDistribution(
    document.getElementById('chart-grade-bar'),
    document.getElementById('summary-grade-bar'),
    filtered,
    {
      onSelectGrade: (grade) => updateFilters({ grade: st.filters.grade === grade ? '' : grade })
    }
  );
  renderRiskHistogram(
    document.getElementById('chart-risk-hist'),
    document.getElementById('summary-risk-hist'),
    filtered,
    threshold
  );
  renderHeatmap(document.getElementById('dash-heatmap'), st.cohort, {
    activeCell: st.filters.heatmapCell,
    onSelectCell: (grade, tier) => {
      const cur = st.filters.heatmapCell;
      const same = cur && cur.grade === grade && cur.tier === tier;
      updateFilters({ heatmapCell: same ? null : { grade, tier } });
    }
  });
  renderAttendanceMidtermScatter(
    document.getElementById('chart-scatter'),
    document.getElementById('summary-scatter'),
    filtered,
    {
      onSelectStudent: (id) => openStudentDrawer(id)
    }
  );

  renderStudentTable(filtered);
  buildPrintReport(st);
}

function renderKpis(cohort, inferenceMs, lang) {
  const container = document.getElementById('dash-kpis');
  if (!container) return;
  container.replaceChildren();

  const total = cohort.length;
  const flagged = cohort.filter((s) => s.at_risk).length;
  const high = cohort.filter((s) => s.risk_tier === 'High').length;
  const meanGpa = cohort.reduce((acc, s) => acc + s.predicted_gpa, 0) / Math.max(1, total);

  const cards = [
    {
      label: t(lang, 'kpi_students'),
      value: total,
      fmt: (v) => Math.round(v).toLocaleString(),
      meta: 'Scored in memory',
      spark: [total * 0.7, total * 0.8, total * 0.9, total],
      color: 'var(--brand-start)'
    },
    {
      label: t(lang, 'kpi_flagged'),
      value: flagged,
      fmt: (v) => `${Math.round(v)} (${Math.round((100 * flagged) / Math.max(1, total))}%)`,
      meta: 'Above high-risk threshold',
      spark: cohort.slice(0, 8).map((s) => s.risk_score * 100),
      color: 'var(--risk-high)'
    },
    {
      label: t(lang, 'kpi_high'),
      value: high,
      fmt: (v) => Math.round(v).toLocaleString(),
      meta: 'Priority supportive outreach',
      spark: cohort.slice(0, 8).map((s) => (s.risk_tier === 'High' ? 9 : s.risk_tier === 'Medium' ? 5 : 2)),
      color: 'var(--risk-med)'
    },
    {
      label: t(lang, 'kpi_gpa'),
      value: meanGpa,
      fmt: (v) => v.toFixed(2),
      meta: '0–10 predicted scale',
      spark: cohort.slice(0, 8).map((s) => s.predicted_gpa),
      color: 'var(--risk-low)'
    },
    {
      label: t(lang, 'kpi_latency'),
      value: inferenceMs,
      fmt: (v) => `${v.toFixed(1)} ms`,
      meta: 'ONNX + XGBoost CPU',
      spark: [inferenceMs * 1.1, inferenceMs * 0.95, inferenceMs, inferenceMs * 0.98],
      color: 'var(--brand-end)'
    }
  ];

  cards.forEach((c) => {
    const card = document.createElement('div');
    card.className = 'card card-lift kpi-card';

    const lbl = document.createElement('div');
    lbl.className = 'kpi-meta';
    lbl.style.fontWeight = '600';
    lbl.textContent = c.label;

    const val = document.createElement('div');
    val.className = 'kpi-value tabular';
    val.textContent = c.fmt(c.value);

    const meta = document.createElement('div');
    meta.className = 'kpi-meta';
    meta.textContent = c.meta;

    const spark = document.createElement('div');
    spark.innerHTML = sparklineSvg(c.spark, c.color);

    card.append(lbl, val, meta, spark);
    container.appendChild(card);

    if (!prefersReducedMotion()) {
      const start = performance.now();
      const anim = (now) => {
        const p = Math.min(1, (now - start) / 480);
        const eased = 1 - Math.pow(1 - p, 3);
        val.textContent = c.fmt(c.value * eased);
        if (p < 1) requestAnimationFrame(anim);
      };
      requestAnimationFrame(anim);
    }
  });
}

function syncFilterControls(st, matchCount) {
  const f = st.filters;
  document.querySelectorAll('[data-tier-chip]').forEach((btn) => {
    const val = btn.getAttribute('data-tier-chip') || '';
    btn.classList.toggle('active', f.tier === val);
  });

  const gradeSel = document.getElementById('filter-grade');
  if (gradeSel && gradeSel.value !== f.grade) gradeSel.value = f.grade;

  const attSel = document.getElementById('filter-attendance');
  if (attSel && attSel.value !== f.attendanceBand) attSel.value = f.attendanceBand;

  const searchIn = document.getElementById('filter-search');
  if (searchIn && searchIn.value !== f.search) searchIn.value = f.search;

  const sortLabels = {
    student_id: 'Student ID',
    risk_score: 'Risk score',
    predicted_grade_tier: 'Grade',
    predicted_gpa: 'GPA',
    attendance_pct: 'Attendance',
    midterm_score: 'Midterm'
  };
  document.querySelectorAll('.sort-btn').forEach((btn) => {
    const key = btn.getAttribute('data-sort');
    const base = sortLabels[key] || key;
    const isSorted = f.sortKey === key;
    btn.textContent = isSorted ? `${base} ${f.sortDir === 'asc' ? '↑' : '↓'}` : base;
    const th = btn.closest('th');
    if (th) {
      if (isSorted) {
        th.setAttribute('aria-sort', f.sortDir === 'asc' ? 'ascending' : 'descending');
      } else {
        th.removeAttribute('aria-sort');
      }
    }
  });

  const watchBtn = document.getElementById('filter-watchlist-btn');
  if (watchBtn) {
    watchBtn.classList.toggle('active', f.watchlistOnly);
    watchBtn.setAttribute('aria-pressed', f.watchlistOnly ? 'true' : 'false');
  }

  const summary = document.getElementById('active-filter-summary');
  if (summary) {
    const parts = [`Showing ${matchCount} of ${st.cohort.length} students`];
    if (f.heatmapCell) parts.push(`Heatmap filter: Grade ${f.heatmapCell.grade} × ${f.heatmapCell.tier}`);
    if (f.watchlistOnly) parts.push('Watchlist only');
    summary.textContent = parts.join(' · ');
  }
}

function renderPresetsBar(st) {
  const host = document.getElementById('presets-list');
  if (!host) return;
  host.replaceChildren();
  if (!st.filterPresets.length) {
    const empty = document.createElement('span');
    empty.style.fontSize = 'var(--text-xs)';
    empty.style.color = 'var(--ink-muted)';
    empty.textContent = 'None saved yet';
    host.appendChild(empty);
    return;
  }

  st.filterPresets.forEach((p) => {
    const wrap = document.createElement('span');
    wrap.className = 'chip';
    wrap.style.paddingRight = '4px';

    const applyBtn = document.createElement('button');
    applyBtn.type = 'button';
    applyBtn.className = 'btn btn-ghost btn-sm';
    applyBtn.style.padding = '1px 6px';
    applyBtn.textContent = p.name;
    applyBtn.addEventListener('click', () => applyFilterPreset(p.id));

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn btn-ghost btn-sm';
    delBtn.style.padding = '1px 5px';
    delBtn.setAttribute('aria-label', `Delete preset ${p.name}`);
    delBtn.textContent = '×';
    delBtn.addEventListener('click', () => deleteFilterPreset(p.id));

    wrap.append(applyBtn, delBtn);
    host.appendChild(wrap);
  });
}

function renderStudentTable(filtered) {
  const st = getState();
  const tbody = document.getElementById('student-table-body');
  const countEl = document.getElementById('table-count-label');
  const pagEl = document.getElementById('table-pagination');
  if (!tbody) return;

  const { page, pageSize } = st.filters;
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(totalPages, Math.max(1, page));
  const start = (safePage - 1) * pageSize;
  const slice = filtered.slice(start, start + pageSize);

  if (countEl) {
    countEl.textContent = `${filtered.length.toLocaleString()} student(s) · page ${safePage}/${totalPages}`;
  }

  tbody.replaceChildren();
  if (!slice.length) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 10;
    td.style.textAlign = 'center';
    td.style.padding = '24px';
    td.style.color = 'var(--ink-muted)';
    td.textContent = 'No students match the active filters.';
    tr.appendChild(td);
    tbody.appendChild(tr);
  } else {
    slice.forEach((s) => {
      const tr = document.createElement('tr');
      tr.tabIndex = 0;
      tr.setAttribute('aria-label', `Inspect student ${s.student_id}, ${s.risk_tier} risk, score ${s.risk_score.toFixed(2)}`);

      tr.addEventListener('click', (e) => {
        if (e.target.closest('button,input')) return;
        openStudentDrawer(s.student_id);
      });
      tr.addEventListener('keydown', (e) => {
        if ((e.key === 'Enter' || e.key === ' ') && !e.target.closest('button,input')) {
          e.preventDefault();
          openStudentDrawer(s.student_id);
        }
      });

      // Star watchlist cell
      const tdStar = document.createElement('td');
      const starBtn = document.createElement('button');
      starBtn.type = 'button';
      const starred = st.watchlist.has(s.student_id);
      starBtn.className = `star-btn${starred ? ' starred' : ''}`;
      starBtn.textContent = starred ? '★' : '☆';
      starBtn.setAttribute('aria-label', `${starred ? 'Remove from' : 'Add to'} watchlist: ${s.student_id}`);
      starBtn.addEventListener('click', () => toggleWatchlist(s.student_id));
      tdStar.appendChild(starBtn);

      // Compare checkbox
      const tdCmp = document.createElement('td');
      const cmpCb = document.createElement('input');
      cmpCb.id = `cmp-check-${s.index}`;
      cmpCb.name = `compare_${s.index}`;
      cmpCb.type = 'checkbox';
      cmpCb.checked = st.compareIds.includes(s.student_id);
      cmpCb.setAttribute('aria-label', `Select ${s.student_id} for comparison`);
      cmpCb.addEventListener('change', () => toggleCompareStudent(s.student_id));
      tdCmp.appendChild(cmpCb);

      // ID
      const tdId = document.createElement('td');
      tdId.className = 'mono';
      tdId.style.fontWeight = '600';
      tdId.textContent = s.student_id;

      // Tier
      const tdTier = document.createElement('td');
      const pill = document.createElement('span');
      pill.className = `tier-pill ${s.risk_tier}`;
      pill.textContent = `${TIER_GLYPH[s.risk_tier]} ${s.risk_tier}`;
      tdTier.appendChild(pill);

      // Score bar
      const tdScore = document.createElement('td');
      const wrap = document.createElement('div');
      wrap.className = 'score-bar-wrap';
      const bar = document.createElement('div');
      bar.className = 'score-bar';
      const fill = document.createElement('span');
      fill.style.width = `${Math.round(s.risk_score * 100)}%`;
      fill.style.background = RISK_COLORS[s.risk_tier];
      bar.appendChild(fill);
      const num = document.createElement('span');
      num.className = 'tabular';
      num.style.fontWeight = '700';
      num.textContent = s.risk_score.toFixed(2);
      wrap.append(bar, num);
      tdScore.appendChild(wrap);

      // Grade
      const tdGrade = document.createElement('td');
      tdGrade.style.fontWeight = '700';
      tdGrade.textContent = s.predicted_grade_tier;

      // GPA
      const tdGpa = document.createElement('td');
      tdGpa.className = 'tabular';
      tdGpa.textContent = s.predicted_gpa.toFixed(2);

      // Attendance
      const tdAtt = document.createElement('td');
      tdAtt.className = 'tabular';
      const attRaw = Number(s.raw?.attendance_pct);
      tdAtt.textContent = Number.isFinite(attRaw) && s.raw?.attendance_pct !== '' ? `${attRaw.toFixed(1)}%` : '—';

      // Midterm
      const tdMid = document.createElement('td');
      tdMid.className = 'tabular';
      const midRaw = Number(s.raw?.midterm_score);
      tdMid.textContent = Number.isFinite(midRaw) && s.raw?.midterm_score !== '' ? midRaw.toFixed(1) : '—';

      // Primary driver
      const tdDrv = document.createElement('td');
      const firstDriver = s.top_drivers?.[0];
      tdDrv.textContent = firstDriver ? getFeatureMeta(firstDriver.feature).label : '—';

      tr.append(tdStar, tdCmp, tdId, tdTier, tdScore, tdGrade, tdGpa, tdAtt, tdMid, tdDrv);
      tbody.appendChild(tr);
    });
  }

  // Pagination controls
  if (pagEl) {
    pagEl.replaceChildren();
    if (totalPages > 1) {
      const prev = document.createElement('button');
      prev.type = 'button';
      prev.className = 'btn btn-secondary btn-sm';
      prev.disabled = safePage <= 1;
      prev.textContent = '← Prev';
      prev.addEventListener('click', () => updateFilters({ page: safePage - 1 }));

      const info = document.createElement('span');
      info.className = 'chip tabular';
      info.textContent = `Page ${safePage} of ${totalPages}`;

      const next = document.createElement('button');
      next.type = 'button';
      next.className = 'btn btn-secondary btn-sm';
      next.disabled = safePage >= totalPages;
      next.textContent = 'Next →';
      next.addEventListener('click', () => updateFilters({ page: safePage + 1 }));

      pagEl.append(prev, info, next);
    }
  }
}

export function bindDashboardControls() {
  document.querySelectorAll('[data-tier-chip]').forEach((btn) => {
    btn.addEventListener('click', () => {
      updateFilters({ tier: btn.getAttribute('data-tier-chip') || '' });
    });
  });

  document.getElementById('filter-grade')?.addEventListener('change', (e) => {
    updateFilters({ grade: e.target.value });
  });
  document.getElementById('filter-attendance')?.addEventListener('change', (e) => {
    updateFilters({ attendanceBand: e.target.value });
  });
  document.getElementById('filter-search')?.addEventListener('input', (e) => {
    updateFilters({ search: e.target.value });
  });
  document.getElementById('filter-watchlist-btn')?.addEventListener('click', () => {
    updateFilters({ watchlistOnly: !getState().filters.watchlistOnly });
  });
  document.getElementById('filter-reset-btn')?.addEventListener('click', () => resetFilters());

  document.getElementById('save-preset-btn')?.addEventListener('click', () => {
    const input = document.getElementById('preset-name-input');
    const name = input?.value.trim();
    if (!name) {
      showToast('Enter a short name for this filter preset.', 'info');
      return;
    }
    saveFilterPreset(name);
    input.value = '';
    showToast(`Saved filter preset “${name}”.`, 'ok');
  });

  document.querySelectorAll('.sort-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.getAttribute('data-sort');
      const cur = getState().filters;
      const nextDir = cur.sortKey === key && cur.sortDir === 'desc' ? 'asc' : 'desc';
      updateFilters({ sortKey: key, sortDir: nextDir });
    });
  });

  document.getElementById('dash-export-btn')?.addEventListener('click', exportInterventionCsv);
  document.getElementById('dash-print-btn')?.addEventListener('click', () => {
    buildPrintReport(getState());
    window.print();
  });
  document.getElementById('dash-copy-btn')?.addEventListener('click', copyExecutiveSummary);
  document.getElementById('dash-compare-btn')?.addEventListener('click', openCompareModal);
}

/* ==========================================================================
   Student Profile (Slide-over Drawer & Full Page #student/<id>)
   ========================================================================== */
export function openStudentDrawer(studentId) {
  const st = getState();
  const student = st.cohort.find((c) => c.student_id === studentId);
  if (!student) return;

  lastDrawerTrigger = document.activeElement;
  st.activeDrawerId = studentId;
  const drawer = document.getElementById('student-drawer');
  const backdrop = document.getElementById('drawer-backdrop');
  const titleEl = document.getElementById('drawer-title');
  const fullLink = document.getElementById('drawer-open-full');
  const body = document.getElementById('drawer-body');

  if (titleEl) titleEl.textContent = student.student_id;
  if (fullLink) fullLink.href = `#student/${encodeURIComponent(student.student_id)}`;

  renderStudentProfileContent(body, student, { radarCanvasId: 'radar-drawer', isDrawer: true });
  if (body) body.scrollTop = 0;

  drawer?.removeAttribute('inert');
  drawer?.classList.add('open');
  drawer?.setAttribute('aria-hidden', 'false');
  backdrop?.classList.add('open');
  document.getElementById('drawer-close-btn')?.focus();
}

export function closeStudentDrawer() {
  const drawer = document.getElementById('student-drawer');
  const backdrop = document.getElementById('drawer-backdrop');
  if (drawer && drawer.contains(document.activeElement)) {
    if (lastDrawerTrigger && document.contains(lastDrawerTrigger) && typeof lastDrawerTrigger.focus === 'function') {
      lastDrawerTrigger.focus();
    } else {
      document.getElementById('main-content')?.focus?.();
      document.activeElement?.blur?.();
    }
  }
  getState().activeDrawerId = null;
  drawer?.classList.remove('open');
  drawer?.setAttribute('aria-hidden', 'true');
  drawer?.setAttribute('inert', '');
  backdrop?.classList.remove('open');
}

export function renderStudentPage(studentId) {
  const st = getState();
  const root = document.getElementById('student-page-root');
  const title = document.getElementById('student-page-title');
  if (!root) return;
  root.replaceChildren();

  const student = st.cohort.find((c) => c.student_id === studentId);
  if (!student) {
    if (title) title.textContent = 'Student Profile';
    const card = document.createElement('div');
    card.className = 'card empty-state';
    const p = document.createElement('p');
    p.textContent = st.cohort.length
      ? `Student “${studentId}” was not found in the active cohort.`
      : 'Load a cohort first to inspect individual student profiles.';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-primary';
    btn.textContent = st.cohort.length ? 'Return to Dashboard' : 'Load 30-student sample';
    btn.addEventListener('click', () => (st.cohort.length ? navigate('dashboard') : loadAndAnalyzeSample()));
    card.append(p, btn);
    root.appendChild(card);
    return;
  }

  if (title) title.textContent = `Student ${student.student_id}`;
  renderStudentProfileContent(root, student, { radarCanvasId: 'radar-page', isDrawer: false });
}

function renderStudentProfileContent(container, student, { radarCanvasId, isDrawer }) {
  if (!container) return;
  container.replaceChildren();
  const st = getState();
  const threshold = st.health?.high_risk_threshold ?? 0.81;

  // Top summary card with Gauge + Narrative + Actions bar
  const topCard = document.createElement('div');
  topCard.className = 'card';

  const topGrid = document.createElement('div');
  topGrid.className = isDrawer ? '' : 'grid grid-2';
  topGrid.style.display = 'grid';
  topGrid.style.gap = '16px';
  topGrid.style.alignItems = 'center';

  const gaugeWrap = document.createElement('div');
  gaugeWrap.className = 'gauge-wrap';
  gaugeWrap.innerHTML = renderRiskGaugeSvg(student.risk_score, student.risk_tier, { threshold });

  const infoBox = document.createElement('div');
  infoBox.style.display = 'grid';
  infoBox.style.gap = '10px';

  const badges = document.createElement('div');
  badges.style.display = 'flex';
  badges.style.flexWrap = 'wrap';
  badges.style.gap = '8px';

  const tierBadge = document.createElement('span');
  tierBadge.className = `tier-pill ${student.risk_tier}`;
  tierBadge.textContent = `${TIER_GLYPH[student.risk_tier]} ${student.risk_tier} priority`;

  const gradeBadge = document.createElement('span');
  gradeBadge.className = 'chip tabular';
  gradeBadge.textContent = `Grade ${student.predicted_grade_tier} · GPA ${student.predicted_gpa.toFixed(2)}`;

  badges.append(tierBadge, gradeBadge);

  const narrative = document.createElement('p');
  narrative.style.fontSize = 'var(--text-sm)';
  narrative.style.color = 'var(--ink-secondary)';
  narrative.textContent = buildNarrative(student);

  const quickBtns = document.createElement('div');
  quickBtns.style.display = 'flex';
  quickBtns.style.flexWrap = 'wrap';
  quickBtns.style.gap = '8px';

  const wiBtn = document.createElement('button');
  wiBtn.type = 'button';
  wiBtn.className = 'btn btn-primary btn-sm';
  wiBtn.textContent = 'Simulate in What-If';
  wiBtn.addEventListener('click', () => {
    closeStudentDrawer();
    openStudentInWhatIf(student.student_id);
  });

  const planBtn = document.createElement('button');
  planBtn.type = 'button';
  planBtn.className = 'btn btn-secondary btn-sm';
  planBtn.textContent = '+ Add to Planner';
  planBtn.addEventListener('click', () => {
    addStudentToPlanner(student);
    showToast(`Added ${student.student_id} to Intervention Planner.`, 'ok');
  });

  const cmpBtn = document.createElement('button');
  cmpBtn.type = 'button';
  cmpBtn.className = 'btn btn-ghost btn-sm';
  cmpBtn.textContent = st.compareIds.includes(student.student_id) ? '✓ Selected to compare' : '+ Compare';
  cmpBtn.addEventListener('click', () => {
    toggleCompareStudent(student.student_id);
    cmpBtn.textContent = getState().compareIds.includes(student.student_id) ? '✓ Selected to compare' : '+ Compare';
  });

  quickBtns.append(wiBtn, planBtn, cmpBtn);
  infoBox.append(badges, narrative, quickBtns);
  topGrid.append(gaugeWrap, infoBox);
  topCard.appendChild(topGrid);
  container.appendChild(topCard);

  // SHAP Waterfall + Radar
  const midGrid = document.createElement('div');
  midGrid.className = isDrawer ? '' : 'grid grid-2';
  midGrid.style.display = 'grid';
  midGrid.style.gap = 'var(--space-4)';

  const shapCard = document.createElement('div');
  shapCard.className = 'card';
  const shapTitle = document.createElement('h4');
  shapTitle.textContent = 'Why this risk ranking? (SHAP drivers)';
  shapTitle.style.marginBottom = '10px';
  const shapHost = document.createElement('div');
  renderShapWaterfall(shapHost, student.top_drivers || []);
  const shapLegend = document.createElement('p');
  shapLegend.style.fontSize = 'var(--text-xs)';
  shapLegend.style.color = 'var(--ink-muted)';
  shapLegend.style.marginTop = '10px';
  shapLegend.textContent = 'Rose bars raise risk ranking; blue bars lower it. Hover any label for details.';
  shapCard.append(shapTitle, shapHost, shapLegend);

  const radarCard = document.createElement('div');
  radarCard.className = 'card';
  const radarTitle = document.createElement('h4');
  radarTitle.textContent = 'Student vs cohort average';
  radarTitle.style.marginBottom = '8px';
  const radarBox = document.createElement('div');
  radarBox.className = 'chart-box';
  const radarCanvas = document.createElement('canvas');
  radarCanvas.id = radarCanvasId;
  radarCanvas.setAttribute('aria-label', `Radar comparison of ${student.student_id} against cohort averages`);
  radarBox.appendChild(radarCanvas);
  radarCard.append(radarTitle, radarBox);

  midGrid.append(shapCard, radarCard);
  container.appendChild(midGrid);

  // Suggested Supportive Actions (academic/behavioural only)
  const actionsCard = document.createElement('div');
  actionsCard.className = 'card';
  const actTitle = document.createElement('h4');
  actTitle.textContent = 'Suggested supportive actions';
  actTitle.style.marginBottom = '10px';
  actionsCard.appendChild(actTitle);

  const suggestions = getSupportiveActions(student);
  if (!suggestions.length) {
    const p = document.createElement('p');
    p.style.fontSize = 'var(--text-sm)';
    p.style.color = 'var(--ink-secondary)';
    p.textContent = 'No urgent academic or behavioural risk drivers detected. Continue routine positive reinforcement.';
    actionsCard.appendChild(p);
  } else {
    const list = document.createElement('div');
    list.style.display = 'grid';
    list.style.gap = '10px';
    suggestions.forEach((act) => {
      const box = document.createElement('div');
      box.className = 'slider-field';
      const head = document.createElement('div');
      head.style.display = 'flex';
      head.style.justifyContent = 'space-between';
      head.style.alignItems = 'center';
      head.style.gap = '8px';
      const strong = document.createElement('strong');
      strong.style.fontSize = 'var(--text-sm)';
      strong.textContent = act.title;
      const tag = document.createElement('span');
      tag.className = 'chip';
      tag.textContent = act.tag;
      head.append(strong, tag);

      const desc = document.createElement('p');
      desc.style.fontSize = 'var(--text-xs)';
      desc.style.color = 'var(--ink-secondary)';
      desc.textContent = act.detail;

      const addActBtn = document.createElement('button');
      addActBtn.type = 'button';
      addActBtn.className = 'btn btn-secondary btn-sm';
      addActBtn.style.justifySelf = 'start';
      addActBtn.textContent = '+ Add action to planner';
      addActBtn.addEventListener('click', () => {
        addStudentToPlanner(student, act.title);
        showToast(`Saved “${act.title}” for ${student.student_id}.`, 'ok');
      });

      box.append(head, desc, addActBtn);
      list.appendChild(box);
    });
    actionsCard.appendChild(list);
  }

  const ethicsFooter = document.createElement('p');
  ethicsFooter.style.fontSize = 'var(--text-xs)';
  ethicsFooter.style.color = 'var(--ink-muted)';
  ethicsFooter.style.marginTop = '12px';
  ethicsFooter.textContent = 'Suggested actions rely strictly on academic and behavioural drivers — never age, gender, or parent education. Scores are for ranking, not literal probabilities, and never for punishment.';
  actionsCard.appendChild(ethicsFooter);
  container.appendChild(actionsCard);

  requestAnimationFrame(() => renderStudentRadar(radarCanvas, student, st.cohortStats));
}

/* ==========================================================================
   Administrator Cohort Audit & Descriptive Equity Check (#audit)
   ========================================================================== */
export async function renderAuditView() {
  const root = document.getElementById('audit-root');
  if (!root) return;
  root.replaceChildren();

  const st = getState();

  if (st.role !== 'administrator') {
    const locked = document.createElement('div');
    locked.className = 'card empty-state';
    locked.innerHTML = `
      <svg class="empty-svg" viewBox="0 0 160 120" fill="none" aria-hidden="true">
        <rect x="44" y="48" width="72" height="52" rx="12" fill="var(--bg-subtle)" stroke="var(--brand-border)" stroke-width="2"/>
        <path d="M58 48V36C58 23.8 67.8 14 80 14C92.2 14 102 23.8 102 36V48" stroke="var(--brand-start)" stroke-width="4" stroke-linecap="round"/>
        <circle cx="80" cy="72" r="6" fill="var(--brand-start)"/>
      </svg>
      <h3>Administrator Role Required</h3>
      <p style="font-size:var(--text-sm);color:var(--ink-secondary);max-width:48ch">
        The <span class="mono">/api/v1/audit</span> endpoint returns HTTP 403 for Educator sessions to demonstrate simulated institutional role boundaries. Switch to the simulated Administrator role to inspect cohort-level SHAP importance and audit exports.
      </p>
    `;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-primary';
    btn.textContent = 'Switch to simulated Administrator role';
    btn.addEventListener('click', () => {
      setRole('administrator');
      showToast('Switched to simulated Administrator role.', 'info');
    });
    locked.appendChild(btn);
    root.appendChild(locked);
    return;
  }

  if (!st.file || !st.cohort.length) {
    const empty = document.createElement('div');
    empty.className = 'card empty-state';
    const h = document.createElement('h3');
    h.textContent = 'No cohort loaded for audit';
    const p = document.createElement('p');
    p.style.fontSize = 'var(--text-sm)';
    p.style.color = 'var(--ink-secondary)';
    p.textContent = 'Load the 30-student synthetic cohort or upload a CSV to run the administrator audit.';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-primary';
    btn.textContent = 'Load sample & run audit';
    btn.addEventListener('click', async () => {
      await loadAndAnalyzeSample({ goToDashboard: false });
      renderAuditView();
    });
    empty.append(h, p, btn);
    root.appendChild(empty);
    return;
  }

  // Trigger audit fetch if not cached for current file
  if (!st.auditData) {
    const loadingCard = document.createElement('div');
    loadingCard.className = 'card';
    loadingCard.innerHTML = `<div class="skeleton" style="height:180px"></div>`;
    root.appendChild(loadingCard);

    try {
      const { data } = await fetchAuditJson(st.file, st.role, 50);
      st.auditData = data;
      st.auditError = '';
    } catch (err) {
      st.auditError = err.message;
      root.replaceChildren();
      const errCard = document.createElement('div');
      errCard.className = 'alert-banner error';
      errCard.textContent = err.message;
      root.appendChild(errCard);
      return;
    }
    root.replaceChildren();
  }

  const audit = st.auditData;

  // Top action bar + summary KPIs
  const topBar = document.createElement('div');
  topBar.className = 'card';
  topBar.style.display = 'flex';
  topBar.style.flexWrap = 'wrap';
  topBar.style.justifyContent = 'space-between';
  topBar.style.alignItems = 'center';
  topBar.style.gap = '12px';
  topBar.style.marginBottom = 'var(--space-5)';

  const meta = document.createElement('div');
  meta.innerHTML = `<strong>Audit ready · ${esc(st.fileName)}</strong><p style="font-size:var(--text-xs);color:var(--ink-muted)">${audit.n_students} students · ${audit.summary.at_risk_count} flagged (${Math.round(audit.summary.at_risk_rate * 100)}%) · mean GPA ${audit.summary.mean_predicted_gpa.toFixed(2)} · model ${audit.inference_ms.toFixed(1)} ms</p>`;

  const csvBtn = document.createElement('button');
  csvBtn.type = 'button';
  csvBtn.className = 'btn btn-primary btn-sm';
  csvBtn.textContent = '⬇ Download Audit CSV';
  csvBtn.addEventListener('click', async () => {
    try {
      const csvText = await fetchAuditCsv(st.file, getState().role, 500);
      downloadTextFile('cohort_risk_audit.csv', csvText, 'text/csv');
      showToast('Downloaded cohort_risk_audit.csv.', 'ok');
    } catch (err) {
      showGlobalError(err.message);
    }
  });
  topBar.append(meta, csvBtn);
  root.appendChild(topBar);

  // Global Feature Importance + Plain-language insights + Heatmap
  const grid = document.createElement('div');
  grid.className = 'grid grid-2';
  grid.style.marginBottom = 'var(--space-5)';

  const impCard = document.createElement('div');
  impCard.className = 'card';
  const impTitle = document.createElement('h3');
  impTitle.textContent = 'Global feature importance (mean |SHAP|)';
  impTitle.style.marginBottom = '8px';
  const impBox = document.createElement('div');
  impBox.className = 'chart-box chart-box-tall';
  const impCanvas = document.createElement('canvas');
  impCanvas.id = 'chart-global-shap';
  impCanvas.setAttribute('aria-label', 'Global SHAP feature importance horizontal bar chart');
  impBox.appendChild(impCanvas);

  const topTwo = (audit.global_feature_importance || []).slice(0, 2).map((g) => getFeatureMeta(g.feature).label);
  const insight = document.createElement('p');
  insight.style.fontSize = 'var(--text-xs)';
  insight.style.color = 'var(--ink-secondary)';
  insight.style.marginTop = '10px';
  insight.textContent = topTwo.length === 2
    ? `Cohort insight: ${topTwo[0]} and ${topTwo[1]} account for the largest risk shifts across this cohort.`
    : 'Cohort insight derived from global SHAP values.';
  impCard.append(impTitle, impBox, insight);

  const hmCard = document.createElement('div');
  hmCard.className = 'card';
  const hmTitle = document.createElement('h3');
  hmTitle.textContent = 'Audit grade × risk distribution';
  hmTitle.style.marginBottom = '10px';
  const hmGrid = document.createElement('div');
  hmGrid.className = 'heatmap-grid';
  renderHeatmap(hmGrid, st.cohort);
  hmCard.append(hmTitle, hmGrid);

  grid.append(impCard, hmCard);
  root.appendChild(grid);

  // Descriptive Equity Check
  const eqSection = document.createElement('div');
  eqSection.style.display = 'grid';
  eqSection.style.gap = 'var(--space-3)';
  const eqHead = document.createElement('div');
  eqHead.innerHTML = `<h3>Descriptive subgroup check</h3><p style="font-size:var(--text-xs);color:var(--ink-muted)">Descriptive overview only — not causal, and demographic columns are strictly excluded from all suggested actions.</p>`;
  const eqHost = document.createElement('div');
  renderEquityCheckBars(eqHost, st.cohort);
  eqSection.append(eqHead, eqHost);
  root.appendChild(eqSection);

  requestAnimationFrame(() => renderGlobalImportanceChart(impCanvas, audit.global_feature_importance || []));
}

/* ==========================================================================
   Exports & Print Report
   ========================================================================== */
function csvQuote(v) {
  let s = String(v ?? '');
  if (/^[=+\-@]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}

function downloadTextFile(filename, content, mime = 'text/csv') {
  const blob = new Blob([content], { type: mime });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 1500);
}

export function exportInterventionCsv() {
  const st = getState();
  const highRows = st.cohort
    .filter((s) => s.risk_tier === 'High')
    .sort((a, b) => b.risk_score - a.risk_score);

  const header = 'student_id,risk_tier,risk_score,predicted_grade,predicted_gpa,main_drivers,suggested_actions';
  const lines = highRows.map((s) => {
    const drivers = (s.top_drivers || []).slice(0, 3).map((d) => getFeatureMeta(d.feature).label).join('; ');
    const actions = getSupportiveActions(s).map((a) => a.title).join(' | ') || 'Supportive check-in';
    return [s.student_id, s.risk_tier, s.risk_score, s.predicted_grade_tier, s.predicted_gpa, drivers, actions]
      .map(csvQuote)
      .join(',');
  });

  downloadTextFile('intervention_report.csv', [header, ...lines].join('\n'));
  showToast(`Exported ${highRows.length} high-risk row(s) to intervention_report.csv.`, 'ok');
}

export function copyExecutiveSummary() {
  const st = getState();
  if (!st.cohort.length) return;
  const total = st.cohort.length;
  const flagged = st.cohort.filter((s) => s.at_risk).length;
  const high = st.cohort.filter((s) => s.risk_tier === 'High').length;
  const med = st.cohort.filter((s) => s.risk_tier === 'Medium').length;
  const low = st.cohort.filter((s) => s.risk_tier === 'Low').length;
  const meanGpa = st.cohort.reduce((a, b) => a + b.predicted_gpa, 0) / total;
  const topIds = [...st.cohort]
    .sort((a, b) => b.risk_score - a.risk_score)
    .slice(0, 5)
    .map((s) => `${s.student_id} (${s.risk_score.toFixed(2)})`)
    .join(', ');

  const text = [
    `Student Risk Intelligence — Cohort Brief (${st.fileName})`,
    `Students: ${total} | Flagged at risk: ${flagged} (${Math.round((100 * flagged) / total)}%)`,
    `Tiers: High ${high}, Medium ${med}, Low ${low} | Mean predicted GPA: ${meanGpa.toFixed(2)}`,
    `Top priority outreach: ${topIds}`,
    `Note: Scores rank relative risk for early supportive conversations only (never punishment or literal probabilities).`
  ].join('\n');

  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(text).then(
      () => showToast('Copied cohort summary to clipboard.', 'ok'),
      () => showToast('Could not copy automatically.', 'bad')
    );
  }
}

export function buildPrintReport(st) {
  const host = document.getElementById('print-report');
  if (!host || !st.cohort.length) return;
  host.replaceChildren();

  const total = st.cohort.length;
  const flagged = st.cohort.filter((s) => s.at_risk).length;
  const highRows = st.cohort.filter((s) => s.risk_tier === 'High').sort((a, b) => b.risk_score - a.risk_score).slice(0, 15);
  const meanGpa = st.cohort.reduce((a, b) => a + b.predicted_gpa, 0) / total;

  const header = document.createElement('div');
  header.className = 'print-header';
  header.innerHTML = `<div><h2 style="margin:0">Cohort Risk Report — Project 101</h2><div>File: ${esc(st.fileName)} · Generated ${esc(new Date().toLocaleString())}</div></div><div><strong>GLA University Mathura · Team 12</strong></div>`;

  const kpis = document.createElement('div');
  kpis.className = 'print-kpis';
  [
    ['Total students', String(total)],
    ['Flagged at risk', `${flagged} (${Math.round((100 * flagged) / total)}%)`],
    ['Mean predicted GPA', meanGpa.toFixed(2)],
    ['High-risk threshold', String(st.health?.high_risk_threshold ?? 0.81)]
  ].forEach(([k, v]) => {
    const box = document.createElement('div');
    box.className = 'print-kpi-box';
    const sm = document.createElement('div');
    sm.style.fontSize = '8pt';
    sm.textContent = k;
    const val = document.createElement('strong');
    val.style.fontSize = '13pt';
    val.textContent = v;
    box.append(sm, val);
    kpis.appendChild(box);
  });

  const table = document.createElement('table');
  table.className = 'print-table';
  table.innerHTML = '<thead><tr><th>Student ID</th><th>Tier</th><th>Score</th><th>Grade</th><th>GPA</th><th>Primary Academic/Behavioural Focus</th></tr></thead>';
  const tbody = document.createElement('tbody');
  highRows.forEach((s) => {
    const tr = document.createElement('tr');
    const act = getSupportiveActions(s)[0]?.title || 'Supportive check-in';
    [s.student_id, s.risk_tier, s.risk_score.toFixed(2), s.predicted_grade_tier, s.predicted_gpa.toFixed(2), act].forEach((val) => {
      const td = document.createElement('td');
      td.textContent = String(val);
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);

  const ethics = document.createElement('div');
  ethics.className = 'print-ethics';
  ethics.textContent = 'Ethics Notice: Synthetic demo output only. Risk scores rank students for early supportive conversations and are never literal probabilities or grounds for disciplinary action. Demographics are never used to generate action suggestions.';

  host.append(header, kpis, table, ethics);
}

/* ==========================================================================
   Student Comparison Modal, Command Palette, Shortcuts & Guided Demo Tour
   ========================================================================== */
export function openCompareModal() {
  const st = getState();
  const modal = document.getElementById('compare-modal');
  const body = document.getElementById('compare-body');
  if (!modal || !body) return;
  body.replaceChildren();

  if (st.cohort.length < 2) {
    showToast('Load a cohort with at least 2 students to compare.', 'info');
    return;
  }

  const ordered = [...st.cohort].sort((a, b) => b.risk_score - a.risk_score);
  let idA = st.compareIds[0] || ordered[0].student_id;
  let idB = st.compareIds[1] || ordered[1].student_id;

  const pickerRow = document.createElement('div');
  pickerRow.className = 'grid grid-2';
  pickerRow.style.marginBottom = '16px';

  const makeSelect = (labelText, currentId, onChange) => {
    const label = document.createElement('label');
    label.style.display = 'grid';
    label.style.gap = '4px';
    label.style.fontSize = 'var(--text-xs)';
    const span = document.createElement('span');
    span.textContent = labelText;
    const sel = document.createElement('select');
    sel.id = `compare-select-${labelText.replace(/\s+/g, '-').toLowerCase()}`;
    sel.name = labelText.replace(/\s+/g, '_').toLowerCase();
    sel.className = 'input-control';
    ordered.forEach((s) => {
      const opt = document.createElement('option');
      opt.value = s.student_id;
      opt.textContent = `${s.student_id} (${s.risk_tier} · ${s.risk_score.toFixed(2)})`;
      if (s.student_id === currentId) opt.selected = true;
      sel.appendChild(opt);
    });
    sel.addEventListener('change', () => onChange(sel.value));
    label.append(span, sel);
    return label;
  };

  const colsGrid = document.createElement('div');
  colsGrid.className = 'grid grid-2';

  const renderCols = () => {
    colsGrid.replaceChildren();
    const stuA = ordered.find((s) => s.student_id === idA) || ordered[0];
    const stuB = ordered.find((s) => s.student_id === idB) || ordered[1];

    [stuA, stuB].forEach((stu) => {
      const card = document.createElement('div');
      card.className = 'card';
      const h = document.createElement('h4');
      h.textContent = `${stu.student_id} — Grade ${stu.predicted_grade_tier} (GPA ${stu.predicted_gpa.toFixed(2)})`;
      h.style.marginBottom = '8px';

      const g = document.createElement('div');
      g.className = 'gauge-wrap';
      g.innerHTML = renderRiskGaugeSvg(stu.risk_score, stu.risk_tier, { threshold: st.health?.high_risk_threshold ?? 0.81 });

      const metrics = document.createElement('div');
      metrics.style.fontSize = 'var(--text-xs)';
      metrics.style.color = 'var(--ink-secondary)';
      metrics.style.marginBlock = '10px';
      metrics.textContent = `Attendance: ${stu.raw?.attendance_pct ?? '—'}% · Midterm: ${stu.raw?.midterm_score ?? '—'} · Study hrs: ${stu.raw?.study_hours_weekly ?? '—'}`;

      const shapHost = document.createElement('div');
      renderShapWaterfall(shapHost, stu.top_drivers || []);

      card.append(h, g, metrics, shapHost);
      colsGrid.appendChild(card);
    });
  };

  pickerRow.append(
    makeSelect('Student A', idA, (val) => { idA = val; renderCols(); }),
    makeSelect('Student B', idB, (val) => { idB = val; renderCols(); })
  );

  renderCols();
  body.append(pickerRow, colsGrid);
  modal.classList.remove('hidden');
}

export function openCommandPalette() {
  const modal = document.getElementById('cmd-modal');
  const input = document.getElementById('cmd-search-input');
  if (!modal || !input) return;
  modal.classList.remove('hidden');
  input.value = '';
  renderCommandResults('');
  input.focus();
}

export function closeAllModals() {
  document.getElementById('cmd-modal')?.classList.add('hidden');
  document.getElementById('compare-modal')?.classList.add('hidden');
  document.getElementById('shortcuts-modal')?.classList.add('hidden');
  closeStudentDrawer();
  endTour();
}

export function renderCommandResults(query) {
  const list = document.getElementById('cmd-results');
  if (!list) return;
  list.replaceChildren();
  const q = query.trim().toLowerCase();
  const st = getState();

  const commands = [
    { label: 'Go to Overview & Upload Wizard', hint: '#home', run: () => navigate('home') },
    { label: 'Go to Cohort Dashboard', hint: '#dashboard', run: () => navigate('dashboard') },
    { label: 'Go to What-If Simulator', hint: '#whatif', run: () => navigate('whatif') },
    { label: 'Go to Intervention Planner', hint: '#planner', run: () => navigate('planner') },
    { label: 'Go to Cohort Audit', hint: '#audit', run: () => navigate('audit') },
    { label: 'Load 30-student synthetic sample', hint: 'Demo', run: () => loadAndAnalyzeSample() },
    { label: 'Start 6-step Guided Demo Tour', hint: 'Tour', run: () => startGuidedTour() },
    {
      label: `Toggle Role (current: ${st.role})`,
      hint: 'X-Role',
      run: () => setRole(st.role === 'educator' ? 'administrator' : 'educator')
    },
    {
      label: 'Switch Theme (Auto / Light / Dark)',
      hint: st.theme,
      run: () => {
        const order = ['auto', 'light', 'dark'];
        setTheme(order[(order.indexOf(st.theme) + 1) % order.length]);
      }
    },
    {
      label: `Toggle Language (current: ${st.lang.toUpperCase()})`,
      hint: 'EN/HI',
      run: () => setLang(st.lang === 'en' ? 'hi' : 'en')
    },
    { label: 'Show keyboard shortcuts', hint: '?', run: () => document.getElementById('shortcuts-modal')?.classList.remove('hidden') }
  ];

  const studentItems = st.cohort
    .filter((s) => !q || s.student_id.toLowerCase().includes(q))
    .slice(0, 8)
    .map((s) => ({
      label: `Inspect student ${s.student_id} (${s.risk_tier} · ${s.risk_score.toFixed(2)})`,
      hint: `Grade ${s.predicted_grade_tier}`,
      run: () => openStudentDrawer(s.student_id)
    }));

  const matches = [
    ...commands.filter((c) => !q || c.label.toLowerCase().includes(q) || c.hint.toLowerCase().includes(q)),
    ...studentItems
  ];

  if (!matches.length) {
    const empty = document.createElement('p');
    empty.style.padding = '12px';
    empty.style.color = 'var(--ink-muted)';
    empty.textContent = 'No matching commands or students.';
    list.appendChild(empty);
    return;
  }

  matches.forEach((m) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cmd-item';
    const left = document.createElement('span');
    left.textContent = m.label;
    const right = document.createElement('span');
    right.className = 'chip mono';
    right.textContent = m.hint;
    btn.append(left, right);
    btn.addEventListener('click', () => {
      document.getElementById('cmd-modal')?.classList.add('hidden');
      m.run();
    });
    list.appendChild(btn);
  });
}

/* 6-Step Guided Demo Tour */
const TOUR_STEPS = [
  {
    title: '1. Cohort KPIs & Model Speed',
    desc: 'All 30 synthetic students were scored in milliseconds on CPU with count-up KPIs and the 0.81 high-risk threshold.',
    prepare: () => navigate('dashboard'),
    target: '#dash-kpis'
  },
  {
    title: '2. Interactive Cohort Charts',
    desc: 'Every chart is linked: click any Grade × Risk heatmap cell, risk slice, or scatter point to filter or inspect.',
    prepare: () => navigate('dashboard'),
    target: '#dash-heatmap'
  },
  {
    title: '3. Plain-Language Student Profile',
    desc: 'Inspect the risk ranking gauge, SHAP driver waterfall, cohort radar, and strictly academic/behavioural supportive actions.',
    prepare: () => {
      const top = [...getState().cohort].sort((a, b) => b.risk_score - a.risk_score)[0];
      if (top) openStudentDrawer(top.student_id);
    },
    target: '#student-drawer'
  },
  {
    title: '4. Live What-If Simulator',
    desc: 'Adjust attendance, midterm score, or tutoring to call /api/v1/predict live and discover what helps a student most.',
    prepare: () => {
      closeStudentDrawer();
      navigate('whatif');
    },
    target: '#whatif-root'
  },
  {
    title: '5. Intervention Kanban Planner',
    desc: 'Drag students across To contact → Contacted → Follow-up → Resolved. All notes stay privately in browser localStorage.',
    prepare: () => navigate('planner'),
    target: '#planner-root'
  },
  {
    title: '6. Administrator Audit & Equity Check',
    desc: 'Switching to the simulated Administrator role unlocks /api/v1/audit global SHAP drivers and descriptive subgroup checks.',
    prepare: () => {
      setRole('administrator');
      navigate('audit');
    },
    target: '#audit-root'
  }
];

export async function startGuidedTour() {
  if (!getState().cohort.length) {
    await loadAndAnalyzeSample({ goToDashboard: false });
  }
  if (!getState().cohort.length) return;
  tourActive = true;
  tourIdx = 0;
  document.getElementById('tour-layer')?.classList.remove('hidden');
  showTourStep();
}

export function endTour() {
  tourActive = false;
  document.getElementById('tour-layer')?.classList.add('hidden');
}

function showTourStep() {
  if (!tourActive) return;
  const step = TOUR_STEPS[tourIdx];
  if (!step) {
    endTour();
    return;
  }
  step.prepare();

  window.setTimeout(() => {
    const target = document.querySelector(step.target);
    const ring = document.getElementById('tour-ring');
    const pop = document.getElementById('tour-popover');
    document.getElementById('tour-step-badge').textContent = `Step ${tourIdx + 1} of ${TOUR_STEPS.length}`;
    document.getElementById('tour-title').textContent = step.title;
    document.getElementById('tour-desc').textContent = step.desc;
    document.getElementById('tour-prev-btn').disabled = tourIdx === 0;
    document.getElementById('tour-next-btn').textContent = tourIdx === TOUR_STEPS.length - 1 ? 'Finish ✓' : 'Next →';

    if (target && ring && pop) {
      target.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
      window.setTimeout(() => {
        const rect = target.getBoundingClientRect();
        const pad = 8;
        const safeTop = Math.max(76, rect.top - pad);
        ring.style.top = `${safeTop}px`;
        ring.style.left = `${Math.max(8, rect.left - pad)}px`;
        ring.style.width = `${Math.min(window.innerWidth - 16, rect.width + pad * 2)}px`;
        ring.style.height = `${Math.min(window.innerHeight - safeTop - 12, Math.max(80, rect.height + pad * 2))}px`;

        const popWidth = Math.min(380, window.innerWidth - 32);
        const fitsBelow = rect.bottom + 16 < window.innerHeight - 210;
        if (fitsBelow) {
          pop.style.top = `${rect.bottom + 16}px`;
          pop.style.bottom = 'auto';
        } else {
          pop.style.top = 'auto';
          pop.style.bottom = '16px';
        }
        const popLeft = Math.max(16, Math.min(window.innerWidth - popWidth - 16, rect.left));
        pop.style.left = `${popLeft}px`;
      }, prefersReducedMotion() ? 20 : 340);
    }
  }, prefersReducedMotion() ? 20 : 180);
}

export function bindGlobalOverlays() {
  document.getElementById('drawer-close-btn')?.addEventListener('click', closeStudentDrawer);
  document.getElementById('drawer-backdrop')?.addEventListener('click', closeStudentDrawer);
  document.getElementById('drawer-open-full')?.addEventListener('click', closeStudentDrawer);

  document.getElementById('cmd-trigger-btn')?.addEventListener('click', openCommandPalette);
  document.getElementById('cmd-trigger-mobile')?.addEventListener('click', openCommandPalette);
  document.getElementById('cmd-close-btn')?.addEventListener('click', () => document.getElementById('cmd-modal')?.classList.add('hidden'));
  document.getElementById('cmd-search-input')?.addEventListener('input', (e) => renderCommandResults(e.target.value));

  document.getElementById('compare-close-btn')?.addEventListener('click', () => document.getElementById('compare-modal')?.classList.add('hidden'));
  document.getElementById('shortcuts-trigger-btn')?.addEventListener('click', () => document.getElementById('shortcuts-modal')?.classList.remove('hidden'));
  document.getElementById('shortcuts-close-btn')?.addEventListener('click', () => document.getElementById('shortcuts-modal')?.classList.add('hidden'));

  ['cmd-modal', 'compare-modal', 'shortcuts-modal'].forEach((id) => {
    const backdrop = document.getElementById(id);
    backdrop?.addEventListener('click', (e) => {
      if (e.target === backdrop) backdrop.classList.add('hidden');
    });
  });

  document.getElementById('tour-trigger-btn')?.addEventListener('click', startGuidedTour);
  document.getElementById('tour-trigger-mobile')?.addEventListener('click', startGuidedTour);
  document.getElementById('hero-tour-btn')?.addEventListener('click', startGuidedTour);
  document.getElementById('tour-skip-btn')?.addEventListener('click', endTour);
  document.getElementById('tour-prev-btn')?.addEventListener('click', () => {
    if (tourIdx > 0) {
      tourIdx -= 1;
      showTourStep();
    }
  });
  document.getElementById('tour-next-btn')?.addEventListener('click', () => {
    if (tourIdx < TOUR_STEPS.length - 1) {
      tourIdx += 1;
      showTourStep();
    } else {
      endTour();
      showToast('Guided demo tour complete!', 'ok');
    }
  });

  document.getElementById('global-error-close')?.addEventListener('click', () => showGlobalError(''));
}
