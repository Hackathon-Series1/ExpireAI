"""Generate an idempotent SQL seed file from ExpireSmart_synthetic_starter_dataset.xlsx."""

from pathlib import Path
import re
import zipfile
import xml.etree.ElementTree as ET

NS = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
XLSX_PATH = Path("ExpireSmart_synthetic_starter_dataset.xlsx")
OUT_PATH = Path("supabase/seed_synthetic_starter.sql")


def col_ref_to_idx(ref: str) -> int:
    letters = re.match(r"^([A-Z]+)", ref)
    if not letters:
        return 0
    idx = 0
    for ch in letters.group(1):
        idx = idx * 26 + (ord(ch) - ord("A") + 1)
    return idx - 1


def read_xlsx_sheets(path: Path) -> dict[str, list[dict[str, str]]]:
    with zipfile.ZipFile(path) as z:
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

        sheets: dict[str, list[dict[str, str]]] = {}
        for s in wb.findall(".//m:sheet", NS):
            name = s.attrib["name"]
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
                    idx = col_ref_to_idx(c.attrib.get("r", "A1")) if c.attrib.get("r") else (max_idx + 1)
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

            if not raw_rows:
                sheets[name] = []
                continue

            headers = [h.strip() for h in raw_rows[0]]
            records: list[dict[str, str]] = []
            for vals in raw_rows[1:]:
                if not any(v.strip() for v in vals):
                    continue
                rec = {headers[i]: (vals[i].strip() if i < len(vals) else "") for i in range(len(headers))}
                records.append(rec)
            sheets[name] = records

        return sheets


def sql_str(val: str | None) -> str:
    if val is None or val == "":
        return "NULL"
    return "'" + val.replace("'", "''") + "'"


def sql_num(val: str | None) -> str:
    if val is None or val == "":
        return "NULL"
    return str(val)


def main() -> None:
    if not XLSX_PATH.exists():
        raise FileNotFoundError(f"Dataset not found: {XLSX_PATH}")

    sheets = read_xlsx_sheets(XLSX_PATH)
    catalog = sheets.get("Product_Catalog", [])
    demand = sheets.get("Daily_Demand", [])

    if not catalog or not demand:
        raise ValueError("Expected non-empty Product_Catalog and Daily_Demand sheets.")

    lines: list[str] = [
        "-- Idempotent seed generated from ExpireSmart_synthetic_starter_dataset.xlsx",
        f"-- Product_Catalog rows: {len(catalog)} | Daily_Demand rows: {len(demand)}",
        "BEGIN;",
        "",
        "INSERT INTO public.product_catalog_reference (",
        "  record_id, category, product_name, unit, illustrative_shelf_life_days,",
        "  storage_guidance, illustrative_average_daily_sales, illustrative_stock_quantity,",
        "  illustrative_unit_price_inr, illustrative_days_until_expiry,",
        "  applicable_account_types, data_type, source_note",
        ") VALUES",
    ]

    cat_tuples = []
    for r in catalog:
        cat_tuples.append(
            "  ("
            + ", ".join([
                sql_str(r.get("record_id")),
                sql_str(r.get("category")),
                sql_str(r.get("product_name")),
                sql_str(r.get("unit")),
                sql_num(r.get("illustrative_shelf_life_days")),
                sql_str(r.get("storage_guidance")),
                sql_num(r.get("illustrative_average_daily_sales")),
                sql_num(r.get("illustrative_stock_quantity")),
                sql_num(r.get("illustrative_unit_price_inr")),
                sql_num(r.get("illustrative_days_until_expiry")),
                sql_str(r.get("applicable_account_types")),
                sql_str(r.get("data_type") or "synthetic_demo"),
                sql_str(r.get("source_note")),
            ])
            + ")"
        )
    lines.append(",\n".join(cat_tuples))
    lines.extend([
        "ON CONFLICT (record_id) DO UPDATE SET",
        "  category = EXCLUDED.category,",
        "  product_name = EXCLUDED.product_name,",
        "  unit = EXCLUDED.unit,",
        "  illustrative_shelf_life_days = EXCLUDED.illustrative_shelf_life_days,",
        "  storage_guidance = EXCLUDED.storage_guidance,",
        "  illustrative_average_daily_sales = EXCLUDED.illustrative_average_daily_sales,",
        "  illustrative_stock_quantity = EXCLUDED.illustrative_stock_quantity,",
        "  illustrative_unit_price_inr = EXCLUDED.illustrative_unit_price_inr,",
        "  illustrative_days_until_expiry = EXCLUDED.illustrative_days_until_expiry,",
        "  applicable_account_types = EXCLUDED.applicable_account_types,",
        "  data_type = EXCLUDED.data_type,",
        "  source_note = EXCLUDED.source_note;",
        "",
    ])

    # Chunk Daily_Demand inserts in batches of 300 for clean SQL Editor execution
    chunk_size = 300
    for start in range(0, len(demand), chunk_size):
        chunk = demand[start : start + chunk_size]
        lines.extend([
            "INSERT INTO public.ml_daily_demand_synthetic (",
            "  record_id, observation_date, catalog_record_id, product_name, category,",
            "  units_sold_synthetic, opening_stock_synthetic, days_until_expiry_synthetic,",
            "  data_type, source_note",
            ") VALUES",
        ])
        dem_tuples = []
        for r in chunk:
            dem_tuples.append(
                "  ("
                + ", ".join([
                    sql_str(r.get("record_id")),
                    sql_str(r.get("date")),
                    sql_str(r.get("product_id")),
                    sql_str(r.get("product_name")),
                    sql_str(r.get("category")),
                    sql_num(r.get("units_sold_synthetic")),
                    sql_num(r.get("opening_stock_synthetic")),
                    sql_num(r.get("days_until_expiry_synthetic")),
                    sql_str(r.get("data_type") or "synthetic_demo"),
                    sql_str(r.get("source_note")),
                ])
                + ")"
            )
        lines.append(",\n".join(dem_tuples))
        lines.extend([
            "ON CONFLICT (record_id) DO UPDATE SET",
            "  observation_date = EXCLUDED.observation_date,",
            "  catalog_record_id = EXCLUDED.catalog_record_id,",
            "  product_name = EXCLUDED.product_name,",
            "  category = EXCLUDED.category,",
            "  units_sold_synthetic = EXCLUDED.units_sold_synthetic,",
            "  opening_stock_synthetic = EXCLUDED.opening_stock_synthetic,",
            "  days_until_expiry_synthetic = EXCLUDED.days_until_expiry_synthetic,",
            "  data_type = EXCLUDED.data_type,",
            "  source_note = EXCLUDED.source_note;",
            "",
        ])

    lines.append("COMMIT;")
    OUT_PATH.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"Generated {OUT_PATH} with {len(catalog)} catalog rows and {len(demand)} daily demand rows.")


if __name__ == "__main__":
    main()
