import {denied, json} from "../access";
import empty from "../../../scripts/empty.json";

export const dynamic = "force-dynamic";

// A new installation always starts empty. No transfer or upload of a seed.
export async function GET(request) {
  const guard = await denied(request);
  if (guard) return guard;
  const file = new URL(request.url).searchParams.get("file");
  return file === "index.json" ? json(empty) : json({}, 404);
}
