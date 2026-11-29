// JSON error responses + 404 handler. No stack traces leak to clients.
function errorHandler(err, req, res, next) { // eslint-disable-line no-unused-vars
  // eslint-disable-next-line no-console
  console.error(err);
  const status = err.status || 500;
  res.status(status).json({
    error: status >= 500 ? 'Internal Server Error' : err.name || 'Error',
    message: status >= 500 ? 'Something went wrong. Please try again.' : err.message,
  });
}

function notFound(req, res) {
  res.status(404).json({ error: 'Not Found', message: `No route matches ${req.method} ${req.originalUrl}` });
}

module.exports = { errorHandler, notFound };
