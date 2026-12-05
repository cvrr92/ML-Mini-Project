"""
preprocessing.py - Data cleaning + feature pipeline for Project 101
(Predictive Student Analytics & Early Academic Intervention Engine)

What this module does
---------------------
1. Validates the CSV schema (used by the API/dashboard for uploaded files).
2. Cleans the data (duplicates, impossible values, missing targets).
3. Builds ONE scikit-learn ColumnTransformer:
      numeric     -> median imputation -> StandardScaler
      categorical -> most-frequent imputation -> OneHotEncoder
4. Splits the data BEFORE fitting the transformer (no data leakage).
5. Saves the fitted preprocessor with joblib so FastAPI reuses the exact same object.

Run from the command line:
    python preprocessing.py --data data/raw/student_analytics_dataset.csv

Class imbalance note: do NOT apply SMOTE here. Apply it (or class weights) only
on the training data inside your training script / imblearn Pipeline.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.impute import SimpleImputer
from sklearn.model_selection import train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler

# --------------------------------------------------------------------------
# 1. Schema definition
# --------------------------------------------------------------------------
ID_COL = "student_id_hash"

# Outcome columns. They must NEVER be used as input features (leakage).
TARGET_REG = "final_gpa"       # regression target
TARGET_TIER = "grade_tier"     # multi-class target (O, A, B, C, D, F)
TARGET_PASS = "pass_fail"      # binary target (Pass / Fail)
LEAKAGE_COLS = [TARGET_REG, TARGET_TIER, TARGET_PASS]

NUMERIC_FEATURES = [
    "age",
    "previous_sem_gpa",
    "attendance_pct",
    "study_hours_weekly",
    "lms_logins_weekly",
    "discussion_posts",
    "assignment_timeliness_ratio",
    "midterm_score",
    "sleep_hours",
]
CATEGORICAL_FEATURES = ["gender", "parent_education", "tutoring", "extracurricular"]
FEATURE_COLS = NUMERIC_FEATURES + CATEGORICAL_FEATURES

# Valid ranges, used for validation and for clipping obviously bad values.
VALID_RANGES = {
    "age": (15, 60),
    "previous_sem_gpa": (0, 10),
    "attendance_pct": (0, 100),
    "study_hours_weekly": (0, 100),
    "lms_logins_weekly": (0, 200),
    "discussion_posts": (0, 200),
    "assignment_timeliness_ratio": (0, 1),
    "midterm_score": (0, 100),
    "sleep_hours": (0, 24),
}

# Risk label: 1 = Fail ("at risk"), 0 = Pass. Positive class = the one we care about.
POSITIVE_LABEL = "Fail"
TIER_ORDER = ["F", "D", "C", "B", "A", "O"]  # worst -> best

RANDOM_STATE = 42


# --------------------------------------------------------------------------
# 2. Loading, validation and cleaning
# --------------------------------------------------------------------------
def validate_schema(df: pd.DataFrame, require_targets: bool = False) -> None:
    """Raise ValueError with a clear message if the DataFrame is not usable.

    require_targets=False is used for inference on uploaded CSVs (no outcome columns).
    """
    required = list(FEATURE_COLS)
    if require_targets:
        required += LEAKAGE_COLS
    missing = [c for c in required if c not in df.columns]
    if missing:
        raise ValueError(f"CSV is missing required columns: {missing}")

    # Numeric columns must actually be numeric (catches text in number columns).
    for col in NUMERIC_FEATURES:
        coerced = pd.to_numeric(df[col], errors="coerce")
        bad = coerced.isna() & df[col].notna()
        if bad.any():
            raise ValueError(
                f"Column '{col}' has {int(bad.sum())} non-numeric value(s), "
                f"first bad row index: {int(bad.idxmax())}"
            )


def sanitize_for_csv_injection(df: pd.DataFrame) -> pd.DataFrame:
    """Neutralise spreadsheet-formula injection in text cells (security requirement).

    Text cells starting with = + - @ are prefixed with an apostrophe.
    """
    df = df.copy()
    for col in df.columns:
        if pd.api.types.is_numeric_dtype(df[col]):
            continue
        df[col] = df[col].apply(
            lambda v: "'" + v if isinstance(v, str) and v[:1] in ("=", "+", "-", "@") else v
        )
    return df


def clean_data(df: pd.DataFrame, training: bool = True) -> pd.DataFrame:
    """Clean a raw DataFrame.

    training=True  : also drops duplicate rows and rows with a missing target.
    training=False : keeps every row (we must return a prediction for each upload).
    """
    df = df.copy()
    df = sanitize_for_csv_injection(df)

    # Force numeric dtype; anything unparsable becomes NaN and is imputed later.
    for col in NUMERIC_FEATURES:
        df[col] = pd.to_numeric(df[col], errors="coerce")

    # Clip impossible values into the valid range (e.g. attendance 120 -> 100).
    for col, (lo, hi) in VALID_RANGES.items():
        df[col] = df[col].clip(lower=lo, upper=hi)

    # Normalise text categories (strip spaces, consistent case).
    # (kept as plain object dtype with np.nan so scikit-learn imputers work on every pandas version)
    for col in CATEGORICAL_FEATURES:
        df[col] = df[col].astype(object).map(
            lambda v: v.strip().title() if isinstance(v, str) else np.nan
        )

    if training:
        df = df.drop_duplicates()
        df = df.dropna(subset=[TARGET_REG, TARGET_TIER, TARGET_PASS])
        df = df.reset_index(drop=True)
    return df


def load_data(path: str | Path) -> pd.DataFrame:
    df = pd.read_csv(path)
    validate_schema(df, require_targets=True)
    return clean_data(df, training=True)


# --------------------------------------------------------------------------
# 3. Targets
# --------------------------------------------------------------------------
def make_targets(df: pd.DataFrame) -> dict[str, pd.Series]:
    """Build model-ready targets from the raw outcome columns."""
    return {
        # Binary: 1 = Fail (at risk), 0 = Pass
        "at_risk": (df[TARGET_PASS] == POSITIVE_LABEL).astype(int),
        # Multi-class tier as ordered integers: F=0 ... O=5
        "tier": df[TARGET_TIER].map({t: i for i, t in enumerate(TIER_ORDER)}).astype(int),
        # Regression target
        "gpa": df[TARGET_REG].astype(float),
    }


# --------------------------------------------------------------------------
# 4. The preprocessing pipeline
# --------------------------------------------------------------------------
def build_preprocessor() -> ColumnTransformer:
    numeric_pipe = Pipeline(
        steps=[
            ("impute", SimpleImputer(strategy="median")),
            ("scale", StandardScaler()),
        ]
    )
    categorical_pipe = Pipeline(
        steps=[
            ("impute", SimpleImputer(strategy="most_frequent")),
            # handle_unknown='ignore' -> an unseen category at inference won't crash the API
            ("onehot", OneHotEncoder(handle_unknown="ignore", sparse_output=False)),
        ]
    )
    return ColumnTransformer(
        transformers=[
            ("num", numeric_pipe, NUMERIC_FEATURES),
            ("cat", categorical_pipe, CATEGORICAL_FEATURES),
        ],
        remainder="drop",  # drops ID and all target columns automatically
        verbose_feature_names_out=False,
    )


def get_feature_names(preprocessor: ColumnTransformer) -> list[str]:
    """Output column names after transformation (needed for SHAP plots)."""
    return list(preprocessor.get_feature_names_out())


# --------------------------------------------------------------------------
# 5. Splitting (BEFORE fitting the preprocessor)
# --------------------------------------------------------------------------
def split_data(df: pd.DataFrame, test_size: float = 0.15, val_size: float = 0.15):
    """Stratified train / validation / test split on the pass/fail label."""
    strat = df[TARGET_PASS]
    train_df, temp_df = train_test_split(
        df, test_size=test_size + val_size, stratify=strat, random_state=RANDOM_STATE
    )
    rel_test = test_size / (test_size + val_size)
    val_df, test_df = train_test_split(
        temp_df, test_size=rel_test, stratify=temp_df[TARGET_PASS], random_state=RANDOM_STATE
    )
    return train_df.reset_index(drop=True), val_df.reset_index(drop=True), test_df.reset_index(drop=True)


# --------------------------------------------------------------------------
# 6. Inference helper (used by FastAPI / Streamlit)
# --------------------------------------------------------------------------
def load_preprocessor(path: str | Path = "models/preprocessor.joblib") -> ColumnTransformer:
    return joblib.load(path)


def transform_new_data(df: pd.DataFrame, preprocessor: ColumnTransformer) -> np.ndarray:
    """Validate + clean + transform an uploaded CSV (no target columns needed)."""
    validate_schema(df, require_targets=False)
    df = clean_data(df, training=False)
    return preprocessor.transform(df[FEATURE_COLS]).astype(np.float32)


# --------------------------------------------------------------------------
# 7. Command-line entry point: run the whole pipeline once
# --------------------------------------------------------------------------
def run_pipeline(data_path: str, out_dir: str = "data/processed", model_dir: str = "models") -> None:
    out, mdl = Path(out_dir), Path(model_dir)
    out.mkdir(parents=True, exist_ok=True)
    mdl.mkdir(parents=True, exist_ok=True)

    raw = pd.read_csv(data_path)
    n_raw = len(raw)
    df = load_data(data_path)
    print(f"Loaded {n_raw} rows -> {len(df)} after cleaning")

    train_df, val_df, test_df = split_data(df)
    print(f"Split: train={len(train_df)}  val={len(val_df)}  test={len(test_df)}")

    # Fit the preprocessor on TRAIN ONLY, then apply to val and test.
    pre = build_preprocessor()
    X_train = pre.fit_transform(train_df[FEATURE_COLS]).astype(np.float32)
    X_val = pre.transform(val_df[FEATURE_COLS]).astype(np.float32)
    X_test = pre.transform(test_df[FEATURE_COLS]).astype(np.float32)
    feature_names = get_feature_names(pre)

    y_train, y_val, y_test = make_targets(train_df), make_targets(val_df), make_targets(test_df)

    # Save arrays for the training scripts.
    np.savez_compressed(
        out / "processed_data.npz",
        X_train=X_train, X_val=X_val, X_test=X_test,
        y_train_at_risk=y_train["at_risk"].values, y_val_at_risk=y_val["at_risk"].values,
        y_test_at_risk=y_test["at_risk"].values,
        y_train_tier=y_train["tier"].values, y_val_tier=y_val["tier"].values,
        y_test_tier=y_test["tier"].values,
        y_train_gpa=y_train["gpa"].values, y_val_gpa=y_val["gpa"].values,
        y_test_gpa=y_test["gpa"].values,
    )
    # Keep student IDs per split so the dashboard can map predictions back to students.
    for name, d in (("train", train_df), ("val", val_df), ("test", test_df)):
        d[[ID_COL]].to_csv(out / f"ids_{name}.csv", index=False)
        d.to_csv(out / f"{name}_clean.csv", index=False)

    joblib.dump(pre, mdl / "preprocessor.joblib")
    with open(mdl / "feature_names.json", "w") as f:
        json.dump(feature_names, f, indent=2)

    print(f"Feature matrix: {X_train.shape[1]} columns")
    print(f"At-risk rate  : train={y_train['at_risk'].mean():.3f}  "
          f"val={y_val['at_risk'].mean():.3f}  test={y_test['at_risk'].mean():.3f}")
    print(f"Saved preprocessor -> {mdl / 'preprocessor.joblib'}")
    print(f"Saved arrays       -> {out / 'processed_data.npz'}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Preprocess the student analytics dataset")
    parser.add_argument("--data", default="data/raw/student_analytics_dataset.csv")
    parser.add_argument("--out-dir", default="data/processed")
    parser.add_argument("--model-dir", default="models")
    args = parser.parse_args()
    run_pipeline(args.data, args.out_dir, args.model_dir)
