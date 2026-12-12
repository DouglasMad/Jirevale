import type { ReactNode } from "react";
import Image from "next/image";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-emerald-50 via-background to-amber-50 p-4">
      <div className="w-full max-w-2xl">
        <div className="mb-6 flex justify-center">
          <Image src="/logo-jirevale.png" alt="Jirevale" width={629} height={192} priority className="h-14 w-auto" />
        </div>
        {children}
      </div>
    </div>
  );
}
