FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app
COPY requirements.txt ./
RUN python -m pip install --no-cache-dir --disable-pip-version-check -r requirements.txt \
    && groupadd --gid 10001 flowdesk \
    && useradd --uid 10001 --gid 10001 --no-create-home --shell /usr/sbin/nologin flowdesk

COPY flowdesk/ ./flowdesk/
COPY server.py ./
COPY web_dist/ ./web_dist/
RUN test -s web_dist/index.html && test -s web_dist/assets/app.js

USER 10001:10001
EXPOSE 8765
HEALTHCHECK --interval=10s --timeout=4s --start-period=20s --retries=5 \
    CMD ["python", "-c", "from urllib.request import urlopen; urlopen('http://127.0.0.1:8765/readyz', timeout=3).close()"]
CMD ["python", "server.py", "--host", "0.0.0.0", "--port", "8765"]
