# ExpireSmart Demand Forecasting Module (Synthetic Prototype)

This directory contains an isolated Python ML pipeline and FastAPI service trained on `ExpireSmart_synthetic_starter_dataset.xlsx` (`30` products × `60` synthetic days).

> **Disclaimer:** Predictions are experimental and trained on synthetic demonstration data. They should not be treated as verified real-world demand forecasts.

## Setup & Training

```powershell
pip install -r ml/requirements.txt
python ml/train.py
```

`train.py` performs a chronological 75%/25% train/test split per product, engineers lag/rolling/calendar/stock-cover features without leakage, compares `GradientBoostingRegressor` and `RandomForestRegressor` against a 7-day rolling mean baseline, and saves `ml/models/demand_model.joblib` + `ml/models/metadata.json`.

## Run Prediction API

```powershell
cd ml
uvicorn api:app --host 127.0.0.1 --port 8000
```

Endpoints:
- `GET /health`
- `GET /metrics`
- `POST /predict`
- `GET /forecast/product/{catalog_id}`
- `GET /forecast/category/{category}`
