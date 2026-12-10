import { Button } from "./ui/Button.tsx";
import { Notice } from "./ui/Notice.tsx";
import { t } from "../text.ts";

/** A failed page request with a way forward. */
export function ErrorCard({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    // the reason alone: it says what failed, and the button is the way forward, so no second sentence repeats either
    <Notice tone="error" title={message || t("load.failed")} action={<Button onClick={onRetry}>{t("load.retry")}</Button>} />
  );
}
