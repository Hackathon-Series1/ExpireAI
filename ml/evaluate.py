"""Evaluation metrics for demand forecasting (handling zero-demand rows safely)."""

from __future__ import annotations
import numpy as np


def compute_metrics(y_true: np.ndarray, y_pred: np.ndarray) -> dict[str, float | int | None]:
    y_true = np.asarray(y_true, dtype=float)
    y_pred = np.asarray(y_pred, dtype=float)

    mae = float(np.mean(np.abs(y_true - y_pred)))
    rmse = float(np.sqrt(np.mean((y_true - y_pred) ** 2)))

    nonzero_mask = y_true > 0
    nonzero_count = int(np.sum(nonzero_mask))
    if nonzero_count > 0:
        mape = float(np.mean(np.abs((y_true[nonzero_mask] - y_pred[nonzero_mask]) / y_true[nonzero_mask])) * 100.0)
    else:
        mape = None

    return {
        "mae": round(mae, 4),
        "rmse": round(rmse, 4),
        "mape_percent": round(mape, 2) if mape is not None else None,
        "mape_nonzero_count": nonzero_count,
        "total_eval_rows": int(len(y_true)),
    }
