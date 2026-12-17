import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import http from "node:http"
import {
  triggerDownload,
  getDownloadStatus,
} from "../lib/dockerTrigger.js"
import { writeFileSync, unlinkSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const GAMES_FILE = join(tmpdir(), "games_to_download.json")

function writeGamesFile(appids: number[]) {
  writeFileSync(GAMES_FILE, JSON.stringify(appids), "utf-8")
}

function removeGamesFile() {
  try {
    unlinkSync(GAMES_FILE)
  } catch {
    // ignore
  }
}

type CapturedRequest = {
  socketPath?: string
  path?: string
  method?: string
  body?: string
}

type MockResponse = {
  status: number
  body?: unknown
}

type MockDockerOptions = {
  responses: MockResponse[]
  error?: Error
}

/**
 * Mock http.request so the Docker Engine API calls can be asserted without a
 * real Unix socket. Each captured request consumes the next queued response;
 * if `error` is set the request fails with that error instead.
 */
function mockDockerRequest(options: MockDockerOptions) {
  const captured: CapturedRequest[] = []
  let callIndex = 0

  const spy = vi
    .spyOn(http, "request")
    .mockImplementation(((reqOptions: any, callback?: any) => {
      const request: any = {
        errorHandler: null as ((error: Error) => void) | null,
        on(event: string, handler: (arg: any) => void) {
          if (event === "error") {
            request.errorHandler = handler
          }
          return request
        },
        end(body?: string) {
          captured.push({
            socketPath: reqOptions.socketPath,
            path: reqOptions.path,
            method: reqOptions.method,
            body,
          })

          if (options.error) {
            request.errorHandler?.(options.error)
            return request
          }

          const response = options.responses[Math.min(callIndex, options.responses.length - 1)]
          callIndex += 1

          const payload =
            response?.body !== undefined ? JSON.stringify(response.body) : ""

          const res = {
            statusCode: response?.status ?? 200,
            on(event: string, handler: (arg: any) => void) {
              if (event === "data") {
                handler(Buffer.from(payload, "utf-8"))
              } else if (event === "end") {
                handler()
              }
              return res
            },
          }

          callback?.(res)
          return request
        },
      }
      return request
    }) as any)

  return { captured, spy }
}

describe("triggerDownload", () => {
  const originalEnv = { ...process.env }

  beforeEach(() => {
    process.env.DOCKER_SOCKET = "/var/run/docker.sock"
    removeGamesFile()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    Object.keys(process.env).forEach((key) => {
      if (!(key in originalEnv)) {
        delete process.env[key]
      }
    })
    Object.assign(process.env, originalEnv)
    removeGamesFile()
  })

  it("should return failure when appids is empty", async () => {
    const { captured } = mockDockerRequest({ responses: [] })

    const result = await triggerDownload([])
    expect(result.success).toBe(false)
    expect(result.message).toBe("No AppIDs provided")
    expect(result.appids).toEqual([])
    expect(captured).toHaveLength(0)
  })

  it("should send requests over the Docker Unix socket", async () => {
    const { captured } = mockDockerRequest({
      responses: [
        { status: 204 },
        { status: 201, body: { Id: "abc123" } },
        { status: 200 },
      ],
    })

    await triggerDownload([730])

    expect(captured.length).toBeGreaterThan(0)
    for (const request of captured) {
      expect(request.socketPath).toBe("/var/run/docker.sock")
    }
  })

  it("should force-remove the container via DELETE with force=true", async () => {
    const { captured } = mockDockerRequest({
      responses: [
        { status: 404 },
        { status: 201, body: { Id: "abc123" } },
        { status: 200 },
      ],
    })

    await triggerDownload([730])

    expect(captured[0].method).toBe("DELETE")
    expect(captured[0].path).toBe("/containers/qstratus_steamcmd?force=true")
  })

  it("should create the container with an explicit name", async () => {
    const { captured } = mockDockerRequest({
      responses: [
        { status: 204 },
        { status: 201, body: { Id: "abc123" } },
        { status: 200 },
      ],
    })

    await triggerDownload([730])

    const createRequest = captured.find((request) =>
      request.path?.startsWith("/containers/create"),
    )
    expect(createRequest).toBeDefined()
    expect(createRequest?.method).toBe("POST")
    expect(createRequest?.path).toBe("/containers/create?name=qstratus_steamcmd")
  })

  it("should return failure when Docker API fails to create container", async () => {
    mockDockerRequest({
      responses: [
        { status: 404 },
        { status: 500, body: { message: "Docker error" } },
      ],
    })

    const result = await triggerDownload([730])
    expect(result.success).toBe(false)
    expect(result.message).toContain("Failed to create download container")
    expect(result.appids).toEqual([730])
  })

  it("should return failure when Docker API fails to start container", async () => {
    mockDockerRequest({
      responses: [
        { status: 404 },
        { status: 201, body: { Id: "abc123" } },
        { status: 500 },
      ],
    })

    const result = await triggerDownload([730, 440])
    expect(result.success).toBe(false)
    expect(result.message).toBe("Failed to start download container")
    expect(result.appids).toEqual([730, 440])
  })

  it("should return success when container is created and started", async () => {
    mockDockerRequest({
      responses: [
        { status: 204 },
        { status: 201, body: { Id: "abc123" } },
        { status: 200 },
      ],
    })

    const result = await triggerDownload([730])
    expect(result.success).toBe(true)
    expect(result.message).toBe("Download started")
    expect(result.appids).toEqual([730])
  })

  it("should pass Steam credentials as environment variables", async () => {
    process.env.STEAM_USER = "testuser"
    process.env.STEAM_PASSWORD = "testpass"

    const { captured } = mockDockerRequest({
      responses: [
        { status: 204 },
        { status: 201, body: { Id: "abc123" } },
        { status: 200 },
      ],
    })

    await triggerDownload([730])

    const createRequest = captured.find((request) =>
      request.path?.startsWith("/containers/create"),
    )
    const createBody = JSON.parse(createRequest!.body!)
    expect(createBody.Env).toContain("STEAM_USER=testuser")
    expect(createBody.Env).toContain("STEAM_PASSWORD=testpass")
  })

  it("should use empty credentials when not set", async () => {
    process.env.STEAM_USER = ""
    process.env.STEAM_PASSWORD = ""

    const { captured } = mockDockerRequest({
      responses: [
        { status: 204 },
        { status: 201, body: { Id: "abc123" } },
        { status: 200 },
      ],
    })

    await triggerDownload([730])

    const createRequest = captured.find((request) =>
      request.path?.startsWith("/containers/create"),
    )
    const createBody = JSON.parse(createRequest!.body!)
    const steamEnv = createBody.Env.filter((e: string) => e.startsWith("STEAM_"))
    expect(steamEnv).toEqual(["STEAM_USER=", "STEAM_PASSWORD="])
  })

  it("should include GAMES env variable with appids", async () => {
    const { captured } = mockDockerRequest({
      responses: [
        { status: 204 },
        { status: 201, body: { Id: "abc123" } },
        { status: 200 },
      ],
    })

    await triggerDownload([730, 440, 570])

    const createRequest = captured.find((request) =>
      request.path?.startsWith("/containers/create"),
    )
    const createBody = JSON.parse(createRequest!.body!)
    expect(createBody.Env).toContain("GAMES=[730,440,570]")
  })

  it("should set Binds with the default shared volume", async () => {
    const { captured } = mockDockerRequest({
      responses: [
        { status: 204 },
        { status: 201, body: { Id: "abc123" } },
        { status: 200 },
      ],
    })

    await triggerDownload([730])

    const createRequest = captured.find((request) =>
      request.path?.startsWith("/containers/create"),
    )
    const createBody = JSON.parse(createRequest!.body!)
    expect(createBody.HostConfig.Binds).toContain("deploy_steam_data:/data/steam")
  })

  it("should bind Steam auth volumes so SteamCMD sessions persist", async () => {
    const { captured } = mockDockerRequest({
      responses: [
        { status: 204 },
        { status: 201, body: { Id: "abc123" } },
        { status: 200 },
      ],
    })

    await triggerDownload([730])

    const createRequest = captured.find((request) =>
      request.path?.startsWith("/containers/create"),
    )
    const createBody = JSON.parse(createRequest!.body!)
    expect(createBody.HostConfig.Binds).toContain("deploy_steam_auth:/root/.steam")
    expect(createBody.HostConfig.Binds).toContain(
      "deploy_steam_auth_local:/root/.local/share/Steam",
    )
  })

  it("should honor STEAM_AUTH_VOLUME and STEAM_AUTH_LOCAL_VOLUME overrides", async () => {
    process.env.STEAM_AUTH_VOLUME = "my_auth_vol"
    process.env.STEAM_AUTH_LOCAL_VOLUME = "my_auth_local"

    const { captured } = mockDockerRequest({
      responses: [
        { status: 204 },
        { status: 201, body: { Id: "abc123" } },
        { status: 200 },
      ],
    })

    await triggerDownload([730])

    const createRequest = captured.find((request) =>
      request.path?.startsWith("/containers/create"),
    )
    const createBody = JSON.parse(createRequest!.body!)
    expect(createBody.HostConfig.Binds).toContain("my_auth_vol:/root/.steam")
    expect(createBody.HostConfig.Binds).toContain(
      "my_auth_local:/root/.local/share/Steam",
    )
  })

  it("should prefer per-call Steam credentials over env fallbacks", async () => {
    process.env.STEAM_USER = "envuser"
    process.env.STEAM_PASSWORD = "envpass"

    const { captured } = mockDockerRequest({
      responses: [
        { status: 204 },
        { status: 201, body: { Id: "abc123" } },
        { status: 200 },
      ],
    })

    await triggerDownload([730], {
      steamUser: "peruser",
      steamPassword: "perpass",
    })

    const createRequest = captured.find((request) =>
      request.path?.startsWith("/containers/create"),
    )
    const createBody = JSON.parse(createRequest!.body!)
    expect(createBody.Env).toContain("STEAM_USER=peruser")
    expect(createBody.Env).toContain("STEAM_PASSWORD=perpass")
  })

  it("should add STEAM_GUARD_CODE env when a guard code is provided", async () => {
    const { captured } = mockDockerRequest({
      responses: [
        { status: 204 },
        { status: 201, body: { Id: "abc123" } },
        { status: 200 },
      ],
    })

    await triggerDownload([730], { steamGuardCode: "AB1CD" })

    const createRequest = captured.find((request) =>
      request.path?.startsWith("/containers/create"),
    )
    const createBody = JSON.parse(createRequest!.body!)
    expect(createBody.Env).toContain("STEAM_GUARD_CODE=AB1CD")
  })

  it("should not add STEAM_GUARD_CODE when no guard code is provided", async () => {
    const { captured } = mockDockerRequest({
      responses: [
        { status: 204 },
        { status: 201, body: { Id: "abc123" } },
        { status: 200 },
      ],
    })

    await triggerDownload([730])

    const createRequest = captured.find((request) =>
      request.path?.startsWith("/containers/create"),
    )
    const createBody = JSON.parse(createRequest!.body!)
    expect(createBody.Env.some((e: string) => e.startsWith("STEAM_GUARD_CODE"))).toBe(
      false,
    )
  })

  it("should use STEAM_DATA_VOLUME for Binds when set", async () => {
    process.env.STEAM_DATA_VOLUME = "custom_steam_volume"

    const { captured } = mockDockerRequest({
      responses: [
        { status: 204 },
        { status: 201, body: { Id: "abc123" } },
        { status: 200 },
      ],
    })

    await triggerDownload([730])

    const createRequest = captured.find((request) =>
      request.path?.startsWith("/containers/create"),
    )
    const createBody = JSON.parse(createRequest!.body!)
    expect(createBody.HostConfig.Binds).toContain("custom_steam_volume:/data/steam")
  })

  it("should use the default steamcmd image", async () => {
    const { captured } = mockDockerRequest({
      responses: [
        { status: 204 },
        { status: 201, body: { Id: "abc123" } },
        { status: 200 },
      ],
    })

    await triggerDownload([730])

    const createRequest = captured.find((request) =>
      request.path?.startsWith("/containers/create"),
    )
    const createBody = JSON.parse(createRequest!.body!)
    expect(createBody.Image).toBe("deploy-steamcmd")
  })

  it("should use STEAMCMD_IMAGE when set", async () => {
    process.env.STEAMCMD_IMAGE = "my-steamcmd:latest"

    const { captured } = mockDockerRequest({
      responses: [
        { status: 204 },
        { status: 201, body: { Id: "abc123" } },
        { status: 200 },
      ],
    })

    await triggerDownload([730])

    const createRequest = captured.find((request) =>
      request.path?.startsWith("/containers/create"),
    )
    const createBody = JSON.parse(createRequest!.body!)
    expect(createBody.Image).toBe("my-steamcmd:latest")
  })

  it("should handle network errors gracefully", async () => {
    mockDockerRequest({ responses: [], error: new Error("ECONNREFUSED") })

    const result = await triggerDownload([730])
    expect(result.success).toBe(false)
    expect(result.message).toBe("Failed to trigger download")
    expect(result.appids).toEqual([730])
  })
})

describe("getDownloadStatus", () => {
  const originalEnv = { ...process.env }

  beforeEach(() => {
    removeGamesFile()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    Object.keys(process.env).forEach((key) => {
      if (!(key in originalEnv)) {
        delete process.env[key]
      }
    })
    Object.assign(process.env, originalEnv)
    removeGamesFile()
  })

  it("should return idle status when no games are queued", async () => {
    mockDockerRequest({ responses: [{ status: 404 }] })
    const status = await getDownloadStatus()
    expect(status.downloading).toBe(false)
    expect(status.appids).toEqual([])
    expect(status.completed).toEqual([])
    expect(status.failed).toEqual([])
    expect(status.progress).toBe(0)
  })

  it("should inspect the container by name", async () => {
    writeGamesFile([730])
    const { captured } = mockDockerRequest({
      responses: [
        { status: 200, body: { State: { Status: "running" } } },
        { status: 200, body: "" },
      ],
    })

    await getDownloadStatus()

    expect(captured).toHaveLength(2)
    expect(captured[0].path).toBe("/containers/qstratus_steamcmd/json")
    expect(captured[0].socketPath).toBe("/var/run/docker.sock")
    expect(captured[1].path).toContain("/containers/qstratus_steamcmd/logs")
  })

  it("should return idle when container does not exist", async () => {
    writeGamesFile([730])
    mockDockerRequest({ responses: [{ status: 404 }] })

    const status = await getDownloadStatus()
    expect(status.downloading).toBe(false)
    expect(status.appids).toEqual([730])
    expect(status.progress).toBe(0)
  })

  it("should return running status when container is running", async () => {
    writeGamesFile([730, 440])
    mockDockerRequest({
      responses: [
        { status: 200, body: { State: { Status: "running" } } },
      ],
    })

    const status = await getDownloadStatus()
    expect(status.downloading).toBe(true)
    expect(status.appids).toEqual([730, 440])
  })

  it("should return completed status when container exited", async () => {
    writeGamesFile([730])
    mockDockerRequest({
      responses: [
        { status: 200, body: { State: { Status: "exited", Error: "" } } },
      ],
    })

    const status = await getDownloadStatus()
    expect(status.downloading).toBe(false)
    expect(status.progress).toBe(100)
  })

  it("should include error message when container has error", async () => {
    writeGamesFile([730])
    mockDockerRequest({
      responses: [
        { status: 200, body: { State: { Status: "dead", Error: "OOM killed" } } },
      ],
    })

    const status = await getDownloadStatus()
    expect(status.downloading).toBe(false)
    expect(status.error).toBe("OOM killed")
  })

  it("should return dead status when container is dead", async () => {
    writeGamesFile([730])
    mockDockerRequest({
      responses: [
        { status: 200, body: { State: { Status: "dead" } } },
      ],
    })

    const status = await getDownloadStatus()
    expect(status.downloading).toBe(false)
    expect(status.progress).toBe(100)
  })

  it("should calculate progress based on completed games", async () => {
    writeGamesFile([730, 440, 570])
    mockDockerRequest({
      responses: [
        { status: 200, body: { State: { Status: "running" } } },
      ],
    })

    const status = await getDownloadStatus()
    expect(status.downloading).toBe(true)
    expect(status.appids).toEqual([730, 440, 570])
  })
})