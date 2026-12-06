export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-6xl items-center px-5 py-16 sm:px-8">
      <section className="w-full rounded-3xl border border-[var(--border)] bg-white p-7 shadow-[0_12px_40px_rgba(16,24,40,0.05)] sm:p-12">
        <div className="mb-10 flex items-center gap-3">
          <div
            aria-hidden="true"
            className="grid size-11 place-items-center rounded-2xl bg-[var(--accent)] text-lg font-semibold text-white shadow-[0_5px_14px_rgba(99,91,255,0.22)]"
          >
            P
          </div>
          <div>
            <p className="text-lg font-semibold tracking-tight">PostDiao</p>
            <p className="text-xs tracking-[0.18em] text-[var(--muted)]">SOCIAL COMMERCE PLATFORM</p>
          </div>
        </div>

        <p className="mb-3 text-xs font-semibold uppercase tracking-[0.2em] text-[var(--accent)]">
          Migration foundation · v3.1
        </p>
        <h1 className="max-w-2xl text-3xl font-semibold leading-tight tracking-tight sm:text-5xl">
          วางรากฐานแพลตฟอร์มใหม่ โดยไม่รบกวนระบบ Production เดิม
        </h1>
        <p className="mt-5 max-w-2xl text-base leading-7 text-[var(--muted)]">
          พื้นที่ Next.js App Router สำหรับทยอยย้ายระบบไปยัง Supabase
          พร้อมคงแอป Vite / Express เดิมไว้จนกว่าจะผ่านการทดสอบและตรวจสอบความเท่าเทียมของฟีเจอร์
        </p>

        <div className="mt-10 grid gap-3 sm:grid-cols-3">
          {[
            ["Application", "Next.js App Router"],
            ["Database", "Supabase PostgreSQL"],
            ["Release strategy", "Incremental migration"],
          ].map(([label, value]) => (
            <div key={label} className="rounded-2xl border border-[var(--border)] bg-[#fbfbfa] p-4">
              <p className="text-xs text-[var(--muted)]">{label}</p>
              <p className="mt-2 text-sm font-semibold">{value}</p>
            </div>
          ))}
        </div>

        <p className="mt-8 text-xs text-[var(--muted)]">
          Migration shell only — existing production routes and data remain unchanged.
        </p>
      </section>
    </main>
  );
}
