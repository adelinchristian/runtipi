import path from "node:path";
import fs from "node:fs/promises";
import { isScalar, parseDocument } from "yaml";

type AppConfig = {
  tipi_version: number;
  version: string;
  updated_at: number;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export async function updateAppConfig(packageFile: string, newVersion: string, depName: string) {
  const document = parseDocument(await fs.readFile(packageFile, "utf8"));
  if (document.errors.length > 0) {
    throw new Error(`Invalid YAML in ${packageFile}: ${document.errors.join(", ")}`);
  }
  const compose: unknown = document.toJS();
  if (!isRecord(compose) || !isRecord(compose.services)) {
    throw new Error(`Invalid services in ${packageFile}`);
  }

  const mainServices = Object.entries(compose.services).filter(([, service]) =>
    isRecord(service) && isRecord(service["x-runtipi"]) && service["x-runtipi"].is_main === true
  );
  const [mainName, main] = mainServices[0] ?? [];
  if (mainServices.length !== 1 || !isRecord(main) || typeof main.image !== "string") {
    throw new Error(`Expected one main service with an image in ${packageFile}`);
  }

  const imageName = main.image.replace(/@.*$/, "").replace(/:[^/:]+$/, "");
  if (imageName !== depName) {
    console.log(`Skipping app version update for auxiliary image ${depName}`);
    return;
  }

  const configPath = path.join(path.dirname(packageFile), "config.json");
  const config: AppConfig = JSON.parse(await fs.readFile(configPath, "utf8"));
  if (!Number.isInteger(config.tipi_version)) {
    throw new Error(`Invalid tipi_version in ${configPath}`);
  }
  const image = document.getIn(["services", mainName, "image"], true);
  if (!isScalar(image)) {
    throw new Error(`Invalid main service image in ${packageFile}`);
  }
  image.comment = ` ${newVersion}`;
  config.tipi_version += 1;
  config.version = newVersion;
  config.updated_at = Date.now();
  await fs.writeFile(packageFile, document.toString());
  await fs.writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`);
}

if (import.meta.main) {
  const [, , packageFile, newVersion, depName] = process.argv;
  if (!packageFile || !newVersion || !depName) {
    throw new Error("Usage: bun update-config.ts <packageFile> <newVersion> <depName>");
  }
  await updateAppConfig(packageFile, newVersion, depName);
}
