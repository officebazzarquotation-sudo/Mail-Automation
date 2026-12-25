import { URL } from "node:url"
import type { IncomingMessage, ServerResponse } from "node:http"
import { handleApiRequest } from "./handler"

export default async function handler(request: IncomingMessage, response: ServerResponse) {
  const parsed = new URL(request.url ?? "/api/index", "https://localhost")
  const routed = parsed.searchParams.get("path")
  const path = routed
    ? routed.startsWith("/")
      ? routed
      : `/${routed}`
    : parsed.pathname.replace(/^\/api(?:\/index)?(?=\/|$)/, "") || "/"

  await handleApiRequest(request, response, path)
}
