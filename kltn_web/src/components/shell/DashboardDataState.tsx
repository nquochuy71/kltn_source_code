export function DashboardDataState({ label, error, onRetry }: {
  label: string;
  error?: string;
  onRetry: () => void;
}) {
  return (
    <div className="rounded-lg border border-zinc-200 bg-white p-6 text-sm">
      {error ? (
        <div role="alert" className="text-red-700">
          {error} <button type="button" className="ml-2 font-semibold underline" onClick={onRetry}>Thử lại</button>
        </div>
      ) : <p role="status" className="text-zinc-500">{label}</p>}
    </div>
  );
}
