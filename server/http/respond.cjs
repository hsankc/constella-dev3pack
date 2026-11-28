function writeJson(res, status, body) {
  res.writeHead(status, {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-Constella-Client, Authorization",
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });

  if (status === 204) {
    res.end();
    return;
  }

  res.end(JSON.stringify(body));
}

function notFound(res) {
  writeJson(res, 404, {
    error: {
      code: "NOT_FOUND",
      message: "Constella API endpoint not found.",
      recoveryAction: "Check the backend route contract.",
    },
  });
}

function badRequest(res, message, recoveryAction = "Check request body and retry.") {
  writeJson(res, 400, {
    error: {
      code: "BAD_REQUEST",
      message,
      recoveryAction,
    },
  });
}

function forbidden(res, message, recoveryAction = "Use an allowlisted agent action.") {
  writeJson(res, 403, {
    error: {
      code: "FORBIDDEN",
      message,
      recoveryAction,
    },
  });
}

function serverError(res, error) {
  writeJson(res, 500, {
    error: {
      code: "CONSTELLA_API_ERROR",
      message: error instanceof Error ? error.message : "Unknown backend API error.",
      recoveryAction: "Restart npm run api and retry the demo action.",
    },
  });
}

module.exports = {
  badRequest,
  forbidden,
  notFound,
  serverError,
  writeJson,
};
