const DIGITS = ["không", "một", "hai", "ba", "bốn", "năm", "sáu", "bảy", "tám", "chín"];

function readTriple(n: number, hasHigher: boolean): string {
  const tram = Math.floor(n / 100);
  const chuc = Math.floor((n % 100) / 10);
  const donvi = n % 10;
  const parts: string[] = [];

  if (tram > 0) {
    parts.push(DIGITS[tram], "trăm");
  } else if (hasHigher && (chuc > 0 || donvi > 0)) {
    parts.push("không", "trăm");
  }

  if (chuc > 1) {
    parts.push(DIGITS[chuc], "mươi");
    if (donvi === 1) parts.push("mốt");
    else if (donvi === 5) parts.push("lăm");
    else if (donvi > 0) parts.push(DIGITS[donvi]);
  } else if (chuc === 1) {
    parts.push("mười");
    if (donvi === 5) parts.push("lăm");
    else if (donvi > 0) parts.push(DIGITS[donvi]);
  } else if (donvi > 0) {
    if (tram > 0 || hasHigher) parts.push("lẻ");
    parts.push(DIGITS[donvi]);
  }

  return parts.join(" ");
}

function scaleWord(k: number): string {
  const base = ["", "nghìn", "triệu"][k % 3];
  const ty = "tỷ ".repeat(Math.floor(k / 3)).trim();
  return [base, ty].filter(Boolean).join(" ");
}

export function readVietnameseMoney(input: number | bigint): string {
  let n = typeof input === "bigint" ? input : BigInt(Math.round(input));
  if (n < 0n) return "Âm " + readVietnameseMoney(-n).replace(/^./, (c) => c.toLowerCase());
  if (n === 0n) return "Không đồng./.";

  const isRoundThousand = n % 1000n === 0n;
  const triples: number[] = [];
  while (n > 0n) {
    triples.push(Number(n % 1000n));
    n /= 1000n;
  }

  const parts: string[] = [];
  for (let k = triples.length - 1; k >= 0; k--) {
    const t = triples[k];
    if (t === 0) continue;
    const words = readTriple(t, parts.length > 0);
    const sc = scaleWord(k);
    parts.push(sc ? `${words} ${sc}` : words);
  }

  let s = parts.join(" ").replace(/\s+/g, " ").trim();
  s = s.charAt(0).toUpperCase() + s.slice(1);
  return `${s} đồng${isRoundThousand ? " chẵn" : ""}./.`;
}

export function groupDot(v: number | bigint): string {
  const neg = typeof v === "bigint" ? v < 0n : v < 0;
  const abs = typeof v === "bigint" ? (v < 0n ? -v : v) : Math.abs(Math.round(v));
  const grouped = abs.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return neg ? "-" + grouped : grouped;
}
