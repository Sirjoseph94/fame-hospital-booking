import { isInviteLink, parseAuthLink } from "@/lib/auth-link";
import { inviteErrorMessage, mapManagedUser } from "@/lib/services/users";
import { roleLabels, userBadges } from "@/lib/user-roles";
import {
  defaultUserInviteValues,
  parseDoctorNumbers,
  userInviteFormSchema,
} from "@/lib/validation/users";

jest.mock("@/lib/supabase", () => ({ supabase: {} }));
jest.mock("@/lib/services/auth", () => ({ getPasswordResetRedirectUrl: () => "app://reset-password" }));
jest.mock("@/lib/services/accounts", () => ({ AccountError: class extends Error {}, accountsService: {} }));

function issuePaths(values: Partial<typeof defaultUserInviteValues>): string[] {
  const result = userInviteFormSchema.safeParse({ ...defaultUserInviteValues, ...values });
  return result.success ? [] : result.error.issues.map((issue) => issue.path.join("."));
}

describe("userInviteFormSchema", () => {
  it("accepts a patient email invite", () => {
    expect(issuePaths({ fullName: "Ada Obi", email: "ada@example.com" })).toEqual([]);
  });

  it("needs a name for email invites but not for codes", () => {
    expect(issuePaths({ email: "ada@example.com" })).toEqual(["fullName"]);
    expect(issuePaths({ email: "ada@example.com", role: "admin", method: "code" })).toEqual([]);
  });

  it("requires a specialty for doctors", () => {
    expect(issuePaths({ fullName: "Dr Bo", email: "bo@example.com", role: "doctor" })).toEqual([
      "specialty",
    ]);
    expect(
      issuePaths({ fullName: "Dr Bo", email: "bo@example.com", role: "doctor", specialty: "GP" }),
    ).toEqual([]);
  });

  it("refuses invite codes for patients and checks the expiry", () => {
    expect(issuePaths({ email: "p@example.com", method: "code" })).toEqual(["method"]);
    expect(issuePaths({ email: "a@example.com", role: "admin", method: "code", expiryDays: "0" })).toEqual([
      "expiryDays",
    ]);
    expect(issuePaths({ email: "a@example.com", role: "admin", method: "code", expiryDays: "91" })).toEqual([
      "expiryDays",
    ]);
  });

  it("validates email, fee and years", () => {
    expect(issuePaths({ fullName: "X", email: "not-an-email" })).toEqual(["email"]);
    expect(
      issuePaths({
        fullName: "Dr Bo",
        email: "bo@example.com",
        role: "doctor",
        specialty: "GP",
        consultationFee: "-1",
        yearsExperience: "x",
      }),
    ).toEqual(["consultationFee", "yearsExperience"]);
  });

  it("parses optional doctor numbers", () => {
    expect(parseDoctorNumbers({ consultationFee: "", yearsExperience: "" })).toEqual({
      consultationFee: 0,
      yearsExperience: 0,
    });
    expect(parseDoctorNumbers({ consultationFee: "25.5", yearsExperience: "7" })).toEqual({
      consultationFee: 25.5,
      yearsExperience: 7,
    });
  });
});

describe("userBadges", () => {
  it("shows the role, then pending invite and inactive", () => {
    expect(userBadges({ role: "patient", isActive: true, emailConfirmed: true })).toEqual([
      { label: "Patient", tone: "neutral" },
    ]);
    expect(userBadges({ role: "doctor", isActive: false, emailConfirmed: false })).toEqual([
      { label: "Doctor", tone: "primary" },
      { label: "Invite pending", tone: "warning" },
      { label: "Inactive", tone: "neutral" },
    ]);
    expect(roleLabels.admin).toBe("Admin");
  });
});

describe("parseAuthLink", () => {
  it("reads implicit-flow tokens from the hash", () => {
    const link = parseAuthLink(
      "https://app.example/reset-password#access_token=abc&refresh_token=def&expires_in=3600&type=invite",
    );
    expect(link).toMatchObject({ accessToken: "abc", refreshToken: "def", type: "invite" });
    expect(isInviteLink(link)).toBe(true);
  });

  it("reads token_hash links and errors", () => {
    expect(parseAuthLink("fame-hospital://reset-password?token_hash=xyz&type=recovery")).toMatchObject({
      tokenHash: "xyz",
      type: "recovery",
    });
    const expired = parseAuthLink(
      "https://app.example/reset-password#error=access_denied&error_description=Email+link+is+invalid+or+has+expired",
    );
    expect(expired.errorDescription).toBe("Email link is invalid or has expired");
    expect(isInviteLink(expired)).toBe(false);
  });

  it("handles missing URLs", () => {
    expect(parseAuthLink(null)).toEqual({});
    expect(parseAuthLink("https://app.example/reset-password")).toEqual({
      type: undefined,
      accessToken: undefined,
      refreshToken: undefined,
      tokenHash: undefined,
      errorDescription: undefined,
    });
  });
});

describe("users service helpers", () => {
  it("maps admin_list_users rows", () => {
    expect(
      mapManagedUser({
        id: "u1",
        full_name: "Ada",
        email: "ada@example.com",
        role: "doctor",
        is_active: true,
        phone: null,
        created_at: "2026-01-01T00:00:00Z",
        last_sign_in_at: null,
        email_confirmed: false,
        specialty: "GP",
        department: null,
      }),
    ).toEqual({
      id: "u1",
      fullName: "Ada",
      email: "ada@example.com",
      role: "doctor",
      isActive: true,
      phone: undefined,
      createdAt: "2026-01-01T00:00:00Z",
      lastSignInAt: undefined,
      emailConfirmed: false,
      specialty: "GP",
      department: undefined,
    });
  });

  it("explains Edge Function errors", () => {
    expect(inviteErrorMessage(409, "EMAIL_EXISTS")).toBe(
      "This email already has an account; change their role in Users instead.",
    );
    expect(inviteErrorMessage(409, "INVITE_PENDING")).toMatch(/already been invited/);
    expect(inviteErrorMessage(403, "FORBIDDEN")).toBe("Only administrators can manage users.");
    expect(inviteErrorMessage(500, "SETUP_FAILED", "Setup failed.")).toBe("Setup failed.");
    expect(inviteErrorMessage(undefined, undefined)).toBe("The invite could not be sent. Try again.");
  });
});
