import { AGNES_MODELS, agnesFetch, toRouteError } from "@/lib/agnes";
import {
  HistoryStatus,
  updateVideoGenerationHistorySafely,
} from "@/lib/generation-history";

type VideoPollResponse = {
  status?: string;
  error?: string;
  [key: string]: unknown;
};

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  let taskId = "";

  try {
    const { id } = await context.params;
    taskId = decodeURIComponent(id).trim();

    if (!taskId) {
      return Response.json({ error: "缂哄皯瑙嗛浠诲姟 ID銆?" }, { status: 400 });
    }

    const result = await readVideoResult(taskId);
    const status = toHistoryStatus(result.status) ?? "polled";

    await updateVideoGenerationHistorySafely({
      kind: "video",
      model: AGNES_MODELS.video,
      status,
      taskId,
      payload: {
        taskId,
        status,
        result,
      },
    });

    return Response.json(result);
  } catch (error) {
    const routeError = toRouteError(error);

    if (taskId) {
      await updateVideoGenerationHistorySafely({
        kind: "video",
        model: AGNES_MODELS.video,
        status: "error",
        taskId,
        payload: {
          taskId,
          error: routeError.body.error,
        },
      });
    }

    return Response.json(routeError.body, { status: routeError.status });
  }
}

function toVideoResultPath(id: string) {
  if (id.startsWith("video_")) {
    const params = new URLSearchParams({
      video_id: id,
      model_name: AGNES_MODELS.video,
    });

    return `/agnesapi?${params.toString()}`;
  }

  return `/videos/${encodeURIComponent(id)}`;
}

async function readVideoResult(taskId: string) {
  const primaryResult = await agnesFetch<VideoPollResponse>(toVideoResultPath(taskId));
  const videoId = readVideoId(primaryResult);

  if (
    readPlayableVideoSource(primaryResult) ||
    !videoId ||
    taskId === videoId
  ) {
    return primaryResult;
  }

  const secondaryResult = await agnesFetch<VideoPollResponse>(
    toVideoResultPath(videoId),
  );

  return {
    ...primaryResult,
    ...secondaryResult,
    id: videoId,
    task_id: taskId,
    video_id: videoId,
    status: secondaryResult.status ?? primaryResult.status,
    task_result: primaryResult,
  };
}

function readPlayableVideoSource(value: unknown): string {
  if (typeof value === "string" && isPlayableVideoSource(value)) {
    return value;
  }

  const directSource = readPlayableVideoSourceByKnownKeys(value);

  if (directSource) {
    return directSource;
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      const source = readPlayableVideoSource(item);

      if (source) {
        return source;
      }
    }

    return "";
  }

  if (!isRecord(value)) {
    return "";
  }

  for (const nestedKey of [
    "data",
    "result",
    "output",
    "outputs",
    "video",
    "videos",
    "file",
    "files",
    "metadata",
  ]) {
    const source = readPlayableVideoSource(value[nestedKey]);

    if (source) {
      return source;
    }
  }

  return "";
}

function readPlayableVideoSourceByKnownKeys(value: unknown) {
  if (!isRecord(value)) {
    return "";
  }

  for (const key of [
    "video_url",
    "videoUrl",
    "url",
    "output_url",
    "outputUrl",
    "download_url",
    "downloadUrl",
    "file_url",
    "fileUrl",
    "media_url",
    "mediaUrl",
    "play_url",
    "playUrl",
    "result_url",
    "resultUrl",
    "source",
    "src",
  ]) {
    const source = value[key];

    if (typeof source === "string" && isPlayableVideoSource(source)) {
      return source;
    }
  }

  return "";
}

function readVideoId(value: unknown): string {
  if (!isRecord(value)) {
    return "";
  }

  for (const key of ["video_id", "videoId", "id"]) {
    const candidate = value[key];

    if (typeof candidate === "string" && candidate.startsWith("video_")) {
      return candidate;
    }
  }

  for (const nestedValue of Object.values(value)) {
    if (Array.isArray(nestedValue)) {
      for (const item of nestedValue) {
        const videoId = readVideoId(item);

        if (videoId) {
          return videoId;
        }
      }

      continue;
    }

    if (isRecord(nestedValue)) {
      const videoId = readVideoId(nestedValue);

      if (videoId) {
        return videoId;
      }
    }
  }

  return "";
}

function isPlayableVideoSource(value: string) {
  return /^(https?:\/\/|blob:|data:video\/)/i.test(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function toHistoryStatus(status: unknown): HistoryStatus | null {
  if (typeof status !== "string") {
    return null;
  }

  const normalized = status.toLowerCase();
  const allowed: HistoryStatus[] = [
    "submitted",
    "processing",
    "completed",
    "failed",
    "cancelled",
    "canceled",
    "error",
  ];

  return allowed.includes(normalized as HistoryStatus)
    ? (normalized as HistoryStatus)
    : null;
}
