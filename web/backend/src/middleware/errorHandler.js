// JSON error responses + 404 handler. Returns clear English diagnostics
// without leaking stack traces.
function describeError(err) {
  const code = err && err.code ? String(err.code) : null;
  const raw = err && err.message ? String(err.message) : 'Unexpected server error.';
  if (code === 'ER_BAD_FIELD_ERROR') {
    return {
      message: `Database schema mismatch (${raw}). Run database migrations or redeploy backend.`,
      hint: 'A column expected by the API is missing in the database. Run npm run migrate.',
    };
  }
  if (code === 'ER_NO_SUCH_TABLE') {
    return {
      message: `Missing database table (${raw}). Run database migrations.`,
      hint: 'A required table does not exist in the database. Run npm run migrate.',
    };
  }
  if (code === 'ER_DUP_ENTRY') {
    return {
      message: `Duplicate record conflict: ${raw}`,
      hint: 'A record with the same unique ID or key already exists.',
    };
  }
  if (code === 'ER_NO_REFERENCED_ROW_2' || code === 'ER_ROW_IS_REFERENCED_2') {
    return {
      message: `Related record constraint error: ${raw}`,
      hint: 'A linked record (patient, test, vendor, or case) is missing or still referenced.',
    };
  }
  if (code === 'ECONNREFUSED' || code === 'PROTOCOL_CONNECTION_LOST' || code === 'ETIMEDOUT') {
    return {
      message: `Database connection error (${code}): ${raw}`,
      hint: 'Check database host, SSL settings, and network connectivity.',
    };
  }
  return {
    message: raw,
    hint: null,
  };
}

function errorHandler(err, req, res, next) { // eslint-disable-line no-unused-vars
  // eslint-disable-next-line no-console
  console.error(err);
  const status = err.status || 500;
  const { message, hint } = describeError(err);
  res.status(status).json({
    error: status >= 500 ? 'Internal Server Error' : err.name || 'Error',
    message: status >= 500 ? message : err.message,
    diagnostic: {
      endpoint: `${req.method} ${req.originalUrl}`,
      status,
      code: err.code || null,
      detail: message,
      hint,
    },
  });
}

function notFound(req, res) {
  res.status(404).json({ error: 'Not Found', message: `No route matches ${req.method} ${req.originalUrl}` });
}

module.exports = { errorHandler, notFound };
