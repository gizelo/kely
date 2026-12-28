import { handleStudioApi } from "@/server/studio/api";

export const runtime = "nodejs";

type Context = { params: Promise<{ path: string[] }> };

export async function GET(request: Request, context: Context) {
  return handleStudioApi(request, (await context.params).path);
}

export async function POST(request: Request, context: Context) {
  return handleStudioApi(request, (await context.params).path);
}

export async function PATCH(request: Request, context: Context) {
  return handleStudioApi(request, (await context.params).path);
}

export async function DELETE(request: Request, context: Context) {
  return handleStudioApi(request, (await context.params).path);
}
