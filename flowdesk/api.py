"""生产 ASGI 接口。同步数据库调用在线程池中运行。"""

import logging
from contextlib import asynccontextmanager
from pathlib import Path

import psycopg
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from starlette.concurrency import run_in_threadpool

from .bootstrap import initialize
from .database import connect
from .domain.workflow import Problem
from .files import MAX_BODY
from .service import dispatch

WEB = Path(__file__).resolve().parent.parent / "web_dist"


@asynccontextmanager
async def lifespan(app):
    if not (WEB / "index.html").is_file():
        raise RuntimeError("缺少 React 前端产物，请先在 frontend 下构建")
    await run_in_threadpool(initialize)
    yield


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)


@app.middleware("http")
async def response_headers(request: Request, call_next):
    result = await call_next(request)
    result.headers["Cache-Control"] = "no-store"
    result.headers["X-Content-Type-Options"] = "nosniff"
    result.headers["Referrer-Policy"] = "same-origin"
    result.headers["X-Frame-Options"] = "DENY"
    return result


@app.exception_handler(Problem)
async def problem(request, exc):
    return JSONResponse({"error": str(exc)}, status_code=exc.status)


@app.exception_handler(psycopg.Error)
async def storage_error(request, exc):
    logging.error("PostgreSQL request failed (%s)", exc.sqlstate)
    if isinstance(exc, (psycopg.IntegrityError, psycopg.errors.SerializationFailure)):
        return JSONResponse({"error": "数据已变化，请刷新后核对"}, status_code=409)
    return JSONResponse({"error": "存储暂时不可用，请稍后重试"}, status_code=503)


@app.get("/healthz")
def health():
    return {"status": "ok"}


@app.get("/readyz")
def ready():
    with connect() as db:
        if not db.execute("SELECT value FROM revision WHERE id=1").fetchone():
            raise Problem("工作区未就绪", 503)
    return {"status": "ready"}


@app.get("/api/{path:path}")
def query(path: str, request: Request):
    result = dispatch(connect, "/api/" + path, request.headers, request.query_params)
    if isinstance(result, tuple):
        payload, mime, headers = result
        return Response(payload, media_type=mime, headers=headers)
    return JSONResponse(result)


@app.post("/api/{path:path}")
async def command(path: str, request: Request):
    body = bytearray()
    async for part in request.stream():
        if len(body) + len(part) > MAX_BODY:
            raise Problem("请求内容过大，请减少单次上传文件数", 413)
        body.extend(part)
    return await run_in_threadpool(dispatch, connect, "/api/" + path, request.headers, body=body)


app.mount("/", StaticFiles(directory=WEB, html=True), name="web")
