const http = require("node:http");
const { host, port } = require("./config.cjs");
const { notFound, serverError, writeJson } = require("./http/respond.cjs");
const { handleApiRequest } = require("./routes/api.cjs");

function createConstellaServer() {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url || "/", `http://${host}:${port}`);
    const method = req.method || "GET";

    if (method === "OPTIONS") {
      writeJson(res, 204, {});
      return;
    }

    try {
      const handled = await handleApiRequest(req, res, url);
      if (!handled) {
        notFound(res);
      }
    } catch (error) {
      serverError(res, error);
    }
  });
}

function startServer() {
  const server = createConstellaServer();
  server.listen(port, host, () => {
    console.log(`Constella API running at http://${host}:${port}/api/health`);
  });
  return server;
}

if (require.main === module) {
  startServer();
}

module.exports = {
  createConstellaServer,
  startServer,
};
