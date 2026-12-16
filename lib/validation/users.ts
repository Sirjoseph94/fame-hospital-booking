import { z } from "zod";

import { doctorInviteFormSchema } from "@/lib/validation/invites";

export const USER_ROLES = ["patient", "doctor", "admin"] as const;
export const INVITE_METHODS = ["email", "code"] as const;

export type InviteMethod = (typeof INVITE_METHODS)[number];

const { department, bio, consultationFee, yearsExperience } = doctorInviteFormSchema.shape;

/**
 * Admin "Add user" form. Email invites create the account now; invite codes
 * (doctors and admins only) are claimed after the person signs up, so the
 * name is only needed for email invites.
 */
export const userInviteFormSchema = z
  .object({
    fullName: z.string().trim().max(120, "Keep the name under 120 characters."),
    email: z
      .string()
      .trim()
      .min(1, "Enter their email address.")
      .email("Enter a valid email address."),
    role: z.enum(USER_ROLES),
    method: z.enum(INVITE_METHODS),
    specialty: z.string().trim().max(80, "Keep the specialty under 80 characters."),
    department,
    bio,
    consultationFee,
    yearsExperience,
    expiryDays: z.string().trim(),
  })
  .superRefine((values, ctx) => {
    if (values.method === "email" && !values.fullName) {
      ctx.addIssue({ code: "custom", path: ["fullName"], message: "Enter their full name." });
    }
    if (values.role === "doctor" && values.specialty.length < 2) {
      ctx.addIssue({ code: "custom", path: ["specialty"], message: "Enter a specialty." });
    }
    if (values.method === "code") {
      if (values.role === "patient") {
        ctx.addIssue({
          code: "custom",
          path: ["method"],
          message: "Patients can sign up themselves. Send an email invite instead.",
        });
      }
      const days = Number(values.expiryDays);
      if (!Number.isInteger(days) || days < 1 || days > 90) {
        ctx.addIssue({
          code: "custom",
          path: ["expiryDays"],
          message: "Expiry must be between 1 and 90 days.",
        });
      }
    }
  });

export type UserInviteFormFields = z.input<typeof userInviteFormSchema>;

export const defaultUserInviteValues: UserInviteFormFields = {
  fullName: "",
  email: "",
  role: "patient",
  method: "email",
  specialty: "",
  department: "",
  bio: "",
  consultationFee: "",
  yearsExperience: "",
  expiryDays: "7",
};

/** Parsed fee / years from the optional text fields (0 when blank). */
export function parseDoctorNumbers(values: Pick<UserInviteFormFields, "consultationFee" | "yearsExperience">) {
  return {
    consultationFee: values.consultationFee ? Number.parseFloat(values.consultationFee) : 0,
    yearsExperience: values.yearsExperience ? Number.parseInt(values.yearsExperience, 10) : 0,
  };
}
