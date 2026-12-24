import { isNativeAndroid, resolveApiUrl } from "./platform";
import { AppUpdater } from "./updater";

/** Opens a login page of the server: in the browser on Android (Google refuses app web views), in this tab on the web. */
export async function openAuthPath(path: string): Promise<void> {
  const url = resolveApiUrl(path);
  if (!isNativeAndroid()) {
    window.location.href = url;
    return;
  }
  try {
    await AppUpdater.openExternalUrl({ url });
  } catch {
    window.open(url, "_blank");
  }
}
