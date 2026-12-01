import { useEffect, useState } from "react";
import { Quote } from "lucide-react";
import type { QuotePayload } from "@chrono-desk/shared";
import { useClockMinute } from "../faces/useClock";
import { proverbOf } from "../core/proverbs";
import { usePolling } from "../settings/usePolling";
import styles from "./QuoteBar.module.css";

const ROTATE_MS = 45_000;

/**
 * Quote of the day in the top bar: the English quote from ZenQuotes (fetched once a day by the server) alternating
 * with a Vietnamese proverb of the day. Without a connection only the proverb is shown.
 */
export function QuoteBar() {
  const { ms, tz } = useClockMinute();
  const { data } = usePolling<QuotePayload>("/api/quote", 30 * 60_000);
  const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(ms);
  const vi = proverbOf(ymd);
  const items = [vi, ...(data?.en ? [{ text: data.en.text, author: data.en.author }] : [])];
  const [i, setI] = useState(0);
  useEffect(() => {
    if (items.length < 2) return;
    const t = setInterval(() => setI((n) => n + 1), ROTATE_MS);
    return () => clearInterval(t);
  }, [items.length]);
  const q = items[i % items.length]!;
  const len = q.text.length > 110 ? "l" : q.text.length > 70 ? "m" : "s";
  return (
    <figure className={styles.quote} data-len={len} title={data?.en && q !== vi ? `${data.credit.name} · ${data.credit.url}` : undefined}>
      <Quote size={18} strokeWidth={2} className={styles.mark} aria-hidden />
      <blockquote key={q.text}>
        {q.text}
        {q.author && <cite> — {q.author}</cite>}
      </blockquote>
    </figure>
  );
}
