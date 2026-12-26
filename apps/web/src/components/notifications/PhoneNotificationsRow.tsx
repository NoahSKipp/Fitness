import { useCallback, useEffect, useState } from "react";
import { isNativeApp } from "../../lib/platform";
import { phoneNotificationsOn, setPhoneNotifications } from "../../lib/social-notifications";
import { Toggle, cn, useToast } from "../ui/primitives";

/** Switch for getting follows, likes, comments and challenges as phone notifications. Only exists in the app. */
export function PhoneNotificationsRow({ className }: { className?: string }) {
  const { toast } = useToast();
  const [on, setOn] = useState(false);
  const refresh = useCallback(() => void phoneNotificationsOn().then(setOn), []);

  useEffect(() => {
    refresh();
    // Coming back from the phone's settings
    window.addEventListener("anvilAppResume", refresh);
    return () => window.removeEventListener("anvilAppResume", refresh);
  }, [refresh]);

  if (!isNativeApp()) return null;
  return (
    <div className={cn("flex items-center justify-between gap-4", className)}>
      <div className="min-w-0">
        <div className="text-sm font-semibold text-ink">Notifications on this phone</div>
        <p className="mt-0.5 text-xs leading-relaxed text-ink-muted">
          New followers, likes, comments and challenges. While the app is closed they can take 15 minutes or longer to arrive.
        </p>
      </div>
      <Toggle
        checked={on}
        ariaLabel="Notifications on this phone"
        onChange={async (next) => {
          try {
            setOn(await setPhoneNotifications(next));
          } catch (err) {
            toast(err instanceof Error ? err.message : "Could not change notifications", "error");
          }
        }}
      />
    </div>
  );
}
