---
title: Student Risk Intelligence
emoji: 🎓
colorFrom: indigo
colorTo: purple
sdk: docker
app_port: 7860
pinned: false
---

# Student Risk Intelligence — Project 101

A university mini project that demonstrates predictive student analytics and early academic intervention. The app accepts a student cohort CSV, estimates risk and grade tiers, predicts GPA, and presents cohort-level explanations in a browser dashboard.

> **DEMO DATA ONLY — SYNTHETIC.** The included dataset contains synthetic demo records. Do not upload real student data or use this demo to make decisions about real students.

## Architecture

```text
CSV → FastAPI + preprocessing → ONNX MLP / XGBoost → SHAP explanations → website
```

FastAPI validates and preprocesses uploaded data, runs the risk, grade-tier, and GPA models, and returns predictions. SHAP provides feature explanations. The single-page website is served by the same FastAPI app and uses Chart.js from cdnjs.

## Features

- CSV upload and a built-in 30-student synthetic example
- At-risk classification and risk tiers
- Predicted grade tier and GPA
- Per-student SHAP drivers and cohort audit summaries
- Schema and CSV template endpoints
- Optional Streamlit fallback dashboard at `app/dashboard.py`

## API endpoints

| Method | Endpoint | Purpose | Access |
| --- | --- | --- | --- |
| GET | `/health` | Service and model readiness | Public |
| GET | `/api/v1/schema` | Expected columns, categories, and valid ranges | Public |
| GET | `/api/v1/template` | Download a starter CSV template | Public |
| POST | `/api/v1/predict` | Predict from JSON or a CSV upload (`file` multipart field) | Educator or administrator role |
| POST | `/api/v1/audit` | Cohort risk ranking, summary, and SHAP drivers | Administrator role only |

The app reads the `X-Role` request header. Supported demo values are `educator` (the default) and `administrator`; audit requests need `X-Role: administrator`. This role switch is simulated access control, not real authentication.

## Local setup

Use Python 3.12. From the repository root in PowerShell:

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
python --version
python -m pip install -r requirements.txt
uvicorn api.main:app --port 8000
```

Open <http://127.0.0.1:8000/>. The site loads Chart.js from cdnjs, so chart rendering requires network access in the browser. The optional Streamlit dashboard can remain available as a fallback; it is not required to run the FastAPI website.

## Tests

With the Python 3.12 environment active:

```powershell
pytest tests/ -v --cov=api
```

## Docker

Build and run from the repository root:

```powershell
docker build -t project101 .
docker run --rm -p 7860:7860 project101
```

Then open <http://localhost:7860/>. The image uses Python 3.12, installs `requirements-prod.txt`, runs as a non-root user, and listens on port 7860 (or the `PORT` environment variable when supplied).

## Deploy to Hugging Face Spaces

1. Create a new Space and choose the **Docker** SDK.
2. Clone the Space repository and copy this project into it, or configure this repository with the Space remote.
3. Commit and push the project to the Space repository. Keep the Space configured for port 7860.
4. Wait for the Docker build to finish, then open the Space URL and try the synthetic sample.
5. Do not upload real student records, secrets, or credentials.

## Repository structure

```text
api/main.py                  FastAPI app and static website serving
api/__init__.py              API package marker
app/dashboard.py             Optional Streamlit fallback (not present in this checkout)
data/raw/                    Synthetic source dataset
models/                      Trained model artifacts (preserved as supplied)
preprocessing.py             Input validation and feature preparation
requirements.txt              Local API and test dependencies
requirements-prod.txt         Runtime dependencies for Docker
web/index.html                Single-page application shell (served at /)
web/css/                      Design tokens, base, layout, components, and print stylesheets
web/js/                       Modular vanilla ES modules (main, api, state, router, labels, charts, ui, whatif, planner)
web/img/logo.svg              Geometric vector emblem & favicon
web/sample_students.csv       Synthetic website sample
tests/                         API tests and test fixture
Dockerfile                    Hugging Face Spaces container setup
.dockerignore                 Docker build exclusions
.gitignore                    Local environment and cache exclusions
```

## Frontend architecture (`web/`)

The interface uses zero build tools and native ES modules served from `/assets/`:

- `web/css/tokens.css`, `base.css`, `layout.css`, `components.css`, `print.css`: Light/dark/auto CSS variables, WCAG AA contrast tokens, reduced-motion rules, glassmorphism layouts, and a one-page `@media print` Cohort Risk Report.
- `web/js/api.js`: Relative same-origin wrappers for `/health`, `/api/v1/schema`, `/api/v1/predict`, and `/api/v1/audit` with `X-Role` headers and latency measurement.
- `web/js/state.js`: Centralized state store joining uploaded CSV rows to API predictions by row index, plus `try/catch`-wrapped `localStorage` persistence for watchlist, filter presets, theme/language, and planner cards.
- `web/js/labels.js`: Plain-language dictionary for all 20 encoded SHAP feature names, academic/behavioural-only supportive action rules, narrative generator, and EN/HI translations.
- `web/js/charts.js`: Lazy-initialized Chart.js visualizations (Risk Donut, Grade Distribution, Risk Histogram with `0.81` threshold line, Attendance vs Midterm Scatter, Student Radar, Global Feature Importance), clickable Grade × Risk heatmap, and SVG semicircle gauge.
- `web/js/ui.js`, `router.js`, `whatif.js`, `planner.js`, `main.js`: Hash routing (`#home`, `#dashboard`, `#student/<id>`, `#whatif`, `#planner`, `#audit`), PapaParse pre-flight schema validation, live debounced What-If simulation, 4-column Intervention Kanban, Command Palette (`Ctrl/Cmd+K`), student comparison modal, and 6-step Guided Demo Tour.

## Results

Fill these in with your final evaluation measurements:

| Metric | Result |
| --- | --- |
| Pass/fail macro F1 | TBD |
| At-risk F1 | TBD |
| Grade-tier macro F1 | TBD |
| GPA RMSE | TBD |
| ONNX latency | TBD |

## Limitations

- The dataset is synthetic and does not establish real-world performance.
- Class-weighted scores are not calibrated probabilities.
- Role-based access is simulated and does not provide real authentication.
- Model outputs and explanations are demonstrations; they should not be used as the sole basis for real academic interventions.

## Team

**Team 12** — GLA University Mathura, B.Tech CSE-AIML

- Harsh Yadav
- Abhishek
- Chandraveer Singh
- Mohit Kumar
