import { normalizeAiText } from "@/modules/ai/scope-policy";

type ProposalSource = {
  title: string; personName: string | null; dueText: string | null; notes: string[];
};

const itemMarker = /^\s*(?:[-*+•]\s+|\d+[.)]\s+)/u;
const inlineMetadata = /\s*(?:[;|–—]|-(?=\s))\s*(?=(?:người phụ trách|phụ trách|người thực hiện|thời hạn|hạn chót|deadline|ghi chú)\s*[:：])/iu;
const emptyValues = new Set(["", "chua xac dinh", "chua co", "khong co", "chua ro", "khong ro", "n a",
  "khong co viec can lam", "khong co cong viec", "chua co viec can lam", "khong co dau viec"]);
const roleLabel = /^(?:nhan vien|ke toan|phong|bo phan|truong phong|quan ly|nhom)(?:\s|$)/;

function optionalText(value: string) {
  const text = value.trim().replace(/[.;]+$/u, "").trim();
  return emptyValues.has(normalizeAiText(text)) ? null : text;
}

export function explicitMeetingDate(text: string | null) {
  if (!text) return null;
  const found = new Set<string>();
  for (const match of text.matchAll(/\b(20\d{2})-(\d{2})-(\d{2})\b/g)) found.add(match[0]);
  for (const match of text.matchAll(/\b(\d{1,2})[/.](\d{1,2})[/.](20\d{2})\b/g)) {
    found.add(`${match[3]}-${match[2].padStart(2, "0")}-${match[1].padStart(2, "0")}`);
  }
  if (found.size !== 1) return null;
  const date = [...found][0];
  const parsed = new Date(`${date}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date ? date : null;
}

function parseMetadata(text: string, target: ProposalSource) {
  const colon = text.search(/[:：]/u);
  if (colon < 0) return false;
  const label = normalizeAiText(text.slice(0, colon));
  const value = optionalText(text.slice(colon + 1));
  if (["nguoi phu trach", "phu trach", "nguoi thuc hien", "nguoi nhan viec"].includes(label)) {
    target.personName = value;
  } else if (["thoi han", "han", "han chot", "deadline"].includes(label)) {
    target.dueText = value;
  } else if (["ghi chu", "mo ta", "chi tiet"].includes(label)) {
    if (value) target.notes.push(value);
  } else return false;
  return true;
}

export function parseMeetingActionItems(actionItems: string): ProposalSource[] {
  const items: ProposalSource[] = [];
  let current: ProposalSource | undefined;
  let afterBlank = false;

  for (const row of actionItems.split(/\r?\n/u)) {
    const line = row.trim().replaceAll("**", "").replaceAll("__", "");
    if (!line) {
      afterBlank = true;
      continue;
    }
    const fields = line.replace(itemMarker, "").split(inlineMetadata);
    if (current && parseMetadata(fields[0], current)) {
      for (const field of fields.slice(1)) parseMetadata(field, current);
      afterBlank = false;
      continue;
    }

    const title = optionalText(fields[0].replace(/[:：]+$/u, ""));
    if (!title || ["viec can lam", "danh sach cong viec", "cong viec can thuc hien"].includes(normalizeAiText(title))) continue;
    if (!current || itemMarker.test(line) || afterBlank) {
      current = { title, personName: null, dueText: null, notes: [] };
      items.push(current);
    } else {
      current.notes.push(title);
    }
    for (const field of fields.slice(1)) parseMetadata(field, current);
    afterBlank = false;
  }

  return [...new Map(items.map(item => [JSON.stringify(item), item])).values()];
}

export function isMeetingDepartment(name: string) {
  return /^(?:(?:phòng|bộ phận|nhóm|tổ|đội)\s+\S|ban (?:giám đốc|điều hành|quản lý)(?:\s|$))/iu.test(name.trim());
}

export function splitMeetingActionOwners(value: string | null) {
  return [...new Set((value ?? "").split(/[,;\n]+/u).flatMap(part => {
    const name = part.trim();
    return isMeetingDepartment(name) ? [name] : name.split(/\s+và\s+|\s*&\s*/iu);
  }).map(name => optionalText(name)).filter((name): name is string => name !== null))];
}

export function matchMeetingTaskAssignee(name: string | null, assignees: { id: string; name: string }[]) {
  const normalized = normalizeAiText(name ?? "").replace(/^(?:anh|chi|ong|ba|ban|co|chu)\s+/u, "");
  if (!normalized || roleLabel.test(normalized)) return null;
  const matchLastName = !normalized.includes(" ") && normalized.length > 1;
  const matches = assignees.filter((assignee) => {
    const fullName = normalizeAiText(assignee.name);
    return fullName === normalized || (matchLastName && fullName.endsWith(` ${normalized}`));
  });
  return matches.length === 1 ? matches[0].id : null;
}
