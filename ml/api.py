"""FastAPI service exposing ExpireSmart ML demand forecasts and evaluation metrics."""

from __future__ import annotations

from functools import lru_cache
import hmac
import os
from fastapi import Depends, FastAPI, Header, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from predict import DemandForecaster, InvalidCatalogError, ModelUnavailableError

app = FastAPI(title="ExpireSmart Synthetic Demand Forecasting API", version="1.1.0")

_raw_origins = os.getenv("ML_CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173")
ALLOWED_ORIGINS = [o.strip() for o in _raw_origins.split(",") if o.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization", "X-API-Key"],
)


def _require_api_key(
    x_api_key: str | None = Header(default=None),
    authorization: str | None = Header(default=None),
) -> None:
    expected = os.getenv("ML_API_KEY", "").strip()
    is_prod = os.getenv("ML_ENV", "development").strip().lower() == "production"

    if not expected:
        if is_prod:
            raise HTTPException(status_code=503, detail="ML_API_KEY is not configured on the server.")
        return

    bearer = ""
    if authorization and authorization.lower().startswith("bearer "):
        bearer = authorization[7:].strip()

    provided = (x_api_key or bearer or "").strip()
    if not provided or not hmac.compare_digest(provided, expected):
        raise HTTPException(status_code=401, detail="Invalid or missing ML API key.")


@lru_cache(maxsize=1)
def _cached_forecaster() -> DemandForecaster:
    return DemandForecaster()


def _get_forecaster() -> DemandForecaster:
    try:
        return _cached_forecaster()
    except ModelUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


class PredictRequest(BaseModel):
    catalog_record_id: str = Field(..., min_length=1, max_length=32)
    horizon_days: int = Field(default=7, ge=1, le=14)


@app.get("/health")
def health() -> dict:
    try:
        fc = _get_forecaster()
        meta = fc.get_metrics()
        return {
            "status": "ok",
            "model_loaded": True,
            "selected_model": meta["selected_model"],
            "trained_at_utc": meta["trained_at_utc"],
            "catalog_products": int(len(fc.catalog)),
            "demand_observations": int(len(fc.demand)),
        }
    except HTTPException as exc:
        return {"status": "unavailable", "model_loaded": False, "detail": exc.detail}


@app.get("/metrics", dependencies=[Depends(_require_api_key)])
def metrics() -> dict:
    fc = _get_forecaster()
    return fc.get_metrics()


@app.post("/predict", dependencies=[Depends(_require_api_key)])
def predict(req: PredictRequest) -> dict:
    fc = _get_forecaster()
    try:
        return fc.forecast_product(req.catalog_record_id, horizon_days=req.horizon_days)
    except InvalidCatalogError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/forecast/product/{catalog_id}", dependencies=[Depends(_require_api_key)])
def forecast_product(catalog_id: str, horizon_days: int = Query(default=7, ge=1, le=14)) -> dict:
    fc = _get_forecaster()
    try:
        return fc.forecast_product(catalog_id, horizon_days=horizon_days)
    except InvalidCatalogError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/forecast/category/{category}", dependencies=[Depends(_require_api_key)])
def forecast_category(category: str, horizon_days: int = Query(default=7, ge=1, le=14)) -> dict:
    fc = _get_forecaster()
    try:
        return fc.forecast_category(category, horizon_days=horizon_days)
    except InvalidCatalogError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
