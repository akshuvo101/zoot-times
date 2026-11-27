import ResetPasswordForm from "./reset-password-form";

export const metadata = {
  title: "Reset owner password | Zoot Times",
  robots: { index: false, follow: false },
};

export default function ResetPasswordPage() {
  return (
    <main className="admin-theme container-main flex min-h-screen items-center justify-center py-16">
      <ResetPasswordForm />
    </main>
  );
}
