"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/chat/spinner";
import { findGifs, type Gif } from "@/lib/giphy";
import { STICKERS, stickerThumb } from "@/lib/stickers";

const EMOJI = (
  "😀 😁 😂 🤣 😊 😉 😍 😘 😋 😎 🤩 🥳 🤔 🤨 😐 😴 😅 😓 😢 😭 😤 😡 😱 🤯 😷 🤒 🥵 🥶 🫡 🙄 " +
  "👍 👎 👌 ✌️ 🤞 👏 🙏 💪 🙌 👋 🤝 👀 ❤️ 💔 💯 ✅ ❌ ⚠️ ❗ ❓ 🔥 ⭐ 🎉 🎁 🎂 ⏰ 📌 📷 📞 📄 " +
  "🔧 🔨 🪛 🧰 🔌 🔋 💡 ⚡ 🖥️ 🖨️ ⛽ 🚗 🛻 🚚 🏠 🏢 🌧️ ☀️ 🌙 ☕ 🍚 🍜 🍺 🐶 🐱 🐢 🌸 ⚽ 🎵 💰"
).split(" ");

const TABS = [
  ["sticker", "สติกเกอร์"],
  ["emoji", "อิโมจิ"],
  ["gif", "GIF"],
] as const;

/** Under the box, in the keyboard's place: stickers, emoji and GIFs. */
export function StickerPanel({
  giphyKey,
  onSticker,
  onEmoji,
  onGif,
  onOwnGif,
}: {
  giphyKey: string | null;
  onSticker: (slug: string) => void;
  onEmoji: (emoji: string) => void;
  onGif: (id: string) => void;
  /** Choose a GIF kept on this device. */
  onOwnGif: () => void;
}) {
  const [tab, setTab] = useState<(typeof TABS)[number][0]>("sticker");
  return (
    <div role="group" aria-label="สติกเกอร์ อิโมจิ และ GIF" className="flex h-64 max-h-[45%] shrink-0 flex-col border-t border-border bg-card">
      <div role="tablist" className="flex shrink-0 border-b border-border px-2">
        {TABS.map(([key, name]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={cn(
              "border-b-2 px-4 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              tab === key ? "border-primary font-semibold" : "border-transparent text-muted-foreground hover:text-foreground"
            )}
          >
            {name}
          </button>
        ))}
      </div>
      {tab === "sticker" ? (
        <div className="grid min-h-0 flex-1 grid-cols-[repeat(auto-fill,minmax(5rem,1fr))] gap-1 overflow-y-auto overscroll-contain p-2">
          {STICKERS.map(([slug, words]) => (
            <button
              key={slug}
              type="button"
              onClick={() => onSticker(slug)}
              aria-label={`ส่งสติกเกอร์ ${words}`}
              title={words}
              className="flex aspect-square items-center justify-center rounded-lg p-1 hover:bg-muted active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- already the size it is shown at */}
              <img src={stickerThumb(slug)} alt="" loading="lazy" className="h-full w-full object-contain" />
            </button>
          ))}
        </div>
      ) : tab === "emoji" ? (
        <div className="grid min-h-0 flex-1 grid-cols-[repeat(auto-fill,minmax(2.75rem,1fr))] content-start overflow-y-auto overscroll-contain p-2">
          {EMOJI.map((e) => (
            <button
              key={e}
              type="button"
              onClick={() => onEmoji(e)}
              aria-label={`ใส่ ${e}`}
              className="flex h-11 items-center justify-center rounded-lg text-2xl hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {e}
            </button>
          ))}
        </div>
      ) : giphyKey ? (
        <Gifs apiKey={giphyKey} onPick={onGif} onOwn={onOwnGif} />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-4 text-center text-sm text-muted-foreground">
          <p>ยังไม่ได้เปิดใช้การค้นหา GIF แต่ส่ง GIF ที่มีในเครื่องได้</p>
          <Button type="button" variant="secondary" size="sm" onClick={onOwnGif}>
            เลือก GIF จากเครื่อง
          </Button>
        </div>
      )}
    </div>
  );
}

function Gifs({ apiKey, onPick, onOwn }: { apiKey: string; onPick: (id: string) => void; onOwn: () => void }) {
  const [words, setWords] = useState("");
  const [found, setFound] = useState<Gif[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const wanted = words.trim();

  // Waits for a pause in typing: a free key has 100 searches an hour for everyone.
  useEffect(() => {
    const stop = new AbortController();
    const timer = setTimeout(
      async () => {
        try {
          const gifs = await findGifs(apiKey, wanted, stop.signal);
          if (stop.signal.aborted) return;
          setFound(gifs);
          setError(null);
        } catch (e) {
          if (stop.signal.aborted) return;
          setError(e instanceof TypeError ? "ค้นหา GIF ไม่สำเร็จ ตรวจสอบอินเทอร์เน็ต" : (e as Error).message);
        }
      },
      wanted ? 600 : 0
    );
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [apiKey, wanted]);

  return (
    <>
      <div className="flex shrink-0 items-center gap-2 p-2">
        <Input type="search" value={words} maxLength={50} onChange={(e) => setWords(e.target.value)} placeholder="ค้นหา GIF" aria-label="ค้นหา GIF" />
        <Button type="button" variant="secondary" size="sm" className="shrink-0" onClick={onOwn}>
          จากเครื่อง
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2">
        {error ? (
          <p role="alert" className="py-4 text-center text-sm text-destructive">{error}</p>
        ) : found === null ? (
          <div className="flex justify-center py-4">
            <Spinner />
          </div>
        ) : found.length === 0 ? (
          <p className="py-4 text-center text-sm text-muted-foreground">ไม่พบ GIF ที่ค้นหา</p>
        ) : (
          <div className="columns-3 gap-1 md:columns-5">
            {found.map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => onPick(g.id)}
                aria-label={`ส่ง GIF ${g.title}`}
                className="mb-1 block w-full overflow-hidden rounded bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- GIPHY wants its own address used */}
                <img src={g.url} alt="" width={g.width} height={g.height} loading="lazy" className="h-auto w-full" />
              </button>
            ))}
          </div>
        )}
      </div>
      <p className="shrink-0 px-2 py-1 text-right text-[11px] font-semibold tracking-wide">Powered By GIPHY</p>
    </>
  );
}
