FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    FINPILOT_CA_HOST=0.0.0.0 \
    FINPILOT_CA_PORT=8000

WORKDIR /app

COPY nidhish/requirements.txt /app/nidhish/requirements.txt
RUN pip install --no-cache-dir -r /app/nidhish/requirements.txt

COPY nidhish /app/nidhish

RUN groupadd --system finpilot \
    && useradd --system --gid finpilot --home /app finpilot \
    && mkdir -p /app/nidhish/data \
    && chown -R finpilot:finpilot /app

USER finpilot

EXPOSE 8000

CMD ["sh", "-c", "exec uvicorn nidhish.run_server:app --host 0.0.0.0 --port ${PORT:-8000} --proxy-headers"]
