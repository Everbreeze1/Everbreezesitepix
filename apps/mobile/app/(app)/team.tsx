import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, Pressable, ScrollView, Share, View } from "react-native";
import { router, Stack } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  JOB_TITLE_MAX,
  can,
  canManageMember,
  myAccess,
  normaliseRole,
  positionJobTitle,
  positionKey,
  positionLabel,
  positionOptions,
  type PositionOption,
} from "@everlumen/shared/team-permissions";
import {
  getMyTeam,
  inviteMember,
  leaveTeam,
  removeMember,
  resendInvite,
  resendMemberConfirmation,
  revokeInvite,
  updateMemberJobTitle,
  updateMemberRole,
  type MyTeam,
} from "@/api/team";
import {
  inviteBlockedReason,
  inviteEmailError,
  isInviteExpired,
  memberActions,
  memberDetail,
  memberName,
  rosterEmptyBody,
  seatSummary,
  seatsUsed,
  type TeamInvite,
  type TeamMember,
} from "@/api/team-roster";
import { withMenu } from "@/components/AppMenu";
import { useAuth } from "@/lib/auth";
import { webAppUrl } from "@/lib/api";
import { createTeam } from "@/api/invites";
import { inviteRoute, parseInviteLink, teamInviteLink } from "@/api/invite-view";
import { getMemberProjects, setMemberProjects } from "@/api/member-projects";
import {
  canScopeProjects,
  needsProjectScope,
  scopeChanged,
  scopeChangeWarning,
  scopeSummary,
  sortedProjects,
  toggledProject,
} from "@/api/member-projects-view";
import { listProjects } from "@/api/projects";
import { radius, spacing, useLayout, useTheme } from "@/theme";
import {
  Check,
  FolderKanban,
  Link,
  LogIn,
  LogOut,
  Pencil,
  Send,
  Share2,
  Sparkles,
  TriangleAlert,
  UserPlus,
  Users,
  UserX,
} from "@/ui/icons";
import {
  ActionSheet,
  Avatar,
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Field,
  Icon,
  IconButton,
  ListGroup,
  ListRow,
  RowDivider,
  Screen,
  SectionHeader,
  Sheet,
  SkeletonList,
  Text,
  type SheetAction,
} from "@/ui";

/**
 * Team administration on the phone.
 *
 * This was one of four rows on the account screen that opened the web app in a
 * browser, and it was the wrong one to delegate. Everything behind it is a list
 * of people and four verbs, none of which needs a large screen, and the person
 * who actually needs it is a foreman standing in front of a subcontractor who
 * cannot see the job.
 *
 * The gating is the delicate part and it is not reinvented here.
 * `canManageMember`, `assignableRoles` and `can` come from `@everlumen/shared`
 * and are the same functions the web app and the API gate on. What this screen
 * adds is that a control the caller may not use is **hidden with its reason
 * stated**, rather than shown and then refused by the server. A disabled button
 * with no explanation is how a plan gate comes to read as a bug.
 */

const QUERY_KEY = ["my-team"] as const;

export default function TeamScreen() {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [invitePosition, setInvitePosition] = useState<PositionOption | null>(null);
  const [inviteError, setInviteError] = useState<string | null>(null);

  const theme = useTheme();
  // Inner lists shrink on a phone held on its side, so they fit in the sheet.
  const layout = useLayout();
  const [actionsFor, setActionsFor] = useState<TeamMember | null>(null);
  const [roleFor, setRoleFor] = useState<TeamMember | null>(null);
  const [titleFor, setTitleFor] = useState<TeamMember | null>(null);
  /** The member limited to assigned jobs whose jobs are being chosen, and the picked set. */
  const [scopeFor, setScopeFor] = useState<TeamMember | null>(null);
  const [scopePicked, setScopePicked] = useState<string[]>([]);
  const [failure, setFailure] = useState<string | null>(null);

  const query = useQuery({ queryKey: QUERY_KEY, queryFn: getMyTeam });
  const data: MyTeam | undefined = query.data;

  const members = useMemo(() => data?.members ?? [], [data]);
  const invites = useMemo(() => data?.invites ?? [], [data]);
  const plan = data?.plan ?? "starter";
  const myRole = data?.myRole ?? null;
  const used = seatsUsed(members.length, invites.length);
  const limit = data?.memberLimit ?? 2;

  const me = useMemo(() => myAccess(data), [data]);
  const blocked = inviteBlockedReason(me, used, limit);
  const canManageUsers = can(me, "manage_users") || can(me, "manage_own_crew");
  const options = useMemo(() => positionOptions(data), [data]);

  /**
   * Every write refetches the roster rather than patching it optimistically.
   *
   * Deliberate, and the opposite of what the capture screens do. A role change
   * can cascade (removing a member detaches their project assignments; an
   * invite consumes a seat) and the server is the only thing that knows the
   * result. Guessing here would show a roster that disagrees with reality, on
   * the one screen where being wrong about who can do what actually matters.
   */
  const run = useMutation({
    mutationFn: async (work: () => Promise<void>) => work(),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: QUERY_KEY }),
    onError: (error: unknown) =>
      setFailure(error instanceof Error ? error.message : "That did not work."),
  });

  const submitInvite = useCallback(() => {
    const error = inviteEmailError(inviteEmail, members, invites);
    if (error) {
      setInviteError(error);
      return;
    }
    if (!invitePosition) return;
    setInviteError(null);
    setInviteOpen(false);
    const email = inviteEmail.trim().toLowerCase();
    setInviteEmail("");
    run.mutate(() => inviteMember(email, invitePosition));
  }, [inviteEmail, invitePosition, members, invites, run]);

  /**
   * Removal asks first, and names the person.
   *
   * `Alert.alert` and not the app's own sheet: this is the one interaction
   * where the platform's own confirm is the right answer, because it is modal
   * in a way a sheet is not and cannot be dismissed by a stray tap outside it.
   */
  const confirmRemove = useCallback(
    (member: TeamMember) => {
      Alert.alert(
        `Remove ${memberName(member)}?`,
        "They lose access to every project in this workspace. Their photos and notes stay.",
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Remove",
            style: "destructive",
            onPress: () => run.mutate(() => removeMember(member.id)),
          },
        ],
      );
    },
    [run],
  );

  const confirmLeave = useCallback(() => {
    Alert.alert(
      "Leave this team?",
      "You lose access to every project in this workspace. An owner or admin has to invite you back.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Leave",
          style: "destructive",
          onPress: () => run.mutate(() => leaveTeam()),
        },
      ],
    );
  }, [run]);

  /*
   * The jobs this Restricted member currently holds, and everything they could
   * be given. Both only load once a member is actually picked: a roster of
   * twenty would otherwise fetch a project list nobody has asked to see.
   */
  const scopeQuery = useQuery({
    queryKey: ["member-projects", scopeFor?.id],
    queryFn: () => getMemberProjects(scopeFor!.id),
    enabled: Boolean(scopeFor),
  });

  const projectsQuery = useQuery({
    queryKey: ["projects-for-scope"],
    queryFn: () => listProjects(),
    enabled: Boolean(scopeFor),
    staleTime: 5 * 60 * 1000,
  });

  // Re-seeded whenever the sheet opens on somebody, so an abandoned edit cannot
  // carry into the next member and silently change THEIR jobs.
  useEffect(() => {
    if (scopeFor && scopeQuery.data) setScopePicked(scopeQuery.data);
  }, [scopeFor, scopeQuery.data]);

  const saveScope = useMutation({
    mutationFn: () => setMemberProjects(scopeFor!.id, scopePicked),
    onSuccess: () => {
      setScopeFor(null);
      void queryClient.invalidateQueries({ queryKey: QUERY_KEY });
    },
    onError: (error: unknown) =>
      setFailure(error instanceof Error ? error.message : "Could not save their jobs."),
  });

  const rowActions = useCallback(
    (member: TeamMember): SheetAction[] => {
      const allowed = memberActions(me, member, user?.id ?? null);
      const actions: SheetAction[] = [];
      if (allowed.has("change_role")) {
        actions.push({ label: "Change position", icon: Users, onPress: () => setRoleFor(member) });
        // The same people the server lets set it: whoever may manage them.
        actions.push({
          label: member.profile?.job_title ? "Change job title" : "Set job title",
          icon: Pencil,
          onPress: () => setTitleFor(member),
        });
      }
      if (allowed.has("resend_confirmation")) {
        actions.push({
          label: "Resend confirmation email",
          icon: Send,
          onPress: () => run.mutate(() => resendMemberConfirmation(member.id)),
        });
      }
      // Only somebody limited to assigned jobs has jobs to choose, and only for
      // a caller the server will let save them.
      if (
        needsProjectScope(member) &&
        canScopeProjects({
          assignsCrew: can(me, "assign_crew"),
          seesAllJobs: can(me, "view_all_projects"),
          managesThem: allowed.has("change_role"),
        })
      ) {
        actions.push({
          label: "Choose their jobs",
          icon: FolderKanban,
          onPress: () => setScopeFor(member),
        });
      }
      if (allowed.has("remove")) {
        actions.push({
          label: "Remove from team",
          icon: UserX,
          destructive: true,
          onPress: () => confirmRemove(member),
        });
      }
      return actions;
    },
    [me, user?.id, run, confirmRemove],
  );

  // Named because the header calls it; the roster no longer has its own copy.
  const openInvite = useCallback(() => {
    setInviteError(null);
    // Technician: a default that hands out more is the wrong mistake to make.
    setInvitePosition(options.find((o) => o.role === "standard") ?? options[0] ?? null);
    setInviteOpen(true);
  }, [options]);

  if (query.isLoading) {
    return (
      <>
        <Stack.Screen options={{ title: "Team" }} />
        <SkeletonList rows={6} />
      </>
    );
  }

  if (query.error) {
    return (
      <>
        <Stack.Screen options={{ title: "Team" }} />
        <ErrorState
          title="Could not load your team"
          message={query.error instanceof Error ? query.error.message : undefined}
          onRetry={() => void query.refetch()}
        />
      </>
    );
  }

  /*
   * No team at all is a normal starting state, not an error. From here the
   * person can start one (they become its owner, as on the web's Teams page)
   * or join one from an invitation link somebody sent them.
   *
   * Asked of the role as well as the team: the team row carries the plan, so
   * only the owner is sent it, and everybody else would be told to start a
   * team while standing in one.
   */
  if (!data?.team && !data?.myRole) {
    return (
      <>
        <Stack.Screen options={{ title: "Team" }} />
        <NoTeam onCreated={() => void queryClient.invalidateQueries({ queryKey: QUERY_KEY })} />
      </>
    );
  }

  return (
    <>
      <Stack.Screen
        options={{
          title: data?.team?.name?.trim() || "Team",
          /*
           * In the header, not under the list. The action's reach must not
           * shrink as the list grows: below the rows, the cost of creating one
           * more rises with how many you already have.
           */
          headerRight: withMenu(() =>
            blocked === null ? (
              <IconButton
                icon={UserPlus}
                accessibilityLabel="Invite somebody"
                surface={false}
                tone="primary"
                disabled={run.isPending}
                onPress={openInvite}
              />
            ) : null,
          ),
        }}
      />

      <Screen
        scroll
        padded={false}
        refreshing={query.isRefetching}
        onRefresh={() => void query.refetch()}
        bottomInset={spacing.xxl}
      >
        <View style={{ paddingHorizontal: spacing.lg, paddingTop: spacing.lg, gap: spacing.xs }}>
          {/* Seats are what the plan buys, so they are the owner's to see. */}
          {normaliseRole(myRole) === "owner" ? (
            <Text variant="caption" tone="muted">
              {seatSummary(used, limit)}
            </Text>
          ) : null}
          {failure ? (
            <Badge label={failure} tone="danger" icon={TriangleAlert} variant="soft" />
          ) : null}
        </View>

        <SectionHeader title={`People (${members.length})`} />
        <View style={{ paddingHorizontal: spacing.lg }}>
          {members.length === 0 ? (
            <EmptyState icon={Users} title="Just you so far" body={rosterEmptyBody(plan)} />
          ) : (
            <ListGroup>
              {members.map((member, index) => {
                const available = rowActions(member);
                return (
                  <View key={member.id}>
                    {index > 0 ? <RowDivider /> : null}
                    <ListRow
                      title={memberName(member)}
                      subtitle={memberDetail(member)}
                      right={
                        <View
                          style={{ flexDirection: "row", alignItems: "center", gap: spacing.xs }}
                        >
                          {/*
                            An unconfirmed address is the reason a new hire
                            "cannot log in", and it is invisible everywhere else
                            in the app. `null` means the server could not tell,
                            which is not the same as unconfirmed.
                          */}
                          {member.emailConfirmed === false ? (
                            <Badge label="Unconfirmed" tone="warning" variant="soft" />
                          ) : null}
                          <Badge
                            label={positionLabel(member)}
                            tone={normaliseRole(member.role) === "owner" ? "primary" : "neutral"}
                            variant="outline"
                          />
                          <Avatar
                            name={memberName(member)}
                            uri={member.profile?.avatar_url}
                            size="sm"
                          />
                        </View>
                      }
                      // No chevron, and no press target, when there is nothing
                      // behind the row. A row that opens an empty sheet is
                      // worse than a row that does not respond.
                      onPress={available.length > 0 ? () => setActionsFor(member) : undefined}
                    />
                  </View>
                );
              })}
            </ListGroup>
          )}
        </View>

        {invites.length > 0 ? (
          <>
            <SectionHeader title={`Invited (${invites.length})`} />
            <View style={{ paddingHorizontal: spacing.lg }}>
              <ListGroup>
                {invites.map((invite, index) => (
                  <View key={invite.id}>
                    {index > 0 ? <RowDivider /> : null}
                    <InviteRow
                      invite={invite}
                      canManage={canManageUsers}
                      link={teamInviteLink(invite.token, webAppUrl)}
                      onResend={() => run.mutate(() => resendInvite(invite.id))}
                      onRevoke={() => run.mutate(() => revokeInvite(invite.id))}
                    />
                  </View>
                ))}
              </ListGroup>
            </View>
          </>
        ) : null}

        <View style={{ paddingHorizontal: spacing.lg, paddingTop: spacing.xl, gap: spacing.sm }}>
          {/*
            The reason, always, when the button is dead. This is the difference
            between a plan gate and a bug as far as anybody looking at it is
            concerned.
          */}
          {blocked ? (
            <Text variant="caption" tone="muted">
              {blocked}
            </Text>
          ) : null}
        </View>

        {/*
          Leaving is offered to everyone except the owner, who cannot leave: it
          is the rule that stops a workspace ending up with nobody who can pay
          for it, and the server enforces it too.
        */}
        {normaliseRole(myRole) !== "owner" ? (
          <View style={{ paddingHorizontal: spacing.lg, paddingTop: spacing.xl }}>
            <Button
              label="Leave this team"
              variant="destructive"
              icon={LogOut}
              fullWidth
              disabled={run.isPending}
              onPress={confirmLeave}
            />
          </View>
        ) : null}
      </Screen>

      <Sheet
        visible={Boolean(scopeFor)}
        onClose={() => setScopeFor(null)}
        title="Jobs they can see"
        subtitle={
          scopeFor
            ? // The current count leads, because "No jobs yet, so they see
              // nothing" is the state a manager most needs to notice.
              `${scopeSummary(scopeQuery.data?.length ?? 0)}. They see only the jobs ticked here, and ticking one also puts them on it as crew.`
            : undefined
        }
        footer={
          <View style={{ gap: spacing.sm }}>
            {/*
              Emptying the list is legitimate - it is how somebody is parked
              without being removed from the team - but it is indistinguishable
              from a mistake unless the consequence is said out loud.
            */}
            {scopeFor && scopeChangeWarning(scopePicked, memberName(scopeFor)) ? (
              <Text variant="caption" tone="muted">
                {scopeChangeWarning(scopePicked, memberName(scopeFor))}
              </Text>
            ) : null}
            <Button
              label={saveScope.isPending ? "Saving" : "Save their jobs"}
              fullWidth
              disabled={saveScope.isPending || !scopeChanged(scopeQuery.data ?? [], scopePicked)}
              onPress={() => saveScope.mutate()}
            />
          </View>
        }
      >
        {scopeQuery.isLoading || projectsQuery.isLoading ? (
          <SkeletonList rows={4} />
        ) : projectsQuery.error || scopeQuery.error ? (
          <Text variant="body" tone="muted">
            Could not load the jobs list. Close this and try again.
          </Text>
        ) : (
          <ScrollView style={{ maxHeight: layout.listMaxHeight(380) }}>
            <View style={{ gap: spacing.xs }}>
              {sortedProjects(projectsQuery.data ?? [], scopePicked).map((project) => {
                const on = scopePicked.includes(project.id);
                return (
                  <Pressable
                    key={project.id}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: on }}
                    accessibilityLabel={project.name ?? "Project"}
                    onPress={() => setScopePicked((cur) => toggledProject(cur, project.id))}
                    style={({ pressed }) => ({
                      flexDirection: "row",
                      alignItems: "center",
                      gap: spacing.sm,
                      padding: spacing.md,
                      borderRadius: radius.md,
                      borderWidth: 1,
                      borderColor: on ? theme.colors.primary : theme.colors.border,
                      backgroundColor: pressed ? theme.colors.secondary : theme.colors.card,
                    })}
                  >
                    <Text variant="body" style={{ flex: 1 }} numberOfLines={1}>
                      {project.name ?? "Untitled job"}
                    </Text>
                    {on ? <Icon icon={Check} size="md" tone="primary" /> : null}
                  </Pressable>
                );
              })}
            </View>
          </ScrollView>
        )}
      </Sheet>

      <ActionSheet
        visible={actionsFor !== null}
        onClose={() => setActionsFor(null)}
        title={actionsFor ? memberName(actionsFor) : undefined}
        actions={actionsFor ? rowActions(actionsFor) : []}
      />

      <RolePicker
        member={roleFor}
        options={options}
        onClose={() => setRoleFor(null)}
        onPick={(next) => {
          const member = roleFor;
          setRoleFor(null);
          if (member) run.mutate(() => updateMemberRole(member.id, next));
        }}
      />

      <JobTitleSheet
        member={titleFor}
        onClose={() => setTitleFor(null)}
        onSave={(title) => {
          const member = titleFor;
          setTitleFor(null);
          if (member) run.mutate(() => updateMemberJobTitle(member.id, title));
        }}
      />

      <Sheet
        visible={inviteOpen}
        onClose={() => setInviteOpen(false)}
        title="Invite somebody"
        subtitle="They get an email with a link to join this workspace."
      >
        <View style={{ gap: spacing.lg }}>
          <Field
            label="Email address"
            value={inviteEmail}
            onChangeText={(next) => {
              setInviteEmail(next);
              if (inviteError) setInviteError(null);
            }}
            placeholder="name@company.com"
            error={inviteError ?? undefined}
            keyboardType="email-address"
            autoCapitalize="none"
            autoComplete="email"
            returnKeyType="send"
            onSubmitEditing={submitInvite}
          />

          <View style={{ gap: spacing.sm }}>
            <Text variant="caption" tone="muted">
              Position
            </Text>
            <ListGroup>
              {options.map((option, index) => (
                <View key={positionKey(option)}>
                  {index > 0 ? <RowDivider /> : null}
                  <ListRow
                    title={option.label}
                    subtitle={option.description}
                    right={
                      invitePosition && positionKey(invitePosition) === positionKey(option) ? (
                        <Badge label="Chosen" tone="primary" />
                      ) : undefined
                    }
                    onPress={() => setInvitePosition(option)}
                  />
                </View>
              ))}
            </ListGroup>
          </View>

          <Button label="Send invite" icon={Send} fullWidth onPress={submitInvite} />
        </View>
      </Sheet>
    </>
  );
}

/**
 * The action sheet closes before an action runs, and iOS will not present the
 * share screen or an alert over a sheet that is still sliding away. Without
 * the wait, "Share or copy the invite link" did nothing on an iPhone.
 */
const afterSheet = (run: () => void) => setTimeout(run, 350);

/** One pending invitation, with the two things anybody does to one. */
function InviteRow({
  invite,
  canManage,
  link,
  onResend,
  onRevoke,
}: {
  invite: TeamInvite;
  canManage: boolean;
  /** The web's Copy link, or null when this build has no web origin. */
  link: string | null;
  onResend: () => void;
  onRevoke: () => void;
}) {
  const [open, setOpen] = useState(false);
  const expired = isInviteExpired(invite);

  /*
   * The web's Copy link. The share sheet has Copy in it on both platforms, and
   * it can also hand the link straight to Messages or WhatsApp, which is how a
   * foreman actually sends one when the email went to spam.
   */
  const shareLink = () => {
    if (!link) return;
    afterSheet(() => {
      // The link once: iOS joins `message` and `url` into one text.
      void Share.share({ message: link }).catch(() =>
        Alert.alert("Could not open sharing", "Try again, or send the invite email again."),
      );
    });
  };

  // Cancelling cannot be undone: the link in their inbox stops working.
  const confirmRevoke = () =>
    afterSheet(() =>
      Alert.alert(
        "Cancel this invite?",
        `The link sent to ${invite.email} stops working. You can invite them again later.`,
        [
          { text: "Keep it", style: "cancel" },
          { text: "Cancel invite", style: "destructive", onPress: onRevoke },
        ],
      ),
    );

  return (
    <>
      <ListRow
        title={invite.email}
        subtitle={positionLabel(invite)}
        right={
          expired ? (
            <Badge label="Expired" tone="warning" variant="soft" />
          ) : (
            <Badge label="Invited" tone="neutral" variant="outline" />
          )
        }
        onPress={canManage ? () => setOpen(true) : undefined}
      />
      <ActionSheet
        visible={open}
        onClose={() => setOpen(false)}
        title={invite.email}
        actions={[
          ...(link && !expired
            ? [{ label: "Share or copy the invite link", icon: Share2, onPress: shareLink }]
            : []),
          { label: "Send the invite again", icon: Send, onPress: onResend },
          { label: "Cancel this invite", icon: UserX, destructive: true, onPress: confirmRevoke },
        ]}
      />
    </>
  );
}

/** The position sheet: what the plan holds and this person may hand out. */
function RolePicker({
  member,
  options,
  onClose,
  onPick,
}: {
  member: TeamMember | null;
  options: PositionOption[];
  onClose: () => void;
  onPick: (position: PositionOption) => void;
}) {
  const current = member
    ? positionKey({ role: member.role, positionId: member.position?.id })
    : null;

  return (
    <Sheet
      visible={member !== null}
      onClose={onClose}
      title={member ? `Position for ${memberName(member)}` : undefined}
      subtitle="It decides what they can see and do."
    >
      <ListGroup>
        {options.map((option, index) => (
          <View key={positionKey(option)}>
            {index > 0 ? <RowDivider /> : null}
            <ListRow
              title={option.label}
              subtitle={option.description}
              right={
                current === positionKey(option) ? (
                  <Badge label="Current" tone="primary" />
                ) : undefined
              }
              onPress={() => onPick(option)}
            />
          </View>
        ))}
      </ListGroup>
    </Sheet>
  );
}

/** What a team member does here, set for them by whoever manages them. */
function JobTitleSheet({
  member,
  onClose,
  onSave,
}: {
  member: TeamMember | null;
  onClose: () => void;
  onSave: (title: string) => void;
}) {
  const [title, setTitle] = useState("");
  useEffect(() => setTitle(member?.profile?.job_title ?? ""), [member]);

  return (
    <Sheet
      visible={member !== null}
      onClose={onClose}
      title={member ? `Job title for ${memberName(member)}` : undefined}
      subtitle="Printed on reports they make. Leave it empty to print their position."
    >
      <View style={{ gap: spacing.lg }}>
        <Field
          label="Job title"
          value={title}
          onChangeText={(next) => setTitle(next.slice(0, JOB_TITLE_MAX))}
          placeholder={positionJobTitle(member) ?? "Lead technician"}
          autoCapitalize="words"
          returnKeyType="done"
          onSubmitEditing={() => onSave(title)}
        />
        <Button label="Save job title" icon={Check} fullWidth onPress={() => onSave(title)} />
      </View>
    </Sheet>
  );
}

/**
 * The screen for somebody with no team: start one, or join one.
 *
 * Starting one is the web Teams page's "Start your team": a name, and the
 * caller becomes the owner. Joining takes the invitation link from the email,
 * for the phone whose mail app opened it in a browser instead of here.
 */
function NoTeam({ onCreated }: { onCreated: () => void }) {
  const [name, setName] = useState("");
  const [link, setLink] = useState("");
  const [linkError, setLinkError] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  const create = useMutation({
    mutationFn: () => createTeam(name.trim()),
    onSuccess: () => {
      setName("");
      onCreated();
    },
    onError: (error: unknown) =>
      setFailure(error instanceof Error ? error.message : "Failed to create team"),
  });

  const openLink = () => {
    const parsed = parseInviteLink(link);
    if (!parsed) {
      setLinkError("That is not an invitation link. It looks like everlumen.co/invite/...");
      return;
    }
    setLinkError(null);
    router.push(inviteRoute(parsed) as never);
  };

  return (
    <Screen scroll bottomInset={spacing.xxl}>
      <View style={{ gap: spacing.xl, paddingTop: spacing.lg }}>
        <View style={{ gap: spacing.md }}>
          <SectionHeader title="Start your team" />
          <Text variant="body" tone="muted">
            Create a team to invite teammates and share projects, photos, and reports. You will be
            the account owner.
          </Text>
          <Field
            label="Team name"
            value={name}
            onChangeText={(next) => {
              setName(next.slice(0, 80));
              if (failure) setFailure(null);
            }}
            placeholder="Acme Construction"
            error={failure ?? undefined}
            autoCapitalize="words"
            returnKeyType="done"
            onSubmitEditing={() => (name.trim() ? create.mutate() : undefined)}
          />
          <Button
            label={create.isPending ? "Creating" : "Create team"}
            icon={Sparkles}
            fullWidth
            loading={create.isPending}
            disabled={!name.trim() || create.isPending}
            onPress={() => create.mutate()}
          />
        </View>

        <View style={{ gap: spacing.md }}>
          <SectionHeader title="Joining somebody else's team?" />
          <Text variant="body" tone="muted">
            Open the invitation email on this phone, or paste the link from it here.
          </Text>
          <Field
            label="Invitation link"
            icon={Link}
            value={link}
            onChangeText={(next) => {
              setLink(next);
              if (linkError) setLinkError(null);
            }}
            placeholder="https://everlumen.co/invite/..."
            error={linkError ?? undefined}
            keyboardType="url"
            autoCapitalize="none"
            returnKeyType="done"
            onSubmitEditing={openLink}
          />
          <Button
            label="Open invitation"
            icon={LogIn}
            variant="outline"
            fullWidth
            disabled={!link.trim()}
            onPress={openLink}
          />
        </View>
      </View>
    </Screen>
  );
}
