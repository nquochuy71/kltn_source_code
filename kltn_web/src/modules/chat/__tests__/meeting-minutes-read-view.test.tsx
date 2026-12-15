import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { MeetingMinutesReadView } from "../components/MeetingMinutesReadView";
import { extractMeetingTaskProposals } from "../meeting-task-proposals";

vi.mock("@/components/ui/UserProfilePopover", () => ({
  UserProfilePopover: ({ assignee }: { assignee: { id: string; name: string } }) =>
    createElement("button", { "data-profile-id": assignee.id }, assignee.name),
}));

describe("meeting minutes read view", () => {
  it("renders action cards with a matched profile, a department and an unresolved name", () => {
    const html = renderToStaticMarkup(createElement(MeetingMinutesReadView, {
      content: {
        discussion: "Tình hình hồ sơ.",
        decisions: "- Dùng danh sách mới.\n- Gửi nội bộ.",
        actionItems: [
          "- Kiểm tra hồ sơ; tổng hợp phần còn thiếu",
          "+ Người phụ trách: Anh Cảnh",
          "+ Thời hạn: 2026-11-30",
          "- Lập kế hoạch",
          "+ Người phụ trách: Phòng Nhân sự",
          "- Gửi báo cáo",
          "+ Người phụ trách: An",
        ].join("\n"),
        openIssues: "- Chưa chốt ngày họp lại.",
      },
      actionPeople: [{ mention: "Anh Cảnh", id: "canh", name: "Chu Đức Cảnh" }],
      portalContainer: null,
      onNavigate: vi.fn(),
    }));

    expect(html.match(/aria-expanded="false"/g)).toHaveLength(3);
    expect(html).toContain('data-profile-id="canh">Chu Đức Cảnh');
    expect(html).toContain('dateTime="2026-11-30">Hạn 30/11/2026');
    expect(html).toContain("Phòng Nhân sự");
    expect(html).toContain("Chưa chốt hạn");
    expect(html.match(/Cần xác nhận/g)).toHaveLength(1);
    expect(html).toContain("tổng hợp phần còn thiếu");
    expect(html).toContain("Chưa chốt ngày họp lại.");
    expect(html).not.toContain("textarea");
  });

  it("opens assignment confirmation for unresolved names and shows the saved recipients afterward", () => {
    const actionItems = "- Phân tích dữ liệu\n+ Người phụ trách: Anh Cảnh, An";
    const proposal = { ...extractMeetingTaskProposals(actionItems)[0], assigneeId: null, created: null };
    const props = {
      content: { discussion: "", decisions: "", actionItems, openIssues: "" },
      actionPeople: [{ mention: "Anh Cảnh", id: "canh", name: "Chu Đức Cảnh" }],
      portalContainer: null,
      onOpenTask: vi.fn(),
      onNavigate: vi.fn(),
    };
    const pending = renderToStaticMarkup(createElement(MeetingMinutesReadView, { ...props, proposals: [proposal] }));
    expect(pending).toContain('data-profile-id="canh">Chu Đức Cảnh');
    expect(pending).toContain('aria-label="Xác nhận người phụ trách An">Cần xác nhận');
    const assigned = renderToStaticMarkup(createElement(MeetingMinutesReadView, {
      ...props, proposals: [{ ...proposal, created: { href: "/tasks/1", title: proposal.title, assigneeName: "Chu Đức Cảnh, Nguyễn Văn An",
        people: [{ id: "canh", name: "Chu Đức Cảnh" }, { id: "an", name: "Nguyễn Văn An" }] } }],
    }));
    expect(assigned).toContain('data-profile-id="an">Nguyễn Văn An');
    expect(assigned).toContain("Đã tạo công việc");
    expect(assigned).not.toContain("Cần xác nhận");
  });
});
