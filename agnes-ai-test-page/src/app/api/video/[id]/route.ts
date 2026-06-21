import { agnesFetch, toRouteError } from "@/lib/agnes";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const taskId = decodeURIComponent(id).trim();

    if (!taskId) {
      return Response.json({ error: "缺少视频任务 ID。" }, { status: 400 });
    }

    const result = await agnesFetch(`/videos/${encodeURIComponent(taskId)}`);

    return Response.json(result);
  } catch (error) {
    const routeError = toRouteError(error);
    return Response.json(routeError.body, { status: routeError.status });
  }
}
