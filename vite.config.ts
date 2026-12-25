import { fileURLToPath, URL } from "node:url"
import fs from "node:fs"
import path from "node:path"
import react from "@vitejs/plugin-react"
import tailwindcss from "@tailwindcss/vite"
import { defineConfig } from "vite"

function loadEnvLocalIntoProcess() {
  const envPath = path.resolve(process.cwd(), ".env.local")
  if (!fs.existsSync(envPath)) return
  const content = fs.readFileSync(envPath, "utf8")
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith("#")) continue
    const idx = line.indexOf("=")
    if (idx <= 0) continue
    const key = line.slice(0, idx).trim()
    let val = line.slice(idx + 1).trim()
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1)
    }
    if (!(key in process.env)) {
      process.env[key] = val
    }
  }
}

function localApiPlugin() {
  return {
    name: "ob-mail-local-api",
    configureServer(server: import("vite").ViteDevServer) {
      loadEnvLocalIntoProcess()
      server.middlewares.use("/api", async (req, res, next) => {
        try {
          const { handleApiRequest } = await server.ssrLoadModule("/server/handler.ts")
          const rawUrl = req.url ?? "/"
          const pathname = rawUrl.split("?")[0] || "/"
          await handleApiRequest(req, res, pathname)
        } catch (err) {
          next(err)
        }
      })
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), localApiPlugin()],
  server: { host: "127.0.0.1", port: 5174 },
  preview: { host: "127.0.0.1", port: 4174 },
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
})
