/* What-If Simulator — Live debounced JSON prediction & ranked single-feature optimizer */

import { predictStudentsJson } from './api.js';
import { renderRiskGaugeSvg, renderShapWaterfall } from './charts.js';
import { TIER_GLYPH } from './labels.js';
import { getState, notify } from './state.js';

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

const EDITABLE_CONTROLS = [
  { key: 'attendance_pct', label: 'Class attendance (%)', min: 0, max: 100, step: 1, fmt: (v) => `${Math.round(v)}%` },
  { key: 'midterm_score', label: 'Midterm score (0–100)', min: 0, max: 100, step: 1, fmt: (v) => v.toFixed(0) },
  { key: 'study_hours_weekly', label: 'Study hours / week', min: 0, max: 50, step: 0.5, fmt: (v) => `${v.toFixed(1)} hrs` },
  { key: 'lms_logins_weekly', label: 'LMS logins / week', min: 0, max: 50, step: 1, fmt: (v) => `${Math.round(v)}` },
  { key: 'discussion_posts', label: 'Discussion posts', min: 0, max: 30, step: 1, fmt: (v) => `${Math.round(v)}` },
  { key: 'assignment_timeliness_ratio', label: 'Assignment timeliness', min: 0, max: 1, step: 0.02, fmt: (v) => `${Math.round(v * 100)}%` },
  { key: 'sleep_hours', label: 'Nightly sleep (hrs)', min: 3, max: 12, step: 0.2, fmt: (v) => `${v.toFixed(1)} hrs` }
];

let debounceTimer = null;
let currentDraft = null;
let currentSimResult = null;
let helpResults = [];
let helpLoading = false;

function clampToSchema(key, rawVal, fallback) {
  const ranges = getState().schema?.valid_ranges || DEFAULT_RANGES;
  const [lo, hi] = ranges[key] || [0, 100];
  const n = Number(rawVal);
  if (rawVal === '' || rawVal === null || rawVal === undefined || !Number.isFinite(n)) {
    return fallback;
  }
  return Math.min(hi, Math.max(lo, n));
}

function buildBaselinePayload(student) {
  const raw = student?.raw || {};
  const stats = getState().cohortStats || {};
  const payload = {
    student_id_hash: student.student_id,
    age: clampToSchema('age', raw.age, null),
    gender: raw.gender && String(raw.gender).trim() ? String(raw.gender).trim() : null,
    parent_education: raw.parent_education && String(raw.parent_education).trim() ? String(raw.parent_education).trim() : null,
    previous_sem_gpa: clampToSchema('previous_sem_gpa', raw.previous_sem_gpa, Number((stats.previous_sem_gpa || 6.5).toFixed(2))),
    attendance_pct: clampToSchema('attendance_pct', raw.attendance_pct, Number((stats.attendance_pct || 72).toFixed(1))),
    study_hours_weekly: clampToSchema('study_hours_weekly', raw.study_hours_weekly, Number((stats.study_hours_weekly || 10).toFixed(1))),
    lms_logins_weekly: clampToSchema('lms_logins_weekly', raw.lms_logins_weekly, Math.round(stats.lms_logins_weekly || 8)),
    discussion_posts: clampToSchema('discussion_posts', raw.discussion_posts, Math.round(stats.discussion_posts || 3)),
    assignment_timeliness_ratio: clampToSchema('assignment_timeliness_ratio', raw.assignment_timeliness_ratio, Number((stats.assignment_timeliness_ratio || 0.75).toFixed(2))),
    midterm_score: clampToSchema('midterm_score', raw.midterm_score, Number((stats.midterm_score || 52).toFixed(1))),
    sleep_hours: clampToSchema('sleep_hours', raw.sleep_hours, Number((stats.sleep_hours || 7).toFixed(1))),
    tutoring: String(raw.tutoring || 'No').trim().toLowerCase() === 'yes' ? 'Yes' : 'No',
    extracurricular: String(raw.extracurricular || 'No').trim().toLowerCase() === 'yes' ? 'Yes' : 'No'
  };
  return payload;
}

export function openStudentInWhatIf(studentId) {
  const s = getState();
  s.whatIfStudentId = studentId;
  currentDraft = null;
  currentSimResult = null;
  helpResults = [];
  window.location.hash = '#whatif';
  notify('whatif');
}

export function renderWhatIfView({ onLoadSample, onShowError } = {}) {
  const root = document.getElementById('whatif-root');
  if (!root) return;
  root.replaceChildren();

  const st = getState();
  if (!st.cohort.length) {
    const empty = document.createElement('div');
    empty.className = 'card empty-state';
    empty.innerHTML = `
      <svg class="empty-svg" viewBox="0 0 160 120" fill="none" aria-hidden="true">
        <rect x="22" y="22" width="116" height="76" rx="14" fill="var(--bg-subtle)" stroke="var(--border-strong)"/>
        <path d="M44 74L72 52L96 64L120 38" stroke="var(--brand-start)" stroke-width="3" stroke-linecap="round"/>
      </svg>
      <h3>Load a cohort to simulate interventions</h3>
      <p style="font-size:var(--text-sm);color:var(--ink-secondary);max-width:44ch">Select any student after scoring a CSV or loading the 30-student synthetic sample to adjust academic habits in real time.</p>
    `;
    const actions = document.createElement('div');
    actions.style.display = 'flex';
    actions.style.gap = '10px';
    const sampleBtn = document.createElement('button');
    sampleBtn.type = 'button';
    sampleBtn.className = 'btn btn-primary';
    sampleBtn.textContent = 'Load 30-student sample';
    sampleBtn.addEventListener('click', () => onLoadSample && onLoadSample());
    actions.appendChild(sampleBtn);
    empty.appendChild(actions);
    root.appendChild(empty);
    return;
  }

  const ordered = [...st.cohort].sort((a, b) => b.risk_score - a.risk_score);
  const selected = ordered.find((x) => x.student_id === st.whatIfStudentId) || ordered[0];
  if (!selected) return;
  if (st.whatIfStudentId !== selected.student_id) {
    st.whatIfStudentId = selected.student_id;
  }

  const baselinePayload = buildBaselinePayload(selected);
  if (!currentDraft || currentDraft.student_id_hash !== selected.student_id) {
    currentDraft = { ...baselinePayload };
    currentSimResult = selected;
    helpResults = [];
  }

  const activeSim = currentSimResult || selected;
  const threshold = st.health?.high_risk_threshold ?? 0.81;

  // Top picker card
  const pickerCard = document.createElement('div');
  pickerCard.className = 'card';
  pickerCard.style.marginBottom = 'var(--space-5)';
  pickerCard.style.display = 'flex';
  pickerCard.style.flexWrap = 'wrap';
  pickerCard.style.alignItems = 'center';
  pickerCard.style.justifyContent = 'space-between';
  pickerCard.style.gap = '12px';

  const selectWrap = document.createElement('label');
  selectWrap.style.display = 'flex';
  selectWrap.style.alignItems = 'center';
  selectWrap.style.gap = '10px';
  selectWrap.style.flexWrap = 'wrap';
  const lbl = document.createElement('strong');
  lbl.textContent = 'Select student:';
  const sel = document.createElement('select');
  sel.id = 'whatif-student-select';
  sel.name = 'whatif_student';
  sel.className = 'input-control';
  ordered.forEach((item) => {
    const opt = document.createElement('option');
    opt.value = item.student_id;
    opt.textContent = `${item.student_id} — ${item.risk_tier} (${item.risk_score.toFixed(2)}, Grade ${item.predicted_grade_tier})`;
    if (item.student_id === selected.student_id) opt.selected = true;
    sel.appendChild(opt);
  });
  sel.addEventListener('change', () => {
    st.whatIfStudentId = sel.value;
    currentDraft = null;
    currentSimResult = null;
    helpResults = [];
    renderWhatIfView({ onLoadSample, onShowError });
  });
  selectWrap.append(lbl, sel);

  const btnGroup = document.createElement('div');
  btnGroup.style.display = 'flex';
  btnGroup.style.gap = '8px';
  btnGroup.style.flexWrap = 'wrap';

  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = 'btn btn-secondary btn-sm';
  resetBtn.textContent = '↺ Reset to baseline';
  resetBtn.addEventListener('click', () => {
    currentDraft = { ...baselinePayload };
    currentSimResult = selected;
    renderWhatIfView({ onLoadSample, onShowError });
  });

  const helpBtn = document.createElement('button');
  helpBtn.type = 'button';
  helpBtn.className = 'btn btn-primary btn-sm';
  helpBtn.disabled = helpLoading;
  helpBtn.textContent = helpLoading ? 'Testing options…' : '✨ What would help most?';
  helpBtn.addEventListener('click', () => runSingleFeatureScan(selected, baselinePayload, { onLoadSample, onShowError }));

  btnGroup.append(resetBtn, helpBtn);
  pickerCard.append(selectWrap, btnGroup);
  root.appendChild(pickerCard);

  // Main layout: left sliders, right live gauge + drivers
  const layout = document.createElement('div');
  layout.className = 'whatif-layout';

  const controlsCard = document.createElement('div');
  controlsCard.className = 'card';
  const ctrlTitle = document.createElement('h3');
  ctrlTitle.textContent = 'Adjust editable academic & behavioural habits';
  ctrlTitle.style.marginBottom = 'var(--space-4)';
  controlsCard.appendChild(ctrlTitle);

  const sliderGrid = document.createElement('div');
  sliderGrid.className = 'grid grid-2';

  const triggerLivePredict = () => {
    window.clearTimeout(debounceTimer);
    debounceTimer = window.setTimeout(async () => {
      try {
        const sanitized = { ...currentDraft };
        Object.keys(DEFAULT_RANGES).forEach((k) => {
          if (sanitized[k] !== null && sanitized[k] !== undefined) {
            sanitized[k] = clampToSchema(k, sanitized[k], sanitized[k]);
          }
        });
        const { data } = await predictStudentsJson([sanitized], getState().role, { explain: true, topK: 5 });
        if (data?.results?.[0]) {
          currentSimResult = { ...data.results[0], raw: sanitized };
          renderWhatIfOutput(outputCard, selected, currentSimResult, threshold);
        }
      } catch (err) {
        onShowError && onShowError(err.message);
      }
    }, 300);
  };

  EDITABLE_CONTROLS.forEach((ctrl) => {
    const field = document.createElement('div');
    field.className = 'slider-field';

    const top = document.createElement('div');
    top.className = 'slider-top';
    const name = document.createElement('label');
    name.setAttribute('for', `wi-${ctrl.key}`);
    name.textContent = ctrl.label;

    const valSpan = document.createElement('span');
    valSpan.className = 'tabular';
    const baseVal = Number(baselinePayload[ctrl.key]);
    const curVal = Number(currentDraft[ctrl.key]);
    valSpan.textContent = `${ctrl.fmt(curVal)} (base ${ctrl.fmt(baseVal)})`;
    top.append(name, valSpan);

    const input = document.createElement('input');
    input.id = `wi-${ctrl.key}`;
    input.type = 'range';
    input.min = String(ctrl.min);
    input.max = String(ctrl.max);
    input.step = String(ctrl.step);
    input.value = String(Math.min(ctrl.max, Math.max(ctrl.min, curVal)));

    input.addEventListener('input', () => {
      const next = clampToSchema(ctrl.key, Number(input.value), curVal);
      currentDraft[ctrl.key] = next;
      valSpan.textContent = `${ctrl.fmt(next)} (base ${ctrl.fmt(baseVal)})`;
      triggerLivePredict();
    });

    field.append(top, input);
    sliderGrid.appendChild(field);
  });

  // Tutoring toggle
  const tutorField = document.createElement('div');
  tutorField.className = 'slider-field';
  const tutorTop = document.createElement('div');
  tutorTop.className = 'slider-top';
  const tutorLabel = document.createElement('span');
  tutorLabel.textContent = 'Supplementary tutoring';
  const tutorBase = document.createElement('span');
  tutorBase.style.color = 'var(--ink-muted)';
  tutorBase.textContent = `Base: ${baselinePayload.tutoring}`;
  tutorTop.append(tutorLabel, tutorBase);

  const tutorBtn = document.createElement('button');
  tutorBtn.type = 'button';
  tutorBtn.className = currentDraft.tutoring === 'Yes' ? 'btn btn-primary btn-sm' : 'btn btn-secondary btn-sm';
  tutorBtn.textContent = currentDraft.tutoring === 'Yes' ? 'Tutoring: Yes ✓' : 'Tutoring: No';
  tutorBtn.setAttribute('aria-pressed', currentDraft.tutoring === 'Yes' ? 'true' : 'false');
  tutorBtn.addEventListener('click', () => {
    currentDraft.tutoring = currentDraft.tutoring === 'Yes' ? 'No' : 'Yes';
    tutorBtn.className = currentDraft.tutoring === 'Yes' ? 'btn btn-primary btn-sm' : 'btn btn-secondary btn-sm';
    tutorBtn.textContent = currentDraft.tutoring === 'Yes' ? 'Tutoring: Yes ✓' : 'Tutoring: No';
    tutorBtn.setAttribute('aria-pressed', currentDraft.tutoring === 'Yes' ? 'true' : 'false');
    triggerLivePredict();
  });
  tutorField.append(tutorTop, tutorBtn);
  sliderGrid.appendChild(tutorField);

  controlsCard.appendChild(sliderGrid);

  const outputCard = document.createElement('div');
  outputCard.className = 'card';
  renderWhatIfOutput(outputCard, selected, activeSim, threshold);

  layout.append(controlsCard, outputCard);
  root.appendChild(layout);

  // "What would help most?" ranked panel
  if (helpResults.length) {
    const helpCard = document.createElement('div');
    helpCard.className = 'card';
    helpCard.style.marginTop = 'var(--space-5)';
    const hTitle = document.createElement('h3');
    hTitle.textContent = 'What would help most? (Single-feature simulations)';
    helpCard.appendChild(hTitle);

    const hSub = document.createElement('p');
    hSub.style.fontSize = 'var(--text-xs)';
    hSub.style.color = 'var(--ink-muted)';
    hSub.style.margin = '4px 0 14px';
    hSub.textContent = 'Each card reflects an independent JSON call to /api/v1/predict changing only that academic or behavioural lever.';
    helpCard.appendChild(hSub);

    const hGrid = document.createElement('div');
    hGrid.className = 'grid grid-3';

    helpResults.forEach((opt) => {
      const box = document.createElement('div');
      box.className = 'slider-field';

      const head = document.createElement('div');
      head.style.display = 'flex';
      head.style.justifyContent = 'space-between';
      head.style.alignItems = 'center';
      const title = document.createElement('strong');
      title.style.fontSize = 'var(--text-sm)';
      title.textContent = opt.label;
      const deltaBadge = document.createElement('span');
      deltaBadge.className = `tier-pill ${opt.delta < 0 ? 'Low' : 'Medium'} tabular`;
      deltaBadge.textContent = `${opt.delta <= 0 ? '' : '+'}${opt.delta.toFixed(3)}`;
      head.append(title, deltaBadge);

      const meta = document.createElement('p');
      meta.style.fontSize = 'var(--text-xs)';
      meta.style.color = 'var(--ink-secondary)';
      meta.textContent = `Score ${selected.risk_score.toFixed(2)} → ${opt.result.risk_score.toFixed(2)} (${opt.result.risk_tier}, Grade ${opt.result.predicted_grade_tier})`;

      const applyBtn = document.createElement('button');
      applyBtn.type = 'button';
      applyBtn.className = 'btn btn-secondary btn-sm';
      applyBtn.textContent = 'Apply to sliders';
      applyBtn.addEventListener('click', () => {
        currentDraft = { ...baselinePayload, ...opt.patch };
        currentSimResult = opt.result;
        renderWhatIfView({ onLoadSample, onShowError });
      });

      box.append(head, meta, applyBtn);
      hGrid.appendChild(box);
    });

    helpCard.appendChild(hGrid);
    root.appendChild(helpCard);
  }
}

function renderWhatIfOutput(container, baseline, sim, threshold) {
  container.replaceChildren();
  const delta = sim.risk_score - baseline.risk_score;
  const deltaLabel = `${delta > 0 ? '+' : ''}${delta.toFixed(3)}`;
  const deltaTone = delta < -0.005 ? 'Low' : delta > 0.005 ? 'High' : 'Medium';

  const title = document.createElement('h3');
  title.textContent = 'Simulated risk outcome';
  title.style.marginBottom = 'var(--space-3)';

  const gaugeBox = document.createElement('div');
  gaugeBox.className = 'gauge-wrap';
  gaugeBox.innerHTML = renderRiskGaugeSvg(sim.risk_score, sim.risk_tier, {
    threshold,
    baselineScore: baseline.risk_score
  });

  const statsRow = document.createElement('div');
  statsRow.style.display = 'flex';
  statsRow.style.flexWrap = 'wrap';
  statsRow.style.justifyContent = 'center';
  statsRow.style.gap = '8px';
  statsRow.style.marginBlock = '12px';

  const deltaChip = document.createElement('span');
  deltaChip.className = `tier-pill ${deltaTone} tabular`;
  deltaChip.textContent = `Delta ${deltaLabel}`;

  const tierChip = document.createElement('span');
  tierChip.className = `tier-pill ${sim.risk_tier}`;
  tierChip.textContent = `${TIER_GLYPH[sim.risk_tier]} ${baseline.risk_tier} → ${sim.risk_tier}`;

  const gradeChip = document.createElement('span');
  gradeChip.className = 'chip tabular';
  gradeChip.textContent = `Grade ${baseline.predicted_grade_tier} → ${sim.predicted_grade_tier} · GPA ${sim.predicted_gpa.toFixed(2)}`;

  statsRow.append(deltaChip, tierChip, gradeChip);

  const shapHeading = document.createElement('h4');
  shapHeading.textContent = 'Updated top SHAP drivers';
  shapHeading.style.fontSize = 'var(--text-sm)';
  shapHeading.style.margin = '14px 0 8px';

  const shapContainer = document.createElement('div');
  renderShapWaterfall(shapContainer, sim.top_drivers || []);

  const note = document.createElement('p');
  note.style.fontSize = 'var(--text-xs)';
  note.style.color = 'var(--ink-muted)';
  note.style.marginTop = '12px';
  note.textContent = 'Dashed tick shows baseline score. Scores rank students for supportive planning and are not literal probabilities.';

  container.append(title, gaugeBox, statsRow, shapHeading, shapContainer, note);
}

async function runSingleFeatureScan(baselineStudent, baselinePayload, callbacks) {
  helpLoading = true;
  renderWhatIfView(callbacks);

  const candidates = [
    {
      label: 'Boost attendance +15%',
      patch: { attendance_pct: clampToSchema('attendance_pct', baselinePayload.attendance_pct + 15, 90) }
    },
    {
      label: 'Raise midterm score +15',
      patch: { midterm_score: clampToSchema('midterm_score', baselinePayload.midterm_score + 15, 75) }
    },
    {
      label: 'Add +6 weekly study hrs',
      patch: { study_hours_weekly: clampToSchema('study_hours_weekly', baselinePayload.study_hours_weekly + 6, 16) }
    },
    {
      label: 'Timeliness to 92%',
      patch: { assignment_timeliness_ratio: Math.max(baselinePayload.assignment_timeliness_ratio, 0.92) }
    },
    {
      label: 'Enroll in tutoring',
      patch: { tutoring: 'Yes' }
    },
    {
      label: 'Sleep to 7.5 hrs/night',
      patch: { sleep_hours: Math.max(baselinePayload.sleep_hours, 7.5) }
    }
  ];

  try {
    const role = getState().role;
    const settled = await Promise.all(
      candidates.map(async (c) => {
        const payload = { ...baselinePayload, ...c.patch };
        const { data } = await predictStudentsJson([payload], role, { explain: true, topK: 5 });
        const result = data.results[0];
        return {
          ...c,
          result,
          delta: result.risk_score - baselineStudent.risk_score
        };
      })
    );
    helpResults = settled.sort((a, b) => a.delta - b.delta);
  } catch (err) {
    callbacks.onShowError && callbacks.onShowError(err.message);
  } finally {
    helpLoading = false;
    renderWhatIfView(callbacks);
  }
}
