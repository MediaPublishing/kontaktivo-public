FROM python:3.10-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    curl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install Maigret first (most constrained deps)
RUN pip install --no-cache-dir --upgrade pip
RUN pip install --no-cache-dir maigret==0.6.1

# Then web framework (allow pip to pick versions compatible with maigret's pins)
RUN pip install --no-cache-dir flask gunicorn

# App code
COPY app.py confidence.py ./

ENV PORT=8080
EXPOSE 8080

CMD exec gunicorn --bind :$PORT --workers 1 --threads 8 --timeout 120 app:app
