import fs from "node:fs";
import path from "node:path";
import { runJobSync } from "../lib/job-ingestion/sync.mjs";

function loadEnvFile(filename = ".env") {
  const envPath = path.resolve(process.cwd(), filename);
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator < 1) continue;
    const key = line.slice(0, separator).trim();
    let value = line.slice(separator + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = value;
  }
}

function parseArgs(argv) {
  const options = { dryRun: false, sourceKeys: [] };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--dry-run") options.dryRun = true;
    else if (argument === "--source") {
      const value = argv[index + 1];
      if (!value || value.startsWith("--")) throw new Error("--source requires a source key.");
      options.sourceKeys.push(value);
      index += 1;
    }
    else if (argument.startsWith("--source=")) options.sourceKeys.push(argument.slice("--source=".length));
    else if (argument === "--config") {
      const value = argv[index + 1];
      if (!value || value.startsWith("--")) throw new Error("--config requires a path.");
      options.configPath = value;
      index += 1;
    }
    else if (argument.startsWith("--config=")) options.configPath = argument.slice("--config=".length);
    else if (argument === "--help" || argument === "-h") options.help = true;
    else throw new Error(`Unknown argument: ${argument}`);
  }
  if (options.sourceKeys.some((key) => !key)) throw new Error("--source requires a source key.");
  if (options.configPath === "") throw new Error("--config requires a path.");
  return options;
}

function printHelp() {
  console.log(`Usage: node scripts/sync-jobs.mjs [options]

Options:
  --dry-run              Fetch and normalize without writing to Supabase
  --source <source-key>  Run only one source (may be repeated)
  --config <path>        Use a different source configuration file
  -h, --help             Show this help`);
}

try {
  loadEnvFile();
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    printHelp();
  } else {
    const result = await runJobSync(options);
    console.log(JSON.stringify(result, null, 2));
    if (!result.ok) process.exitCode = 1;
  }
} catch (error) {
  console.error(`[job-sync] ${error?.message || error}`);
  process.exitCode = 1;
}
