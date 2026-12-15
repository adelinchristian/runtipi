import { expect, test, describe } from "bun:test";
import { appInfoSchema } from '@runtipi/common/schemas'
import { fromError } from 'zod-validation-error';
import { parse } from 'yaml'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { updateAppConfig } from '../scripts/update-config.js'

const getApps = async () => {
  const appsDir = await fs.promises.readdir(path.join(process.cwd(), 'apps'))

  const appDirs = appsDir.filter((app) => {
    const stat = fs.statSync(path.join(process.cwd(), 'apps', app))
    return stat.isDirectory()
  })

  return appDirs
};

const getFile = async (app: string, file: string) => {
  const filePath = path.join(process.cwd(), 'apps', app, file)
  try {
    const file = await fs.promises.readFile(filePath, 'utf-8')
    return file
  } catch (err) {
    return null
  }
}

describe("each app should have the required files", async () => {
  const apps = await getApps()

  for (const app of apps) {
    const files = ['config.json', 'docker-compose.yml', 'metadata/logo.jpg', 'metadata/description.md']

    for (const file of files) {
      test(`app ${app} should have ${file}`, async () => {
        const fileContent = await getFile(app, file)
        expect(fileContent).not.toBeNull()
      })
    }
  }
})

describe("each app should have a valid config.json", async () => {
  const apps = await getApps()

  for (const app of apps) {
    test(`app ${app} should have a valid config.json`, async () => {
      const fileContent = await getFile(app, 'config.json')
      const parsed = appInfoSchema.omit({ urn: true }).safeParse(JSON.parse(fileContent || '{}'))

      if (!parsed.success) {
        const validationError = fromError(parsed.error);
        console.error(`Error parsing config.json for app ${app}:`, validationError.toString());
      }

      expect(parsed.success).toBe(true)
    })
  }
})

test("OpenTubeX shares a 16-character companion key", async () => {
  const config = JSON.parse((await getFile("opentubex", "config.json")) || '{}')
  const compose = parse((await getFile("opentubex", "docker-compose.yml")) || '{}')
  const invidious = compose.services.invidious
  const companion = compose.services.companion
  const invidiousConfig = invidious.environment.find((entry: string) => entry.startsWith("INVIDIOUS_CONFIG=")).slice("INVIDIOUS_CONFIG=".length)
  const companionKey = companion.environment.find((entry: string) => entry.startsWith("SERVER_SECRET_KEY=")).slice("SERVER_SECRET_KEY=".length)
  const keyName = /^\$\{([A-Z0-9_]+)\}$/.exec(companionKey)?.[1]
  const field = config.form_fields.find((entry: { env_variable: string }) => entry.env_variable === keyName)

  expect(invidiousConfig).toContain(`invidious_companion_key: "${companionKey}"`)
  expect(field).toMatchObject({ type: "random", encoding: "hex", min: 16, max: 16 })
})

test("OpenTubeX Sync preserves its database and account secret", async () => {
  const config = JSON.parse((await getFile("opentubex-sync", "config.json")) || '{}')
  const compose = parse((await getFile("opentubex-sync", "docker-compose.yml")) || '{}')
  const service = compose.services["opentubex-sync"]
  const secret = config.form_fields.find((entry: { env_variable: string }) => entry.env_variable === "OPENTUBEX_SYNC_SECRET")
  const environment = Object.fromEntries(service.environment.map((entry: string) => {
    const separator = entry.indexOf("=")
    return [entry.slice(0, separator), entry.slice(separator + 1)]
  }))

  expect(secret).toMatchObject({ type: "random", encoding: "hex", min: 64 })
  expect(environment.SECRET_KEY).toBe(`\${${secret.env_variable}}`)
  expect(environment.USERNAME_SECRET).toBe(environment.SECRET_KEY)
  expect(environment.DATABASE_URL).toBe("./data/db.sqlite")
  expect(service.volumes).toContain("${APP_DATA_DIR}/data:/app/data")
  expect(await getFile("opentubex-sync", "data/.gitkeep")).not.toBeNull()
})

test("Tuliprox prepares persistent setup and data directories", async () => {
  const compose = parse((await getFile("tuliprox", "docker-compose.yml")) || '{}')
  const service = compose.services.tuliprox

  for (const directory of ["config", "data", "backup", "downloads", "cache"]) {
    expect(service.volumes).toContain(`\${APP_DATA_DIR}/data/${directory}:/app/${directory}`)
    expect(await getFile("tuliprox", `data/${directory}/.gitkeep`)).not.toBeNull()
  }
})

test("Stremio exposes its default GPU devices", async () => {
  const compose = parse((await getFile("stremio-server", "docker-compose.yml")) || '{}')
  expect(compose.services["stremio-server"].devices).toEqual([
    "/dev/dri/card0:/dev/dri/card0",
    "/dev/dri/renderD128:/dev/dri/renderD128"
  ])
})

test("App containers have unique names and main containers use the app ID", async () => {
  const names = new Set<string>()
  for (const app of await getApps()) {
    const compose = parse((await getFile(app, "docker-compose.yml")) || '{}')
    for (const service of Object.values(compose.services) as Array<{
      container_name?: string,
      "x-runtipi"?: { is_main?: boolean }
    }>) {
      expect(service.container_name).toBeString()
      expect(names.has(service.container_name!)).toBe(false)
      names.add(service.container_name!)
      if (service["x-runtipi"]?.is_main) {
        expect(service.container_name).toBe(app)
      }
    }
  }
})

test("Renovate updates app metadata only for the main image", async () => {
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "runtipi-renovate-"))
  try {
    const composePath = path.join(dir, "docker-compose.yml")
    const configPath = path.join(dir, "config.json")
    await fs.promises.writeFile(composePath, `
services:
  app:
    image: registry.example:5000/app:1.1
    x-runtipi:
      is_main: true
  db:
    image: postgres:18
`)
    await fs.promises.writeFile(configPath, JSON.stringify({ tipi_version: 2, version: "1.0", updated_at: 1 }))

    await updateAppConfig(composePath, "19", "postgres")
    expect(JSON.parse(await fs.promises.readFile(configPath, "utf8"))).toEqual({ tipi_version: 2, version: "1.0", updated_at: 1 })

    await updateAppConfig(composePath, "1.1", "registry.example:5000/app")
    expect(JSON.parse(await fs.promises.readFile(configPath, "utf8"))).toMatchObject({ tipi_version: 3, version: "1.1" })
    expect(await fs.promises.readFile(composePath, "utf8")).toContain("registry.example:5000/app:1.1 # 1.1")
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true })
  }
})

describe("each app should have a valid dynamic compose file", async () => {
  const apps = await getApps()

  for (const app of apps) {
    test(`app ${app} should have a valid docker-compose.yml`, async () => {
      const fileContent = await getFile(app, 'docker-compose.yml')
      expect(fileContent).not.toBeNull()
      const compose = parse(fileContent!)
      expect(compose["x-runtipi"]?.schema_version).toBe(2)
      expect(compose.services).toBeObject()
      const services = Object.values(compose.services) as Array<{
        image?: string,
        "x-runtipi"?: { is_main?: boolean }
      }>
      expect(services.length).toBeGreaterThan(0)
      for (const service of services) {
        expect(typeof service.image).toBe("string")
        expect(service.image).not.toBe("")
      }
      expect(services.filter((service) => service["x-runtipi"]?.is_main)).toHaveLength(1)
      expect(await getFile(app, 'docker-compose.json')).toBeNull()
    })
  }
});
