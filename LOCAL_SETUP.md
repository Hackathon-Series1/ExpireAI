# ExpireSmart — Local Setup & Run Guide

This project runs **100% locally on Windows** while connecting to your Supabase project (`VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` in `.env`).

## Prerequisites
- **Node.js** (with `npm.cmd`)
- **Python 3.13** (with `pandas`, `numpy`, `scikit-learn`, `fastapi`, `uvicorn`, `joblib`)
- **`.env`** in the project root containing:
  - `VITE_SUPABASE_URL`
  - `VITE_SUPABASE_ANON_KEY`
  - `VITE_ML_API_URL=http://127.0.0.1:8000`

## One-Click Startup (Windows)

Double-click **`start-expiresmart.bat`** in the project root (or run `.\start-expiresmart.bat` in PowerShell).

The script will:
1. Verify Python ML dependencies (installing from `ml/requirements.txt` if needed) and verify `ml/models/demand_model.joblib` exists.
2. Verify `node_modules` exists.
3. Start the **FastAPI ML API** on `http://127.0.0.1:8000` (if port 8000 is free).
4. Start the **Vite React Frontend** on `http://localhost:5173/` (if port 5173 is free).

## Local URLs
- **ExpireSmart Web App**: http://localhost:5173/
- **ML Prediction API Health**: http://127.0.0.1:8000/health

## Stopping the Services
- Press `Ctrl+C` inside each of the two terminal windows (`ExpireSmart ML API` and `ExpireSmart Frontend`) or close those windows.

## Supabase Notes
- Your remote Supabase project hosts authentication, private user inventory tables, and the read-only synthetic reference tables (`product_catalog_reference`, `ml_daily_demand_synthetic`, `ml_demand_features_v`).
- **Edge Function (`rescue-assistant`)**: Note that a cloud-hosted Supabase Edge Function cannot reach `127.0.0.1` on your laptop for `get_product_forecast`. The **Demand & ML Insights** page in the frontend connects directly to `http://127.0.0.1:8000` in local development mode (`import.meta.env.DEV`).
