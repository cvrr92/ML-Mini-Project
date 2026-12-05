/* Data Visualization Engine — Lazy Chart.js charts, SVG Semicircle Gauge, Heatmap & SHAP Waterfall */

import { getFeatureMeta, TIER_GLYPH } from './labels.js';

const instances = new Map();
const lazyQueue = new Map();
let observer = null;
let chartJsPromise = null;

const CHART_JS_CDN = 'https://cdn.jsdelivr.net/npm/chart.js@4.4.7/dist/chart.umd.min.js';

export function ensureChartJs() {
  if (typeof window.Chart !== 'undefined') return Promise.resolve(window.Chart);
  if (chartJsPromise) return chartJsPromise;
  chartJsPromise = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = CHART_JS_CDN;
    s.async = true;
    s.onload = () => resolve(window.Chart);
    s.onerror = () => {
      chartJsPromise = null;
      reject(new Error('Failed to load Chart.js'));
    };
    document.head.appendChild(s);
  });
  return chartJsPromise;
}

export const RISK_COLORS = {
  Low: '#10b981',
  Medium: '#f59e0b',
  High: '#f43f5e'
};

export const GRADES_BEST_FIRST = ['O', 'A', 'B', 'C', 'D', 'F'];
export const RISK_TIERS = ['Low', 'Medium', 'High'];

function prefersReducedMotion() {
  return Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}

function isDarkTheme() {
  return document.documentElement.dataset.theme === 'dark';
}

function themePalette() {
  const dark = isDarkTheme();
  return {
    ink: dark ? '#f1f5f9' : '#0f172a',
    muted: dark ? '#94a3b8' : '#475569',
    grid: dark ? 'rgba(148, 163, 184, 0.16)' : 'rgba(15, 23, 42, 0.10)',
    brand: dark ? '#6366f1' : '#4f46e5',
    brandMid: '#8b5cf6'
  };
}

function ensureObserver() {
  if (observer || typeof IntersectionObserver === 'undefined') return;
  observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        const id = entry.target.id;
        const factory = lazyQueue.get(id);
        if (factory) {
          lazyQueue.delete(id);
          factory();
        }
        observer.unobserve(entry.target);
      });
    },
    { rootMargin: '250px 0px', threshold: 0.01 }
  );
}

function mountChartLazy(canvas, buildFn) {
  if (!canvas) return;
  destroyChart(canvas.id);
  const run = () => {
    ensureChartJs()
      .then(() => buildFn())
      .catch((err) => console.error(err));
  };
  const rect = canvas.getBoundingClientRect();
  const inView = rect.width > 0 && rect.top < window.innerHeight + 250 && rect.bottom > -250;
  if (inView || typeof IntersectionObserver === 'undefined') {
    run();
    return;
  }
  ensureObserver();
  lazyQueue.set(canvas.id, run);
  observer.observe(canvas);
}

export function flushLazyCharts() {
  lazyQueue.forEach((factory) => factory());
  lazyQueue.clear();
}

export function destroyChart(key) {
  const existing = instances.get(key);
  if (existing) {
    existing.destroy();
    instances.delete(key);
  }
}

export function clearLazyQueue() {
  lazyQueue.clear();
}

/* Custom inline Chart.js plugin to draw vertical threshold line on histogram */
const thresholdLinePlugin = {
  id: 'thresholdLine',
  afterDatasetsDraw(chart, _args, opts) {
    if (!opts || typeof opts.binFloat !== 'number') return;
    const { ctx, chartArea, scales } = chart;
    if (!chartArea || !scales.x) return;
    const xPos = scales.x.getPixelForValue(opts.binFloat);
    if (xPos < chartArea.left || xPos > chartArea.right) return;

    ctx.save();
    ctx.beginPath();
    ctx.setLineDash([5, 5]);
    ctx.lineWidth = 2;
    ctx.strokeStyle = opts.color || '#f43f5e';
    ctx.moveTo(xPos, chartArea.top);
    ctx.lineTo(xPos, chartArea.bottom);
    ctx.stroke();

    ctx.setLineDash([]);
    ctx.fillStyle = opts.color || '#f43f5e';
    ctx.font = '600 11px Inter, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(opts.label || 'Cutoff 0.81', Math.min(xPos - 4, chartArea.right - 4), chartArea.top + 12);
    ctx.restore();
  }
};

export function renderRiskDonut(canvas, summaryEl, cohort, { onSelectTier } = {}) {
  if (!canvas) return;
  const counts = RISK_TIERS.map((tier) => cohort.filter((s) => s.risk_tier === tier).length);
  if (summaryEl) {
    summaryEl.textContent = `Risk tier breakdown: Low ${counts[0]}, Medium ${counts[1]}, High ${counts[2]}.`;
  }

  mountChartLazy(canvas, () => {
    destroyChart(canvas.id);
    const pal = themePalette();
    const chart = new window.Chart(canvas, {
      type: 'doughnut',
      data: {
        labels: RISK_TIERS,
        datasets: [
          {
            data: counts,
            backgroundColor: RISK_TIERS.map((t) => RISK_COLORS[t]),
            borderWidth: 2,
            borderColor: 'transparent',
            hoverOffset: 6
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '64%',
        animation: { duration: prefersReducedMotion() ? 0 : 650 },
        onClick(_evt, els) {
          if (els.length && onSelectTier) {
            onSelectTier(RISK_TIERS[els[0].index]);
          }
        },
        plugins: {
          legend: {
            position: 'bottom',
            labels: { color: pal.ink, boxWidth: 12, padding: 14 }
          }
        }
      }
    });
    instances.set(canvas.id, chart);
  });
}

export function renderGradeDistribution(canvas, summaryEl, cohort, { onSelectGrade } = {}) {
  if (!canvas) return;
  const counts = GRADES_BEST_FIRST.map((g) => cohort.filter((s) => s.predicted_grade_tier === g).length);
  if (summaryEl) {
    summaryEl.textContent =
      'Predicted grade distribution: ' + GRADES_BEST_FIRST.map((g, i) => `${g}: ${counts[i]}`).join(', ') + '.';
  }

  mountChartLazy(canvas, () => {
    destroyChart(canvas.id);
    const pal = themePalette();
    const chart = new window.Chart(canvas, {
      type: 'bar',
      data: {
        labels: GRADES_BEST_FIRST,
        datasets: [
          {
            label: 'Students',
            data: counts,
            backgroundColor: ['#10b981', '#22c55e', '#6366f1', '#8b5cf6', '#f59e0b', '#f43f5e'],
            borderRadius: 8,
            maxBarThickness: 36
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: prefersReducedMotion() ? 0 : 600 },
        onClick(_evt, els) {
          if (els.length && onSelectGrade) {
            onSelectGrade(GRADES_BEST_FIRST[els[0].index]);
          }
        },
        scales: {
          x: { grid: { display: false }, ticks: { color: pal.ink } },
          y: {
            beginAtZero: true,
            grid: { color: pal.grid },
            ticks: { color: pal.muted, precision: 0 }
          }
        },
        plugins: { legend: { display: false } }
      }
    });
    instances.set(canvas.id, chart);
  });
}

export function renderRiskHistogram(canvas, summaryEl, cohort, threshold = 0.81) {
  if (!canvas) return;
  const bins = new Array(10).fill(0);
  cohort.forEach((s) => {
    const idx = Math.min(9, Math.max(0, Math.floor(s.risk_score * 10)));
    bins[idx] += 1;
  });
  const labels = Array.from({ length: 10 }, (_, i) => `${(i / 10).toFixed(1)}–${((i + 1) / 10).toFixed(1)}`);
  const barColors = labels.map((_, i) => {
    const mid = (i + 0.5) / 10;
    if (mid >= threshold) return RISK_COLORS.High;
    if (mid >= threshold / 2) return RISK_COLORS.Medium;
    return RISK_COLORS.Low;
  });
  if (summaryEl) {
    summaryEl.textContent = `Risk score histogram across 10 decile bins with high-risk threshold at ${threshold}.`;
  }

  mountChartLazy(canvas, () => {
    destroyChart(canvas.id);
    const pal = themePalette();
    const chart = new window.Chart(canvas, {
      type: 'bar',
      data: {
        labels,
        datasets: [
          {
            label: 'Students',
            data: bins,
            backgroundColor: barColors,
            borderRadius: 6
          }
        ]
      },
      plugins: [thresholdLinePlugin],
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: prefersReducedMotion() ? 0 : 600 },
        scales: {
          x: { grid: { display: false }, ticks: { color: pal.muted, maxRotation: 45, font: { size: 10 } } },
          y: { beginAtZero: true, grid: { color: pal.grid }, ticks: { color: pal.muted, precision: 0 } }
        },
        plugins: {
          legend: { display: false },
          thresholdLine: {
            binFloat: threshold * 10 - 0.5,
            color: RISK_COLORS.High,
            label: `Cutoff ${threshold.toFixed(2)}`
          }
        }
      }
    });
    instances.set(canvas.id, chart);
  });
}

export function renderAttendanceMidtermScatter(canvas, summaryEl, cohort, { onSelectStudent } = {}) {
  if (!canvas) return;
  const grouped = { Low: [], Medium: [], High: [] };
  cohort.forEach((s) => {
    const att = Number(s.raw?.attendance_pct);
    const mid = Number(s.raw?.midterm_score);
    if (Number.isFinite(att) && Number.isFinite(mid)) {
      grouped[s.risk_tier]?.push({
        x: att,
        y: mid,
        studentId: s.student_id,
        score: s.risk_score,
        grade: s.predicted_grade_tier
      });
    }
  });

  if (summaryEl) {
    summaryEl.textContent = `Scatter plot comparing attendance percentage and midterm scores for ${cohort.length} students grouped by risk tier.`;
  }

  mountChartLazy(canvas, () => {
    destroyChart(canvas.id);
    const pal = themePalette();
    const chart = new window.Chart(canvas, {
      type: 'scatter',
      data: {
        datasets: RISK_TIERS.map((tier) => ({
          label: `${TIER_GLYPH[tier]} ${tier}`,
          data: grouped[tier],
          backgroundColor: RISK_COLORS[tier],
          pointRadius: tier === 'High' ? 6 : 5,
          pointHoverRadius: 8
        }))
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: prefersReducedMotion() ? 0 : 500 },
        onClick(_evt, els, ch) {
          if (!els.length || !onSelectStudent) return;
          const item = els[0];
          const pt = ch.data.datasets[item.datasetIndex]?.data[item.index];
          if (pt?.studentId) onSelectStudent(pt.studentId);
        },
        scales: {
          x: {
            title: { display: true, text: 'Attendance (%)', color: pal.muted },
            min: 0,
            max: 100,
            grid: { color: pal.grid },
            ticks: { color: pal.muted }
          },
          y: {
            title: { display: true, text: 'Midterm score', color: pal.muted },
            min: 0,
            max: 100,
            grid: { color: pal.grid },
            ticks: { color: pal.muted }
          }
        },
        plugins: {
          legend: { position: 'bottom', labels: { color: pal.ink, boxWidth: 10 } },
          tooltip: {
            callbacks: {
              label(ctx) {
                const p = ctx.raw;
                return `${p.studentId}: Attendance ${p.x}%, Midterm ${p.y}, Score ${p.score.toFixed(2)} (${p.grade})`;
              }
            }
          }
        }
      }
    });
    instances.set(canvas.id, chart);
  });
}

export function renderHeatmap(container, cohort, { activeCell = null, onSelectCell = null } = {}) {
  if (!container) return;
  container.replaceChildren();

  const counts = GRADES_BEST_FIRST.map((grade) =>
    RISK_TIERS.map((tier) => cohort.filter((s) => s.predicted_grade_tier === grade && s.risk_tier === tier).length)
  );
  const maxVal = Math.max(1, ...counts.flat());

  const corner = document.createElement('div');
  corner.className = 'hm-head';
  corner.textContent = 'Grade';
  container.appendChild(corner);

  RISK_TIERS.forEach((tier) => {
    const h = document.createElement('div');
    h.className = 'hm-head';
    h.textContent = `${TIER_GLYPH[tier]} ${tier}`;
    container.appendChild(h);
  });

  GRADES_BEST_FIRST.forEach((grade, rIdx) => {
    const rowHead = document.createElement('div');
    rowHead.className = 'hm-head';
    rowHead.textContent = grade;
    container.appendChild(rowHead);

    RISK_TIERS.forEach((tier, cIdx) => {
      const val = counts[rIdx][cIdx];
      const intensity = val / maxVal;
      const cell = document.createElement(onSelectCell ? 'button' : 'div');
      if (onSelectCell) cell.type = 'button';
      cell.className = 'hm-cell tabular';
      if (activeCell && activeCell.grade === grade && activeCell.tier === tier) {
        cell.classList.add('active');
      }
      const rgb = tier === 'High' ? '244,63,94' : tier === 'Medium' ? '245,158,11' : '16,185,129';
      const dark = isDarkTheme();
      const alpha = dark ? (0.14 + 0.65 * intensity) : (0.10 + 0.42 * intensity);
      cell.style.background = `rgba(${rgb}, ${alpha.toFixed(2)})`;
      cell.style.color = 'var(--ink-primary)';
      cell.title = `Grade ${grade} × ${tier} risk: ${val} student(s)`;
      cell.setAttribute('aria-label', `Grade ${grade}, ${tier} risk: ${val} students`);

      const num = document.createElement('span');
      num.textContent = String(val);
      cell.appendChild(num);

      if (onSelectCell) {
        cell.addEventListener('click', () => onSelectCell(grade, tier));
      }
      container.appendChild(cell);
    });
  });
}

export function renderRiskGaugeSvg(score, tier, { threshold = 0.81, baselineScore = null } = {}) {
  const clamped = Math.max(0, Math.min(1, Number(score) || 0));
  const arcLength = 251.33; // Half circumference for r=80
  const dashOffset = arcLength * (1 - clamped);
  const color = RISK_COLORS[tier] || RISK_COLORS.Medium;

  // Threshold tick coordinates on semicircle center (110, 100), r = 80
  const theta = Math.PI * (1 - threshold);
  const tx1 = 110 + 70 * Math.cos(theta);
  const ty1 = 100 - 70 * Math.sin(theta);
  const tx2 = 110 + 90 * Math.cos(theta);
  const ty2 = 100 - 90 * Math.sin(theta);

  let baselineTick = '';
  if (typeof baselineScore === 'number') {
    const bTheta = Math.PI * (1 - Math.max(0, Math.min(1, baselineScore)));
    const bx1 = 110 + 68 * Math.cos(bTheta);
    const by1 = 100 - 68 * Math.sin(bTheta);
    const bx2 = 110 + 92 * Math.cos(bTheta);
    const by2 = 100 - 92 * Math.sin(bTheta);
    baselineTick = `<line x1="${bx1.toFixed(1)}" y1="${by1.toFixed(1)}" x2="${bx2.toFixed(1)}" y2="${by2.toFixed(1)}" stroke="var(--ink-muted)" stroke-width="2.5" stroke-dasharray="3 2"/>`;
  }

  return `
    <svg class="gauge-svg" viewBox="0 0 220 128" role="img" aria-label="Risk ranking score ${clamped.toFixed(2)}, ${tier} tier">
      <path d="M 30 100 A 80 80 0 0 1 190 100" fill="none" stroke="var(--bg-subtle)" stroke-width="16" stroke-linecap="round"/>
      <path d="M 30 100 A 80 80 0 0 1 190 100" fill="none" stroke="${color}" stroke-width="16" stroke-linecap="round"
            stroke-dasharray="${arcLength}" stroke-dashoffset="${dashOffset.toFixed(2)}"
            style="transition: stroke-dashoffset 600ms cubic-bezier(0.22,1,0.36,1), stroke 300ms ease"/>
      <line x1="${tx1.toFixed(1)}" y1="${ty1.toFixed(1)}" x2="${tx2.toFixed(1)}" y2="${ty2.toFixed(1)}" stroke="var(--ink-primary)" stroke-width="2"/>
      ${baselineTick}
      <text x="110" y="88" text-anchor="middle" fill="var(--ink-primary)" font-family="Sora, sans-serif" font-size="28" font-weight="800">${clamped.toFixed(2)}</text>
      <text x="110" y="108" text-anchor="middle" fill="var(--ink-muted)" font-family="Inter, sans-serif" font-size="11" font-weight="600">${TIER_GLYPH[tier] || ''} ${tier} priority</text>
      <text x="26" y="122" text-anchor="middle" fill="var(--ink-muted)" font-size="10">0.0</text>
      <text x="194" y="122" text-anchor="middle" fill="var(--ink-muted)" font-size="10">1.0</text>
    </svg>
  `;
}

export function renderShapWaterfall(container, drivers = []) {
  if (!container) return;
  container.replaceChildren();

  if (!drivers.length) {
    const empty = document.createElement('p');
    empty.style.fontSize = 'var(--text-xs)';
    empty.style.color = 'var(--ink-muted)';
    empty.textContent = 'No driver attributions available for this record.';
    container.appendChild(empty);
    return;
  }

  const maxAbs = Math.max(0.01, ...drivers.map((d) => Math.abs(d.shap)));
  const list = document.createElement('div');
  list.className = 'shap-list';

  drivers.forEach((d) => {
    const meta = getFeatureMeta(d.feature);
    const row = document.createElement('div');
    row.className = 'shap-row';
    row.title = `${meta.label}: ${meta.explanation} (SHAP ${d.shap > 0 ? '+' : ''}${d.shap.toFixed(3)})`;

    const nameEl = document.createElement('span');
    nameEl.textContent = meta.label;
    nameEl.style.fontWeight = '600';

    const track = document.createElement('div');
    track.className = 'shap-track';
    const mid = document.createElement('div');
    mid.className = 'shap-midline';
    const fill = document.createElement('div');
    fill.className = 'shap-fill';

    const pct = Math.min(50, (Math.abs(d.shap) / maxAbs) * 50);
    const raises = d.shap > 0;
    fill.style.width = `${pct.toFixed(1)}%`;
    fill.style.background = raises ? 'var(--shap-pos)' : 'var(--shap-neg)';
    if (raises) {
      fill.style.left = '50%';
    } else {
      fill.style.right = '50%';
    }

    track.append(mid, fill);

    const valEl = document.createElement('span');
    valEl.className = 'tabular';
    valEl.style.textAlign = 'right';
    valEl.style.fontWeight = '700';
    valEl.style.color = raises ? 'var(--shap-pos)' : 'var(--shap-neg)';
    valEl.textContent = `${d.shap > 0 ? '+' : ''}${d.shap.toFixed(2)}`;

    row.append(nameEl, track, valEl);
    list.appendChild(row);
  });

  container.appendChild(list);
}

export async function renderStudentRadar(canvas, student, cohortStats) {
  if (!canvas || !student?.raw || !cohortStats) return;
  await ensureChartJs();
  destroyChart(canvas.id);

  const specs = [
    { key: 'previous_sem_gpa', label: 'Prev GPA', max: 10 },
    { key: 'attendance_pct', label: 'Attendance', max: 100 },
    { key: 'study_hours_weekly', label: 'Study hrs', max: 40 },
    { key: 'lms_logins_weekly', label: 'LMS logins', max: 30 },
    { key: 'assignment_timeliness_ratio', label: 'Timeliness', max: 1 },
    { key: 'midterm_score', label: 'Midterm', max: 100 },
    { key: 'sleep_hours', label: 'Sleep', max: 12 }
  ];

  const norm = (val, max) => {
    const n = Number(val);
    if (!Number.isFinite(n)) return 0;
    return Math.round(Math.min(100, Math.max(0, (n / max) * 100)));
  };

  const studentVals = specs.map((sp) => norm(student.raw[sp.key], sp.max));
  const avgVals = specs.map((sp) => norm(cohortStats[sp.key], sp.max));
  const pal = themePalette();

  const chart = new window.Chart(canvas, {
    type: 'radar',
    data: {
      labels: specs.map((s) => s.label),
      datasets: [
        {
          label: `Student ${student.student_id}`,
          data: studentVals,
          borderColor: RISK_COLORS[student.risk_tier] || pal.brand,
          backgroundColor: 'rgba(99, 102, 241, 0.22)',
          pointRadius: 3
        },
        {
          label: 'Cohort average',
          data: avgVals,
          borderColor: pal.muted,
          backgroundColor: 'rgba(148, 163, 184, 0.14)',
          borderDash: [4, 4],
          pointRadius: 2
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: prefersReducedMotion() ? 0 : 450 },
      scales: {
        r: {
          min: 0,
          max: 100,
          ticks: { display: false, stepSize: 25 },
          grid: { color: pal.grid },
          angleLines: { color: pal.grid },
          pointLabels: { color: pal.ink, font: { size: 11 } }
        }
      },
      plugins: {
        legend: { position: 'bottom', labels: { color: pal.ink, boxWidth: 10 } }
      }
    }
  });
  instances.set(canvas.id, chart);
}

export async function renderGlobalImportanceChart(canvas, items = []) {
  if (!canvas) return;
  await ensureChartJs();
  destroyChart(canvas.id);
  const pal = themePalette();

  const labels = items.map((g) => getFeatureMeta(g.feature).label);
  const values = items.map((g) => g.mean_abs_shap);
  const colors = items.map((g) => (g.mean_shap >= 0 ? RISK_COLORS.High : '#3b82f6'));

  const chart = new window.Chart(canvas, {
    type: 'bar',
    data: {
      labels,
      datasets: [
        {
          label: 'Mean |SHAP| impact',
          data: values,
          backgroundColor: colors,
          borderRadius: 6
        }
      ]
    },
    options: {
      indexAxis: 'y',
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: prefersReducedMotion() ? 0 : 600 },
      scales: {
        x: { beginAtZero: true, grid: { color: pal.grid }, ticks: { color: pal.muted } },
        y: { grid: { display: false }, ticks: { color: pal.ink, font: { size: 11 } } }
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label(ctx) {
              const g = items[ctx.dataIndex];
              const dir = g.mean_shap >= 0 ? 'avg raises risk' : 'avg lowers risk';
              return `Mean |SHAP| ${g.mean_abs_shap.toFixed(3)} (${dir})`;
            }
          }
        }
      }
    }
  });
  instances.set(canvas.id, chart);
}

export function renderEquityCheckBars(container, cohort) {
  if (!container) return;
  container.replaceChildren();

  const renderGroup = (title, key) => {
    const card = document.createElement('div');
    card.className = 'card';
    const heading = document.createElement('h4');
    heading.style.marginBottom = '10px';
    heading.textContent = title;
    card.appendChild(heading);

    const groups = new Map();
    cohort.forEach((s) => {
      const rawVal = String(s.raw?.[key] ?? '').trim() || 'Unspecified';
      if (!groups.has(rawVal)) groups.set(rawVal, { total: 0, flagged: 0 });
      const entry = groups.get(rawVal);
      entry.total += 1;
      if (s.at_risk) entry.flagged += 1;
    });

    [...groups.entries()].forEach(([label, stat]) => {
      const rate = stat.total > 0 ? Math.round((stat.flagged / stat.total) * 100) : 0;
      const row = document.createElement('div');
      row.style.marginBottom = '10px';

      const top = document.createElement('div');
      top.style.display = 'flex';
      top.style.justifyContent = 'space-between';
      top.style.fontSize = 'var(--text-xs)';
      top.style.marginBottom = '4px';

      const name = document.createElement('span');
      name.textContent = label;
      const nums = document.createElement('span');
      nums.className = 'tabular';
      nums.style.color = 'var(--ink-muted)';
      nums.textContent = `${stat.flagged}/${stat.total} flagged (${rate}%)`;
      top.append(name, nums);

      const bar = document.createElement('div');
      bar.className = 'score-bar';
      const fill = document.createElement('span');
      fill.style.width = `${rate}%`;
      fill.style.background = 'linear-gradient(90deg, var(--brand-start), var(--brand-mid))';
      bar.appendChild(fill);

      row.append(top, bar);
      card.appendChild(row);
    });

    return card;
  };

  const grid = document.createElement('div');
  grid.className = 'grid grid-2';
  grid.append(
    renderGroup('At-risk share by gender (descriptive only)', 'gender'),
    renderGroup('At-risk share by parent education (descriptive only)', 'parent_education')
  );
  container.appendChild(grid);
}

export function sparklineSvg(values = [], color = 'var(--brand-start)') {
  if (!values.length) values = [4, 7, 5, 8, 6, 9, 7];
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const span = Math.max(1e-6, max - min);
  const pts = values
    .map((v, i) => {
      const x = (i / Math.max(1, values.length - 1)) * 120;
      const y = 26 - ((v - min) / span) * 20;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  return `<svg class="kpi-spark" viewBox="0 0 120 30" fill="none" aria-hidden="true"><polyline points="${pts}" stroke="${color}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}
