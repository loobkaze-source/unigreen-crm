/**
 * GIPHY, called from the browser: its terms forbid going through a server of
 * ours or keeping copies, so a message holds only the picture's id. The key is
 * made for use in browsers and is no secret (GIPHY_API_KEY, see page.tsx).
 */
export type Gif = { id: string; title: string; url: string; width: number; height: number };

/** The address GIPHY serves a picture from, 200 pixels wide. */
export const gifUrl = (id: string) => `https://media.giphy.com/media/${id}/200w.webp`;

type Reply = {
  data?: { id: string; title?: string; images?: { fixed_width?: Record<string, string | undefined> } }[];
};

export async function findGifs(key: string, words: string, signal: AbortSignal): Promise<Gif[]> {
  const q = new URLSearchParams({ api_key: key, limit: "30", rating: "g" });
  if (words) {
    q.set("q", words);
    q.set("lang", "th");
  }
  const res = await fetch(`https://api.giphy.com/v1/gifs/${words ? "search" : "trending"}?${q}`, {
    signal,
    referrerPolicy: "origin",
  });
  if (res.status === 429) throw new Error("ค้นหา GIF ครบจำนวนต่อชั่วโมงแล้ว ลองใหม่ภายหลัง");
  if (!res.ok) throw new Error("ค้นหา GIF ไม่สำเร็จ");
  const { data } = (await res.json()) as Reply;
  return (data ?? []).flatMap((g) => {
    const i = g.images?.fixed_width;
    const url = i?.webp || i?.url;
    return url ? [{ id: g.id, title: g.title || "GIF", url, width: Number(i?.width) || 200, height: Number(i?.height) || 200 }] : [];
  });
}
