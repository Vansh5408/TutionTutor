export default function TeacherDetailLoading() {
  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-10 space-y-6 animate-pulse">
      <div className="h-4 w-36 rounded bg-slate-200 dark:bg-slate-800" />
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <div className="lg:col-span-7 space-y-6">
          <div className="h-80 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900" />
          <div className="h-48 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900" />
        </div>
        <div className="lg:col-span-5 h-[520px] rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900" />
      </div>
    </div>
  );
}
