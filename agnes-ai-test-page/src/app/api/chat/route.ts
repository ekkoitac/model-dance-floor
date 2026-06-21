import { AGNES_MODELS, getAgnesClient, toRouteError } from "@/lib/agnes";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { prompt?: unknown };
    const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";

    if (!prompt) {
      return Response.json({ error: "请输入对话 prompt。" }, { status: 400 });
    }

    const client = getAgnesClient();
    const response = await client.chat.completions.create({
      model: AGNES_MODELS.chat,
      messages: [{ role: "user", content: prompt }],
    });

    return Response.json({
      model: AGNES_MODELS.chat,
      content: response.choices[0]?.message?.content ?? "",
      usage: response.usage ?? null,
    });
  } catch (error) {
    const routeError = toRouteError(error);
    return Response.json(routeError.body, { status: routeError.status });
  }
}
