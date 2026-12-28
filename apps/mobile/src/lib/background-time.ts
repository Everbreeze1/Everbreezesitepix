import { requireOptionalNativeModule } from "expo";

/**
 * Time to finish sending after the app is put away (`modules/everlumen-background-time`).
 *
 * iOS stops an app within seconds of the phone being locked or another app
 * being opened, and photos taken a moment earlier then waited until Everlumen
 * was next opened, four hours later in one case (Aj, 2026-12-28). Asking for
 * time gives it about thirty seconds more, which is enough for a handful of
 * photos. iOS decides how much, and ends it on its own.
 *
 * Optional, because a JavaScript update can land on an installed build made
 * before the native half existed, and Android does not stop an app so soon.
 */
const native = requireOptionalNativeModule<{ begin(): void; end(): void }>(
  "EverlumenBackgroundTime",
);

export function keepSending(on: boolean): void {
  try {
    if (on) native?.begin();
    else native?.end();
  } catch {
    // Sending carries on while the app is open, as it did without this.
  }
}
