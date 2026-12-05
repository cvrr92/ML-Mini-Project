/* API Client — Same-origin relative requests with X-Role header & friendly errors */

const SYNTHETIC_PROBE = {
  student_id_hash: 'probe_0',
  age: 20,
  gender: 'Female',
  parent_education: 'Bachelor',
  previous_sem_gpa: 7.4,
  attendance_pct: 86,
  study_hours_weekly: 12,
  lms_logins_weekly: 10,
  discussion_posts: 4,
  assignment_timeliness_ratio: 0.88,
  midterm_score: 71,
  tutoring: 'No',
  extracurricular: 'Yes',
  sleep_hours: 7.2
};

function formatFriendlyError(status, detail) {
  if (status === 403) {
    return 'Access restricted: this report requires the simulated Administrator role.';
  }
  if (status === 413) {
    return 'The file exceeds the server upload limit (maximum 5 MB and 5,000 rows).';
  }
  if (status === 415) {
    return 'Unsupported file type. Please upload a UTF-8 CSV file.';
  }
  if (status === 503) {
    return 'Prediction models are not loaded yet on the server. Please retry shortly.';
  }
  if (typeof detail === 'string' && detail.trim()) {
    return detail.trim();
  }
  if (Array.isArray(detail) && detail.length) {
    return detail.map((d) => (typeof d === 'string' ? d : d.msg || 'Invalid input')).join('; ');
  }
  return `Request could not be completed (status ${status}).`;
}

async function request(path, { method = 'GET', params = null, body = null, headers = {}, role = 'educator' } = {}) {
  const url = new URL(path, window.location.origin);
  if (params) {
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null) {
        url.searchParams.set(k, String(v));
      }
    });
  }

  let res;
  const t0 = performance.now();
  try {
    res = await fetch(url.pathname + url.search, {
      method,
      body,
      headers: {
        'X-Role': role,
        ...headers
      }
    });
  } catch {
    const err = new Error('Cannot reach the local API server. Ensure FastAPI is running and retry.');
    err.isOffline = true;
    throw err;
  }
  const roundTripMs = Math.round(performance.now() - t0);

  if (!res.ok) {
    let detail = '';
    try {
      const payload = await res.json();
      detail = payload?.detail ?? '';
    } catch {
      detail = res.statusText || '';
    }
    const err = new Error(formatFriendlyError(res.status, detail));
    err.status = res.status;
    throw err;
  }

  return { res, roundTripMs };
}

export async function fetchHealth(role = 'educator') {
  const { res, roundTripMs } = await request('/health', { method: 'GET', role });
  const data = await res.json();
  return { data, roundTripMs };
}

export async function fetchSchema(role = 'educator') {
  const { res } = await request('/api/v1/schema', { method: 'GET', role });
  return res.json();
}

export async function probeLatency(role = 'educator') {
  const healthRes = await fetchHealth(role);
  let probeInferenceMs = null;
  if (healthRes.data?.status === 'ok') {
    try {
      const { res, roundTripMs } = await request('/api/v1/predict', {
        method: 'POST',
        params: { explain: false },
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ students: [SYNTHETIC_PROBE] }),
        role
      });
      const json = await res.json();
      probeInferenceMs = {
        inferenceMs: json.inference_ms,
        roundTripMs
      };
    } catch {
      probeInferenceMs = null;
    }
  }
  return { ...healthRes, probeInferenceMs };
}

export async function predictCsvFile(file, role = 'educator', { explain = true, topK = 5 } = {}) {
  const form = new FormData();
  form.append('file', file);
  const { res, roundTripMs } = await request('/api/v1/predict', {
    method: 'POST',
    params: { explain, top_k: topK },
    body: form,
    role
  });
  const data = await res.json();
  return { data, roundTripMs };
}

export async function predictStudentsJson(students, role = 'educator', { explain = true, topK = 5 } = {}) {
  const { res, roundTripMs } = await request('/api/v1/predict', {
    method: 'POST',
    params: { explain, top_k: topK },
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ students }),
    role
  });
  const data = await res.json();
  return { data, roundTripMs };
}

export async function fetchAuditJson(file, role = 'administrator', topN = 50) {
  const form = new FormData();
  form.append('file', file);
  const { res, roundTripMs } = await request('/api/v1/audit', {
    method: 'POST',
    params: { top_n: topN, format: 'json' },
    body: form,
    role
  });
  const data = await res.json();
  return { data, roundTripMs };
}

export async function fetchAuditCsv(file, role = 'administrator', topN = 500) {
  const form = new FormData();
  form.append('file', file);
  const { res } = await request('/api/v1/audit', {
    method: 'POST',
    params: { top_n: topN, format: 'csv' },
    body: form,
    role
  });
  return res.text();
}

export async function fetchSampleCsv() {
  const res = await fetch('/assets/sample_students.csv');
  if (!res.ok) {
    throw new Error('Could not load the 30-student synthetic sample CSV.');
  }
  return res.blob();
}
