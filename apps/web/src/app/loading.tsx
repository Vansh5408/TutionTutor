export default function HomeLoading() {
  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-16 space-y-12 animate-pulse">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
        <div className="lg:col-span-7 space-y-5">
          <div className="h-7 w-64 rounded-full bg-slate-200 dark:bg-slate-800" />
          <div className="h-14 w-full max-w-xl rounded-2xl bg-slate-200 dark:bg-slate-800" />
          <div className="h-14 w-3/4 rounded-2xl bg-slate-200 dark:bg-slate-800" />
          <div className="h-14 w-full rounded-2xl bg-slate-200 dark:bg-slate-800" />
        </div>
        <div className="lg:col-span-5 h-80 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900" />
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {[1, 2, 3].map((i) => (
          <div
            key={i}
            className="h-60 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
          />
        ))}
      </div>
    </div>
  );
}
