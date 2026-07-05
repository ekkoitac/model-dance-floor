import OpenAI from "openai";

export const AGNES_BASE_URL =
  process.env.AGNES_BASE_URL?.replace(/\/+$/, "") ??
  "https://apihub.agnes-ai.com/v1";
export const AGNES_API_ORIGIN = new URL(AGNES_BASE_URL).origin;

export const AGNES_MODELS = {
  chat: "agnes-2.0-flash",
  imageText: "agnes-image-2.1-flash",
  imageEdit: "agnes-image-2.0-flash",
  video: "agnes-video-v2.0",
} as const;

export const VIDEO_FRAME_OPTIONS = [81, 121, 161, 241] as const;

export class AgnesConfigError extends Error {
  constructor() {
    super("缺少 AGNES_API_KEY。请在 .env 中配置 Agnes API Key。");
    this.name = "AgnesConfigError";
  }
}

export class AgnesApiError extends Error {
  constructor(
    message: string,
    public readonly status = 502,
  ) {
    super(message);
    this.name = "AgnesApiError";
  }
}

export function getAgnesApiKey() {
  const apiKey = process.env.AGNES_API_KEY?.trim();

  if (!apiKey) {
    throw new AgnesConfigError();
  }

  return apiKey;
}

export function getAgnesClient() {
  return new OpenAI({
    apiKey: getAgnesApiKey(),
    baseURL: AGNES_BASE_URL,
  });
}

export function isAllowedVideoFrameCount(value: number) {
  return VIDEO_FRAME_OPTIONS.some((option) => option === value);
}

export async function agnesFetch<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const url = toAgnesUrl(path);
  const requestInit: RequestInit = {
    ...init,
    headers: {
      Authorization: `Bearer ${getAgnesApiKey()}`,
      "Content-Type": "application/json",
      ...init.headers,
    },
    cache: "no-store",
  };

  const response = await fetchWithRetry(url, requestInit);
  const payload = await readJsonSafely(response);

  if (!response.ok) {
    throw new AgnesApiError(
      `Agnes API 返回 HTTP ${response.status}：${extractAgnesError(
        payload,
        response.status,
      )}`,
      response.status >= 400 && response.status < 500 ? response.status : 502,
    );
  }

  return payload as T;
}

export function toRouteError(error: unknown) {
  if (error instanceof AgnesConfigError) {
    return {
      status: 500,
      body: { error: error.message },
    };
  }

  if (error instanceof AgnesApiError) {
    return {
      status: error.status,
      body: { error: error.message },
    };
  }

  if (error instanceof Error) {
    return {
      status: 502,
      body: { error: error.message },
    };
  }

  return {
    status: 500,
    body: { error: "请求 Agnes API 时发生未知错误。" },
  };
}

async function fetchWithRetry(url: string, init: RequestInit) {
  const method = init.method ?? "GET";
  const maxAttempts = method === "GET" ? 5 : 3;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await fetch(url, init);
    } catch (error) {
      if (attempt === maxAttempts) {
        throw new AgnesApiError(
          `Agnes API 网络请求失败（${method} ${url}）：${formatFetchError(
            error,
          )}`,
          503,
        );
      }

      await delay(500 * 2 ** (attempt - 1));
    }
  }

  throw new AgnesApiError("Agnes API 网络请求失败。");
}

function toAgnesUrl(path: string) {
  if (/^https?:\/\//i.test(path)) {
    return path;
  }

  if (path.startsWith("/agnesapi") || path.startsWith("/v1/")) {
    return `${AGNES_API_ORIGIN}${path}`;
  }

  return path.startsWith("/")
    ? `${AGNES_BASE_URL}${path}`
    : `${AGNES_BASE_URL}/${path}`;
}

function delay(ms: number) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function readJsonSafely(response: Response) {
  const text = await response.text();

  if (!text) {
    return null;
  }

  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

function extractAgnesError(payload: unknown, status: number) {
  if (typeof payload === "string" && payload.trim()) {
    return payload;
  }

  if (isRecord(payload)) {
    const error = payload.error;

    if (typeof error === "string") {
      return error;
    }

    if (isRecord(error) && typeof error.message === "string") {
      return error.message;
    }

    if (typeof payload.message === "string") {
      return payload.message;
    }
  }

  return `Agnes API 返回 HTTP ${status}。`;
}

function formatFetchError(error: unknown) {
  if (!(error instanceof Error)) {
    return "fetch failed";
  }

  const parts = [error.message];
  const cause = error.cause;

  if (isRecord(cause)) {
    const code = cause.code;
    const message = cause.message;

    if (typeof code === "string") {
      parts.push(code);
    }

    if (typeof message === "string" && message !== error.message) {
      parts.push(message);
    }
  }

  return parts.filter(Boolean).join("；");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
