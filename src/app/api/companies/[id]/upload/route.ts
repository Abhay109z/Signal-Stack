import { ingestInternal } from "@/lib/pipeline";
import { guard, ok, fail, readId } from "@/lib/api";

export const maxDuration = 120;

/** Internal intelligence: CSV, Excel, PDF or text upload. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return guard(async () => {
    const id = await readId(params);
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) return fail("Attach a file to upload.");
    if (file.size > 8 * 1024 * 1024) return fail("Files up to 8 MB are supported on the free tier.");

    const buffer = Buffer.from(await file.arrayBuffer());
    const result = await ingestInternal(id, file.name, file.type || "application/octet-stream", buffer);
    return ok(result, 201);
  });
}
