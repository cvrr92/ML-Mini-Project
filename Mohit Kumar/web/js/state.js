/* Application State Store + Safe localStorage Persistence */

const LS_KEYS = {
  theme: 'sri.pref.theme',
  lang: 'sri.pref.lang',
  role: 'sri.pref.role',
  watchlist: 'sri.watchlist.v1',
  presets: 'sri.presets.v1',
  planner: 'sri.planner.v1'
};

function readLS(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeLS(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* Ignore quota / private-mode storage restrictions */
  }
}

export const DEFAULT_FILTERS = {
  tier: '',
  grade: '',
  attendanceBand: '',
  search: '',
  watchlistOnly: false,
  heatmapCell: null, // { grade, tier }
  sortKey: 'risk_score',
  sortDir: 'desc',
  page: 1,
  pageSize: 25
};

const state = {
  route: 'home',
  routeParam: '',
  health: null,
  apiOffline: false,
  probeLatency: null,
  schema: null,
  role: readLS(LS_KEYS.role, 'educator') === 'administrator' ? 'administrator' : 'educator',
  theme: ['auto', 'light', 'dark'].includes(readLS(LS_KEYS.theme, 'auto')) ? readLS(LS_KEYS.theme, 'auto') : 'auto',
  lang: readLS(LS_KEYS.lang, 'en') === 'hi' ? 'hi' : 'en',

  file: null,
  fileName: '',
  rawRows: [],
  cohort: [],
  cohortStats: null,
  inferenceMs: 0,
  roundTripMs: 0,

  filters: { ...DEFAULT_FILTERS },
  watchlist: new Set(Array.isArray(readLS(LS_KEYS.watchlist, [])) ? readLS(LS_KEYS.watchlist, []) : []),
  filterPresets: Array.isArray(readLS(LS_KEYS.presets, [])) ? readLS(LS_KEYS.presets, []) : [],
  planner: readLS(LS_KEYS.planner, {}) || {},

  compareIds: [],
  activeDrawerId: null,
  auditData: null,
  auditError: '',
  whatIfStudentId: ''
};

const listeners = new Set();

export function getState() {
  return state;
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function notify(topic = '*') {
  listeners.forEach((fn) => {
    try {
      fn(state, topic);
    } catch (err) {
      console.error('State subscriber error:', err);
    }
  });
}

export function setTheme(theme) {
  state.theme = theme;
  writeLS(LS_KEYS.theme, theme);
  applyThemeToDom(theme);
  notify('theme');
}

export function applyThemeToDom(theme = state.theme) {
  const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  const effective = theme === 'auto' ? (prefersDark ? 'dark' : 'light') : theme;
  document.body.classList.add('theme-transitioning');
  document.documentElement.dataset.theme = effective;
  window.setTimeout(() => document.body.classList.remove('theme-transitioning'), 320);
}

export function setLang(lang) {
  state.lang = lang === 'hi' ? 'hi' : 'en';
  writeLS(LS_KEYS.lang, state.lang);
  document.documentElement.lang = state.lang;
  notify('lang');
}

export function setRole(role) {
  state.role = role === 'administrator' ? 'administrator' : 'educator';
  writeLS(LS_KEYS.role, state.role);
  if (state.role !== 'administrator') {
    state.auditData = null;
  }
  notify('role');
}

export function setCohortData({ file, fileName, rawRows, results, inferenceMs, roundTripMs }) {
  state.file = file;
  state.fileName = fileName;
  state.rawRows = rawRows;
  state.inferenceMs = inferenceMs;
  state.roundTripMs = roundTripMs;

  // Join parsed CSV rows to API results strictly by row index
  state.cohort = results.map((res, idx) => ({
    ...res,
    index: idx,
    raw: rawRows[idx] || {}
  }));

  state.cohortStats = computeCohortNumericAverages(state.cohort);
  state.filters = { ...DEFAULT_FILTERS };
  state.auditData = null;
  state.auditError = '';

  const highestRisk = [...state.cohort].sort((a, b) => b.risk_score - a.risk_score)[0];
  state.whatIfStudentId = highestRisk ? highestRisk.student_id : '';
  notify('cohort');
}

function computeCohortNumericAverages(cohort) {
  const cols = [
    'previous_sem_gpa',
    'attendance_pct',
    'study_hours_weekly',
    'lms_logins_weekly',
    'discussion_posts',
    'assignment_timeliness_ratio',
    'midterm_score',
    'sleep_hours'
  ];
  const sums = {};
  const counts = {};
  cols.forEach((c) => {
    sums[c] = 0;
    counts[c] = 0;
  });

  cohort.forEach((item) => {
    cols.forEach((c) => {
      const val = Number(item.raw?.[c]);
      if (item.raw?.[c] !== '' && item.raw?.[c] !== null && item.raw?.[c] !== undefined && Number.isFinite(val)) {
        sums[c] += val;
        counts[c] += 1;
      }
    });
  });

  const avg = {};
  cols.forEach((c) => {
    avg[c] = counts[c] > 0 ? sums[c] / counts[c] : 0;
  });
  return avg;
}

export function updateFilters(patch) {
  state.filters = {
    ...state.filters,
    ...patch,
    page: patch.page !== undefined ? patch.page : 1
  };
  notify('filters');
}

export function resetFilters() {
  state.filters = { ...DEFAULT_FILTERS };
  notify('filters');
}

export function getFilteredCohort() {
  const f = state.filters;
  const q = f.search.trim().toLowerCase();

  const filtered = state.cohort.filter((s) => {
    if (f.tier && s.risk_tier !== f.tier) return false;
    if (f.grade && s.predicted_grade_tier !== f.grade) return false;
    if (f.heatmapCell && (s.predicted_grade_tier !== f.heatmapCell.grade || s.risk_tier !== f.heatmapCell.tier)) {
      return false;
    }
    if (f.watchlistOnly && !state.watchlist.has(s.student_id)) return false;
    if (q && !s.student_id.toLowerCase().includes(q)) return false;

    if (f.attendanceBand) {
      const att = Number(s.raw?.attendance_pct);
      if (!Number.isFinite(att)) return false;
      if (f.attendanceBand === 'lt60' && att >= 60) return false;
      if (f.attendanceBand === '60-75' && (att < 60 || att >= 75)) return false;
      if (f.attendanceBand === '75-85' && (att < 75 || att >= 85)) return false;
      if (f.attendanceBand === 'ge85' && att < 85) return false;
    }
    return true;
  });

  const dir = f.sortDir === 'asc' ? 1 : -1;
  const gradeOrder = { O: 6, A: 5, B: 4, C: 3, D: 2, F: 1 };

  filtered.sort((a, b) => {
    let va;
    let vb;
    switch (f.sortKey) {
      case 'student_id':
        return a.student_id.localeCompare(b.student_id) * dir;
      case 'predicted_grade_tier':
        va = gradeOrder[a.predicted_grade_tier] || 0;
        vb = gradeOrder[b.predicted_grade_tier] || 0;
        return (va - vb) * dir;
      case 'predicted_gpa':
        return (a.predicted_gpa - b.predicted_gpa) * dir;
      case 'attendance_pct':
        va = Number(a.raw?.attendance_pct) || 0;
        vb = Number(b.raw?.attendance_pct) || 0;
        return (va - vb) * dir;
      case 'midterm_score':
        va = Number(a.raw?.midterm_score) || 0;
        vb = Number(b.raw?.midterm_score) || 0;
        return (va - vb) * dir;
      case 'risk_score':
      default:
        return (a.risk_score - b.risk_score) * dir;
    }
  });

  return filtered;
}

export function toggleWatchlist(studentId) {
  if (state.watchlist.has(studentId)) {
    state.watchlist.delete(studentId);
  } else {
    state.watchlist.add(studentId);
  }
  writeLS(LS_KEYS.watchlist, [...state.watchlist]);
  notify('watchlist');
}

export function saveFilterPreset(name) {
  const clean = name.trim();
  if (!clean) return;
  const preset = {
    id: Date.now().toString(36),
    name: clean,
    filters: {
      tier: state.filters.tier,
      grade: state.filters.grade,
      attendanceBand: state.filters.attendanceBand,
      watchlistOnly: state.filters.watchlistOnly
    }
  };
  state.filterPresets = [preset, ...state.filterPresets.filter((p) => p.name !== clean)].slice(0, 8);
  writeLS(LS_KEYS.presets, state.filterPresets);
  notify('presets');
}

export function applyFilterPreset(presetId) {
  const preset = state.filterPresets.find((p) => p.id === presetId);
  if (!preset) return;
  updateFilters({ ...preset.filters, heatmapCell: null });
}

export function deleteFilterPreset(presetId) {
  state.filterPresets = state.filterPresets.filter((p) => p.id !== presetId);
  writeLS(LS_KEYS.presets, state.filterPresets);
  notify('presets');
}

export function toggleCompareStudent(studentId) {
  const idx = state.compareIds.indexOf(studentId);
  if (idx >= 0) {
    state.compareIds.splice(idx, 1);
  } else {
    if (state.compareIds.length >= 2) {
      state.compareIds.shift();
    }
    state.compareIds.push(studentId);
  }
  notify('compare');
}

export function upsertPlannerCard(studentId, patch) {
  const prev = state.planner[studentId] || {
    id: studentId,
    status: 'to_contact',
    notes: '',
    dueDate: '',
    actions: []
  };
  state.planner[studentId] = {
    ...prev,
    ...patch,
    id: studentId,
    updatedAt: new Date().toISOString()
  };
  writeLS(LS_KEYS.planner, state.planner);
  notify('planner');
}

export function savePlannerNoteQuiet(studentId, notes) {
  const prev = state.planner[studentId];
  if (!prev) return;
  state.planner[studentId] = {
    ...prev,
    notes,
    updatedAt: new Date().toISOString()
  };
  writeLS(LS_KEYS.planner, state.planner);
}

export function removePlannerCard(studentId) {
  delete state.planner[studentId];
  writeLS(LS_KEYS.planner, state.planner);
  notify('planner');
}

export function clearPlanner() {
  state.planner = {};
  writeLS(LS_KEYS.planner, state.planner);
  notify('planner');
}
