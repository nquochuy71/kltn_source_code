export const dynamic = "force-dynamic";
export const revalidate = 0;

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-16 has-[[data-settings-full-width]]:max-w-none">
      <div className="w-full">{children}</div>
    </div>
  );
}
