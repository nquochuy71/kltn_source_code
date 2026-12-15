export const banks = [
  ["970436", "Vietcombank"],
  ["970415", "VietinBank"], ["970418", "BIDV"], ["970405", "Agribank"],
  ["970422", "MB"], ["970407", "Techcombank"], ["970432", "VPBank"],
  ["970423", "TPBank"], ["970403", "Sacombank"], ["970437", "HDBank"],
  ["970441", "VIB"], ["970443", "SHB"], ["970448", "OCB"],
  ["970425", "ABBANK"], ["970409", "Bac A Bank"], ["970438", "BaoViet Bank"],
  ["970431", "Eximbank"], ["970449", "LienVietPostBank (LPBank)"],
  ["970428", "Nam A Bank"], ["970419", "NCB"], ["970414", "OceanBank (MBV)"],
  ["970412", "PVcomBank"], ["970440", "SeABank"], ["970429", "SCB"],
  ["970400", "Saigonbank"], ["970433", "VietBank"], ["970427", "VietABank"],
  ["970454", "BVBank"], ["970416", "ACB"],
] as const;

export const defaultTransferContent = "PHI DICH VU KLTN";

export function normalizeTransferContent(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "D").toUpperCase().replace(/[^A-Z0-9 ]/g, " ")
    .replace(/ +/g, " ").trim().slice(0, 50).trimEnd();
}

export function generateVietQrEmvPayload(input: {
  bankBin: string;
  accountNumber: string;
  amount?: number;
  content: string;
}) {
  const tlv = (tag: string, value: string) => tag + String(value.length).padStart(2, "0") + value;
  const recipient = tlv("00", input.bankBin) + tlv("01", input.accountNumber);
  const merchant = tlv("00", "A000000727") + tlv("01", recipient) + tlv("02", "QRIBFTTA");
  const content = normalizeTransferContent(input.content);
  const data = tlv("00", "01") + tlv("01", input.amount ? "12" : "11")
    + tlv("38", merchant) + tlv("53", "704")
    + (input.amount ? tlv("54", String(input.amount)) : "") + tlv("58", "VN")
    + (content ? tlv("62", tlv("08", content)) : "") + "6304";
  let crc = 0xffff;
  for (const char of data) {
    crc ^= char.charCodeAt(0) << 8;
    for (let bit = 0; bit < 8; bit++) {
      crc = ((crc << 1) ^ (crc & 0x8000 ? 0x1021 : 0)) & 0xffff;
    }
  }
  return data + crc.toString(16).toUpperCase().padStart(4, "0");
}
