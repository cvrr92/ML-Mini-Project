/* Friendly SHAP Feature Dictionary, Academic/Behavioural-Only Actions, Narrative Builder & I18N */

export const FEATURE_DICTIONARY = {
  age: {
    label: 'Student age',
    explanation: 'Recorded student age in years (demographic context only).',
    category: 'demographic',
    actionable: false,
    rawKey: 'age'
  },
  previous_sem_gpa: {
    label: 'Previous semester GPA',
    explanation: 'Prior semester grade point average on a 0–10 scale.',
    category: 'academic',
    actionable: true,
    rawKey: 'previous_sem_gpa'
  },
  attendance_pct: {
    label: 'Class attendance',
    explanation: 'Percentage of scheduled lectures and sessions attended.',
    category: 'behavioural',
    actionable: true,
    rawKey: 'attendance_pct'
  },
  study_hours_weekly: {
    label: 'Weekly study hours',
    explanation: 'Self-reported independent study hours per week.',
    category: 'behavioural',
    actionable: true,
    rawKey: 'study_hours_weekly'
  },
  lms_logins_weekly: {
    label: 'LMS portal logins',
    explanation: 'Weekly check-ins to the learning management system.',
    category: 'behavioural',
    actionable: true,
    rawKey: 'lms_logins_weekly'
  },
  discussion_posts: {
    label: 'Forum participation',
    explanation: 'Count of discussion posts and peer course replies.',
    category: 'behavioural',
    actionable: true,
    rawKey: 'discussion_posts'
  },
  assignment_timeliness_ratio: {
    label: 'Assignment timeliness',
    explanation: 'Share of coursework submitted on or before the deadline (0–1).',
    category: 'behavioural',
    actionable: true,
    rawKey: 'assignment_timeliness_ratio'
  },
  midterm_score: {
    label: 'Midterm score',
    explanation: 'Mid-semester examination performance out of 100.',
    category: 'academic',
    actionable: true,
    rawKey: 'midterm_score'
  },
  sleep_hours: {
    label: 'Nightly sleep hours',
    explanation: 'Average nightly rest in hours.',
    category: 'behavioural',
    actionable: true,
    rawKey: 'sleep_hours'
  },
  gender_Female: {
    label: 'Gender: Female',
    explanation: 'Encoded demographic attribute (never used for action suggestions).',
    category: 'demographic',
    actionable: false,
    rawKey: 'gender'
  },
  gender_Male: {
    label: 'Gender: Male',
    explanation: 'Encoded demographic attribute (never used for action suggestions).',
    category: 'demographic',
    actionable: false,
    rawKey: 'gender'
  },
  parent_education_Bachelor: {
    label: 'Family education: Bachelor',
    explanation: 'Encoded household education context (never used for action suggestions).',
    category: 'demographic',
    actionable: false,
    rawKey: 'parent_education'
  },
  'parent_education_High School': {
    label: 'Family education: High School',
    explanation: 'Encoded household education context (never used for action suggestions).',
    category: 'demographic',
    actionable: false,
    rawKey: 'parent_education'
  },
  parent_education_Master: {
    label: 'Family education: Master',
    explanation: 'Encoded household education context (never used for action suggestions).',
    category: 'demographic',
    actionable: false,
    rawKey: 'parent_education'
  },
  parent_education_Phd: {
    label: 'Family education: PhD',
    explanation: 'Encoded household education context (never used for action suggestions).',
    category: 'demographic',
    actionable: false,
    rawKey: 'parent_education'
  },
  parent_education_PhD: {
    label: 'Family education: PhD',
    explanation: 'Encoded household education context (never used for action suggestions).',
    category: 'demographic',
    actionable: false,
    rawKey: 'parent_education'
  },
  parent_education_Primary: {
    label: 'Family education: Primary',
    explanation: 'Encoded household education context (never used for action suggestions).',
    category: 'demographic',
    actionable: false,
    rawKey: 'parent_education'
  },
  tutoring_No: {
    label: 'No tutoring enrolled',
    explanation: 'Student is not currently receiving supplementary tutoring.',
    category: 'academic',
    actionable: true,
    rawKey: 'tutoring'
  },
  tutoring_Yes: {
    label: 'Enrolled in tutoring',
    explanation: 'Student participates in supplementary academic tutoring.',
    category: 'academic',
    actionable: true,
    rawKey: 'tutoring'
  },
  extracurricular_No: {
    label: 'No extracurriculars',
    explanation: 'No recorded club or campus activity participation.',
    category: 'behavioural',
    actionable: true,
    rawKey: 'extracurricular'
  },
  extracurricular_Yes: {
    label: 'Active in extracurriculars',
    explanation: 'Participates in campus clubs, sports, or peer societies.',
    category: 'behavioural',
    actionable: true,
    rawKey: 'extracurricular'
  }
};

export function getFeatureMeta(featureName) {
  if (FEATURE_DICTIONARY[featureName]) {
    return FEATURE_DICTIONARY[featureName];
  }
  const readable = String(featureName || 'Unknown feature').replace(/_/g, ' ');
  return {
    label: readable,
    explanation: 'Model input feature.',
    category: 'academic',
    actionable: false,
    rawKey: featureName
  };
}

/* Supportive actions strictly for academic & behavioural drivers (never demographics) */
const SUPPORTIVE_ACTIONS = {
  attendance_pct: {
    title: 'Supportive attendance check-in',
    detail: 'Hold a brief 1-on-1 conversation to understand timetable, commute, or health barriers and share recorded lecture notes.',
    tag: 'Attendance'
  },
  midterm_score: {
    title: 'Targeted midterm bridge workshop',
    detail: 'Invite the student to a small-group concept review and walk through missed midterm problem patterns.',
    tag: 'Assessment'
  },
  previous_sem_gpa: {
    title: 'Prerequisite refresher & peer mentor',
    detail: 'Pair the student with a senior peer mentor to reinforce foundational concepts from last semester.',
    tag: 'Foundations'
  },
  study_hours_weekly: {
    title: 'Co-create a realistic weekly study block',
    detail: 'Help break revision into manageable 45-minute focused blocks balanced around core deadlines.',
    tag: 'Study Habits'
  },
  lms_logins_weekly: {
    title: 'Guided LMS navigation & resource tour',
    detail: 'Ensure portal access works smoothly and highlight weekly checklists, practice quizzes, and slides.',
    tag: 'Engagement'
  },
  discussion_posts: {
    title: 'Low-stakes peer forum invitation',
    detail: 'Encourage posting one question or takeaway per module to build course connection without pressure.',
    tag: 'Community'
  },
  assignment_timeliness_ratio: {
    title: 'Milestone check-ins & calendar reminders',
    detail: 'Split major submissions into smaller checkpoints with supportive early feedback 48 hours prior.',
    tag: 'Pacing'
  },
  sleep_hours: {
    title: 'Wellbeing & workload balance conversation',
    detail: 'Check whether evening commitments or exam stress are affecting rest, and share campus counselling resources.',
    tag: 'Wellbeing'
  },
  tutoring_No: {
    title: 'Recommend drop-in academic tutoring',
    detail: 'Offer a warm introduction to departmental drop-in tutoring or TA office hours.',
    tag: 'Tutoring'
  },
  extracurricular_No: {
    title: 'Suggest peer study circles or clubs',
    detail: 'Highlight supportive study groups or interest clubs that strengthen campus belonging.',
    tag: 'Belonging'
  }
};

export function getSupportiveActions(student) {
  const drivers = student?.top_drivers || [];
  const chosen = [];
  const seen = new Set();

  // Prioritize academic/behavioural drivers actively raising risk
  drivers.forEach((d) => {
    const meta = getFeatureMeta(d.feature);
    if (meta.category === 'demographic' || !meta.actionable) return;
    if (d.shap > 0 && SUPPORTIVE_ACTIONS[d.feature] && !seen.has(d.feature)) {
      seen.add(d.feature);
      chosen.push({ feature: d.feature, ...SUPPORTIVE_ACTIONS[d.feature], shap: d.shap });
    }
  });

  // Fallback checks using raw academic/behavioural metrics if fewer than 2 actions found
  if (chosen.length < 2 && student?.raw) {
    const r = student.raw;
    if (!seen.has('attendance_pct') && Number(r.attendance_pct) < 75) {
      seen.add('attendance_pct');
      chosen.push({ feature: 'attendance_pct', ...SUPPORTIVE_ACTIONS.attendance_pct, shap: 0 });
    }
    if (!seen.has('midterm_score') && Number(r.midterm_score) < 55) {
      seen.add('midterm_score');
      chosen.push({ feature: 'midterm_score', ...SUPPORTIVE_ACTIONS.midterm_score, shap: 0 });
    }
    if (!seen.has('assignment_timeliness_ratio') && Number(r.assignment_timeliness_ratio) < 0.75) {
      seen.add('assignment_timeliness_ratio');
      chosen.push({ feature: 'assignment_timeliness_ratio', ...SUPPORTIVE_ACTIONS.assignment_timeliness_ratio, shap: 0 });
    }
  }

  return chosen.slice(0, 3);
}

function formatDriverPhrase(driver, raw = {}) {
  const meta = getFeatureMeta(driver.feature);
  const val = raw[meta.rawKey];
  if (val === undefined || val === null || val === '') {
    return meta.label.toLowerCase();
  }
  switch (driver.feature) {
    case 'attendance_pct':
      return `attendance of ${Number(val).toFixed(1)}%`;
    case 'midterm_score':
      return `a midterm score of ${Number(val).toFixed(1)}`;
    case 'previous_sem_gpa':
      return `a previous GPA of ${Number(val).toFixed(2)}`;
    case 'study_hours_weekly':
      return `${Number(val).toFixed(1)} weekly study hours`;
    case 'assignment_timeliness_ratio':
      return `on-time submission rate of ${Math.round(Number(val) * 100)}%`;
    case 'lms_logins_weekly':
      return `${Math.round(Number(val))} weekly LMS logins`;
    case 'sleep_hours':
      return `${Number(val).toFixed(1)} hours of nightly sleep`;
    default:
      return meta.label.toLowerCase();
  }
}

export function buildNarrative(student) {
  const drivers = student?.top_drivers || [];
  const raw = student?.raw || {};
  const raising = drivers.filter((d) => d.shap > 0 && getFeatureMeta(d.feature).category !== 'demographic');
  const lowering = drivers.filter((d) => d.shap < 0 && getFeatureMeta(d.feature).category !== 'demographic');

  if (raising.length >= 2) {
    return `${capitalize(formatDriverPhrase(raising[0], raw))} and ${formatDriverPhrase(raising[1], raw)} are the main drivers raising this student’s risk ranking (predicted grade ${student.predicted_grade_tier}, GPA ${student.predicted_gpa.toFixed(2)}).`;
  }
  if (raising.length === 1 && lowering.length >= 1) {
    return `${capitalize(formatDriverPhrase(raising[0], raw))} raises risk ranking, partially balanced by ${formatDriverPhrase(lowering[0], raw)} (predicted grade ${student.predicted_grade_tier}).`;
  }
  if (raising.length === 1) {
    return `${capitalize(formatDriverPhrase(raising[0], raw))} is the clearest signal raising this student’s ranking — ideal for an early, supportive check-in.`;
  }
  if (lowering.length >= 1) {
    return `${capitalize(formatDriverPhrase(lowering[0], raw))} helps keep this student’s risk ranking low, with a predicted grade of ${student.predicted_grade_tier} (GPA ${student.predicted_gpa.toFixed(2)}).`;
  }
  return `Risk ranking combines multiple cohort signals; predicted grade is ${student.predicted_grade_tier} (GPA ${student.predicted_gpa.toFixed(2)}).`;
}

function capitalize(str) {
  return str ? str.charAt(0).toUpperCase() + str.slice(1) : str;
}

export const TIER_GLYPH = {
  Low: '●',
  Medium: '▲',
  High: '◆'
};

export const I18N = {
  en: {
    nav_home: 'Overview',
    nav_dashboard: 'Dashboard',
    nav_whatif: 'What-If',
    nav_planner: 'Planner',
    nav_audit: 'Audit',
    hero_eyebrow: 'Project 101 · Early Academic Support',
    hero_title: 'Spot struggling students before the final exam',
    hero_lead: 'Upload a cohort CSV to receive ranked early-warning flags, grade forecasts, and plain-language SHAP explanations — processed cleanly in memory in milliseconds.',
    cta_demo: 'Try the live demo',
    cta_upload: 'Upload your CSV',
    cta_tour: 'Guided tour',
    ethics_notice: 'Demo only: synthetic data — do not upload real student data. Scores support early, supportive conversations and are never used for punishment.',
    ranking_note: 'Risk scores are for ranking students, not literal probabilities.',
    kpi_students: 'Cohort size',
    kpi_flagged: 'Flagged at risk',
    kpi_high: 'High-risk tier',
    kpi_gpa: 'Mean predicted GPA',
    kpi_latency: 'Model latency',
    tier_Low: 'Low',
    tier_Medium: 'Medium',
    tier_High: 'High'
  },
  hi: {
    nav_home: 'मुख्य पृष्ठ',
    nav_dashboard: 'डैशबोर्ड',
    nav_whatif: 'व्हाट-इफ़',
    nav_planner: 'योजना बोर्ड',
    nav_audit: 'ऑडिट',
    hero_eyebrow: 'प्रोजेक्ट 101 · प्रारंभिक शैक्षणिक सहायता',
    hero_title: 'अंतिम परीक्षा से पहले सहायता की ज़रूरत वाले छात्रों को पहचानें',
    hero_lead: 'रैंक की गई जोखिम सूची, ग्रेड अनुमान और सरल SHAP कारण पाने के लिए कक्षा की CSV अपलोड करें — बिना किसी डेटा संग्रहण के मिलीसेकंड में परिणाम।',
    cta_demo: 'लाइव डेमो आज़माएँ',
    cta_upload: 'CSV अपलोड करें',
    cta_tour: 'गाइडेड टूर',
    ethics_notice: 'केवल डेमो: कृत्रिम डेटा — वास्तविक छात्र डेटा अपलोड न करें। ये स्कोर शुरुआती सहयोगी संवाद के लिए हैं, दंड के लिए नहीं।',
    ranking_note: 'जोखिम स्कोर रैंकिंग के लिए हैं, वास्तविक प्रायिकता नहीं।',
    kpi_students: 'कुल छात्र',
    kpi_flagged: 'जोखिम चिह्नित',
    kpi_high: 'उच्च जोखिम',
    kpi_gpa: 'औसत अनुमानित GPA',
    kpi_latency: 'मॉडल विलंबता',
    tier_Low: 'कम',
    tier_Medium: 'मध्यम',
    tier_High: 'उच्च'
  }
};

export function t(lang, key) {
  return I18N[lang]?.[key] ?? I18N.en[key] ?? key;
}
