import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import { zodResolver } from "@hookform/resolvers/zod";
import { addDays, format, parseISO } from "date-fns";
import { Controller, useForm, useWatch } from "react-hook-form";

import { ChoiceChips } from "@/components/admin/choice-chips";
import { FieldError } from "@/components/ui/field-error";
import { FormTextField } from "@/components/ui/form-text-field";
import { Sheet } from "@/components/ui/sheet";
import { copyText } from "@/lib/copy-text";
import { useCreateInvite } from "@/lib/queries/invites";
import { useInviteUser } from "@/lib/queries/users";
import { InviteError, type Invite } from "@/lib/services/invites";
import { UsersError } from "@/lib/services/users";
import { roleLabels } from "@/lib/user-roles";
import {
  defaultUserInviteValues,
  parseDoctorNumbers,
  userInviteFormSchema,
  type InviteMethod,
  type UserInviteFormFields,
} from "@/lib/validation/users";
import type { Role } from "@/types/scheduling";

interface AddUserSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called after an email invite is sent (the sheet closes itself). */
  onInvited: (message: string) => void;
}

const roleChoices: { value: Role; label: string }[] = [
  { value: "patient", label: roleLabels.patient },
  { value: "doctor", label: roleLabels.doctor },
  { value: "admin", label: roleLabels.admin },
];

/** Admin: add a patient, doctor or admin by email invite or invite code. */
export function AddUserSheet({ open, onOpenChange, onInvited }: AddUserSheetProps) {
  const inviteUser = useInviteUser();
  const createInvite = useCreateInvite();
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [createdCode, setCreatedCode] = useState<Invite | null>(null);
  const [copied, setCopied] = useState(false);
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const { control, handleSubmit, reset, setValue } = useForm<UserInviteFormFields>({
    resolver: zodResolver(userInviteFormSchema),
    defaultValues: defaultUserInviteValues,
  });
  const role = useWatch({ control, name: "role" });
  const method = useWatch({ control, name: "method" });
  const submitting = inviteUser.isPending || createInvite.isPending;

  useEffect(
    () => () => {
      if (copiedTimerRef.current) {
        clearTimeout(copiedTimerRef.current);
      }
    },
    [],
  );

  const close = () => {
    onOpenChange(false);
    reset(defaultUserInviteValues);
    setCreatedCode(null);
    setSubmitError(null);
  };

  const chooseRole = (next: Role) => {
    setValue("role", next);
    // Patients sign up themselves; codes are only for staff.
    if (next === "patient") {
      setValue("method", "email");
    }
  };

  const submit = async (values: UserInviteFormFields) => {
    setSubmitError(null);
    const numbers = parseDoctorNumbers(values);
    const doctor =
      values.role === "doctor"
        ? {
            specialty: values.specialty,
            department: values.department || undefined,
            bio: values.bio || undefined,
            ...numbers,
          }
        : undefined;
    try {
      if (values.method === "email") {
        await inviteUser.mutateAsync({
          email: values.email,
          fullName: values.fullName,
          role: values.role,
          doctor,
        });
        onInvited(`Invite emailed to ${values.email.trim()}. They'll set a password from the link.`);
        close();
        return;
      }
      if (values.role === "patient") {
        return;
      }
      const invite = await createInvite.mutateAsync({
        email: values.email,
        role: values.role,
        ...doctor,
        expiresAt: addDays(new Date(), Number(values.expiryDays)).toISOString(),
      });
      setCreatedCode(invite);
    } catch (cause) {
      setSubmitError(
        cause instanceof UsersError || cause instanceof InviteError
          ? cause.message
          : "Could not add this user. Try again.",
      );
    }
  };

  const copyCode = async () => {
    if (!createdCode) return;
    if (await copyText(createdCode.code)) {
      setCopied(true);
      if (copiedTimerRef.current) {
        clearTimeout(copiedTimerRef.current);
      }
      copiedTimerRef.current = setTimeout(() => setCopied(false), 2000);
    }
  };

  const methodChoices: { value: InviteMethod; label: string; disabled?: boolean }[] = [
    { value: "email", label: "Email invite" },
    { value: "code", label: "Invite code", disabled: role === "patient" },
  ];

  return (
    <Sheet open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())} title="Add user">
      {createdCode ? (
        <View className="gap-3">
          <Text className="text-sm text-ink-muted">
            Share this code with {createdCode.email}. They sign up (or sign in) with that email,
            then enter the code under Profile → &quot;Have an invite code?&quot;. We don&apos;t email it.
          </Text>
          <Text
            accessibilityLabel={`Invite code ${createdCode.code.split("").join(" ")}`}
            className="font-mono text-2xl font-semibold tracking-widest text-ink"
            selectable
          >
            {createdCode.code}
          </Text>
          <Text className="text-xs text-ink-muted">
            {roleLabels[createdCode.role]} · expires{" "}
            {format(parseISO(createdCode.expiresAt), "MMM d, yyyy · h:mm a")}
          </Text>
          <View className="flex-row gap-2">
            <Pressable
              accessibilityLabel={`Copy invite code ${createdCode.code}`}
              accessibilityRole="button"
              className="min-h-12 flex-1 items-center justify-center rounded-xl border border-primary px-3 web:hover:opacity-90"
              onPress={() => void copyCode()}
            >
              <Text className="font-semibold text-primary">{copied ? "Copied" : "Copy code"}</Text>
            </Pressable>
            <Pressable
              accessibilityLabel="Done"
              accessibilityRole="button"
              className="min-h-12 flex-1 items-center justify-center rounded-xl bg-primary px-3 web:hover:opacity-90"
              onPress={close}
            >
              <Text className="font-semibold text-surface">Done</Text>
            </Pressable>
          </View>
        </View>
      ) : (
        <>
          <View className="gap-2">
            <Text className="text-sm font-medium text-ink">Role</Text>
            <ChoiceChips accessibilityLabel="Role" choices={roleChoices} value={role} onChange={chooseRole} />
          </View>
          <View className="gap-2">
            <Text className="text-sm font-medium text-ink">How to add them</Text>
            <Controller
              control={control}
              name="method"
              render={({ field, fieldState }) => (
                <>
                  <ChoiceChips
                    accessibilityLabel="Invite method"
                    choices={methodChoices}
                    value={field.value}
                    onChange={field.onChange}
                  />
                  <FieldError message={fieldState.error?.message} />
                </>
              )}
            />
            <Text className="text-xs text-ink-muted">
              {method === "email"
                ? "We create the account and email them a link to set a password."
                : "You get a code to share. They sign up with this email, then enter the code."}
            </Text>
          </View>

          {method === "email" ? (
            <FormTextField compact control={control} label="Full name" name="fullName" autoComplete="name" />
          ) : null}
          <FormTextField compact control={control} label="Email" name="email" kind="email" />

          {role === "doctor" ? (
            <>
              <FormTextField compact control={control} label="Specialty" name="specialty" />
              <FormTextField
                compact
                control={control}
                label="Department (optional)"
                name="department"
                placeholder="Outpatients"
              />
              <FormTextField compact control={control} label="Bio (optional)" name="bio" kind="multiline" />
              <View className="flex-row gap-3">
                <View className="min-w-0 flex-1">
                  <FormTextField
                    compact
                    control={control}
                    label="Fee (optional)"
                    name="consultationFee"
                    accessibilityLabel="Consultation fee"
                    kind="number"
                  />
                </View>
                <View className="min-w-0 flex-1">
                  <FormTextField
                    compact
                    control={control}
                    label="Years (optional)"
                    name="yearsExperience"
                    accessibilityLabel="Years of experience"
                    kind="number"
                  />
                </View>
              </View>
            </>
          ) : null}

          {method === "code" ? (
            <FormTextField
              compact
              control={control}
              label="Code expires in (days)"
              name="expiryDays"
              accessibilityLabel="Invite code expiry in days"
              kind="number"
            />
          ) : null}

          {submitError ? (
            <Text accessibilityLiveRegion="assertive" className="text-sm text-danger">
              {submitError}
            </Text>
          ) : null}

          <Pressable
            accessibilityLabel={method === "email" ? "Send email invite" : "Create invite code"}
            accessibilityRole="button"
            accessibilityState={{ busy: submitting, disabled: submitting }}
            className="min-h-12 items-center justify-center rounded-xl bg-primary px-4 web:hover:opacity-90"
            disabled={submitting}
            onPress={() => void handleSubmit(submit)()}
          >
            {submitting ? (
              <ActivityIndicator color="white" />
            ) : (
              <Text className="text-base font-semibold text-surface">
                {method === "email" ? "Send invite" : "Create code"}
              </Text>
            )}
          </Pressable>
        </>
      )}
    </Sheet>
  );
}
