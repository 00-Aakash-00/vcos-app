import { revalidatePath } from "next/cache";

// Vista state is read by /vista AND by every quarter board at /vista/[quarter].
// revalidatePath("/vista") invalidates only the literal /vista page, so the board
// kept serving stale data after a mutation: recording all 8 marks left it showing
// "8 position(s) have no mark for this quarter" with assembly gated, until the
// partner reloaded by hand. A dynamic segment needs the route pattern plus a type.
//
// Lives outside actions.ts because that file is "use server", where every export
// must be an async function.
export function revalidateVista(): void {
  revalidatePath("/vista");
  revalidatePath("/vista/[quarter]", "page");
}
