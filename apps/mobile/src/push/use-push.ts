import { useCallback, useEffect, useRef, useState } from "react";
import { Platform } from "react-native";
import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { router } from "expo-router";
import { notificationTarget } from "@/api/notification-target";
import { registerPushToken, unregisterPushToken } from "@/api/push-tokens";
import { pushBlocked, readPushData, type PushBlocked } from "@/api/push-view";
import { useAuth } from "@/lib/auth";

/**
 * Push notifications on this phone.
 *
 * Two jobs here: ask for permission and register the token. Routing a tap is
 * `usePushTaps`, below.
 *
 * The routing job is the one worth being careful about, and it is why that hook
 * does not decide anything itself. A tapped push and a tapped inbox row have to
 * land in the same place, so both go through `notificationTarget`. Two
 * independent mappings would agree on the day they were written and diverge on
 * the first route rename, and the divergence would only show on a real device
 * with a real notification, which is the hardest thing here to reproduce.
 *
 * Everything fails soft. A person who declined the permission, or is on a
 * simulator, or is running a build with no project id, gets an app that works
 * exactly as before with one row on Account explaining why push is off.
 */

/**
 * What to do with a notification that lands while the app is open.
 *
 * Shown as a banner rather than swallowed. The alternative is a notification
 * the person never sees because they happened to be looking at the app when it
 * arrived, which is the case a jobsite app hits most: the phone is in a hand,
 * not a pocket.
 */
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    // Silent. The whole crew has the app, and a chime per task assignment on a
    // site where four phones are within earshot is how people turn push off.
    shouldPlaySound: false,
    shouldSetBadge: true,
  }),
});

/** The EAS project id, which Expo's push service needs to mint a token. */
function easProjectId(): string | null {
  const config = Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined;
  return config?.eas?.projectId ?? Constants.easConfig?.projectId ?? null;
}

export function usePush() {
  const { user } = useAuth();
  const [blocked, setBlocked] = useState<PushBlocked>(null);
  const [token, setToken] = useState<string | null>(null);
  const tokenRef = useRef<string | null>(null);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;

    void (async () => {
      const projectId = easProjectId();
      const permission = await Notifications.getPermissionsAsync();

      let status = permission.status;
      /*
       * Only ask when the system will actually show the prompt. Both platforms
       * stop showing it after a refusal, so a second request resolves denied
       * instantly and the person sees nothing happen.
       */
      if (status === "undetermined") {
        status = (await Notifications.requestPermissionsAsync()).status;
      }

      const reason = pushBlocked({
        isDevice: Device.isDevice,
        permission:
          status === "granted" ? "granted" : status === "denied" ? "denied" : "undetermined",
        projectId,
      });
      if (cancelled) return;
      setBlocked(reason);
      if (reason) return;

      /*
       * Android needs a channel before anything is delivered, and it has to
       * exist before the first notification rather than at first receipt: one
       * created late is ignored for notifications already in flight.
       */
      if (Platform.OS === "android") {
        await Notifications.setNotificationChannelAsync("default", {
          name: "Everlumen",
          importance: Notifications.AndroidImportance.DEFAULT,
          // No vibration pattern and no sound, matching the in-app handler.
          vibrationPattern: [0, 200],
          lightColor: "#f9a300",
        });
      }

      try {
        const minted = await Notifications.getExpoPushTokenAsync({ projectId: projectId! });
        if (cancelled) return;
        tokenRef.current = minted.data;
        setToken(minted.data);

        await registerPushToken({
          userId: user.id,
          token: minted.data,
          platform: Platform.OS === "ios" ? "ios" : "android",
          // Null on an emulator, and `deviceLabel` turns that into words.
          deviceName: Device.deviceName ?? null,
        });
      } catch {
        /*
         * Minting talks to Expo's servers, so this fails on a phone with no
         * signal, which is the normal state of a jobsite phone. It retries on
         * the next launch: push is a convenience, and the whole app must not
         * degrade because it could not be set up.
         *
         * Reported as `unavailable`, not left as null. Null renders as "Setting
         * up", so a registration that failed once sat there claiming to be in
         * progress forever. Seen on the device.
         */
        if (!cancelled) setBlocked("unavailable");
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [user]);

  /** Stop this phone receiving. Called on sign-out. */
  const unregister = useCallback(async () => {
    const current = tokenRef.current;
    if (!current) return;
    try {
      await unregisterPushToken(current);
    } catch {
      /*
       * Swallowed on purpose: this runs during sign-out, and a failure to
       * unregister must never block somebody from signing out. The 90-day
       * sweep in the migration collects the row eventually.
       */
    }
    tokenRef.current = null;
    setToken(null);
  }, []);

  return { blocked, token, unregister };
}

/** Taps already acted on, so one tap opens one page. */
const handledTaps = new Set<string>();

/**
 * Open what a tapped notification is about.
 *
 * Mounted once, in the signed-in layout, and separate from `usePush` because
 * the Account screens mount that one too: each copy answered the same tap, and
 * opening Account later replayed the tap that had started the app.
 *
 * `ready` is false until somebody is signed in and the pages are on screen.
 * Nothing is lost by waiting: the last tap is asked for once it turns true.
 */
export function usePushTaps(ready: boolean) {
  useEffect(() => {
    if (!ready) return;

    const handle = (response: Notifications.NotificationResponse) => {
      const { identifier, content } = response.notification.request;
      if (handledTaps.has(identifier)) return;
      handledTaps.add(identifier);

      const data = readPushData(content.data);
      const target = notificationTarget({
        type: data.type ?? "",
        linkPath: data.linkPath ?? null,
        projectId: data.projectId ?? null,
        entityType: data.entityType ?? null,
        entityId: data.entityId ?? null,
      });
      /*
       * `push`, not `replace`: a cold start should still leave a way back to
       * the home screen. No target is a real answer for a workspace-level
       * notification, and the inbox is where that notification is.
       */
      router.push(
        target ? { pathname: target.pathname as never, params: target.params } : "/notifications",
      );
    };

    const subscription = Notifications.addNotificationResponseReceivedListener(handle);
    // A tap that started the app arrived before anything was listening.
    void Notifications.getLastNotificationResponseAsync().then((response) => {
      if (response) handle(response);
    });
    return () => subscription.remove();
  }, [ready]);
}
