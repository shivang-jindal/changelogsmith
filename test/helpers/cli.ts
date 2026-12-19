import { execFile } from "node:child_process";
import { join } from "node:path";

export const CLI_PATH = join(import.meta.dirname, "..", "..", "src", "cli.ts");

export interface CliResult {
  code: number;
  stdout: string;
  stderr: string;
}

export function runCli(args: readonly string[], cwd: string): Promise<CliResult> {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [CLI_PATH, ...args],
      { cwd, windowsHide: true },
      (error, stdout, stderr) => {
        let code = 0;
        if (error) {
          const raw = (error as { code?: unknown }).code;
          code = typeof raw === "number" ? raw : 1;
        }
        resolve({ code, stdout, stderr });
      },
    );
  });
}
