export default function ClassroomLoading() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-6 space-y-4 animate-pulse">
      <div className="h-16 rounded-2xl border border-slate-800 bg-slate-900" />
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-8 h-[520px] rounded-2xl border border-slate-800 bg-slate-950" />
        <div className="lg:col-span-4 space-y-4">
          <div className="aspect-video rounded-2xl border border-slate-800 bg-slate-900" />
          <div className="aspect-video rounded-2xl border border-slate-800 bg-slate-900" />
          <div className="h-56 rounded-2xl border border-slate-800 bg-slate-900" />
        </div>
      </div>
    </div>
  );
}
