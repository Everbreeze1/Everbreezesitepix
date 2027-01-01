import { useEffect, useState } from "react";
import { View } from "react-native";
import { confirmAddPhoneCode, formatPhone, removePhone, sendAddPhoneCode } from "@everlumen/shared";
import { PhoneCodeForm } from "@/components/PhoneCodeForm";
import { useAuth } from "@/lib/auth";
import { fetchSignInMethods } from "@/lib/auth-providers";
import { supabase } from "@/lib/supabase";
import { spacing } from "@/theme";
import { Button, SectionHeader, Text } from "@/ui";

/**
 * Add, change or remove the number a person can sign in with.
 *
 * Hidden until texted codes are switched on, except for somebody who already
 * has a number: they must always be able to take it off.
 */
export function PhoneSignInSection() {
  const { user } = useAuth();
  const [available, setAvailable] = useState(false);
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void fetchSignInMethods().then((found) => {
      if (!cancelled) setAvailable(found.phone);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!user || (!available && !user.phone)) return null;

  async function remove() {
    setRemoving(true);
    setNote(null);
    const { error } = await removePhone(supabase);
    setRemoving(false);
    setNote(
      error
        ? { ok: false, text: error }
        : { ok: true, text: "Number removed. You can still sign in with your email." },
    );
  }

  return (
    <View style={{ gap: spacing.md }}>
      <SectionHeader title="Phone number" />
      <Text variant="body" tone="muted">
        {user.phone
          ? `${formatPhone(user.phone)} can be used to sign in.`
          : "Add a number to sign in with a texted code."}
      </Text>
      {note ? (
        <Text variant="caption" tone={note.ok ? "success" : "destructive"}>
          {note.text}
        </Text>
      ) : null}
      {editing && available ? (
        <PhoneCodeForm
          onSend={(phone) => sendAddPhoneCode(supabase, phone)}
          onConfirm={(phone, code) => confirmAddPhoneCode(supabase, user.id, phone, code)}
          onDone={() => {
            setEditing(false);
            setNote({ ok: true, text: "Number added. You can now sign in with it." });
          }}
          confirmLabel="Confirm number"
        />
      ) : null}
      {available ? (
        <Button
          label={editing ? "Cancel" : user.phone ? "Change number" : "Add number"}
          variant="secondary"
          fullWidth
          onPress={() => {
            setNote(null);
            setEditing((on) => !on);
          }}
        />
      ) : null}
      {user.phone && !editing ? (
        <Button
          label="Remove number"
          variant="ghost"
          fullWidth
          loading={removing}
          onPress={() => void remove()}
        />
      ) : null}
    </View>
  );
}
