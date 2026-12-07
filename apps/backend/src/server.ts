import app from "./app.js";
import { env } from "./config/env.js";

const server = app.listen(env.PORT, () => {
  console.log("-----------------------------------");
  console.log("       TESTFORGE BACKEND");
  console.log("-----------------------------------");
  console.log(`Environment: ${env.NODE_ENV}`);
  console.log(`Port: ${env.PORT}`);
  console.log(`Server: http://localhost:${env.PORT}`);
  console.log("-----------------------------------");
});

process.on("SIGINT", () => {
  console.log("\nShutting down TestForge server...");

  server.close(() => {
    console.log("Server closed successfully.");
    process.exit(0);
  });
});

process.on("SIGTERM", () => {
  server.close(() => {
    process.exit(0);
  });
});