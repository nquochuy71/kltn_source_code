export type KnowledgeSeedDocument = {
  title: string;
  sourceUrl?: string;
  description: string;
  chunks: string[];
};

export const INITIAL_KNOWLEDGE_DOCUMENTS: KnowledgeSeedDocument[] = [
  {
    title: "Quy định kê khai và khấu trừ Thuế Giá trị gia tăng (GTGT)",
    sourceUrl: "Luật Thuế GTGT, Thông tư 80/2021/TT-BTC, Nghị định 123/2020/NĐ-CP",
    description: "Hướng dẫn toàn diện về kỳ kê khai thuế GTGT, điều kiện khấu trừ thuế đầu vào và quy trình xử lý hóa đơn sai sót.",
    chunks: [
      `Kỳ kê khai thuế GTGT:
1. Kê khai theo tháng: Áp dụng cho doanh nghiệp có tổng doanh thu bán hàng hóa và cung cấp dịch vụ của năm trước liền kề trên 50 tỷ đồng. Hạn nộp tờ khai và tiền thuế chậm nhất là ngày 20 của tháng tiếp theo tháng phát sinh nghĩa vụ thuế.
2. Kê khai theo quý: Áp dụng cho doanh nghiệp mới bắt đầu hoạt động sản xuất kinh doanh hoặc có tổng doanh thu năm trước liền kề từ 50 tỷ đồng trở xuống. Hạn nộp hồ sơ khai thuế và nộp thuế chậm nhất là ngày cuối cùng của tháng đầu quý tiếp theo quý phát sinh nghĩa vụ thuế (Quý 1: 30/04, Quý 2: 31/07, Quý 3: 31/10, Quý 4: 31/01 năm sau).
3. Mẫu tờ khai sử dụng: Tờ khai thuế GTGT Mẫu số 01/GTGT (áp dụng cho phương pháp khấu trừ) ban hành kèm Thông tư số 80/2021/TT-BTC.`,

      `Điều kiện khấu trừ thuế GTGT đầu vào:
1. Có hóa đơn GTGT hợp pháp của hàng hóa, dịch vụ mua vào hoặc chứng từ nộp thuế GTGT ở khâu nhập khẩu.
2. Có chứng từ thanh toán không dùng tiền mặt đối với hàng hóa, dịch vụ mua vào (bao gồm cả hàng hóa nhập khẩu) từ 20 triệu đồng trở lên (giá đã bao gồm thuế GTGT). Thanh toán không dùng tiền mặt bao gồm chuyển khoản qua tài khoản ngân hàng của bên mua sang tài khoản ngân hàng của bên bán mang tên doanh nghiệp.
3. Hóa đơn mua vào phát sinh kỳ nào thì kê khai khấu trừ tại kỳ phát sinh đó. Trường hợp phát hiện bỏ sót hóa đơn đầu vào, doanh nghiệp được khai bổ sung trước khi cơ quan thuế, cơ quan có thẩm quyền công bố quyết định thanh tra, kiểm tra tại trụ sở người nộp thuế.`,

      `Quy trình xử lý hóa đơn điện tử có sai sót theo Nghị định 123/2020/NĐ-CP và Thông tư 78/2021/TT-BTC:
1. Sai sót về tên, địa chỉ người mua nhưng không sai mã số thuế và các nội dung khác: Người bán thông báo cho người mua về việc hóa đơn có sai sót, không phải lập lại hóa đơn. Người bán thực hiện thông báo với cơ quan thuế theo Mẫu số 04/SS-HĐĐT.
2. Sai mã số thuế, số tiền, thuế suất, tiền thuế hoặc quy cách, chất lượng hàng hóa: Người bán được lựa chọn lập hóa đơn điện tử điều chỉnh hoặc lập hóa đơn điện tử mới thay thế cho hóa đơn sai sót. Hóa đơn điều chỉnh/thay thế phải ghi rõ dòng chữ 'Điều chỉnh/Thay thế cho hóa đơn Mẫu số... ký hiệu... số... ngày... tháng... năm...'.`,
    ],
  },
  {
    title: "Quy định tính và quyết toán Thuế Thu nhập cá nhân (TNCN)",
    sourceUrl: "Nghị quyết 954/2020/UBTVQH14, Thông tư 111/2013/TT-BTC, Luật Quản lý thuế số 38/2019/QH14",
    description: "Mức giảm trừ gia cảnh hiện hành, hồ sơ đăng ký người phụ thuộc và thời hạn nộp hồ sơ quyết toán thuế TNCN.",
    chunks: [
      `Mức giảm trừ gia cảnh thuế TNCN hiện hành (theo Nghị quyết 954/2020/UBTVQH14):
1. Mức giảm trừ đối với đối tượng nộp thuế: 11 triệu đồng/tháng (tương đương 132 triệu đồng/năm).
2. Mức giảm trừ đối với mỗi người phụ thuộc: 4,4 triệu đồng/tháng (tương đương 52,8 triệu đồng/năm cho mỗi người phụ thuộc).
3. Nguyên tắc tính giảm trừ: Giảm trừ cho bản thân được tính từ tháng 01 hoặc tháng bắt đầu phát sinh thu nhập. Giảm trừ cho người phụ thuộc được tính từ tháng phát sinh nghĩa vụ nuôi dưỡng khi người nộp thuế thực hiện đăng ký thuế và nộp đủ hồ sơ chứng minh người phụ thuộc.`,

      `Hồ sơ và thủ tục đăng ký người phụ thuộc:
1. Người phụ thuộc gồm: Con chưa thành niên (dưới 18 tuổi); Con thành niên đang học đại học, cao đẳng, trung cấp mà không có thu nhập hoặc thu nhập bình quân tháng không vượt quá 1 triệu đồng; Cha mẹ đẻ, cha mẹ vợ/chồng hết tuổi lao động hoặc mất sức lao động không có thu nhập hoặc thu nhập bình quân không vượt quá 1 triệu đồng/tháng.
2. Hồ sơ đăng ký: Tờ khai đăng ký người phụ thuộc Mẫu số 02/ĐK-NPT-TNCN ban hành kèm Thông tư 80/2021/TT-BTC.
3. Hồ sơ chứng minh: Bản sao Giấy khai sinh, CCCD, xác nhận cư trú hoặc giấy tờ chứng minh quan hệ nuôi dưỡng hợp pháp.`,

      `Thời hạn nộp hồ sơ quyết toán thuế TNCN năm:
1. Đối với tổ chức chi trả thu nhập (doanh nghiệp quyết toán thay cho nhân viên ủy quyền): Thời hạn nộp hồ sơ chậm nhất là ngày cuối cùng của tháng thứ 3 kể từ ngày kết thúc năm dương lịch (ngày 31/03 hàng năm).
2. Đối với cá nhân trực tiếp quyết toán với cơ quan thuế: Thời hạn nộp hồ sơ quyết toán chậm nhất là ngày cuối cùng của tháng thứ 4 kể từ ngày kết thúc năm dương lịch (ngày 30/04 hàng năm; nếu trùng ngày nghỉ lễ theo quy định thì được dời sang ngày làm việc tiếp theo).
3. Trường hợp cá nhân có số thuế TNCN nộp thừa có yêu cầu hoàn thuế thì không bị áp dụng phạt vi phạm hành chính đối với hành vi chậm nộp hồ sơ khai quyết toán thuế quá thời hạn.`,
    ],
  },
  {
    title: "Chính sách Thuế Thu nhập doanh nghiệp (TNDN) & Chi phí hợp lý",
    sourceUrl: "Luật Thuế TNDN, Thông tư 78/2014/TT-BTC, Thông tư 96/2015/TT-BTC, Nghị định 91/2022/NĐ-CP",
    description: "Quy định thuế suất thuế TNDN, điều kiện xác định chi phí được trừ và quy định tạm nộp 80% theo quý.",
    chunks: [
      `Thuế suất và nghĩa vụ tạm nộp thuế TNDN theo quý:
1. Thuế suất thuế TNDN phổ thông: 20% áp dụng cho hầu hết các ngành nghề sản xuất, kinh doanh hàng hóa và dịch vụ.
2. Nghĩa vụ tạm nộp theo quý (Nghị định 91/2022/NĐ-CP): Doanh nghiệp phải tự xác định số thuế TNDN tạm nộp của từng quý và nộp tiền vào ngân sách nhà nước chậm nhất vào ngày 30 của tháng đầu quý tiếp theo.
3. Quy định tỷ lệ 80%: Tổng số thuế TNDN đã tạm nộp của 04 quý không được thấp hơn 80% số thuế TNDN phải nộp theo quyết toán năm. Trường hợp người nộp thuế nộp thiếu so với số thuế phải tạm nộp 04 quý thì phải nộp tiền chậm nộp tính trên số thuế nộp thiếu kể từ ngày tiếp sau ngày cuối cùng của thời hạn tạm nộp thuế TNDN quý 04 đến ngày nộp thuế vào ngân sách nhà nước.`,

      `Điều kiện ghi nhận chi phí được trừ khi xác định thu nhập chịu thuế TNDN:
1. Khoản chi thực tế phát sinh liên quan đến hoạt động sản xuất, kinh doanh của doanh nghiệp.
2. Khoản chi có đủ hóa đơn, chứng từ hợp pháp theo quy định của pháp luật.
3. Khoản chi nếu có hóa đơn mua hàng hóa, dịch vụ từng lần có giá trị từ 20 triệu đồng trở lên (giá đã bao gồm thuế GTGT) khi thanh toán phải có chứng từ thanh toán không dùng tiền mặt.
4. Các khoản chi không được trừ bao gồm: Chi phí tiền lương, tiền công không có chứng từ hợp lệ hoặc không có hợp đồng lao động; Phần chi vượt định mức tiền trang phục (trên 5 triệu đồng/người/năm đối với tiền mặt); Tiền phạt vi phạm hành chính; Các khoản trích lập dự phòng không đúng quy định.`,
    ],
  },
  {
    title: "Chính sách Thuế đối với Hộ kinh doanh & Cá nhân kinh doanh",
    sourceUrl: "Thông tư 40/2021/TT-BTC, Thông tư 88/2021/TT-BTC",
    description: "Ngưỡng doanh thu chịu thuế, phương pháp kê khai và tỷ lệ tính thuế GTGT, TNCN trên doanh thu.",
    chunks: [
      `Ngưỡng doanh thu và phương pháp tính thuế Hộ kinh doanh:
1. Ngưỡng doanh thu miễn thuế: Hộ kinh doanh, cá nhân kinh doanh có doanh thu từ hoạt động sản xuất, kinh doanh trong năm dương lịch từ 100 triệu đồng trở xuống thì thuộc trường hợp không phải nộp thuế GTGT và không phải nộp thuế TNCN.
2. Hộ kinh doanh nộp thuế theo phương pháp kê khai: Áp dụng cho hộ kinh doanh quy mô lớn (doanh thu trên 3 tỷ hoặc trên 10 lao động đối với nông nghiệp/công nghiệp; doanh thu trên 10 tỷ hoặc trên 10 lao động đối với thương mại/dịch vụ) hoặc hộ tự nguyện đăng ký. Hộ kê khai thực hiện khai thuế theo tháng hoặc quý, bắt buộc thực hiện chế độ sổ sách kế toán theo Thông tư 88/2021/TT-BTC và sử dụng hóa đơn điện tử có mã của cơ quan thuế.`,

      `Tỷ lệ thuế tính trên doanh thu đối với Hộ kinh doanh theo Thông tư 40/2021/TT-BTC:
1. Ngành phân phối, cung cấp hàng hóa: Tỷ lệ thuế GTGT là 1%; Tỷ lệ thuế TNCN là 0,5%.
2. Ngành dịch vụ, xây dựng không bao thầu nguyên vật liệu: Tỷ lệ thuế GTGT là 5%; Tỷ lệ thuế TNCN là 2%.
3. Ngành sản xuất, vận tải, dịch vụ có gắn với hàng hóa, xây dựng có bao thầu nguyên vật liệu: Tỷ lệ thuế GTGT là 3%; Tỷ lệ thuế TNCN là 1,5%.
4. Hoạt động cho thuê tài sản (nhà, đất, xe...): Tỷ lệ thuế GTGT là 5%; Tỷ lệ thuế TNCN là 5%.`,
    ],
  },
  {
    title: "SOP-CRM-01: Quy trình Tiếp nhận và Khởi tạo Khách hàng Dịch vụ Kế toán",
    sourceUrl: "Quy chuẩn nội bộ KLTN ERP/CRM",
    description: "Checklist hồ sơ pháp lý, tiếp nhận tài khoản cơ quan thuế và bàn giao dịch vụ kế toán thuế.",
    chunks: [
      `Quy trình tiếp nhận khách hàng mới tại KLTN (SOP-CRM-01):
Bước 1: Tiếp nhận Lead bàn giao từ bộ phận Sales sau khi đã ký hợp đồng dịch vụ và hoàn tất thủ tục tạm ứng ban đầu.
Bước 2: Thu thập checklist hồ sơ pháp lý bắt buộc:
- Bản scan Giấy chứng nhận đăng ký doanh nghiệp hoặc Đăng ký hộ kinh doanh.
- Bản scan Căn cước công dân của Người đại diện theo pháp luật.
- Thiết bị chữ ký số (USB Token) hoặc tài khoản chứng thư số HSM kèm mật khẩu mã PIN.
- Tài khoản và mật khẩu đăng nhập Cổng thông tin Thuế điện tử Tổng cục Thuế (thuedientu.gdt.gov.vn).
- Tài khoản quản trị phần mềm hóa đơn điện tử đang sử dụng (Viettel, VNPT, MISA, BKAV...).`,

      `Bước 3 & 4 Khởi tạo và Bàn giao vận hành:
Bước 3: Khảo sát hiện trạng thuế và dữ liệu kế toán:
- Kiểm tra trạng thái mã số thuế (Đang hoạt động / Tạm ngừng / Đóng mã số thuế).
- Rà soát tờ khai và tình hình nộp thuế các kỳ liền kề trước đó trên hệ thống eTax.
- Bàn giao danh mục chứng từ đầu vào, tài khoản ngân hàng của doanh nghiệp.
Bước 4: Thiết lập hồ sơ trên KLTN ERP:
- Nhập đầy đủ mã số thuế, cơ quan thuế quản lý, phương pháp kê khai (khấu trừ/trực tiếp), kỳ kê khai (tháng/quý).
- Phân công Kế toán viên trực tiếp thực hiện (Assignee) và Trưởng bộ phận phụ trách kiểm soát (Manager).
- Kích hoạt dịch vụ sang trạng thái ACTIVE để engine tự động sinh các task kỳ định kỳ.`,
    ],
  },
  {
    title: "SOP-TASK-02: Quy trình Thực hiện Kỳ Kê khai Thuế và Phê duyệt Tờ khai",
    sourceUrl: "Quy chuẩn nội bộ KLTN ERP/CRM",
    description: "Tiến độ xử lý chứng từ định kỳ, các bước kiểm tra đối chiếu và quy tắc an toàn trước khi nộp tờ khai.",
    chunks: [
      `Tiến độ chuẩn xử lý kỳ kê khai thuế (SOP-TASK-02):
1. Từ ngày 01 đến ngày 10 hàng tháng/đầu quý: Liên hệ khách hàng thu thập hóa đơn đầu vào, bảng kê hóa đơn đầu ra, sao kê ngân hàng và bảng lương nhân sự. Trạng thái task: WAITING_DOCS.
2. Từ ngày 11 đến ngày 16: Hạch toán chứng từ trên phần mềm kế toán, đối chiếu hóa đơn điện tử tải từ cổng thuedientu với bảng kê khách hàng cung cấp. Trạng thái task: IN_PROGRESS.
3. Từ ngày 17 đến ngày 18: Lập dự thảo tờ khai thuế GTGT, TNCN hoặc tạm tính TNDN. Kế toán viên tự kiểm tra tính cân đối và gắn file đính kèm dự thảo lên hệ thống KLTN.`,

      `Quy tắc phê duyệt và nộp tờ khai thuế:
1. Chuyển trạng thái task sang REVIEW chậm nhất vào ngày 19 hàng tháng (với kỳ tháng) hoặc ngày 25 của tháng kết thúc quý (với kỳ quý).
2. Kế toán trưởng hoặc Trưởng nhóm phụ trách rà soát:
- Kiểm tra tính hợp lệ của hóa đơn từ 20 triệu trở lên có đủ chứng từ chuyển khoản.
- Kiểm tra số thuế được khấu trừ chuyển kỳ sau có khớp với chỉ tiêu [22] của kỳ hiện tại.
- Ký duyệt nội bộ (Status APPROVED) trên hệ thống.
3. Kế toán viên chỉ được phép sử dụng chữ ký số của khách hàng để ký và nộp tờ khai lên Cổng Thuế điện tử khi đã có phê duyệt của Trưởng nhóm.
4. Sau khi nộp thành công, tải 'Thông báo chấp nhận hồ sơ khai thuế điện tử' của Cơ quan Thuế đính kèm vào Task và chuyển trạng thái sang DONE.`,
    ],
  },
];
