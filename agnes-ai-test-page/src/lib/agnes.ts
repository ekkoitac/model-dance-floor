import OpenAI from "openai";

export const AGNES_BASE_URL =
  process.env.AGNES_BASE_URL ?? "https://apihub.agnes-ai.com/v1";

export const AGNES_MODELS = {
  chat: "agnes-2.0-flash",
  imageText: "agnes-image-2.1-flash",
  imageEdit: "agnes-image-2.0-flash",
  video: "agnes-video-v2.0",
} as const;

export const VIDEO_FRAME_OPTIONS = [81, 121, 161, 241] as const;

export class AgnesConfigError extends Error {
  constructor() {
    super("缺少 AGNES_API_KEY。请在 .env.local 中配置 Agnes API Key。");
    this.name = "AgnesConfigError";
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
  const response = await fetch(`${AGNES_BASE_URL}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${getAgnesApiKey()}`,
      "Content-Type": "application/json",
      ...init.headers,
    },
    cache: "no-store",
  });

  const payload = await readJsonSafely(response);

  if (!response.ok) {
    throw new Error(extractAgnesError(payload, response.status));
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
