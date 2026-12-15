export default function LoadingLeadDetail() {
  return <div role="status" aria-label="Đang tải chi tiết cơ hội" className="animate-pulse rounded-lg border border-zinc-200 bg-white p-6">
    <div aria-hidden="true" className="space-y-6">
      <div className="h-7 w-60 rounded bg-zinc-100" />
      <div className="flex gap-4 border-b border-zinc-100 pb-4">
        {[1, 2, 3].map((item) => <div key={item} className="h-9 w-40 rounded bg-zinc-100" />)}
      </div>
      <div className="grid gap-6 sm:grid-cols-2">
        {Array.from({ length: 8 }, (_, index) => <div key={index} className="space-y-2">
          <div className="h-3 w-28 rounded bg-zinc-100" /><div className="h-10 rounded bg-zinc-100" />
        </div>)}
      </div>
    </div>
    <span className="sr-only">Đang tải chi tiết cơ hội…</span>
  </div>;
}
