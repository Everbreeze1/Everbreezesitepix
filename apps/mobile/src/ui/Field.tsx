import { useEffect, useId, useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  TextInput,
  View,
  type KeyboardTypeOptions,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { HIT_TARGET, radius, spacing, typography, useTheme } from "@/theme";
import { useVoiceInput } from "@/components/VoiceInput";
import { applyVoiceToField, voiceFieldText } from "@/lib/voice-input";
import { fallbackMessage, formatElapsed } from "@/lib/voice-note";
import { Icon, type LucideIcon } from "./Icon";
import { Mic, Square } from "./icons";
import { Text } from "./Text";

/**
 * A labelled text input.
 *
 * The new-project screen and the login screen each grew their own, and the two
 * disagreed on height, radius, and whether a focused field shows a ring at all.
 * A focus ring matters more here than on the web: on a phone the keyboard
 * covers half the screen and there is no cursor to look for, so the ring is the
 * only thing telling you which field the next keystroke lands in.
 */

export type FieldProps = {
  label?: string;
  value: string;
  onChangeText: (next: string) => void;
  placeholder?: string;
  /** Shown under the field in the destructive tone, and announced as invalid. */
  error?: string;
  /** Shown under the field in the muted tone when there is no error. */
  hint?: string;
  icon?: LucideIcon;
  /**
   * Fixed text after the input, inside the box: the unit of a measurement
   * ("ft", "psi"). Part of the field rather than a caption beside it, so the
   * number and what it counts are read together.
   */
  suffix?: string | null;
  multiline?: boolean;
  /** Rows of visible height when `multiline`. */
  rows?: number;
  keyboardType?: KeyboardTypeOptions;
  autoCapitalize?: "none" | "sentences" | "words" | "characters";
  autoComplete?:
    | "off"
    | "email"
    | "name"
    | "tel"
    | "street-address"
    | "current-password"
    | "one-time-code";
  secureTextEntry?: boolean;
  editable?: boolean;
  onSubmitEditing?: () => void;
  /** Fired after the internal focus state clears. Checklist answers commit here. */
  onBlur?: () => void;
  returnKeyType?: "done" | "next" | "search" | "send";
  /**
   * Where the caret is, as the platform reports it.
   *
   * Only needed by a field that has to know what is being typed *at the caret*
   * rather than what the whole value says. The comment composer uses it to spot
   * a half-written `@handle` and open the mention picker.
   */
  onSelectionChange?: (selection: { start: number; end: number }) => void;
  /**
   * Where to put the caret. Controlled, so leave it undefined unless you are
   * moving it: passing a fixed value pins the caret and the field stops
   * behaving like a text box.
   */
  selection?: { start: number; end: number };
  /**
   * Shows a mic button at the right end of the box: tap, say the value, and
   * the words fill the field (a multi-line field is added to), as they are
   * spoken where the phone can do that.
   * Only works inside a `VoiceInputProvider`; outside one no mic is shown.
   */
  voice?: boolean;
  style?: StyleProp<ViewStyle>;
};

export function Field({
  label,
  value,
  onChangeText,
  placeholder,
  error,
  hint,
  icon,
  suffix,
  multiline = false,
  rows = 4,
  keyboardType,
  autoCapitalize = "sentences",
  autoComplete,
  secureTextEntry,
  editable = true,
  onSubmitEditing,
  onBlur,
  returnKeyType,
  onSelectionChange,
  selection,
  voice = false,
  style,
}: FieldProps) {
  const theme = useTheme();
  const [focused, setFocused] = useState(false);
  const inputRef = useRef<TextInput>(null);
  const voiceId = useId();
  const voiceInput = useVoiceInput();
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  // Read when the words arrive, which can be after several renders.
  const latest = useRef({ value, onChangeText });
  latest.current = { value, onChangeText };
  /** What the field held before the words being spoken now, once some are in it. */
  const beforeVoice = useRef<string | null>(null);

  const showMic = voice && editable && !secureTextEntry && voiceInput !== null;
  const phase = voiceInput?.phase ?? "idle";
  const mine = showMic && voiceInput?.activeId === voiceId;
  const listening = mine && (phase === "recording" || phase === "starting");
  const transcribing = mine && phase === "transcribing";
  const micBusyElsewhere = showMic && voiceInput?.activeId != null && !mine;

  /** Each report holds everything said, so it goes on top of what was there before. */
  function putWords(words: string) {
    const { value: current, onChangeText: change } = latest.current;
    const before = beforeVoice.current ?? current;
    const next = applyVoiceToField(before, words, { multiline, keyboardType, autoCapitalize });
    if (next === current) return;
    beforeVoice.current = before;
    change(next);
  }

  /** Typing over live words takes over from the mic, which would undo it. */
  function typed(next: string) {
    if (mine && voiceInput?.live && next !== value) voiceInput.cancel();
    onChangeText(next);
  }

  function pressMic() {
    if (!voiceInput) return;
    setVoiceNote(null);
    if (!mine) beforeVoice.current = null;
    voiceInput.toggle(voiceId, {
      onLive: putWords,
      onText: (words) => {
        putWords(words);
        // Only a number field turns real words down.
        if (!voiceFieldText(words, { multiline, keyboardType, autoCapitalize })) {
          setVoiceNote("No number was heard in that. Try again, or type it.");
        }
      },
      onFallback: (reason) => {
        setVoiceNote(fallbackMessage(reason));
        // The keyboard (and its own mic) takes over.
        inputRef.current?.focus();
      },
    });
  }

  // Taken off the screen while listening: its stop button went with it.
  const stopMine = useRef<(() => void) | null>(null);
  stopMine.current = listening ? pressMic : null;
  useEffect(() => () => stopMine.current?.(), []);

  const borderColor = error
    ? theme.colors.destructive
    : listening
      ? theme.colors.destructive
      : focused || transcribing
        ? theme.colors.ring
        : theme.colors.input;

  return (
    <View style={[{ gap: spacing.xs }, style]}>
      {label ? (
        <Text variant="caption" tone="muted">
          {label}
        </Text>
      ) : null}
      <View
        style={{
          flexDirection: "row",
          alignItems: multiline ? "flex-start" : "center",
          gap: spacing.sm,
          minHeight: HIT_TARGET,
          paddingHorizontal: spacing.md,
          paddingVertical: multiline ? spacing.md : 0,
          borderRadius: radius.md,
          borderWidth: 1,
          borderColor,
          backgroundColor: editable ? theme.colors.card : theme.colors.muted,
          /*
           * The ring is drawn as a wider border colour rather than a shadow,
           * because Android does not render `shadow*` on a transparent-ish
           * surface and the field would then look focused on iOS only.
           */
        }}
      >
        {icon ? <Icon icon={icon} size="md" tone={focused ? "primary" : "muted"} /> : null}
        <TextInput
          ref={inputRef}
          value={value}
          onChangeText={typed}
          placeholder={
            listening && phase === "recording" ? "Listening, start talking" : placeholder
          }
          placeholderTextColor={theme.colors.mutedForeground}
          multiline={multiline}
          keyboardType={keyboardType}
          autoCapitalize={autoCapitalize}
          autoComplete={autoComplete}
          secureTextEntry={secureTextEntry}
          editable={editable}
          onSubmitEditing={onSubmitEditing}
          returnKeyType={returnKeyType}
          onSelectionChange={
            onSelectionChange
              ? (event) => onSelectionChange(event.nativeEvent.selection)
              : undefined
          }
          selection={selection}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false);
            onBlur?.();
          }}
          accessibilityLabel={label ?? (suffix ? `Value in ${suffix}` : undefined)}
          accessibilityState={{ disabled: !editable }}
          style={[
            typography.body,
            {
              flex: 1,
              color: theme.colors.foreground,
              minHeight: multiline ? rows * 22 : HIT_TARGET,
              // Android centres single-line text oddly without this, and pins
              // multiline text to the middle of the box instead of the top.
              textAlignVertical: multiline ? "top" : "center",
              paddingVertical: 0,
            },
          ]}
        />
        {suffix ? (
          <Text variant="bodyStrong" tone="muted" numberOfLines={1}>
            {suffix}
          </Text>
        ) : null}
        {showMic ? (
          /*
           * On the right, inside the box: the thumb of a right-handed person
           * holding a tablet or phone is already there, and the field and its
           * mic read as one control. Red with a stop square while listening.
           */
          <Pressable
            onPress={pressMic}
            disabled={micBusyElsewhere || transcribing || phase === "starting"}
            accessibilityRole="button"
            accessibilityLabel={
              listening ? "Stop and fill in" : label ? `Speak ${label}` : "Speak to fill in"
            }
            accessibilityState={{ busy: transcribing, disabled: micBusyElsewhere }}
            hitSlop={6}
            style={({ pressed }) => ({
              width: 40,
              height: 40,
              marginRight: -spacing.sm,
              marginTop: multiline ? -spacing.xs : 0,
              borderRadius: 20,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: listening
                ? theme.colors.destructive
                : pressed
                  ? theme.colors.accent
                  : "transparent",
              opacity: micBusyElsewhere ? 0.35 : 1,
            })}
          >
            {transcribing ? (
              <ActivityIndicator size="small" color={theme.colors.primary} />
            ) : listening ? (
              <Icon icon={Square} size="sm" color={theme.colors.destructiveForeground} />
            ) : (
              <Icon icon={Mic} size="md" tone="primary" />
            )}
          </Pressable>
        ) : null}
      </View>
      {error ? (
        <Text variant="caption" tone="destructive">
          {error}
        </Text>
      ) : listening ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm }}>
          {phase === "recording" ? <VoiceBars level={voiceInput?.level ?? 0} /> : null}
          <Text variant="caption" tone="destructive" style={{ flex: 1 }}>
            {phase === "starting"
              ? "Starting the mic..."
              : `Listening ${formatElapsed(voiceInput?.elapsedMs ?? 0)}. Tap the square when done.`}
          </Text>
        </View>
      ) : transcribing ? (
        <Text variant="caption" tone="muted">
          Filling in what you said...
        </Text>
      ) : voiceNote ? (
        <Text variant="caption" tone="muted">
          {voiceNote}
        </Text>
      ) : hint ? (
        <Text variant="caption" tone="muted">
          {hint}
        </Text>
      ) : null}
    </View>
  );
}

/** How tall each bar stands against the loudest one. */
const BARS = [0.5, 0.8, 1, 0.7, 0.45];

/** Bars that rise with the speaker's voice: proof that the mic hears them. */
function VoiceBars({ level }: { level: number }) {
  const theme = useTheme();
  return (
    <View
      style={{ flexDirection: "row", alignItems: "center", gap: 2, height: 16 }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {BARS.map((share, i) => (
        <View
          key={i}
          style={{
            width: 3,
            height: 3 + 13 * share * level,
            borderRadius: 2,
            backgroundColor: theme.colors.destructive,
          }}
        />
      ))}
    </View>
  );
}
