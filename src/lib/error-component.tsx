import type { ErrorComponentProps } from "@tanstack/react-router";

export function AppErrorComponent({ error }: ErrorComponentProps) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-bg px-6 text-center font-mono text-fg uppercase">
      <p className="text-sm tracking-widest">[ SYSTEM FAULT ]</p>
      <h1 className="text-lg">SOMETHING WENT WRONG</h1>
      <p className="max-w-md text-sm break-words text-dim">
        {error.message || "AN UNEXPECTED ERROR OCCURRED. RELOAD THE PAGE."}
      </p>
    </main>
  );
}
