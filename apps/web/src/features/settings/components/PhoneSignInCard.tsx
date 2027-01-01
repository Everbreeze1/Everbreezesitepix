import { useState } from "react";
import { Loader2, Smartphone } from "lucide-react";
import { confirmAddPhoneCode, formatPhone, removePhone, sendAddPhoneCode } from "@everlumen/shared";
import { toast } from "sonner";
import { PhoneCodeForm } from "@/components/PhoneCodeForm";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";
import { useAuthProviders } from "@/hooks/use-auth-providers";
import { supabase } from "@/integrations/everlumen/client";

/**
 * Add, change or remove the number a person can sign in with.
 *
 * Hidden until texted codes are switched on, except for somebody who already
 * has a number: they must always be able to take it off.
 */
export function PhoneSignInCard() {
  const { user } = useAuth();
  const { phone: available } = useAuthProviders();
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);

  if (!user || (!available && !user.phone)) return null;

  const remove = async () => {
    setRemoving(true);
    const { error } = await removePhone(supabase);
    setRemoving(false);
    if (error) toast.error(error);
    else toast.success("Phone number removed. You can still sign in with your email.");
  };

  return (
    <div className="rounded-2xl border border-border bg-card/[0.55] p-5">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <Smartphone className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="font-manrope text-base font-extrabold text-foreground">Phone number</div>
          <p className="font-manrope text-xs text-muted-foreground">
            {user.phone
              ? `${formatPhone(user.phone)} can be used to sign in.`
              : "Add a number to sign in with a texted code."}
          </p>
        </div>
        <div className="flex gap-2">
          {available && (
            <Button
              variant="outline"
              className="rounded-lg font-manrope font-bold"
              onClick={() => setEditing((on) => !on)}
            >
              {editing ? "Cancel" : user.phone ? "Change" : "Add number"}
            </Button>
          )}
          {user.phone && !editing && (
            <Button
              variant="outline"
              className="rounded-lg font-manrope font-bold"
              disabled={removing}
              onClick={() => void remove()}
            >
              {removing && <Loader2 className="h-4 w-4 animate-spin" />} Remove
            </Button>
          )}
        </div>
      </div>
      {editing && available && (
        <div className="mt-5 max-w-[420px]">
          <PhoneCodeForm
            onSend={(phone) => sendAddPhoneCode(supabase, phone)}
            onConfirm={(phone, code) => confirmAddPhoneCode(supabase, user.id, phone, code)}
            onDone={() => {
              setEditing(false);
              toast.success("Phone number added. You can now sign in with it.");
            }}
            confirmLabel="Confirm number"
          />
        </div>
      )}
    </div>
  );
}
