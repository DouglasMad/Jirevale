import type { ReactNode } from "react";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-teal-50 via-background to-amber-50 p-4">
      <div className="w-full max-w-2xl">
        <div className="mb-6 flex items-center justify-center gap-2">
          <div className="flex size-9 items-center justify-center rounded-lg bg-primary font-bold text-primary-foreground">J</div>
          <span className="text-2xl font-semibold tracking-tight">Jirevale</span>
        </div>
        {children}
      </div>
    </div>
  );
}
