import { FolderKanban, House, Images, ListTodo, User } from "@/ui/icons";
import { View } from "react-native";
import Tabs from "expo-router/js-tabs";
import { TabBar } from "@/components/TabBar";
import { tasksTabLabel } from "@/api/dashboard-view";
import { useMyTaskCount, useRefreshMyTasksOnFocus } from "@/lib/use-my-tasks";
import { useCompanyFeedId } from "@/lib/use-company-feed";
import { useRightRail } from "@/theme";
import { CountBadge, Icon } from "@/ui";

/**
 * The top-level surfaces. The bar draws the first four and a Camera button in
 * the last place; Account is a tab with no button of its own (see `TabBar`).
 *
 * Which five is a judgement about the field, not a mirror of the web sidebar.
 * The bar holds the set someone standing on a site opens: what needs them, the
 * jobs, their own tasks, the pictures, and the camera. Everything else the web sidebar
 * lists is one tap further, in the app menu (`AppMenu`), which Home's header
 * opens on a phone.
 *
 * **Home replaced Projects as the first tab**, and the project list moved to
 * `projects.tsx` beside it. Opening onto a list of jobs makes finding a job the
 * first thing the app is for, and it is not: knowing whether anything needs you
 * is. Activity moved out of the bar entirely and is reached from the menu, because
 * "what everyone else did" is a browse surface rather than a reason to open the
 * app. It kept its
 * `/activity` path, so nothing that linked to it broke.
 *
 * **Tasks sits beside Projects** with the number still open on it (Aj,
 * 2027-01-01). An alert is easy to miss; the number stays until the work is
 * done, and turns red when something is late.
 *
 * `headerShown` is off because the parent stack draws the header. Two
 * navigators both rendering one would stack two title bars on every tab.
 *
 * On a tablet or in landscape there is no bar: these five are rows in the app
 * menu with everything else. `tabBarPosition` is "right" there so the
 * navigator reports no bottom bar height to the screens. Read here, from the
 * same hook the bar uses, so the two can never disagree after a rotation.
 */
export default function TabsLayout() {
  const rail = useRightRail();
  const tasks = useMyTaskCount();
  useRefreshMyTasksOnFocus();
  // Read as the app opens, so the Camera button works later with no signal.
  useCompanyFeedId();
  return (
    <Tabs
      /*
       * The tabs remember the order they were opened in, so Back (the key on
       * Android, and the arrow `useTabBack` puts in a tab's header) returns
       * to the tab someone came from, not always to Home.
       */
      backBehavior="history"
      screenOptions={{ headerShown: false, tabBarPosition: rail ? "right" : "bottom" }}
      tabBar={(props) => <TabBar {...props} />}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: "Home",
          tabBarIcon: ({ color }) => <Icon icon={House} size="lg" color={color} />,
        }}
      />
      <Tabs.Screen
        name="projects"
        options={{
          title: "Projects",
          tabBarIcon: ({ color }) => <Icon icon={FolderKanban} size="lg" color={color} />,
        }}
      />
      <Tabs.Screen
        name="tasks"
        options={{
          title: "Tasks",
          tabBarAccessibilityLabel: tasksTabLabel(tasks.open, tasks.overdue),
          tabBarIcon: ({ color }) => (
            <View>
              <Icon icon={ListTodo} size="lg" color={color} />
              {/* Hung off the icon's corner, so the icon stays centred over its label. */}
              <View style={{ position: "absolute", top: -6, left: 14 }}>
                <CountBadge count={tasks.open} tone={tasks.overdue > 0 ? "danger" : "primary"} />
              </View>
            </View>
          ),
        }}
      />
      <Tabs.Screen
        name="gallery"
        options={{
          title: "Gallery",
          tabBarIcon: ({ color }) => <Icon icon={Images} size="lg" color={color} />,
        }}
      />
      <Tabs.Screen
        name="account"
        options={{
          title: "Account",
          tabBarIcon: ({ color }) => <Icon icon={User} size="lg" color={color} />,
        }}
      />
    </Tabs>
  );
}
