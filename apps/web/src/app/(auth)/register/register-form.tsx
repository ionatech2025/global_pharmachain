"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import {
  COMPANY_TYPE_LABELS,
  COMPANY_TYPES,
  COUNTRIES,
  type CompanyType,
  detectUserCountry,
  googleIsAuthoritative,
  PASSWORD_HINT,
  type RegisterInput,
  registerSchema,
} from "@pharmachain/core";
import { Button } from "@pharmachain/ui/components/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@pharmachain/ui/components/card";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@pharmachain/ui/components/form";
import { Input } from "@pharmachain/ui/components/input";
import { PasswordInput } from "@pharmachain/ui/components/password-input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@pharmachain/ui/components/select";
import { useRouter } from "next/navigation";
import { signIn } from "next-auth/react";
import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { decodeGoogleIdToken, GoogleSignInButton } from "@/components/google-sign-in-button";
import { api } from "@/lib/api/browser";
import { errorMessage } from "@/lib/api/http";

export function RegisterForm({
  ipCountry,
  queryType = null,
  googleClientId = null,
}: {
  ipCountry: string | null;
  queryType?: string | null;
  googleClientId?: string | null;
}) {
  const router = useRouter();
  const initialType: CompanyType =
    queryType && COMPANY_TYPES.includes(queryType as CompanyType)
      ? (queryType as CompanyType)
      : "RAW_MATERIAL_MANUFACTURER";

  const form = useForm<RegisterInput>({
    resolver: zodResolver(registerSchema),
    mode: "onTouched",
    defaultValues: {
      company: {
        name: "",
        type: initialType,
        country: ipCountry ?? "",
        registrationNumber: "",
        address: "",
        contactPhone: "",
      },
      admin: { name: "", email: "", password: "" },
    },
  });

  // Pre-select the applicant's country: from their IP (resolved on the server)
  // or, failing that, their timezone. When neither is known the field stays
  // empty and asks — a wrong country defaulted onto a regulatory registration is
  // worse than one extra click, so there is deliberately no fallback value.
  useEffect(() => {
    if (!form.getValues("company.country")) {
      const detected = ipCountry ?? detectUserCountry();
      if (detected) form.setValue("company.country", detected, { shouldValidate: true });
    }
  }, [form, ipCountry]);

  // If query param type changes, update form
  useEffect(() => {
    if (queryType && COMPANY_TYPES.includes(queryType as CompanyType)) {
      form.setValue("company.type", queryType as CompanyType);
    }
  }, [queryType, form]);

  const googleIdToken = form.watch("googleIdToken");
  const googleEmail = googleIdToken ? form.watch("admin.email") : null;

  function onGoogleCredential(idToken: string) {
    const claims = decodeGoogleIdToken(idToken);
    if (!googleIsAuthoritative(claims)) {
      toast.error(
        `Google can't confirm that ${claims.email} is yours. Register with a password instead.`,
      );
      return;
    }
    form.setValue("googleIdToken", idToken);
    if (!form.getValues("admin.name") && claims.name) {
      form.setValue("admin.name", claims.name, { shouldValidate: true });
    }
    form.setValue("admin.email", claims.email.toLowerCase(), { shouldValidate: true });
    // undefined, not "": the schema still checks a blank string as a password.
    form.setValue("admin.password", undefined);
    form.clearErrors("admin.password");
  }

  function switchToPassword() {
    form.setValue("googleIdToken", undefined);
    form.setValue("admin.password", "");
  }

  async function onSubmit(values: RegisterInput) {
    try {
      await api.post("/auth/register", values);
      if (values.googleIdToken) {
        // The token that proved the address also signs the new admin in.
        const result = await signIn("google", { idToken: values.googleIdToken, redirect: false });
        if (!result?.error) {
          toast.success("Company registered. Upload your verification documents next.");
          router.push("/dashboard");
          router.refresh();
          return;
        }
      }
      toast.success("Company registered successfully! Redirecting to sign in…");
      router.push(`/login?registered=1&email=${encodeURIComponent(values.admin.email)}`);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h1>Register your company</h1>
        </CardTitle>
        <CardDescription>
          Self-service onboarding — your company starts in “pending verification” until our team
          reviews your compliance documents.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="grid gap-4">
            {googleClientId && (
              <div className="grid gap-2">
                <GoogleSignInButton
                  clientId={googleClientId}
                  text="signup_with"
                  onCredential={onGoogleCredential}
                />
                <p className="text-center text-xs text-muted-foreground">
                  Google fills in your name and email. You still enter your company&apos;s details.
                </p>
              </div>
            )}
            <FormField
              control={form.control}
              name="company.name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Company name</FormLabel>
                  <FormControl>
                    <Input
                      autoComplete="organization"
                      placeholder="e.g. Apex Pharma International"
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="company.type"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Company type</FormLabel>
                  <Select onValueChange={field.onChange} value={field.value}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Select company type…" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent className="max-h-72">
                      {COMPANY_TYPES.map((t) => (
                        <SelectItem key={t} value={t}>
                          {COMPANY_TYPE_LABELS[t]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="company.country"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Country</FormLabel>
                    <Select
                      key={field.value ? "selected" : "empty"}
                      onValueChange={field.onChange}
                      value={field.value || undefined}
                    >
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue placeholder="Select country…" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent className="max-h-72">
                        {COUNTRIES.map((c) => (
                          <SelectItem key={c} value={c}>
                            {c}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="company.registrationNumber"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Registration number</FormLabel>
                    <FormControl>
                      <Input placeholder="e.g. RC-9823412" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
            <FormField
              control={form.control}
              name="company.address"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Registered address</FormLabel>
                  <FormControl>
                    <Input placeholder="Street, City, Postal Code" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="company.contactPhone"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Contact phone</FormLabel>
                  <FormControl>
                    <Input type="tel" autoComplete="tel" placeholder="+256 751 557058" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <div className="mt-2 border-t pt-4">
              <p className="mb-3 text-sm font-medium">Company admin account</p>
              <div className="grid gap-4">
                <FormField
                  control={form.control}
                  name="admin.name"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Full name</FormLabel>
                      <FormControl>
                        <Input autoComplete="name" placeholder="e.g. Dr. Jane Doe" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <div className="grid gap-4 sm:grid-cols-2">
                  <FormField
                    control={form.control}
                    name="admin.email"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Work email</FormLabel>
                        <FormControl>
                          <Input
                            type="email"
                            autoComplete="email"
                            placeholder="jane@company.com"
                            readOnly={Boolean(googleIdToken)}
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  {googleIdToken ? (
                    <div className="grid content-start gap-2 text-sm">
                      <p className="text-muted-foreground">
                        Signing up as{" "}
                        <span className="font-medium text-foreground">{googleEmail}</span> with
                        Google. No password needed.
                      </p>
                      <button
                        type="button"
                        className="justify-self-start text-primary underline"
                        onClick={switchToPassword}
                      >
                        Use a password instead
                      </button>
                    </div>
                  ) : (
                    <FormField
                      control={form.control}
                      name="admin.password"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Password</FormLabel>
                          <FormControl>
                            <PasswordInput
                              autoComplete="new-password"
                              {...field}
                              value={field.value ?? ""}
                            />
                          </FormControl>
                          <FormDescription>{PASSWORD_HINT}</FormDescription>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  )}
                </div>
              </div>
            </div>
            <Button type="submit" disabled={form.formState.isSubmitting} className="w-full">
              {form.formState.isSubmitting ? "Registering…" : "Register company"}
            </Button>
          </form>
        </Form>
      </CardContent>
    </Card>
  );
}
