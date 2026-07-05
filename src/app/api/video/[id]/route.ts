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

    const result = await agnesFetch<VideoPollResponse>(toVideoResultPath(taskId));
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
