export default function requestLogger(req, _res, next) {
  try {
    const routeGroup = req.path.split('/').slice(0, 3).join('/') || '/';
    console.info(`--> ${req.method} ${routeGroup}`);
  } catch (err) {
    console.error('Logger failed:', err && err.message);
  }
  next();
}
