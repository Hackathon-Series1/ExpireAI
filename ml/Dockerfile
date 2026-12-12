FROM python:3.13-slim

WORKDIR /app

COPY ml/requirements.txt /app/ml/requirements.txt
RUN pip install --no-cache-dir -r /app/ml/requirements.txt

COPY ExpireSmart_synthetic_starter_dataset.xlsx /app/ExpireSmart_synthetic_starter_dataset.xlsx
COPY ml/ /app/ml/

RUN python /app/ml/train.py

WORKDIR /app/ml
EXPOSE 8000

CMD ["sh", "-c", "uvicorn api:app --host 0.0.0.0 --port ${PORT:-8000}"]
