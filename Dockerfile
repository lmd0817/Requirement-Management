FROM python:3.11-slim

WORKDIR /app

COPY *.py ./
COPY web ./web
COPY web_dist ./web_dist

RUN mkdir -p /app/data /app/data/backups /app/data/uploads

EXPOSE 8765

VOLUME ["/app/data"]

CMD ["python", "server.py", "--host", "0.0.0.0", "--port", "8765", "--db", "/app/data/prototype.sqlite"]
