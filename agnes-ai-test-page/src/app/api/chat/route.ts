import { AGNES_MODELS, getAgnesClient, toRouteError } from "@/lib/agnes";
import { recordGenerationHistorySafely } from "@/lib/generation-history";

export const runtime = "nodejs";

export async function POST(request: Request) {
  let prompt = "";

  try {
    const body = (await request.json()) as { prompt?: unknown };
    prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";

    if (!prompt) {
      await recordGenerationHistorySafely({
        kind: "chat",
        model: AGNES_MODELS.chat,
        status: "error",
        payload: {
          prompt,
          error: "Missing chat prompt.",
        },
      });
      return Response.json({ error: "璇疯緭鍏ュ璇?prompt銆?" }, { status: 400 });
    }

    const client = getAgnesClient();
    const response = await client.chat.completions.create({
      model: AGNES_MODELS.chat,
      messages: [{ role: "user", content: prompt }],
    });

    const result = {
      model: AGNES_MODELS.chat,
      content: response.choices[0]?.message?.content ?? "",
      usage: response.usage ?? null,
    };

    await recordGenerationHistorySafely({
      kind: "chat",
      model: AGNES_MODELS.chat,
      status: "success",
      payload: {
        prompt,
        result,
      },
    });

    return Response.json(result);
  } catch (error) {
    const routeError = toRouteError(error);
    await recordGenerationHistorySafely({
      kind: "chat",
      model: AGNES_MODELS.chat,
      status: "error",
      payload: {
        prompt,
        error: routeError.body.error,
      },
    });
    return Response.json(routeError.body, { status: routeError.status });
  }
}
