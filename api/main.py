"""
api/main.py - FastAPI backend for Project 101 (Predictive Student Analytics).

Endpoints
---------
GET  /health                 service + model status
GET  /api/v1/schema          expected columns and valid ranges
GET  /api/v1/template        sample CSV the dashboard offers for download
POST /api/v1/predict         JSON body OR CSV upload -> per-student risk scores
POST /api/v1/audit           CSV/JSON -> cohort risk ranking + SHAP summary (administrator only)

Run from the repository root (preprocessing.py must be importable from there):
    uvicorn api.main:app --reload --port 8000
Interactive docs: http://localhost:8000/docs
"""
from __future__ import annotations

import io
import json
import logging
import os
import time
import uuid
from contextlib import asynccontextmanager
from pathlib import Path
from types import SimpleNamespace

import joblib
import numpy as np
import onnxruntime as ort
import pandas as pd
import shap
from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field, ValidationError

import preprocessing as P

# --------------------------------------------------------------------------
# Configuration (override with environment variables)
# --------------------------------------------------------------------------
MODELS_DIR = Path(os.getenv("MODELS_DIR", "models"))
MAX_UPLOAD_BYTES = int(os.getenv("MAX_UPLOAD_MB", "5")) * 1024 * 1024
MAX_ROWS = int(os.getenv("MAX_ROWS", "5000"))
SHAP_MAX_ROWS = int(os.getenv("SHAP_MAX_ROWS", "2000"))   # cohort-level SHAP sample size
RISK_MODEL = os.getenv("RISK_MODEL", "onnx").lower()     # "onnx" (int8 MLP) or "xgb"
ALLOWED_ORIGINS = [o.strip() for o in os.getenv("ALLOWED_ORIGINS", "*").split(",")]
API_VERSION = "1.0.0"

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("project101")

state = SimpleNamespace(ready=False)


# --------------------------------------------------------------------------
# Startup: load every model ONCE, not per request
# --------------------------------------------------------------------------
def load_xgb(stem: str, kind: str):
    """Load an XGBoost model. Prefers the portable JSON format (safe across versions
    and operating systems); falls back to the joblib pickle if no JSON file exists."""
    from xgboost import XGBClassifier, XGBRegressor
    json_path = MODELS_DIR / f"{stem}.json"
    if json_path.exists():
        model = XGBRegressor() if kind == "reg" else XGBClassifier()
        model.load_model(str(json_path))
        return model
    return joblib.load(MODELS_DIR / f"{stem}.joblib")


@asynccontextmanager
async def lifespan(app: FastAPI):
    try:
        cfg = json.loads((MODELS_DIR / "config.json").read_text())
        state.cfg = cfg
        state.pre = joblib.load(MODELS_DIR / "preprocessor.joblib")
        state.feature_names = json.loads((MODELS_DIR / "feature_names.json").read_text())
        state.xgb_risk = load_xgb("xgb_at_risk", "clf")
        state.xgb_tier = load_xgb("xgb_tier", "clf")
        state.xgb_gpa = load_xgb("xgb_gpa", "reg")
        # Rebuild the explainer from the model (avoids pickle-version problems).
        state.explainer = shap.TreeExplainer(state.xgb_risk)

        opts = ort.SessionOptions()
        opts.intra_op_num_threads = 1          # lowest latency for tiny single-row requests
        state.sess = ort.InferenceSession(
            str(MODELS_DIR / cfg.get("onnx_file", "mlp_at_risk_int8.onnx")),
            sess_options=opts, providers=["CPUExecutionProvider"])
        state.input_name = state.sess.get_inputs()[0].name

        if RISK_MODEL == "xgb":
            state.high_th = float(cfg.get("xgb_threshold", 0.5))
        else:
            state.high_th = float(cfg["risk_threshold"])
        state.med_th = state.high_th / 2.0
        state.tier_order = cfg.get("tier_order", P.TIER_ORDER)
        state.ready = True
        log.info("Models loaded from %s (risk model: %s, high threshold %.3f)",
                 MODELS_DIR.resolve(), RISK_MODEL, state.high_th)
    except Exception:
        log.exception("Failed to load models - check MODELS_DIR and that config.json exists")
        state.ready = False
    yield


app = FastAPI(title="Project 101 - Student Risk API", version=API_VERSION, lifespan=lifespan,
              description="Predictive Student Analytics & Early Academic Intervention Engine")
app.add_middleware(CORSMiddleware, allow_origins=ALLOWED_ORIGINS, allow_credentials=False,
                   allow_methods=["GET", "POST"], allow_headers=["*"])


@app.middleware("http")
async def log_requests(request: Request, call_next):
    rid = uuid.uuid4().hex[:8]
    t0 = time.perf_counter()
    try:
        response = await call_next(request)
    except Exception:
        log.exception("[%s] unhandled error on %s %s", rid, request.method, request.url.path)
        return JSONResponse(status_code=500, content={"detail": "Internal server error", "request_id": rid})
    ms = (time.perf_counter() - t0) * 1000
    response.headers["X-Request-ID"] = rid
    response.headers["X-Process-Time-ms"] = f"{ms:.1f}"
    log.info("[%s] %s %s -> %s in %.1f ms", rid, request.method, request.url.path, response.status_code, ms)
    return response


# --------------------------------------------------------------------------
# Simulated role-based access control (NOT real authentication)
# --------------------------------------------------------------------------
def get_role(x_role: str = Header(default="educator")) -> str:
    role = x_role.strip().lower()
    if role not in {"educator", "administrator"}:
        raise HTTPException(status_code=403, detail="Unknown role. Use 'educator' or 'administrator'.")
    return role


def require_administrator(role: str = Depends(get_role)) -> str:
    if role != "administrator":
        raise HTTPException(status_code=403, detail="This endpoint requires the 'administrator' role.")
    return role


def require_ready():
    if not state.ready:
        raise HTTPException(status_code=503, detail="Models are not loaded. Check server logs.")


# Swagger UI cannot see the request body because it is parsed manually (JSON / CSV / multipart),
# so describe it here. This makes the /docs page show a file-upload box.
_EXAMPLE_STUDENT = {"student_id_hash": "S001", "age": 20, "gender": "Male", "parent_education": "Bachelor",
                    "previous_sem_gpa": 6.2, "attendance_pct": 68, "study_hours_weekly": 8,
                    "lms_logins_weekly": 5, "discussion_posts": 2, "assignment_timeliness_ratio": 0.6,
                    "midterm_score": 45, "tutoring": "No", "extracurricular": "Yes", "sleep_hours": 6}
BODY_DOCS = {"requestBody": {"required": True, "content": {
    "multipart/form-data": {"schema": {"type": "object", "required": ["file"],
                                       "properties": {"file": {"type": "string", "format": "binary",
                                                               "description": "CSV file of student records"}}}},
    "application/json": {"schema": {"type": "object"}, "example": {"students": [_EXAMPLE_STUDENT]}},
    "text/csv": {"schema": {"type": "string"}},
}}}


# --------------------------------------------------------------------------
# Request schema (used for JSON input; boundary validation)
# --------------------------------------------------------------------------
class StudentRecord(BaseModel):
    model_config = ConfigDict(extra="ignore")      # unexpected fields are dropped
    student_id_hash: str | None = Field(None, max_length=64)
    age: float | None = Field(None, ge=15, le=60)
    previous_sem_gpa: float | None = Field(None, ge=0, le=10)
    attendance_pct: float | None = Field(None, ge=0, le=100)
    study_hours_weekly: float | None = Field(None, ge=0, le=100)
    lms_logins_weekly: float | None = Field(None, ge=0, le=200)
    discussion_posts: float | None = Field(None, ge=0, le=200)
    assignment_timeliness_ratio: float | None = Field(None, ge=0, le=1)
    midterm_score: float | None = Field(None, ge=0, le=100)
    sleep_hours: float | None = Field(None, ge=0, le=24)
    gender: str | None = Field(None, max_length=40)
    parent_education: str | None = Field(None, max_length=40)
    tutoring: str | None = Field(None, max_length=40)
    extracurricular: str | None = Field(None, max_length=40)


class PredictRequest(BaseModel):
    students: list[StudentRecord] = Field(..., min_length=1)


# --------------------------------------------------------------------------
# Input handling: JSON, multipart CSV upload, or raw text/csv
# --------------------------------------------------------------------------
def _csv_to_df(data: bytes) -> pd.DataFrame:
    try:
        df = pd.read_csv(io.BytesIO(data), nrows=MAX_ROWS + 1)
    except UnicodeDecodeError:
        raise HTTPException(400, "File is not valid UTF-8 text. Upload a plain CSV file.")
    except (pd.errors.ParserError, pd.errors.EmptyDataError) as e:
        raise HTTPException(400, f"Could not parse CSV: {e}")
    return df


async def read_dataframe(request: Request) -> pd.DataFrame:
    """Turn the incoming request into a validated, size-limited DataFrame."""
    declared = request.headers.get("content-length")
    if declared and declared.isdigit() and int(declared) > MAX_UPLOAD_BYTES:
        raise HTTPException(413, f"Payload too large (limit {MAX_UPLOAD_BYTES // 1024 // 1024} MB).")

    ctype = request.headers.get("content-type", "").lower()
    if ctype.startswith("application/json"):
        body = await request.body()
        if len(body) > MAX_UPLOAD_BYTES:
            raise HTTPException(413, "Payload too large.")
        try:
            payload = json.loads(body)
            if isinstance(payload, list):
                payload = {"students": payload}
            req = PredictRequest.model_validate(payload)
        except json.JSONDecodeError:
            raise HTTPException(400, "Body is not valid JSON.")
        except ValidationError as e:
            errs = [f"{'.'.join(map(str, x['loc']))}: {x['msg']}" for x in e.errors()[:10]]
            raise HTTPException(422, f"Invalid student record(s): {errs}")
        df = pd.DataFrame([r.model_dump() for r in req.students])
        for col in P.FEATURE_COLS:                 # omitted JSON fields are treated as missing
            if col not in df.columns:
                df[col] = np.nan
    elif ctype.startswith("multipart/form-data"):
        form = await request.form()
        upload = form.get("file")
        if upload is None or not hasattr(upload, "read"):
            raise HTTPException(400, "Send the CSV in a multipart form field named 'file'.")
        data = await upload.read(MAX_UPLOAD_BYTES + 1)
        if len(data) > MAX_UPLOAD_BYTES:
            raise HTTPException(413, "File too large.")
        df = _csv_to_df(data)
    elif ctype.startswith("text/csv"):
        data = await request.body()
        if len(data) > MAX_UPLOAD_BYTES:
            raise HTTPException(413, "Payload too large.")
        df = _csv_to_df(data)
    else:
        raise HTTPException(415, "Use application/json, multipart/form-data (field 'file'), or text/csv.")

    if len(df) == 0:
        raise HTTPException(400, "No student rows found.")
    if len(df) > MAX_ROWS:
        raise HTTPException(413, f"Too many rows (limit {MAX_ROWS}).")
    try:
        P.validate_schema(df, require_targets=False)
    except ValueError as e:
        raise HTTPException(422, str(e))
    return df


# --------------------------------------------------------------------------
# Inference
# --------------------------------------------------------------------------
def risk_scores(X: np.ndarray) -> np.ndarray:
    if RISK_MODEL == "xgb":
        return state.xgb_risk.predict_proba(X)[:, 1]
    logits = state.sess.run(None, {state.input_name: X})[0].reshape(-1)
    return 1.0 / (1.0 + np.exp(-logits))


def score(df: pd.DataFrame, explain: bool = False, top_k: int = 5):
    clean = P.clean_data(df, training=False)
    X = state.pre.transform(clean[P.FEATURE_COLS]).astype(np.float32)

    t0 = time.perf_counter()
    risk = risk_scores(X)
    tier_idx = np.clip(state.xgb_tier.predict(X).astype(int), 0, len(state.tier_order) - 1)
    gpa = np.clip(state.xgb_gpa.predict(X), 0, 10)
    inference_ms = (time.perf_counter() - t0) * 1000

    if P.ID_COL in clean.columns:
        ids = [str(v) if pd.notna(v) else f"row_{i}" for i, v in enumerate(clean[P.ID_COL])]
    else:
        ids = [f"row_{i}" for i in range(len(clean))]

    results = []
    for i in range(len(clean)):
        p = float(risk[i])
        results.append({
            "student_id": ids[i],
            "risk_score": round(p, 4),
            "risk_tier": "High" if p >= state.high_th else "Medium" if p >= state.med_th else "Low",
            "at_risk": bool(p >= state.high_th),
            "pass_probability": round(1.0 - p, 4),
            "predicted_grade_tier": state.tier_order[tier_idx[i]],
            "predicted_gpa": round(float(gpa[i]), 2),
        })

    shap_vals = None
    if explain:
        shap_vals = state.explainer.shap_values(X)
        for i, r in enumerate(results):
            r["top_drivers"] = drivers_from(shap_vals[i], top_k)
    return results, X, inference_ms, shap_vals


def drivers_from(vals: np.ndarray, k: int) -> list[dict]:
    order = np.argsort(-np.abs(vals))[:k]
    return [{"feature": state.feature_names[j], "shap": round(float(vals[j]), 3),
             "direction": "raises risk" if vals[j] > 0 else "lowers risk"} for j in order]


# --------------------------------------------------------------------------
# Routes
# --------------------------------------------------------------------------
@app.get("/health")
def health():
    return {"status": "ok" if state.ready else "models_not_loaded", "version": API_VERSION,
            "risk_model": RISK_MODEL, "high_risk_threshold": getattr(state, "high_th", None),
            "max_rows": MAX_ROWS, "max_upload_mb": MAX_UPLOAD_BYTES // 1024 // 1024}


@app.get("/api/v1/schema")
def schema():
    return {"id_column": P.ID_COL, "numeric_features": P.NUMERIC_FEATURES,
            "categorical_features": P.CATEGORICAL_FEATURES,
            "valid_ranges": {k: list(v) for k, v in P.VALID_RANGES.items()}}


@app.get("/api/v1/template")
def template():
    sample = pd.DataFrame([
        ["S001", 19, 7.2, 88.0, 14.0, 12, 5, 0.90, 72.0, 7.0, "Male", "Bachelor", "No", "Yes"],
        ["S002", 20, 5.4, 61.5, 6.0, 4, 1, 0.55, 41.0, 5.5, "Female", "High School", "Yes", "No"],
        ["S003", 21, 8.1, 94.0, 18.0, 16, 7, 0.97, 85.0, 7.5, "Female", "Master", "No", "Yes"],
    ], columns=[P.ID_COL] + P.FEATURE_COLS)
    return Response(sample.to_csv(index=False), media_type="text/csv",
                    headers={"Content-Disposition": "attachment; filename=student_template.csv"})


@app.post("/api/v1/predict", openapi_extra=BODY_DOCS)
async def predict(request: Request,
                  explain: bool = Query(False, description="Include top SHAP drivers per student"),
                  top_k: int = Query(5, ge=1, le=10),
                  role: str = Depends(get_role)):
    """Accepts JSON ({"students": [...]}), a multipart CSV upload (field 'file'), or raw text/csv."""
    require_ready()
    df = await read_dataframe(request)
    results, _, inference_ms, _ = score(df, explain=explain, top_k=top_k)
    log.info("predict: %d rows, model inference %.2f ms", len(results), inference_ms)
    return {"n_students": len(results), "risk_model": RISK_MODEL,
            "inference_ms": round(inference_ms, 3), "results": results}


@app.post("/api/v1/audit", openapi_extra=BODY_DOCS)
async def audit(request: Request,
                top_n: int = Query(20, ge=1, le=500),
                format: str = Query("json", pattern="^(json|csv)$"),
                role: str = Depends(require_administrator)):
    """Cohort report: ranked high-risk list, tier distribution, heatmap data, global SHAP drivers."""
    require_ready()
    df = await read_dataframe(request)
    results, X, inference_ms, _ = score(df, explain=False)

    # Per-student drivers for the ranked list + cohort-level importance
    shap_all = state.explainer.shap_values(X)
    for i, r in enumerate(results):
        r["top_drivers"] = drivers_from(shap_all[i], 3)
    if len(X) > SHAP_MAX_ROWS:
        rng = np.random.default_rng(42)
        sample = shap_all[rng.choice(len(X), SHAP_MAX_ROWS, replace=False)]
    else:
        sample = shap_all
    mean_abs = np.abs(sample).mean(axis=0)
    mean_signed = sample.mean(axis=0)
    global_imp = [{"feature": state.feature_names[j], "mean_abs_shap": round(float(mean_abs[j]), 4),
                   "mean_shap": round(float(mean_signed[j]), 4)}
                  for j in np.argsort(-mean_abs)[:10]]

    ranked = sorted(results, key=lambda r: r["risk_score"], reverse=True)

    if format == "csv":
        rows = [{**{k: v for k, v in r.items() if k != "top_drivers"},
                 "top_drivers": "; ".join(f"{d['feature']} ({d['shap']:+.2f})" for d in r["top_drivers"])}
                for r in ranked]
        return Response(pd.DataFrame(rows).to_csv(index=False), media_type="text/csv",
                        headers={"Content-Disposition": "attachment; filename=cohort_risk_audit.csv"})

    rep = pd.DataFrame(results)
    risk_levels = ["Low", "Medium", "High"]
    grade_levels = list(reversed(state.tier_order))           # best -> worst
    heat = pd.crosstab(rep["predicted_grade_tier"], rep["risk_tier"]) \
             .reindex(index=grade_levels, columns=risk_levels, fill_value=0)
    return {
        "n_students": len(results),
        "inference_ms": round(inference_ms, 3),
        "summary": {
            "at_risk_count": int(rep["at_risk"].sum()),
            "at_risk_rate": round(float(rep["at_risk"].mean()), 4),
            "risk_tier_counts": {k: int((rep["risk_tier"] == k).sum()) for k in risk_levels},
            "mean_predicted_gpa": round(float(rep["predicted_gpa"].mean()), 2),
            "grade_tier_counts": {k: int((rep["predicted_grade_tier"] == k).sum()) for k in grade_levels},
        },
        "heatmap": {"rows": grade_levels, "cols": risk_levels, "values": heat.values.tolist()},
        "global_feature_importance": global_imp,
        "top_at_risk": ranked[:top_n],
    }


# --------------------------------------------------------------------------
# Website: serves web/index.html at "/" and its assets (e.g. the sample CSV) at /assets
# --------------------------------------------------------------------------
WEB_DIR = Path(__file__).resolve().parent.parent / "web"


@app.get("/", include_in_schema=False)
def home():
    index = WEB_DIR / "index.html"
    if index.exists():
        return FileResponse(index)
    return JSONResponse({"message": "Project 101 API. See /docs."})


if WEB_DIR.exists():
    app.mount("/assets", StaticFiles(directory=WEB_DIR), name="assets")
