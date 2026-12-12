"""Chronological training script for ExpireSmart synthetic demand forecasting."""

from __future__ import annotations

from datetime import datetime, timezone
import json
from pathlib import Path
import joblib
import numpy as np
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import GradientBoostingRegressor, RandomForestRegressor
from sklearn.impute import SimpleImputer
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder

from evaluate import compute_metrics
from features import (
    CATEGORICAL_FEATURES,
    FEATURE_COLUMNS,
    NUMERIC_FEATURES,
    build_feature_frame,
    load_xlsx_tables,
)

MODELS_DIR = Path(__file__).resolve().parent / "models"


def train_and_save() -> dict:
    catalog, demand = load_xlsx_tables()
    df = build_feature_frame(catalog, demand)

    # Drop the first 7 days per product where lag_7 is NaN so all models see identical complete rows
    df_model = df.dropna(subset=["lag_7"]).copy()

    unique_dates = sorted(df_model["observation_date"].unique())
    split_idx = max(1, int(len(unique_dates) * 0.75))
    split_date = unique_dates[split_idx - 1]

    train_df = df_model[df_model["observation_date"] <= split_date].copy()
    test_df = df_model[df_model["observation_date"] > split_date].copy()

    X_train = train_df[FEATURE_COLUMNS]
    y_train = train_df["units_sold_synthetic"].to_numpy(dtype=float)
    X_test = test_df[FEATURE_COLUMNS]
    y_test = test_df["units_sold_synthetic"].to_numpy(dtype=float)

    # Baseline: 7-day rolling mean
    baseline_pred = np.maximum(0.0, test_df["rolling_mean_7"].to_numpy(dtype=float))
    baseline_metrics = compute_metrics(y_test, baseline_pred)

    preprocessor = ColumnTransformer(
        transformers=[
            ("num", SimpleImputer(strategy="median"), NUMERIC_FEATURES),
            ("cat", OneHotEncoder(handle_unknown="ignore"), CATEGORICAL_FEATURES),
        ]
    )

    candidates = {
        "GradientBoostingRegressor": GradientBoostingRegressor(
            n_estimators=180,
            learning_rate=0.06,
            max_depth=3,
            random_state=42,
        ),
        "RandomForestRegressor": RandomForestRegressor(
            n_estimators=200,
            max_depth=10,
            min_samples_leaf=3,
            random_state=42,
            n_jobs=-1,
        ),
    }

    results: dict[str, dict] = {}
    best_name = ""
    best_pipeline = None
    best_rmse = float("inf")

    for name, estimator in candidates.items():
        pipe = Pipeline([("prep", preprocessor), ("model", estimator)])
        pipe.fit(X_train, y_train)
        preds = np.maximum(0.0, pipe.predict(X_test))
        metrics = compute_metrics(y_test, preds)
        results[name] = metrics
        if float(metrics["rmse"]) < best_rmse:
            best_rmse = float(metrics["rmse"])
            best_name = name
            best_pipeline = pipe

    MODELS_DIR.mkdir(parents=True, exist_ok=True)
    model_path = MODELS_DIR / "demand_model.joblib"
    meta_path = MODELS_DIR / "metadata.json"

    joblib.dump(best_pipeline, model_path)

    metadata = {
        "selected_model": best_name,
        "trained_at_utc": datetime.now(timezone.utc).isoformat(),
        "data_source": "ExpireSmart_synthetic_starter_dataset.xlsx (synthetic_demo)",
        "split_strategy": "chronological (75% train / 25% test by observation_date)",
        "train_rows": int(len(train_df)),
        "test_rows": int(len(test_df)),
        "train_date_range": [str(train_df["observation_date"].min().date()), str(train_df["observation_date"].max().date())],
        "test_date_range": [str(test_df["observation_date"].min().date()), str(test_df["observation_date"].max().date())],
        "feature_columns": FEATURE_COLUMNS,
        "metrics": {
            "selected": results[best_name],
            "baseline_rolling_7d": baseline_metrics,
            "all_candidates": results,
        },
        "disclaimer": "Experimental prototype trained on synthetic demonstration data. Not verified for real-world demand forecasting.",
    }
    meta_path.write_text(json.dumps(metadata, indent=2), encoding="utf-8")
    return metadata


if __name__ == "__main__":
    meta = train_and_save()
    print(json.dumps(meta, indent=2))
