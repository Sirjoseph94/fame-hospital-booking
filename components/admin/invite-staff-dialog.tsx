import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { zodResolver } from "@hookform/resolvers/zod";
import { addDays, format, parseISO } from "date-fns";
import { useForm, useWatch } from "react-hook-form";

import { Button } from "@/components/ui/button";
import { FormTextField } from "@/components/ui/form-text-field";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { Sheet } from "@/components/ui/sheet";
import { Text } from "@/components/ui/text";
import { copyText } from "@/lib/copy-text";
import { useCreateInvite } from "@/lib/queries/invites";
import { useInviteUser } from "@/lib/queries/users";
import { InviteError, type Invite } from "@/lib/services/invites";
import { UsersError } from "@/lib/services/users";
import { roleLabels, roleSummaries } from "@/lib/user-roles";
import {
  defaultUserInviteValues,
  userInviteFormSchema,
  type InviteMethod,
  type UserInviteFormFields,
} from "@/lib/validation/users";
import type { Role } from "@/types/scheduling";

interface InviteStaffDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Success message for the page's status banner (the dialog closes itself). */
  onInvited: (message: string) => void;
}

const defaultValues: UserInviteFormFields = { ...defaultUserInviteValues, role: "doctor" };

const methodOptions: SegmentedOption<InviteMethod>[] = [
  { value: "email", label: "Email invite" },
  { value: "code", label: "Invite code" },
];

/**
 * Admin: invite a doctor or admin by email (account created now, link to set
 * a password) or with an invite code they enter after signing up. Email
 * invites can also add a patient. Used by Users (and Roster later).
 */
export function InviteStaffDialog({ open, onOpenChange, onInvited }: InviteStaffDialogProps) {
  const inviteUser = useInviteUser();
  const createInvite = useCreateInvite();
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [createdCode, setCreatedCode] = useState<Invite | null>(null);
  const [copied, setCopied] = useState(false);
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const {
    control,
    handleSubmit,
    reset,
    setValue,
    formState: { isValid },
  } = useForm<UserInviteFormFields>({
    resolver: zodResolver(userInviteFormSchema),
    defaultValues,
    mode: "onTouched",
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
    reset(defaultValues);
    setCreatedCode(null);
    setSubmitError(null);
  };

  const chooseMethod = (next: InviteMethod) => {
    setValue("method", next, { shouldValidate: true });
    // Codes are for staff only; patients sign up themselves.
    if (next === "code" && role === "patient") {
      setValue("role", "doctor", { shouldValidate: true });
    }
  };

  const roleOptions: SegmentedOption<Role>[] = [
    ...(method === "email" ? [{ value: "patient" as const, label: roleLabels.patient }] : []),
    { value: "doctor", label: roleLabels.doctor },
    { value: "admin", label: roleLabels.admin },
  ];

  const submit = async (values: UserInviteFormFields) => {
    setSubmitError(null);
    const doctor =
      values.role === "doctor"
        ? { specialty: values.specialty, department: values.department || undefined }
        : undefined;
    try {
      if (values.method === "email") {
        await inviteUser.mutateAsync({ email: values.email, fullName: values.fullName, role: values.role, doctor });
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
        cause instanceof UsersError || cause instanceof InviteError ? cause.message : "Could not send the invite. Try again.",
      );
    }
  };

  const finishCode = () => {
    if (createdCode) {
      onInvited(`Invite code created for ${createdCode.email}. It's listed under Users as "Invite pending".`);
    }
    close();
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

  const footer = createdCode ? (
    <View className="flex-row flex-wrap justify-end gap-3">
      <Button label={copied ? "Copied" : "Copy code"} onPress={() => void copyCode()} size="compact" variant="secondary" />
      <Button label="Done" onPress={finishCode} size="compact" />
    </View>
  ) : (
    <View className="flex-row flex-wrap justify-end gap-3">
      <Button disabled={submitting} label="Cancel" onPress={close} size="compact" variant="secondary" />
      <Button
        disabled={!isValid}
        label={method === "email" ? "Send invite" : "Create code"}
        loading={submitting}
        loadingLabel={method === "email" ? "Sending…" : "Creating…"}
        onPress={() => void handleSubmit(submit)()}
        size="compact"
      />
    </View>
  );

  return (
    <Sheet
      footer={footer}
      onOpenChange={(next) => (next ? onOpenChange(true) : createdCode ? finishCode() : close())}
      open={open}
      title={createdCode ? "Invite code created" : "Invite staff"}
    >
      {createdCode ? (
        <View className="gap-3">
          <Text variant="body">
            Share this code with {createdCode.email}. They sign up (or sign in) with that email, then enter the code under
            Profile → &quot;Have an invite code?&quot;. We don&apos;t email it.
          </Text>
          <Text
            accessibilityLabel={`Invite code ${createdCode.code.split("").join(" ")}`}
            bold
            className="tracking-code"
            selectable
            variant="sheet-title"
          >
            {createdCode.code}
          </Text>
          <Text tone="muted" variant="caption">
            {roleLabels[createdCode.role]} · expires {format(parseISO(createdCode.expiresAt), "d MMM yyyy, HH:mm")}
          </Text>
        </View>
      ) : (
        <>
          <FormTextField autoFocus compact control={control} kind="email" label="Work email" name="email" />

          <View className="gap-2">
            <Text bold variant="body">
              Role
            </Text>
            <SegmentedControl
              accessibilityLabel="Role"
              onChange={(next) => setValue("role", next, { shouldValidate: true })}
              options={roleOptions}
              value={role}
            />
            <Text tone="muted" variant="caption">
              {roleSummaries[role]}
            </Text>
          </View>

          {role === "doctor" ? (
            <>
              <FormTextField compact control={control} label="Specialty" name="specialty" placeholder="Paediatrics" />
              <FormTextField
                compact
                control={control}
                label="Department (optional)"
                name="department"
                placeholder="Outpatients"
              />
            </>
          ) : null}

          <View className="gap-2">
            <Text bold variant="body">
              How to invite them
            </Text>
            <SegmentedControl accessibilityLabel="How to invite them" onChange={chooseMethod} options={methodOptions} value={method} />
            <Text tone="muted" variant="caption">
              {method === "email"
                ? "We create the account now and email them a link to set a password."
                : "You get a code to share. They sign up with this email, then enter the code. Codes can't be resent."}
            </Text>
          </View>

          {method === "email" ? (
            <FormTextField autoComplete="name" compact control={control} label="Full name" name="fullName" />
          ) : (
            <FormTextField
              accessibilityLabel="Invite code expiry in days"
              compact
              control={control}
              kind="number"
              label="Code expires in (days)"
              name="expiryDays"
            />
          )}

          {submitError ? (
            <Text accessibilityLiveRegion="assertive" selectable tone="danger" variant="body">
              {submitError}
            </Text>
          ) : null}
        </>
      )}
    </Sheet>
  );
}
