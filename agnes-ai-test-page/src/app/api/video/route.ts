import {
  AGNES_MODELS,
  agnesFetch,
  isAllowedVideoFrameCount,
  toRouteError,
} from "@/lib/agnes";
import {
  HistoryStatus,
  recordGenerationHistorySafely,
} from "@/lib/generation-history";

type VideoTaskResponse = {
  id?: string;
  task_id?: string;
  video_id?: string;
  status?: string;
  [key: string]: unknown;
};

export const runtime = "nodejs";

export async function POST(request: Request) {
  let prompt = "";
  let width = 1152;
  let height = 768;
  let numFrames = 121;
  let frameRate = 24;

  try {
    const body = (await request.json()) as {
      prompt?: unknown;
      width?: unknown;
      height?: unknown;
      numFrames?: unknown;
      frameRate?: unknown;
    };
    prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
    width = toBoundedInteger(body.width, 256, 2048, 1152);
    height = toBoundedInteger(body.height, 256, 2048, 768);
    numFrames = toBoundedInteger(body.numFrames, 81, 241, 121);
    frameRate = toBoundedInteger(body.frameRate, 1, 60, 24);

    if (!prompt) {
      await recordGenerationHistorySafely({
        kind: "video",
        model: AGNES_MODELS.video,
        status: "error",
        payload: {
          prompt,
          width,
          height,
          numFrames,
          frameRate,
          error: "Missing video prompt.",
        },
      });
      return Response.json({ error: "璇疯緭鍏ヨ棰?prompt銆?" }, { status: 400 });
    }

    if (!isAllowedVideoFrameCount(numFrames)) {
      await recordGenerationHistorySafely({
        kind: "video",
        model: AGNES_MODELS.video,
        status: "error",
        payload: {
          prompt,
          width,
          height,
          numFrames,
          frameRate,
          error: "Invalid num_frames.",
        },
      });
      return Response.json(
        { error: "num_frames 鍙兘閫夋嫨 81銆?21銆?61 鎴?241銆?" },
        { status: 400 },
      );
    }

    const task = await agnesFetch<VideoTaskResponse>("/videos", {
      method: "POST",
      body: JSON.stringify({
        model: AGNES_MODELS.video,
        prompt,
        height,
        width,
        num_frames: numFrames,
        frame_rate: frameRate,
      }),
    });
    const taskId = task.id ?? task.task_id ?? task.video_id;
    const result = {
      ...task,
      id: taskId,
      model: AGNES_MODELS.video,
    };

    await recordGenerationHistorySafely({
      kind: "video",
      model: AGNES_MODELS.video,
      status: toHistoryStatus(task.status) ?? "submitted",
      taskId,
      payload: {
        prompt,
        width,
        height,
        numFrames,
        frameRate,
        result,
      },
    });

    return Response.json(result);
  } catch (error) {
    const routeError = toRouteError(error);
    await recordGenerationHistorySafely({
      kind: "video",
      model: AGNES_MODELS.video,
      status: "error",
      payload: {
        prompt,
        width,
        height,
        numFrames,
        frameRate,
        error: routeError.body.error,
      },
    });
    return Response.json(routeError.body, { status: routeError.status });
  }
}

function toBoundedInteger(
  value: unknown,
  min: number,
  max: number,
  fallback: number,
) {
  const parsed = typeof value === "number" ? value : Number(value);

  if (!Number.isInteger(parsed)) {
    return fallback;
  }

  return Math.min(Math.max(parsed, min), max);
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
