export default function requestLogger(req, _res, next) {
  try {
    if (process.env.NODE_ENV === 'production') {
      console.info(`--> ${req.method} ${req.originalUrl}`);
      return next();
    }

    const safeBody = { ...req.body };
    if (safeBody && typeof safeBody === 'object' && 'password' in safeBody) {
      safeBody.password = '[REDACTED]';
    }
    console.info(`--> ${req.method} ${req.originalUrl} - body:`, safeBody);
  } catch (err) {
    console.error('Logger failed:', err && err.message);
  }
  next();
}
