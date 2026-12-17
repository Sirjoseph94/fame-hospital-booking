import { useState } from "react";
import { TextInput, type TextInputProps } from "react-native";

import { colors } from "@/lib/theme-colors";

type FormTextInputKind =
  | "text"
  | "email"
  | "password"
  | "multiline"
  | "number"
  | "phone";

export interface FormTextInputProps extends TextInputProps {
  kind?: FormTextInputKind;
  /** Draws the field in the error colour. */
  invalid?: boolean;
}

const kindProps: Record<FormTextInputKind, TextInputProps> = {
  text: { autoCapitalize: "words" },
  email: {
    autoCapitalize: "none",
    autoComplete: "email",
    inputMode: "email",
    keyboardType: "email-address",
    textContentType: "emailAddress",
  },
  password: { autoCapitalize: "none", autoComplete: "password", secureTextEntry: true, textContentType: "password" },
  number: { inputMode: "numeric", keyboardType: "number-pad" },
  phone: { autoCapitalize: "none", keyboardType: "phone-pad", textContentType: "telephoneNumber" },
  multiline: { multiline: true, textAlignVertical: "top" },
};

export function FormTextInput({ kind = "text", invalid = false, className, onFocus, onBlur, ...props }: FormTextInputProps) {
  const [focused, setFocused] = useState(false);
  return (
    <TextInput
      placeholderTextColor={colors["ink-muted"]}
      {...kindProps[kind]}
      {...props}
      className={[
        "rounded-field border-2 bg-surface px-4 font-sans text-body text-ink web:outline-none",
        kind === "multiline" ? "min-h-28 py-3" : "min-h-secondary py-3",
        focused ? "border-focus" : invalid ? "border-danger" : "border-line-strong",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      onBlur={(event) => {
        setFocused(false);
        onBlur?.(event);
      }}
      onFocus={(event) => {
        setFocused(true);
        onFocus?.(event);
      }}
    />
  );
}
