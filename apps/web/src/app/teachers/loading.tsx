export default function TeachersLoading() {
  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-10 space-y-8 animate-pulse">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-2">
          <div className="h-9 w-72 rounded-xl bg-slate-200 dark:bg-slate-800" />
          <div className="h-4 w-96 max-w-full rounded-lg bg-slate-200 dark:bg-slate-800" />
        </div>
        <div className="h-10 w-40 rounded-xl bg-slate-200 dark:bg-slate-800" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <div className="lg:col-span-3 h-96 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900" />
        <div className="lg:col-span-9 grid grid-cols-1 md:grid-cols-2 gap-5">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-64 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
            />
          ))}
        </div>
      </div>
    </div>
  );
}
