export type DhpEntity = { key: string; name: string; taxCode: string };

export const DHP_ENTITIES: Record<string, DhpEntity> = {
  "ke-toan": {
    key: "ke-toan",
    name: "CÔNG TY TNHH DỊCH VỤ KẾ TOÁN DHP VIỆT NAM",
    taxCode: "0314379237",
  },
  "dai-ly-thue": {
    key: "dai-ly-thue",
    name: "CÔNG TY TNHH ĐẠI LÝ THUẾ DHP VIỆT NAM",
    taxCode: "0314379238",
  },
};

export const DHP_ENTITY_OPTIONS = Object.values(DHP_ENTITIES).map((e) => ({ id: e.key, label: e.name }));

export const CONTRACT_STATUSES = ["DRAFT", "ACTIVE", "EXPIRED", "TERMINATED", "RENEWED"] as const;
export type ContractStatus = (typeof CONTRACT_STATUSES)[number];

export const CONTRACT_STATUS_LABEL: Record<string, string> = {
  DRAFT: "Nháp",
  ACTIVE: "Đang hiệu lực",
  EXPIRED: "Hết hạn",
  TERMINATED: "Đã thanh lý",
  RENEWED: "Đã tái ký",
};

export const VAT_OPTIONS = [0, 8, 10] as const;
export const TEMPLATE_KIND_LABEL: Record<string, string> = {
  company: "Hợp đồng dịch vụ",
  addendum: "Phụ lục hợp đồng",
};
