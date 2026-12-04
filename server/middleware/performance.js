function nowMs() {
  return Number(process.hrtime.bigint()) / 1e6;
}

export default function performanceMiddleware(req, res, next) {
  const startedAt = nowMs();
  res.once('finish', () => {
    const durationMs = Math.round((nowMs() - startedAt) * 100) / 100;
    const routeGroup = req.path.split('/').slice(0, 3).join('/') || '/';
    console.info(`[perf] request method=${req.method} path=${routeGroup} status=${res.statusCode} duration_ms=${durationMs}`);
  });
  next();
}
