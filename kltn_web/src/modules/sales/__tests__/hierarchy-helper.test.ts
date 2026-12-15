import { describe, it, expect } from "vitest";
import {
  getSubordinateIds,
  getSupervisorChain,
  isSubordinateOf,
  findManagerForAssignee,
  getSuggestedManagers,
  getSuggestedAssignees,
  getSuggestedReviewers,
  AssigneeUser,
} from "../lib/hierarchy-helper";

describe("hierarchy-helper", () => {
  // Mock dữ liệu sơ đồ tổ chức thực tế giống trong hệ thống:
  // 1. CEO: Nguyễn Văn An
  // 2. Manager Kế toán: Lê Hoàng Cường (supervisor: CEO)
  // 3. Senior 1: Phạm Hoàng Nam (supervisor: Lê Hoàng Cường)
  // 4. Senior 2: Nguyễn Minh Châu (supervisor: Lê Hoàng Cường)
  // 5. Staff 1: Hoàng Quốc Việt (supervisor: Phạm Hoàng Nam)
  // 6. Staff 2: Mai Hồng Hạnh (supervisor: Phạm Hoàng Nam)
  // 7. Staff 3: Trương Văn Kiên (supervisor: Nguyễn Minh Châu)
  // 8. Staff 4: Đặng Quỳnh Nga (supervisor: Nguyễn Minh Châu)
  // 9. Manager Sales: Trần Thị Bích (supervisor: CEO)
  // 10. Staff Sales: Bùi Tấn Phát (supervisor: Trần Thị Bích)
  const mockUsers: AssigneeUser[] = [
    {
      id: "usr_ceo",
      name: "Nguyễn Văn An",
      role: "CEO",
      departmentName: "Ban Giám Đốc",
      supervisorId: null,
    },
    {
      id: "usr_manager_acc",
      name: "Lê Hoàng Cường",
      role: "MANAGER",
      departmentName: "Phòng Kế toán dịch vụ",
      supervisorId: "usr_ceo",
    },
    {
      id: "usr_manager_sales",
      name: "Trần Thị Bích",
      role: "MANAGER",
      departmentName: "Phòng Kinh doanh",
      supervisorId: "usr_ceo",
    },
    {
      id: "usr_senior_1",
      name: "Phạm Hoàng Nam",
      role: "ACCOUNTANT",
      departmentName: "Phòng Kế toán dịch vụ",
      supervisorId: "usr_manager_acc",
    },
    {
      id: "usr_senior_2",
      name: "Nguyễn Minh Châu",
      role: "ACCOUNTANT",
      departmentName: "Phòng Kế toán dịch vụ",
      supervisorId: "usr_manager_acc",
    },
    {
      id: "usr_staff_1",
      name: "Hoàng Quốc Việt",
      role: "ACCOUNTANT",
      departmentName: "Phòng Kế toán dịch vụ",
      supervisorId: "usr_senior_1",
    },
    {
      id: "usr_staff_2",
      name: "Mai Hồng Hạnh",
      role: "ACCOUNTANT",
      departmentName: "Phòng Kế toán dịch vụ",
      supervisorId: "usr_senior_1",
    },
    {
      id: "usr_staff_3",
      name: "Trương Văn Kiên",
      role: "ACCOUNTANT",
      departmentName: "Phòng Kế toán dịch vụ",
      supervisorId: "usr_senior_2",
    },
    {
      id: "usr_staff_4",
      name: "Đặng Quỳnh Nga",
      role: "ACCOUNTANT",
      departmentName: "Phòng Kế toán dịch vụ",
      supervisorId: "usr_senior_2",
    },
    {
      id: "usr_sales_staff",
      name: "Bùi Tấn Phát",
      role: "SALES",
      departmentName: "Phòng Kinh doanh",
      supervisorId: "usr_manager_sales",
    },
  ];

  describe("getSubordinateIds", () => {
    it("lấy đúng toàn bộ cấp dưới trực tiếp và gián tiếp của Kế toán trưởng", () => {
      const subs = getSubordinateIds("usr_manager_acc", mockUsers);
      // Gồm 2 Seniors + 4 Staffs = 6 người
      expect(subs.size).toBe(6);
      expect(subs.has("usr_senior_1")).toBe(true);
      expect(subs.has("usr_senior_2")).toBe(true);
      expect(subs.has("usr_staff_1")).toBe(true);
      expect(subs.has("usr_staff_2")).toBe(true);
      expect(subs.has("usr_staff_3")).toBe(true);
      expect(subs.has("usr_staff_4")).toBe(true);
      // Không bao gồm nhân viên phòng khác
      expect(subs.has("usr_sales_staff")).toBe(false);
      expect(subs.has("usr_manager_sales")).toBe(false);
    });

    it("lấy cấp dưới của Senior Accountant", () => {
      const subs = getSubordinateIds("usr_senior_1", mockUsers);
      expect(subs.size).toBe(2);
      expect(subs.has("usr_staff_1")).toBe(true);
      expect(subs.has("usr_staff_2")).toBe(true);
    });

    it("an toàn khi gặp chu trình lặp (cycle safe)", () => {
      const loopUsers: AssigneeUser[] = [
        { id: "A", name: "A", role: "MANAGER", supervisorId: "C" },
        { id: "B", name: "B", role: "ACCOUNTANT", supervisorId: "A" },
        { id: "C", name: "C", role: "ACCOUNTANT", supervisorId: "B" },
      ];
      const subs = getSubordinateIds("A", loopUsers);
      expect(subs.size).toBe(2); // B and C
      expect(subs.has("B")).toBe(true);
      expect(subs.has("C")).toBe(true);
    });
  });

  describe("getSupervisorChain", () => {
    it("lấy đúng chuỗi cấp trên từ Staff lên CEO", () => {
      const chain = getSupervisorChain("usr_staff_1", mockUsers);
      // usr_staff_1 -> usr_senior_1 -> usr_manager_acc -> usr_ceo
      expect(chain.map((u) => u.id)).toEqual(["usr_senior_1", "usr_manager_acc", "usr_ceo"]);
    });

    it("trả về mảng rỗng nếu user không có supervisor", () => {
      const chain = getSupervisorChain("usr_ceo", mockUsers);
      expect(chain).toEqual([]);
    });
  });

  describe("isSubordinateOf", () => {
    it("xác định đúng quan hệ cấp dưới", () => {
      expect(isSubordinateOf("usr_staff_1", "usr_manager_acc", mockUsers)).toBe(true);
      expect(isSubordinateOf("usr_senior_1", "usr_manager_acc", mockUsers)).toBe(true);
      expect(isSubordinateOf("usr_sales_staff", "usr_manager_acc", mockUsers)).toBe(false);
      expect(isSubordinateOf("usr_manager_acc", "usr_manager_acc", mockUsers)).toBe(false);
    });
  });

  describe("findManagerForAssignee (Tra ngược từ Kế toán viên)", () => {
    it("tìm đúng Kế toán trưởng khi chọn Kế toán viên bậc 3 (Staff)", () => {
      const manager = findManagerForAssignee("usr_staff_1", mockUsers);
      expect(manager).not.toBeNull();
      expect(manager?.id).toBe("usr_manager_acc");
      expect(manager?.name).toBe("Lê Hoàng Cường");
    });

    it("tìm đúng Kế toán trưởng khi chọn Senior", () => {
      const manager = findManagerForAssignee("usr_senior_1", mockUsers);
      expect(manager?.id).toBe("usr_manager_acc");
    });

    it("tìm đúng Quản lý Sales khi chọn nhân viên Sales", () => {
      const manager = findManagerForAssignee("usr_sales_staff", mockUsers);
      expect(manager?.id).toBe("usr_manager_sales");
    });
  });

  describe("getSuggestedManagers", () => {
    it("ưu tiên Quản lý Phòng Kế toán lên đầu danh sách primary", () => {
      const { primary, others } = getSuggestedManagers(mockUsers);
      expect(primary.length).toBe(3); // Lê Hoàng Cường, Trần Thị Bích, Nguyễn Văn An
      expect(primary[0].id).toBe("usr_manager_acc"); // Phòng Kế toán dịch vụ lên đầu
      expect(others.length).toBe(7);
    });
  });

  describe("getSuggestedAssignees", () => {
    it("chia nhóm cấp dưới trực thuộc khi đã chọn Kế toán trưởng", () => {
      const { subordinates, others } = getSuggestedAssignees("usr_manager_acc", mockUsers);
      expect(subordinates.length).toBe(6);
      expect(subordinates.map((u) => u.id)).toContain("usr_staff_1");
      expect(others.map((u) => u.id)).toContain("usr_sales_staff");
      // Kế toán trưởng không nằm trong danh sách subordinates của chính mình
      expect(subordinates.map((u) => u.id)).not.toContain("usr_manager_acc");
    });

    it("lọc các nhân sự kế toán khi chưa chọn Kế toán trưởng", () => {
      const { subordinates, others } = getSuggestedAssignees(null, mockUsers);
      expect(subordinates.length).toBe(6); // 6 Accountants
      expect(others.length).toBe(4);
    });
  });

  describe("getSuggestedReviewers", () => {
    it("đưa chính Kế toán trưởng và cấp trên (CEO) vào danh sách khuyến nghị", () => {
      const { recommended, others } = getSuggestedReviewers("usr_manager_acc", mockUsers);
      // recommended gồm: Lê Hoàng Cường (manager), Nguyễn Văn An (CEO), Trần Thị Bích (Manager khác)
      expect(recommended.length).toBe(3);
      expect(recommended[0].id).toBe("usr_manager_acc"); // Kế toán trưởng chính nó
      expect(recommended[1].id).toBe("usr_ceo"); // Cấp trên trực tiếp
      expect(others.length).toBe(7);
    });
  });
});
