export function workTitle(title: string, period?: string | null) {
  const suffix = period ? ` - Kỳ ${period}` : '';
  if (!suffix || !title.endsWith(suffix)) return title;
  const name = title.slice(0, -suffix.length).trim();
  const repeated = /^(.+) \((.+)\)$/.exec(name);
  return (repeated && repeated[1] === repeated[2] ? repeated[1] : name) || title;
}
