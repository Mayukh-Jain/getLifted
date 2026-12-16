import { spawn } from "node:child_process";
import path from "node:path";
import process from "node:process";

const rootDir = process.cwd();
const apiDir = path.join(rootDir, "api");
const webDir = path.join(rootDir, "web");
const isWindows = process.platform === "win32";

const apiProc = spawn(
  "python",
  ["-m", "uvicorn", "app.main:app", "--reload", "--port", "8000"],
  {
    cwd: apiDir,
    stdio: "inherit",
  }
);

const webProc = spawn(
  isWindows ? "npm.cmd" : "npm",
  ["run", "dev"],
  {
    cwd: webDir,
    stdio: "inherit",
    shell: isWindows,
  }
);

const children = [apiProc, webProc];
let shuttingDown = false;

function shutdown(exitCode = 0) {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  for (const child of children) {
    if (!child.killed) {
      child.kill("SIGTERM");
    }
  }
  process.exit(exitCode);
}

for (const child of children) {
  child.on("exit", (code) => {
    if (!shuttingDown) {
      shutdown(code ?? 0);
    }
  });
}

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));
