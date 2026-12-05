"""Run from the repo root:  pytest tests/ -v   (needs models/ with config.json)"""
import io
from pathlib import Path

import pandas as pd
import pytest
from fastapi.testclient import TestClient

from api.main import app

SAMPLE = Path(__file__).parent / "sample_students.csv"
ADMIN = {"X-Role": "administrator"}


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:        # runs the lifespan -> loads models once
        yield c


def csv_bytes(df):
    return df.to_csv(index=False).encode()


def test_health(client):
    r = client.get("/health")
    assert r.status_code == 200 and r.json()["status"] == "ok"


def test_schema_and_template(client):
    assert "attendance_pct" in client.get("/api/v1/schema").json()["numeric_features"]
    t = client.get("/api/v1/template")
    assert t.status_code == 200 and "student_id_hash" in t.text.splitlines()[0]


def test_predict_json_single(client):
    rec = {"student_id_hash": "abc", "age": 20, "previous_sem_gpa": 5.0, "attendance_pct": 55,
           "study_hours_weekly": 5, "lms_logins_weekly": 3, "discussion_posts": 1,
           "assignment_timeliness_ratio": 0.5, "midterm_score": 38, "sleep_hours": 5,
           "gender": "Male", "parent_education": "Bachelor", "tutoring": "No", "extracurricular": "No"}
    r = client.post("/api/v1/predict", json={"students": [rec]})
    assert r.status_code == 200, r.text
    out = r.json()["results"][0]
    assert out["student_id"] == "abc"
    assert 0 <= out["risk_score"] <= 1 and out["risk_tier"] in {"Low", "Medium", "High"}
    assert out["predicted_grade_tier"] in {"O", "A", "B", "C", "D", "F"}
    assert out["at_risk"] is True            # clearly weak profile


def test_predict_json_missing_fields_are_imputed(client):
    r = client.post("/api/v1/predict", json={"students": [{"attendance_pct": 90, "midterm_score": 80}]})
    assert r.status_code == 200 and r.json()["results"][0]["student_id"] == "row_0"


def test_predict_json_out_of_range_rejected(client):
    r = client.post("/api/v1/predict", json={"students": [{"attendance_pct": 150}]})
    assert r.status_code == 422


def test_predict_csv_upload_and_explain(client):
    with open(SAMPLE, "rb") as f:
        r = client.post("/api/v1/predict?explain=true&top_k=3",
                        files={"file": ("students.csv", f, "text/csv")})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["n_students"] == 30
    assert len(body["results"][0]["top_drivers"]) == 3
    assert body["inference_ms"] < 50           # project latency target


def test_predict_raw_text_csv(client):
    r = client.post("/api/v1/predict", content=SAMPLE.read_bytes(), headers={"Content-Type": "text/csv"})
    assert r.status_code == 200 and r.json()["n_students"] == 30


def test_missing_column_is_422(client):
    df = pd.read_csv(SAMPLE).drop(columns=["attendance_pct"])
    r = client.post("/api/v1/predict", files={"file": ("s.csv", csv_bytes(df), "text/csv")})
    assert r.status_code == 422 and "attendance_pct" in r.json()["detail"]


def test_text_in_numeric_column_is_422(client):
    df = pd.read_csv(SAMPLE).astype({"midterm_score": object})
    df.loc[0, "midterm_score"] = "abc"
    r = client.post("/api/v1/predict", files={"file": ("s.csv", csv_bytes(df), "text/csv")})
    assert r.status_code == 422


def test_malformed_files(client):
    assert client.post("/api/v1/predict", files={"file": ("s.csv", b"", "text/csv")}).status_code == 400
    assert client.post("/api/v1/predict", files={"file": ("s.csv", b"\xff\xfe\x00bad", "text/csv")}).status_code in (400, 422)
    assert client.post("/api/v1/predict", content=b"{not json", headers={"Content-Type": "application/json"}).status_code == 400
    assert client.post("/api/v1/predict", content=b"x", headers={"Content-Type": "text/plain"}).status_code == 415


def test_oversized_upload_rejected(client, monkeypatch):
    import api.main as m
    monkeypatch.setattr(m, "MAX_UPLOAD_BYTES", 1000)
    r = client.post("/api/v1/predict", files={"file": ("s.csv", SAMPLE.read_bytes(), "text/csv")})
    assert r.status_code == 413


def test_csv_injection_is_neutralised(client):
    df = pd.read_csv(SAMPLE).head(2)
    df.loc[0, "student_id_hash"] = "=HYPERLINK(\"http://evil\")"
    r = client.post("/api/v1/predict", files={"file": ("s.csv", csv_bytes(df), "text/csv")})
    assert r.status_code == 200
    assert r.json()["results"][0]["student_id"].startswith("'=")


def test_audit_requires_administrator(client):
    with open(SAMPLE, "rb") as f:
        assert client.post("/api/v1/audit", files={"file": ("s.csv", f, "text/csv")}).status_code == 403
    with open(SAMPLE, "rb") as f:
        r = client.post("/api/v1/audit", headers={"X-Role": "hacker"}, files={"file": ("s.csv", f, "text/csv")})
    assert r.status_code == 403


def test_audit_json_report(client):
    with open(SAMPLE, "rb") as f:
        r = client.post("/api/v1/audit?top_n=5", headers=ADMIN, files={"file": ("s.csv", f, "text/csv")})
    assert r.status_code == 200, r.text
    b = r.json()
    assert b["n_students"] == 30 and len(b["top_at_risk"]) == 5
    scores = [s["risk_score"] for s in b["top_at_risk"]]
    assert scores == sorted(scores, reverse=True)
    assert sum(sum(row) for row in b["heatmap"]["values"]) == 30
    assert len(b["global_feature_importance"]) == 10


def test_audit_csv_export(client):
    with open(SAMPLE, "rb") as f:
        r = client.post("/api/v1/audit?format=csv", headers=ADMIN, files={"file": ("s.csv", f, "text/csv")})
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/csv")
    out = pd.read_csv(io.StringIO(r.text))
    assert len(out) == 30 and out["risk_score"].is_monotonic_decreasing
