import { segment } from "../../../lib/maps";
export async function GET(
    _: Request,
    ctx: { params: Promise<{ file: string }> },
) {
    return segment((await ctx.params).file);
}
