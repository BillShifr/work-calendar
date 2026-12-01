const timeoutMs = 8000;

export class OrionRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OrionRequestError";
  }
}

function readEnv(name: "ORION_API_BASE_URL" | "ORION_API_TOKEN") {
  return process.env[name] ?? "";
}

export function orionConfig() {
  const baseUrl = readEnv("ORION_API_BASE_URL").replace(/\/$/, "");
  const token = readEnv("ORION_API_TOKEN");
  if (!baseUrl || !token) return null;
  return { baseUrl, token };
}

export async function orionGet(path: string, search: URLSearchParams) {
  const config = orionConfig();
  if (!config) {
    throw new OrionRequestError("Служба проходов не настроена");
  }
  const url = new URL(path, `${config.baseUrl}/`);
  url.search = search.toString();
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${config.token}` },
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
  }).catch(() => {
    throw new OrionRequestError("Служба проходов не отвечает");
  });
  if (!response.ok) {
    throw new OrionRequestError("Служба проходов вернула ошибку");
  }
  return response.json() as Promise<unknown>;
}
