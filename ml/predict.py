"""Reusable demand forecasting interface loading saved artifacts."""

from __future__ import annotations

from datetime import timedelta
import json
from pathlib import Path
import joblib
import numpy as np
import pandas as pd

from features import FEATURE_COLUMNS, build_feature_frame, load_xlsx_tables

MODELS_DIR = Path(__file__).resolve().parent / "models"
MODEL_PATH = MODELS_DIR / "demand_model.joblib"
META_PATH = MODELS_DIR / "metadata.json"


class ModelUnavailableError(RuntimeError):
    """Raised when trained ML artifacts are missing."""


class InvalidCatalogError(ValueError):
    """Raised when a requested product or category does not exist."""


class DemandForecaster:
    def __init__(self) -> None:
        if not MODEL_PATH.exists() or not META_PATH.exists():
            raise ModelUnavailableError("Trained model artifacts not found. Run `python ml/train.py` first.")
        self.model = joblib.load(MODEL_PATH)
        self.metadata = json.loads(META_PATH.read_text(encoding="utf-8"))
        self.catalog, self.demand = load_xlsx_tables()
        self.featured = build_feature_frame(self.catalog, self.demand)

    def get_metrics(self) -> dict:
        return self.metadata

    def forecast_product(self, catalog_record_id: str, horizon_days: int = 7) -> dict:
        if horizon_days < 1 or horizon_days > 14:
            raise ValueError("horizon_days must be between 1 and 14.")

        cat_rows = self.catalog[self.catalog["record_id"] == catalog_record_id]
        if cat_rows.empty:
            raise InvalidCatalogError(f"Unknown catalog product ID: {catalog_record_id}")
        cat = cat_rows.iloc[0]

        hist = self.featured[self.featured["catalog_record_id"] == catalog_record_id].sort_values("observation_date")
        if len(hist) < 7:
            raise ValueError(f"Insufficient historical observations for {catalog_record_id}.")

        recent_sales = list(hist["units_sold_synthetic"].astype(float).tail(7))
        last_row = hist.iloc[-1]
        last_date = pd.Timestamp(last_row["observation_date"])
        rmse = float(self.metadata["metrics"]["selected"]["rmse"])

        opening_stock = float(last_row["opening_stock_synthetic"])
        days_until_expiry = int(last_row["days_until_expiry_synthetic"])

        forecasts = []
        running_stock = opening_stock
        for step in range(1, horizon_days + 1):
            f_date = last_date + timedelta(days=step)
            dow = int(f_date.dayofweek)
            is_wknd = 1 if dow >= 5 else 0
            window = recent_sales[-7:]
            r_mean = float(np.mean(window))
            r_std = float(np.std(window, ddof=1)) if len(window) > 1 else 0.0
            stock_cover = running_stock / r_mean if r_mean > 0.01 else 0.0

            row_df = pd.DataFrame(
                [
                    {
                        "day_of_week": dow,
                        "is_weekend": is_wknd,
                        "lag_1": recent_sales[-1],
                        "lag_2": recent_sales[-2],
                        "lag_3": recent_sales[-3],
                        "lag_7": recent_sales[-7],
                        "rolling_mean_7": r_mean,
                        "rolling_std_7": r_std,
                        "illustrative_shelf_life_days": float(cat["illustrative_shelf_life_days"]),
                        "illustrative_unit_price_inr": float(cat["illustrative_unit_price_inr"]),
                        "opening_stock_synthetic": max(0.0, running_stock),
                        "days_until_expiry_synthetic": days_until_expiry - step,
                        "stock_cover_days": stock_cover,
                        "category": str(cat["category"]),
                    }
                ]
            )[FEATURE_COLUMNS]

            pred = max(0.0, float(self.model.predict(row_df)[0]))
            forecasts.append(
                {
                    "date": str(f_date.date()),
                    "predicted_demand": round(pred, 2),
                    "lower_bound": round(max(0.0, pred - rmse), 2),
                    "upper_bound": round(pred + rmse, 2),
                }
            )
            recent_sales.append(pred)
            running_stock = max(0.0, running_stock - pred)

        avg_pred = round(float(np.mean([f["predicted_demand"] for f in forecasts])), 2)
        hist_tail = [
            {
                "date": str(pd.Timestamp(r["observation_date"]).date()),
                "units_sold": round(float(r["units_sold_synthetic"]), 2),
            }
            for _, r in hist.tail(14).iterrows()
        ]
        hist_avg_7d = round(float(hist["units_sold_synthetic"].tail(7).mean()), 2)

        return {
            "catalog_record_id": str(cat["record_id"]),
            "product_name": str(cat["product_name"]),
            "category": str(cat["category"]),
            "unit": str(cat["unit"]),
            "horizon_days": horizon_days,
            "average_predicted_demand": avg_pred,
            "historical_7d_average": hist_avg_7d,
            "uncertainty_rmse": round(rmse, 2),
            "model_used": self.metadata["selected_model"],
            "explanation": (
                f"Forecast uses {self.metadata['selected_model']} trained on 60 synthetic days of {cat['product_name']}. "
                f"Recent 7-day average demand is {hist_avg_7d} {cat['unit']}/day vs. predicted {avg_pred} {cat['unit']}/day "
                f"(±{round(rmse, 2)} RMSE band)."
            ),
            "historical_recent": hist_tail,
            "forecast": forecasts,
            "disclaimer": self.metadata["disclaimer"],
        }

    def forecast_category(self, category: str, horizon_days: int = 7) -> dict:
        cat_prods = self.catalog[self.catalog["category"].str.lower() == category.strip().lower()]
        if cat_prods.empty:
            raise InvalidCatalogError(f"Unknown category: {category}")

        product_forecasts = [
            self.forecast_product(str(pid), horizon_days=horizon_days) for pid in cat_prods["record_id"]
        ]
        daily_totals: dict[str, float] = {}
        for pf in product_forecasts:
            for pt in pf["forecast"]:
                daily_totals[pt["date"]] = round(daily_totals.get(pt["date"], 0.0) + pt["predicted_demand"], 2)

        return {
            "category": str(cat_prods.iloc[0]["category"]),
            "product_count": len(product_forecasts),
            "horizon_days": horizon_days,
            "average_daily_category_demand": round(sum(daily_totals.values()) / horizon_days, 2),
            "daily_forecast": [{"date": d, "predicted_demand": v} for d, v in sorted(daily_totals.items())],
            "products": [
                {
                    "catalog_record_id": pf["catalog_record_id"],
                    "product_name": pf["product_name"],
                    "average_predicted_demand": pf["average_predicted_demand"],
                }
                for pf in product_forecasts
            ],
            "model_used": self.metadata["selected_model"],
            "disclaimer": self.metadata["disclaimer"],
        }
