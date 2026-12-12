"""Feature engineering and dataset loading for ExpireSmart demand forecasting."""

from __future__ import annotations

from pathlib import Path
import re
import zipfile
import xml.etree.ElementTree as ET
import numpy as np
import pandas as pd

NS = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
DEFAULT_XLSX = Path(__file__).resolve().parent.parent / "ExpireSmart_synthetic_starter_dataset.xlsx"

NUMERIC_FEATURES = [
    "day_of_week",
    "is_weekend",
    "lag_1",
    "lag_2",
    "lag_3",
    "lag_7",
    "rolling_mean_7",
    "rolling_std_7",
    "illustrative_shelf_life_days",
    "illustrative_unit_price_inr",
    "opening_stock_synthetic",
    "days_until_expiry_synthetic",
    "stock_cover_days",
]
CATEGORICAL_FEATURES = ["category"]
FEATURE_COLUMNS = NUMERIC_FEATURES + CATEGORICAL_FEATURES


def _col_ref_to_idx(ref: str) -> int:
    m = re.match(r"^([A-Z]+)", ref)
    if not m:
        return 0
    idx = 0
    for ch in m.group(1):
        idx = idx * 26 + (ord(ch) - ord("A") + 1)
    return idx - 1


def load_xlsx_tables(xlsx_path: Path = DEFAULT_XLSX) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Load Product_Catalog and Daily_Demand sheets from the starter Excel file."""
    if not xlsx_path.exists():
        raise FileNotFoundError(f"Dataset not found at {xlsx_path}")

    with zipfile.ZipFile(xlsx_path) as z:
        shared: list[str] = []
        if "xl/sharedStrings.xml" in z.namelist():
            root = ET.fromstring(z.read("xl/sharedStrings.xml"))
            for si in root.findall("m:si", NS):
                shared.append(
                    "".join(
                        t.text or ""
                        for t in si.iter("{http://schemas.openxmlformats.org/spreadsheetml/2006/main}t")
                    )
                )

        wb = ET.fromstring(z.read("xl/workbook.xml"))
        rels = ET.fromstring(z.read("xl/_rels/workbook.xml.rels"))
        rid_to_target = {rel.attrib["Id"]: rel.attrib["Target"].lstrip("/") for rel in rels}

        parsed: dict[str, pd.DataFrame] = {}
        for s in wb.findall(".//m:sheet", NS):
            name = s.attrib["name"]
            if name not in ("Product_Catalog", "Daily_Demand"):
                continue
            rid = s.attrib["{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"]
            target = rid_to_target[rid]
            if not target.startswith("xl/"):
                target = "xl/" + target

            ws = ET.fromstring(z.read(target))
            raw_rows: list[list[str]] = []
            for r in ws.findall(".//m:sheetData/m:row", NS):
                row_map: dict[int, str] = {}
                max_idx = -1
                for c in r.findall("m:c", NS):
                    idx = _col_ref_to_idx(c.attrib.get("r", "A1")) if c.attrib.get("r") else (max_idx + 1)
                    max_idx = max(max_idx, idx)
                    t = c.attrib.get("t")
                    v = c.find("m:v", NS)
                    if v is None:
                        is_el = c.find("m:is", NS)
                        val = (
                            "".join(
                                x.text or ""
                                for x in is_el.iter("{http://schemas.openxmlformats.org/spreadsheetml/2006/main}t")
                            )
                            if is_el is not None
                            else ""
                        )
                    elif t == "s":
                        val = shared[int(v.text or "0")]
                    else:
                        val = v.text or ""
                    row_map[idx] = val
                if max_idx >= 0:
                    raw_rows.append([row_map.get(i, "") for i in range(max_idx + 1)])

            headers = [h.strip() for h in raw_rows[0]]
            records = []
            for vals in raw_rows[1:]:
                if not any(v.strip() for v in vals):
                    continue
                records.append({headers[i]: (vals[i].strip() if i < len(vals) else "") for i in range(len(headers))})
            parsed[name] = pd.DataFrame(records)

    catalog = parsed["Product_Catalog"].copy()
    demand = parsed["Daily_Demand"].copy()

    for col in [
        "illustrative_shelf_life_days",
        "illustrative_average_daily_sales",
        "illustrative_stock_quantity",
        "illustrative_unit_price_inr",
        "illustrative_days_until_expiry",
    ]:
        catalog[col] = pd.to_numeric(catalog[col], errors="coerce")

    demand["observation_date"] = pd.to_datetime(demand["date"])
    demand["catalog_record_id"] = demand["product_id"]
    for col in ["units_sold_synthetic", "opening_stock_synthetic", "days_until_expiry_synthetic"]:
        demand[col] = pd.to_numeric(demand[col], errors="coerce")

    return catalog, demand


def build_feature_frame(catalog: pd.DataFrame, demand: pd.DataFrame) -> pd.DataFrame:
    """Create leakage-free lag/rolling features sorted chronologically per product."""
    merged = demand.merge(
        catalog[
            [
                "record_id",
                "unit",
                "illustrative_shelf_life_days",
                "illustrative_unit_price_inr",
                "illustrative_average_daily_sales",
            ]
        ],
        left_on="catalog_record_id",
        right_on="record_id",
        suffixes=("", "_cat"),
        how="left",
    )
    merged = merged.sort_values(["catalog_record_id", "observation_date"]).reset_index(drop=True)

    merged["day_of_week"] = merged["observation_date"].dt.dayofweek.astype(int)
    merged["is_weekend"] = (merged["day_of_week"] >= 5).astype(int)

    grp = merged.groupby("catalog_record_id")["units_sold_synthetic"]
    merged["lag_1"] = grp.shift(1)
    merged["lag_2"] = grp.shift(2)
    merged["lag_3"] = grp.shift(3)
    merged["lag_7"] = grp.shift(7)
    merged["rolling_mean_7"] = grp.transform(lambda s: s.shift(1).rolling(7, min_periods=1).mean())
    merged["rolling_std_7"] = grp.transform(lambda s: s.shift(1).rolling(7, min_periods=1).std()).fillna(0.0)

    merged["stock_cover_days"] = np.where(
        merged["rolling_mean_7"] > 0.01,
        merged["opening_stock_synthetic"] / merged["rolling_mean_7"],
        0.0,
    )

    return merged
