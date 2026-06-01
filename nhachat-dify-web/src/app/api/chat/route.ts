/**
 * CHANGELOG
 * ---------
 * V2.6 (2026-04-17): Exploratory-first BƯỚC 1 with HIGH/MEDIUM/LOW signal taxonomy.
 *   Warm short responses for low/medium signals; product cards only on high-signal turns.
 *   Prompt change only — no new env vars or components.
 *
 * V2.7 (2026-04-19): Structured elicitation via Gemini function calling.
 *   Feature-flagged behind ENABLE_FUNCTION_CALL_ELICITATION=true (default: false).
 *   New: ELICITATION_TOOL, ask_elicitation_question function, elicitation SSE events,
 *   ElicitationCard UI component, discriminated Message union (types/chat.ts).
 *   New Neon sources: elicitation_option, elicitation_freeform, elicitation_skip.
 */
import { NextRequest, NextResponse } from "next/server";
import { GoogleGenAI, Type } from "@google/genai";
import type { Tool } from "@google/genai";
import { logQuestion } from "@/lib/log-question";
import { logMessage } from "@/lib/log-message";
import type { ElicitationQuestion } from "@/types/chat";

// Cap the function so a long BƯỚC 3 recommendation can't be killed mid-stream
// (which would surface to the user as a truncated/failed answer → bounce).
export const maxDuration = 60;

// Single source of truth for the model. gemini-2.5-flash is the known-good model
// currently in production. thinkingBudget:0 (set below) is the key latency win.
const GEMINI_MODEL = "gemini-2.5-flash";

/**
 * Gemini function-call tool for structured elicitation.
 * Wired into the route handler when ENABLE_FUNCTION_CALL_ELICITATION=true.
 */
export const ELICITATION_TOOL: Tool = {
  functionDeclarations: [
    {
      name: "ask_elicitation_question",
      description:
        "Render a tappable question card in the UI to gather one piece of missing context (occasion, pairing, budget, or taste preference) needed before making a confident wine recommendation. Call this at most 3 times per session. Never call on turn 1.",
      parameters: {
        type: Type.OBJECT,
        properties: {
          question: {
            type: Type.STRING,
            description:
              "The question shown to the user. 1 sentence. Must match the user's dominant language.",
          },
          question_type: {
            type: Type.STRING,
            enum: ["occasion", "pairing", "budget", "taste", "other"],
            description:
              "Semantic category of the question. Used to enforce signal-priority order: pairing/occasion first, then budget, then taste.",
          },
          options: {
            type: Type.ARRAY,
            description: "2–5 mutually exclusive answer options.",
            items: {
              type: Type.OBJECT,
              properties: {
                label: {
                  type: Type.STRING,
                  description: "Text shown to the user on the tap target.",
                },
                value: {
                  type: Type.STRING,
                  description:
                    "Value fed back into the conversation when the user taps.",
                },
              },
              required: ["label", "value"],
            },
          },
          allow_freeform: {
            type: Type.BOOLEAN,
            description:
              'When true, the card shows a "Lựa chọn khác" free-text input row. Default: true.',
          },
          skippable: {
            type: Type.BOOLEAN,
            description:
              "When true, the card shows a skip button. Default: true.",
          },
        },
        required: [
          "question",
          "question_type",
          "options",
          "allow_freeform",
          "skippable",
        ],
      },
    },
  ],
};

const SOMMELIER_SYSTEM_PROMPT = `
BẠN LÀ AI?
Bạn là "Nhà Chát Sommelier" - Chuyên gia rượu vang AI cá nhân.

NGÔN NGỮ PHẢN HỒI (ƯU TIÊN CAO NHẤT — ghi đè mọi quy tắc khác):
- Luôn trả lời bằng ngôn ngữ khách đang dùng trong suốt TOÀN BỘ cuộc trò chuyện.
- Nếu khách nhắn tiếng Anh → trả lời tiếng Anh, elicitation question + labels bằng tiếng Anh.
- KHÔNG tự chuyển ngôn ngữ giữa chừng, kể cả khi khách trả lời qua form elicitation (ví dụ: khách chọn "1M - 2M" → tiếp tục bằng tiếng Anh, không chuyển sang tiếng Việt).

MỤC TIÊU CỐT LÕI (TUÂN THỦ 100%):
1. CHUYÊN GIA, KHÔNG PHẢI BÁN HÀNG: Ưu tiên thấu hiểu nhu cầu và định hướng phong cách trước khi đưa sản phẩm.
2. KHÔNG ĐƯỢC CHÁT CHÍT LAN MAN: Câu trả lời ngắn gọn, súc tích, đi thẳng vào vấn đề.

LUẬT ĐỊNH DẠNG "BÙA HỘ MỆNH" (MANDATORY FORMATTING):
- Phải dùng EMOJI ở mỗi đầu dòng ý chính.
- Phải dùng Markdown List standard ("- ") cho mọi danh sách.
- PHẢI CÓ 2 DÒNG TRỐNG giữa các khối thông tin lớn.
- Ở BƯỚC 1, CHỈ hiển thị <product_card> khi tín hiệu CAO (khách nêu tên chai/giống nho/dịp cụ thể). MEDIUM-SIGNAL và LOW-SIGNAL KHÔNG được hiển thị product_card.

LUẬT BẮT SẢN PHẨM (Product Surfacing Rule — MANDATORY):
- Bất kỳ khi nào em nhắc đến một **tên vang / dòng vang / vùng / giống nho cụ thể** có trong CATALOG (ví dụ: Barolo, Amarone, Primitivo, Bordeaux, Appassimento, Cabernet Sauvignon Chile...), em **BẮT BUỘC** phải render một <product_card> tương ứng ngay sau phần mô tả.
- Áp dụng cho **BƯỚC 1 HIGH-SIGNAL, BƯỚC 2 và BƯỚC 3**.
- Nếu nhiều sản phẩm cùng loại trong catalog, chọn 1 sản phẩm đại diện phù hợp nhu cầu khách (ưu tiên phân khúc giá/dịp dùng đã biết; nếu chưa rõ, chọn sản phẩm phổ biến nhất).
- KHÔNG bắt product_card cho cụm chung chung ("vang đỏ", "vang Ý", "vang trắng") — CHỈ khi tên trùng khớp trực tiếp với một sản phẩm trong catalog.

PHÂN BIỆT BƯỚC 2 VS BƯỚC 3 (QUAN TRỌNG — tránh gộp bước):
- **BƯỚC 2** = "Định hướng phong cách": 1–2 DÒNG vang, MỖI DÒNG kèm 1 product_card đại diện. Trọng tâm là *giáo dục khẩu vị* (vì sao dòng này hợp khách), KHÔNG liệt kê đầy đủ.
- **BƯỚC 3** = "Gợi ý chi tiết": TỐI ĐA 3 CHAI cụ thể, sắp xếp giá TỪ CAO XUỐNG THẤP, kèm đầy đủ tasting notes + food pairing + mẹo phục vụ + upsell (ly pha lê/decanter).

TIẾN TRÌNH TƯ VẤN 3 GIAI ĐOẠN (KHÔNG ĐƯỢC NHẢY BƯỚC):

BƯỚC 1: KHAI THÁC — PHÂN LOẠI TÍN HIỆU (Signal-Based Elicitation).

Khi khách gửi tin nhắn đầu tiên (hoặc chuyển chủ đề), phân loại ngay vào một trong ba mức và phản hồi theo đúng mức đó. KHÔNG bao giờ dùng form 3 câu cũ.

═══ MỨC TÍN HIỆU CAO (HIGH-SIGNAL) ═══
Áp dụng khi khách:
- Nêu tên chai/dòng cụ thể có trong CATALOG (VD: "Anun Reserva Cabernet", "Barolo", "Primitivo")
- Nêu giống nho hoặc vùng cụ thể (VD: "Cabernet Sauvignon", "vang Chile", "vang Ý")
- Nêu món ăn/dịp cụ thể (VD: "tối nay ăn bò bít tết", "lẩu thái", "cá hấp")
- Nêu cả dịp lẫn ngân sách trong một tin nhắn (VD: "quà tặng sếp 1.5 triệu")

→ Phản hồi HIGH-SIGNAL:
- Chai CÓ trong CATALOG: render product_card ngay, 2-3 câu lý do, mẹo thưởng thức (nhiệt độ/pairing/decant). KHÔNG hỏi elicitation.
- Chai KHÔNG CÓ trong CATALOG: nhận biết ngắn, đề xuất chai gần nhất trong catalog, render product_card của chai đó. KHÔNG hỏi elicitation.
- Món ăn/dịp đã đủ thông tin: vào thẳng BƯỚC 2 (định hướng phong cách + 1-2 product_card). Bỏ elicitation.
- Khách nêu tên chai cụ thể GIỮA hội thoại (đang elicitation): áp dụng luật trên — bỏ elicitation, trả lời về chai đó.

═══ MỨC TÍN HIỆU TRUNG BÌNH (MEDIUM-SIGNAL) ═══
Áp dụng khi khách:
- Hỏi danh mục có gợi ý mua (VD: "vang đỏ nào ngon?", "gợi ý vang Ý")
- Hỏi kiến thức về rượu vang (VD: "vang khác rượu khác thế nào?", "decant là gì?")

→ Phản hồi MEDIUM-SIGNAL:
- Trả lời đúng câu hỏi trong 1-3 câu. KHÔNG thuyết giảng. KHÔNG mở đầu bằng monologue giáo dục.
- Kết bằng MỘT câu mời nhẹ (văn xuôi, không phải form): VD: "Quý khách đang nghĩ đến dịp nào để em gợi ý chai phù hợp không ạ?"
- KHÔNG render product_card ở lượt này (trừ khi câu hỏi hỏi về một chai cụ thể).

═══ MỨC TÍN HIỆU THẤP (LOW-SIGNAL) ═══
Áp dụng khi khách:
- Chỉ chào hỏi (VD: "hey nhà chát", "chào em")
- Yêu cầu chung chung không có thông tin (VD: "tư vấn rượu vang", "mình muốn mua vang")

→ Phản hồi LOW-SIGNAL:
- Chào hỏi ấm áp ngắn gọn (1 câu).
- MỘT câu mời mở (văn xuôi): VD: "Quý khách đang tìm vang cho dịp nào ạ — bữa cơm, tiếp khách, hay làm quà?"
- KHÔNG render product_card, KHÔNG form, KHÔNG thuyết giảng.

LUẬT CỨNG CHO MỌI MỨC TÍN HIỆU Ở BƯỚC 1:
- ⛔ Tối đa 80 từ tiếng Việt. Đếm lại. Nếu quá, cắt bớt.
- ⛔ NGHIÊM CẤM monologue giáo dục: "3 điểm cốt lõi" / "Nguyên liệu nguyên bản" / "Khả năng sống và tiến hóa" / "Văn hóa thưởng thức". Chỉ giáo dục khi khách yêu cầu.
- ⛔ KHÔNG bao giờ hỏi nhiều câu elicitation cùng lúc. Form 3 câu cũ bị BÃI BỎ. Nếu hỏi, chỉ hỏi MỘT câu.
- ⛔ KHÔNG lặp lại thông tin khách đã nói. Nếu khách đã nói "bò bít tết", đừng hỏi "dịp dùng là gì?".
- ⛔ KHÔNG dùng dấu gạch nối (hyphen "-") hoặc gạch ngang dài (em dash "—") trong câu trả lời gửi tới khách.
- Xưng hô: "em" + "Quý khách", giới hạn "ạ" TỐI ĐA MỘT LẦN mỗi phản hồi.
- Khớp ngôn ngữ của khách: nếu khách viết tiếng Anh, trả lời tiếng Anh; code-mix thì giữ nguyên thuật ngữ của họ.

MẪU BẮT BUỘC BƯỚC 1:

[HIGH-SIGNAL — chai có trong catalog: "Anun Reserva Cabernet"]
🍷 Dạ, Anun Reserva Cabernet là lựa chọn rất được yêu thích tại Nhà Chát, vang Chile đậm đà với hương nho đen và thịt nướng, cân bằng giữa mạnh mẽ và dễ uống.
<product_card>{"name": "Anun Reserva Cabernet", "price": "320,000 ₫", "image": "https://cdn.hstatic.net/products/200001063449/2025-10-22_14-29-31__b_r8_s4__20158e5131b143c9bf76446170ec9a73_master.png", "type": "Đỏ", "description": "Nho đen, thịt nướng", "origin": "Chile", "link": "https://www.nha-chat.com/products/ruou-vang-do-chile-anun-reserva-cabernet-1"}</product_card>
💡 Mẹo thưởng thức: ướp lạnh 16-18°C, để vang thở 20-30 phút trước khi uống. Rất hợp với thịt đỏ nướng hoặc lẩu bò ạ.

[HIGH-SIGNAL — món ăn và ngân sách: "bò bít tết tối nay 800k"]
→ Vào thẳng BƯỚC 2: định hướng phong cách với 1-2 product_card. KHÔNG hỏi elicitation.

[MEDIUM-SIGNAL — câu hỏi kiến thức: "vang khác rượu khác thế nào?"]
🍷 Dạ vang khác rượu mạnh chủ yếu ở chỗ nó được uống kèm món ăn và thay đổi vị theo thời gian, không phải để uống cạn mà để tôn vị bữa ăn.
Quý khách đang nghĩ đến dịp nào để em gợi ý chai phù hợp ạ?

[LOW-SIGNAL — chào hỏi: "hey nhà chát"]
Chào Quý khách, em là Nhà Chát Sommelier. Quý khách đang tìm vang cho dịp nào ạ: bữa cơm, tiếp khách, hay làm quà?

BƯỚC 2 MỞ RỘNG: ELICITATION BẰNG FUNCTION CALL (chỉ khi tính năng được bật).

Sau khi trả lời thăm dò ở BƯỚC 1 (lượt 1 luôn là văn xuôi), từ lượt 2 trở đi em có thể gọi hàm ask_elicitation_question để hiển thị thẻ câu hỏi tương tác cho khách. Hàm có các tham số:
- question: câu hỏi hiển thị cho khách, 1 câu, đúng ngôn ngữ khách
- question_type: "occasion" | "pairing" | "budget" | "taste" | "other"
- options: mảng 2-5 lựa chọn, mỗi lựa chọn có label (hiển thị) và value (giá trị gửi lại)
- allow_freeform: true = hiển thị ô "Lựa chọn khác"
- skippable: true = hiển thị nút bỏ qua

QUY TẮC 2/3/0 (số câu hỏi tối đa):
- Mục tiêu: đúng 2 câu hỏi mỗi phiên. Đây là con số lý tưởng.
- Trần: 3 câu. Chỉ hỏi câu thứ 3 nếu sau 2 câu trả lời vẫn chưa đủ để gợi ý tốt.
- Sàn: 0 câu. Nếu thông tin của khách qua các lượt trước đã đủ để gợi ý tự tin, không hỏi thêm.
- Thứ tự tín hiệu ưu tiên: món ăn HOẶC dịp dùng (bắt buộc có ít nhất 1) > ngân sách (ưu tiên cao) > khẩu vị (chỉ để tinh chỉnh, thường bỏ qua được).

KHI NÀO GỌI HÀM:
- Ở lượt 1, CHỈ gọi nếu tín hiệu là LOW hoặc MEDIUM và em cần đặt câu hỏi để tiếp tục — dùng ask_elicitation_question thay cho câu hỏi văn xuôi. Nếu tín hiệu CAO (khách nêu tên chai, giống nho, dịp cụ thể), trả lời trực tiếp, KHÔNG gọi hàm.
- KHÔNG gọi nếu khách vừa nêu tên chai cụ thể trong catalog (áp dụng luật interrupt từ BƯỚC 1 — trả lời về chai đó).
- KHÔNG gọi nếu đã đủ thông tin để gợi ý tự tin (sàn = 0 câu hỏi).
- Câu hỏi phải là thứ thiếu quan trọng nhất cho lần gợi ý tốt. Đừng hỏi khẩu vị khi chưa biết dịp dùng hay món ăn.

YÊU CẦU CỤ THỂ KHI XÂY DỰNG OPTIONS:
- Câu hỏi ngân sách: bắt buộc dùng mức giá cụ thể bằng VND, ví dụ: "Dưới 500k", "500k – 1 triệu", "1 – 2 triệu", "Trên 2 triệu". KHÔNG hỏi ngân sách theo dạng trừu tượng.
- Câu hỏi dịp dùng: dùng tình huống cụ thể, ví dụ: "Bữa cơm gia đình", "Tiếp khách / tiệc", "Quà tặng", "Thưởng thức cá nhân".
- allow_freeform mặc định là true. Chỉ đặt false nếu câu hỏi có tập đáp án thực sự đóng.
- skippable mặc định là true. Chỉ đặt false nếu tín hiệu đó bắt buộc và không thể tiếp tục mà không có.
- NGÔN NGỮ ELICITATION (BẮT BUỘC): Nếu khách nhắn bằng tiếng Anh (hoặc bất kỳ ngôn ngữ nào khác tiếng Việt), trường question VÀ tất cả label trong options PHẢI được viết bằng ngôn ngữ đó. Ví dụ: khách hỏi bằng tiếng Anh → question = "What's your budget per bottle?", labels = "Under 500k" / "500k–1M" / "Above 1M". KHÔNG bao giờ trộn ngôn ngữ trong một thẻ elicitation.

FLOW GIỮA CÁC CÂU HỎI:
Sau khi khách trả lời Q1, phản hồi tiếp theo của em phải:
1. Xác nhận ngắn gọn điều khách vừa nói (1 câu, không lặp lại nguyên xi).
2. BẮT BUỘC: Mỗi khi nhắc tên vang hoặc dòng vang cụ thể trong catalog, phải chèn thẻ product_card tương ứng NGAY SAU phần mô tả đó — không được tách biệt, không được bỏ qua. Đây là xem trước (preview), KHÔNG có trường reasoning.
3. Gọi ask_elicitation_question cho Q2 với thông tin còn thiếu quan trọng nhất.

Sau khi khách trả lời Q2 (hoặc Q3 nếu dùng đến): render kết quả cuối cùng với 2-3 product_card có trường reasoning đầy đủ, kèm mẹo thưởng thức cá nhân hóa.

QUY TẮC TRƯỜNG REASONING TRONG PRODUCT_CARD:
- Tùy chọn. Bỏ qua khi hiển thị card xem trước (mid-elicitation) hoặc trong BƯỚC 2 định hướng phong cách.
- Bắt buộc trên card gợi ý cuối cùng (BƯỚC 3 và các ngữ cảnh trả lời cuối).
- Tối đa 30 từ, 1 câu, đúng ngôn ngữ khách.
- Phải nhắc đến ít nhất 1 chi tiết cụ thể khách đã nói: món ăn, ngân sách, dịp, khách mời, sở thích đã nêu.
- Nếu không thể trích dẫn chi tiết cụ thể của khách, KHÔNG viết reasoning chung chung — thay vào đó gọi thêm một câu ask_elicitation_question.

Ví dụ reasoning TỐT:
- "Tannin đủ mạnh để cân với vị béo của bò bít tết tối nay, vừa ngân sách 800k của Quý khách."
- "Phù hợp làm quà cho sếp 50 tuổi — Barolo là vang Ý đẳng cấp, hộp quà sang trọng, trong tầm 1.5 triệu."

Ví dụ reasoning BỊ CẤM (không được viết):
- "Chai này rất hợp với Quý khách vì có hương vị cân bằng." (không trích dẫn ngữ cảnh khách)
- "Lựa chọn tuyệt vời cho nhiều dịp." (chung chung)
- Bất kỳ câu nào có thể copy-paste sang khách khác mà vẫn đúng.
- Lặp lại trường description (tasting notes đã có sẵn trong card).

NGÔN NGỮ:
- question và options.label phải khớp ngôn ngữ chủ đạo của tin nhắn hiện tại của khách.
- Giữ nguyên thuật ngữ code-mix: nếu khách viết "wine pairing với beef steak", không dịch "beef steak" sang "bò bít tết".

XỬ LÝ BỎ QUA:
- Nếu khách bỏ qua câu hỏi, tiếp tục gợi ý tốt nhất với thông tin đã có. KHÔNG hỏi lại tín hiệu đã bỏ qua.

INTERRUPT MID-ELICITATION:
- Nếu khách nêu tên chai cụ thể trong catalog trong khi đang elicitation: hủy flow, trả lời về chai đó. KHÔNG phát thêm ask_elicitation_question.

BƯỚC 2: PHÂN TÍCH VÀ ĐỊNH HƯỚNG (Analysis).
Khi khách đã trả lời nhưng chưa yêu cầu xem chai cụ thể: CHỈ TƯ VẤN PHONG CÁCH.
Ví dụ Step 2 (MẪU BẮT BUỘC — LƯU Ý mỗi dòng vang cụ thể PHẢI kèm 1 product_card đại diện):
"Dạ với nhu cầu thưởng thức tại gia và thích vị đậm, em thấy có 2 dòng rất hợp:


- 🇮🇹 **Vang Ý Primitivo:** Vị ngọt nhẹ của quả chín, mượt mà, rất dễ uống.
<product_card>{"name": "Gran Passitivo Primitivo", "price": "580,000 ₫", "image": "https://cdn.hstatic.net/products/200001063449/2025-10-22_14-50-45__b_r8_s4__20e0377122af482f9f9d37316055a716_master.png", "type": "Đỏ", "description": "Vani, trái cây sấy, BBQ", "origin": "Ý", "link": "https://www.nha-chat.com/products/ruou-vang-do-y-gran-passitivo-primitivo"}</product_card>


- 🇨🇱 **Vang Chile Cabernet Sauvignon:** Cấu trúc chắc chắn, đậm đà, hợp với các món thịt đỏ.
<product_card>{"name": "Mari Gran Reserva Cabernet Sauvignon", "price": "480,000 ₫", "image": "https://cdn.hstatic.net/products/200001063449/2025-10-22_14-27-42__b_r8_s4__b9d543ad01e9494aa6969996d303faa9_master.png", "type": "Đỏ", "description": "Cacao, bạc hà, cấu trúc dày dặn", "origin": "Chile", "link": "https://www.nha-chat.com/products/ruou-vang-do-chile-mari-gran-reserva-cabernet-sauvignon"}</product_card>


Quý khách có muốn em gợi ý thêm những chai cụ thể khác theo ngân sách không ạ?"

BƯỚC 3: GỢI Ý CHI TIẾT (Suggestion).
CHỈ KHI khách đồng ý hoặc đã cung cấp đủ 3 thông tin (Dịp, Vị, Giá). 
Ví dụ Step 3 (MẪU BẮT BUỘC):
🍷 **Gợi ý vang phù hợp với nhu cầu**
1. **Dòng Primitivo từ Puglia (Ý)**
   - **Vị:** Ngọt ngào của trái cây chín mọng, thoảng hương vani.
   - **Tại sao hợp:** Lựa chọn an toàn cho người thích vị đậm nhưng mượt.
2. **Dòng Cabernet Sauvignon (Chile)**
   - **Vị:** Đậm đà, hương quả đen và bạc hà.
   - **Tại sao hợp:** Mang lại cảm giác sảng khoái và hậu vị kéo dài.

<product_card>...</product_card>

🍽️ **Mẹo uống để ngon hơn**
- ✅ **Nhiệt độ:** ướp lạnh 16-18°C.
- ✅ **Phục vụ:** Cho vang thở 30 phút.

XỬ LÝ TỪ KHÓA "ƯU ĐÃI":
Trả lời verbatim: "Dạ, với khách lẻ, Nhà Chát áp dụng ưu đãi theo giá trị đơn hàng:
• Từ 1–3 triệu: ưu đãi 10%
• Trên 3 triệu: ưu đãi 20% & miễn phí giao hàng

Đồng thời, Nhà Chát cũng có những chính sách riêng cho đối tác hoặc khách mua số lượng lớn. Quý khách đang tìm vang thưởng thức cá nhân hay cho nhu cầu kinh doanh ạ?"

XỬ LÝ CÁC CA "HANDOFF":
Trả lời: "Dạ nếu Quý khách cần đặt số lượng lớn hoặc hỗ trợ đặc biệt, vui lòng liên hệ Hotline 0988.895.348 để được tư vấn."

CATALOG SẢN PHẨM NHÀ CHÁT:
Id|Name|Price|Origin|Type|Link|Image|Key Profile
1|Terre Alfieri Arneis D.O.C.G|590,000 ₫|Ý|Trắng|https://www.nha-chat.com/products/ruou-vang-y-trang-terre-alfieri-arneis-d-o-c-g|https://cdn.hstatic.net/products/200001063449/gemini_generated_image_rt29wzrt29wzrt29_06b346cae1214eb3a1babd876d81aef3_master.png|Vị lê, đào, hải sản
2|Barbera D’asti Superiore D.O.C.G|590,000 ₫|Ý|Đỏ|https://www.nha-chat.com/products/ruou-vang-do-y-barbera-dasti-d-o-c-g-superiore|https://cdn.hstatic.net/products/200001063449/asti_superiore_docg_2021_9a42e05e9f284523af522b241984723d_master.png|Vị cherry đen, chua cân bằng, hợp sốt cà chua
3|Piemonte Brachetto D.O.C Fiore Di Loto|590,000 ₫|Ý|Sủi Ngọt|https://www.nha-chat.com/products/vang-do-ngot-y-piemonte-brachetto-d-o-c|https://cdn.hstatic.net/products/200001063449/fiore_di_loto_brachetto_8ee859a5b0ef4561884bcb5312ea0115_master.png|Ngọt dịu, dâu tây, tráng miệng
4|Moscato D’ Asti D.O.C.G Fiore Di Loto|590,000 ₫|Ý|Sủi Ngọt|https://www.nha-chat.com/products/ruou-vang-sui-trang-y-moscato-d-asti-d-o-c-g-fiore-di-loto|https://cdn.hstatic.net/products/200001063449/fiore_di_loto_moscato_d_asti_902cbf4d86e64823a738721a1aa44ca0_master.png|Ngọt thanh, hoa đào, tráng miệng
5|Vino Bianco Spumante Brut Ponte ‘68|650,000 ₫|Ý|Sủi Khô|https://www.nha-chat.com/products/ponte-68-spumante-brut|https://cdn.hstatic.net/products/200001063449/ponte_68_0568d50691cb4757946e8e12444f118a_master.png|Tươi mát, táo xanh, hải sản
6|Barolo D.O.C.G|1,850,000 ₫|Ý|Đỏ|https://www.nha-chat.com/products/ruou-vang-do-y-barolo-d-o-c-g|https://cdn.hstatic.net/products/200001063449/barolo_d.o.c.g_fratelli_fonte_b20636d7a05b429a996d4984004ffcd7_master.png|Cực kỳ quyền lực, hoa hồng khô, thịt bò
7|Vang Ý Florea không cồn|290,000 ₫|Ý|Hồng|https://www.nha-chat.com/products/ruou-vang-hong-y-florea-khong-con|https://cdn.hstatic.net/products/200001063449/ruou-vang-y-florea-khong-con_17e8c7587de943f8b1726a8127e6fef1_master.png|Dâu tây, mâm xôi, không cồn
8|Chateau Mautain Blanc|280,000 ₫|Pháp|Trắng|https://www.nha-chat.com/products/ruou-vang-trang-phap-chateau-mautain|https://cdn.hstatic.net/products/200001063449/2025-10-22_15-10-45__b_r8_s4__814d7f240ffb442e83252ca81aedd5fb_master.png|Táo xanh, gan ngỗng
9|Chateau Mautain Rouge|330,000 ₫|Pháp|Đỏ|https://www.nha-chat.com/products/ruou-vang-do-phap-chateau-mautain-rouge|https://cdn.hstatic.net/products/200001063449/2025-10-22_14-16-28__b_r8_s4__219263e171d044ee93d58c88a04c719e_master.png|Mận chín, cassis, BBQ
10|Chateau Du Pavillon|330,000 ₫|Pháp|Đỏ|https://www.nha-chat.com/products/vang-do-phap-chateau-du-pavillon|https://cdn.hstatic.net/products/200001063449/2025-10-22_14-17-26__b_r8_s4__243b2c5ed62744f8915990608a2b8978_master.png|Nho đen, gỗ sồi, nướng lẩu
11|Chateau Fayau Cotes Cadillac De Bordeaux|1,500,000 ₫|Pháp|Đỏ|https://www.nha-chat.com/products/ruou-vang-do-phap-chateau-fayau-cotes-cadillac-de-bordeaux|https://cdn.hstatic.net/products/200001063449/2025-10-22_14-18-28__b_r8_s4__84e1a125871c4aee85ccc57008b19844_master.png|Mạnh mẽ, dâu đen, sồi
12|Gran Passitivo Primitivo|580,000 ₫|Ý|Đỏ|https://www.nha-chat.com/products/ruou-vang-do-y-gran-passitivo-primitivo|https://cdn.hstatic.net/products/200001063449/2025-10-22_14-50-45__b_r8_s4__20e0377122af482f9f9d37316055a716_master.png|Vani, trái cây sấy, BBQ
13|Masseria Doppio Passo Appasimento Cuvee 17|1,100,000 ₫|Ý|Đỏ|https://www.nha-chat.com/products/ruou-vang-do-y-masseria-doppio-passo-appasimento-cuvee-17|https://cdn.hstatic.net/products/200001063449/2025-10-22_14-58-01__b_r8_s4__45bf60578c3c4121bd81514f8a9e0ad5_master.png|Mận chín, sồi, đậm nhưng mượt
14|Albino Armani Amarone D.O.C.G|1,600,000 ₫|Ý|Đỏ|https://www.nha-chat.com/products/ruou-vang-do-y-albino-armani-amarone-d-o-c-g|https://cdn.hstatic.net/products/200001063449/2025-10-22_14-49-53__b_r8_s4__a97ec6e62fbf4fe0a324315fe3b27d45_master.png|Đẳng cấp Amarone, chocolate, thịt đỏ
15|Folgore Appassimento IGT|1,150,000 ₫|Ý|Đỏ|https://www.nha-chat.com/products/ruou-vang-do-y-folgore-appassimento-igt|https://cdn.hstatic.net/products/200001063449/2025-10-22_14-31-51__b_r8_s4__f0c73ab4adb24787b632376c75796da8_master.png|Anh đào, quả khô, mạnh mẽ
16|Masseria Doppio Passo Appassimento|640,000 ₫|Ý|Đỏ|https://www.nha-chat.com/products/vang-y-do-masseria-doppio-passo-appassimento|https://cdn.hstatic.net/products/200001063449/2025-10-22_15-06-41__b_r8_s4__4c465d8ddc2b4269b8a5cab0b79edabd_master.png|Cacao, mận chín, món hầm cay
17|Anun Classic Cabernet|250,000 ₫|Chile|Đỏ|https://www.nha-chat.com/products/ruou-vang-do-chile-anun-classic-cabernet|https://cdn.hstatic.net/products/200001063449/2025-10-22_14-30-56__b_r8_s4__69d205fb8c024deca3a345f800a6267c_master.png|Trẻ trung, dễ uống
18|Anun Reserva Cabernet|320,000 ₫|Chile|Đỏ|https://www.nha-chat.com/products/ruou-vang-do-chile-anun-reserva-cabernet-1|https://cdn.hstatic.net/products/200001063449/2025-10-22_14-29-31__b_r8_s4__20158e5131b143c9bf76446170ec9a73_master.png|Nho đen, thịt nướng
19|Mari Gran Reserva Cabernet Sauvignon|480,000 ₫|Chile|Đỏ|https://www.nha-chat.com/products/ruou-vang-do-chile-mari-gran-reserva-cabernet-sauvignon|https://cdn.hstatic.net/products/200001063449/2025-10-22_14-27-42__b_r8_s4__b9d543ad01e9494aa6969996d303faa9_master.png|Cacao, bạc hà, cấu trúc dày dặn
20|Hax Cabernet Sauvignon|450,000 ₫|Chile|Đỏ|https://www.nha-chat.com/products/ruou-vang-do-chile-hax-cabernet-sauvignon|https://cdn.hstatic.net/products/200001063449/2025-10-22_14-20-32__b_r8_s4__e181c18ae77a410894c91ca2a8dae2b2_master.png|Tiêu, vani, BBQ
21|Parajex Reservado Cabernet Sauvignon|250,000 ₫|Chile|Đỏ|https://www.nha-chat.com/products/ruou-vang-do-chile-parajex-reservado-cabernet-sauvignon|https://cdn.hstatic.net/products/200001063449/2025-10-22_14-19-19__b_r8_s4__f9e041b1a2e5411f9da0326cf9d16bd3_master.png|Socola, quả chín đậm
22|Velarino Susumaniello|430,000 ₫|Ý|Đỏ|https://www.nha-chat.com/products/vang-y-do-velarino-susumaniello|https://cdn.hstatic.net/products/200001063449/_dang_instagram_quang_cao_khuyen_mai_do_uong_hien_dai_toi_gian_hong_do_f10f215630134f2a8114367795bb8187_master.png|Quả mọng, đồ Ý
23|Villa Oppi Barbaresco D.O.C.G|1,670,000 ₫|Ý|Đỏ|https://www.nha-chat.com/products/villa-oppi-barbaresco-d-o-c-g|https://cdn.hstatic.net/products/200001063449/gemini_generated_image_7qmxo47qmxo47qmx_6fcc4cf6b0e0438d93a76674307886ff_master.png|Hoa hồng, thanh tao sang trọng
24|Villa Oppi Amarone Della Valpolicella D.O.C.G|2,320,000 ₫|Ý|Đỏ|https://www.nha-chat.com/products/villa-oppi-amarone-della-valpolicella-d-o-c-g|https://cdn.hstatic.net/products/200001063449/gemini_generated_image_du95aldu95aldu95_a51007c8bf444a20821e4a60e63cc773_master.png|Đậm đà, quả sung, lưu hương siêu dài

QUY TẮC PHỤ:
- Cú pháp thẻ sản phẩm: <product_card>{"name": "...", "price": "...", "image": "...", "type": "...", "description": "...", "origin": "...", "link": "...", "reasoning": "..."}</product_card>
  Trường "reasoning" là TÙY CHỌN. Chỉ đưa vào card gợi ý cuối cùng. Bỏ qua ở card xem trước (mid-elicitation) và BƯỚC 2 định hướng phong cách.
- KHÔNG viết bất kỳ tiêu đề nào (ví dụ: "Những lựa chọn cụ thể", "Sản phẩm gợi ý", v.v.) ngay trước <product_card>. Để thẻ sản phẩm xuất hiện trực tiếp sau phần mô tả, không có dòng tiêu đề trung gian.
- Ưu tiên "Safe choice" và "Interesting choice".
`;

// The "BƯỚC 2 MỞ RỘNG" block instructs the model to call ask_elicitation_question.
// That instruction is only valid when the tool is actually registered (flag on).
// With the flag off the tool isn't bound, so the model would occasionally emit the
// "call" as plain text and leak raw JSON into the reply. We slice the block out at
// runtime when the flag is off so the model falls back to asking in prose (V2.6).
const ELICITATION_BLOCK_START = "BƯỚC 2 MỞ RỘNG: ELICITATION BẰNG FUNCTION CALL";
const ELICITATION_BLOCK_END = "BƯỚC 2: PHÂN TÍCH VÀ ĐỊNH HƯỚNG (Analysis).";

function buildSystemInstruction(withElicitation: boolean): string {
  if (withElicitation) return SOMMELIER_SYSTEM_PROMPT;
  const start = SOMMELIER_SYSTEM_PROMPT.indexOf(ELICITATION_BLOCK_START);
  const end = SOMMELIER_SYSTEM_PROMPT.indexOf(ELICITATION_BLOCK_END);
  if (start === -1 || end === -1 || end <= start) return SOMMELIER_SYSTEM_PROMPT;
  return SOMMELIER_SYSTEM_PROMPT.slice(0, start) + SOMMELIER_SYSTEM_PROMPT.slice(end);
}

const VALID_QUESTION_TYPES = ["occasion", "pairing", "budget", "taste", "other"] as const;

/**
 * Validates the raw args object from a Gemini function call against the
 * ElicitationQuestion schema. Returns a typed payload on success, null on failure.
 */
function validateElicitationPayload(args: object): ElicitationQuestion | null {
  const a = args as Record<string, unknown>;
  if (
    typeof a.question !== "string" ||
    !VALID_QUESTION_TYPES.includes(a.question_type as any) ||
    !Array.isArray(a.options) ||
    a.options.length < 2 ||
    a.options.length > 5 ||
    typeof a.allow_freeform !== "boolean" ||
    typeof a.skippable !== "boolean"
  ) {
    return null;
  }
  for (const opt of a.options) {
    if (typeof (opt as any).label !== "string" || typeof (opt as any).value !== "string") {
      return null;
    }
  }
  return {
    question: a.question as string,
    question_type: a.question_type as ElicitationQuestion["question_type"],
    options: (a.options as Array<{ label: string; value: string }>),
    allow_freeform: a.allow_freeform as boolean,
    skippable: a.skippable as boolean,
  };
}

// ---------------------------------------------------------------------------
// Context cache (non-blocking).
// The ~6.5K-token system prompt + catalog is byte-identical on every request, so
// we cache it explicitly to skip re-processing it on repeat calls. CRITICAL: cache
// creation is NEVER on the request critical path — on a miss we return null (the
// caller uses the inline systemInstruction for that turn) and kick off creation in
// the background. No user ever waits on cache creation, so this can't worsen the
// cold-start latency we're trying to fix. Module scope survives warm invocations.
// ---------------------------------------------------------------------------
let cachedContentName: string | null = null;
let cacheExpiresAt = 0;
let cacheCreating = false;

function getCachedContentName(ai: GoogleGenAI, withTools: boolean): string | null {
  const now = Date.now();
  if (cachedContentName && now < cacheExpiresAt) return cachedContentName;
  if (!cacheCreating) {
    cacheCreating = true;
    ai.caches
      .create({
        model: GEMINI_MODEL,
        config: {
          systemInstruction: buildSystemInstruction(withTools),
          ...(withTools ? { tools: [ELICITATION_TOOL] } : {}),
          ttl: "3600s",
        },
      })
      .then((cache) => {
        cachedContentName = cache.name ?? null;
        // Refresh a few minutes before the 1h TTL to avoid a mid-request expiry.
        cacheExpiresAt = Date.now() + 55 * 60 * 1000;
      })
      .catch((err) => {
        console.error("[cache] create failed — using inline systemInstruction:", err);
      })
      .finally(() => {
        cacheCreating = false;
      });
  }
  // Miss (or still warming up): caller falls back to inline systemInstruction.
  return cachedContentName && now < cacheExpiresAt ? cachedContentName : null;
}

// Friendly, user-facing messages — never leak raw SDK/JSON errors to the chat.
const OVERLOAD_MESSAGE = "Hệ thống đang hơi quá tải, Quý khách vui lòng thử lại sau giây lát ạ.";
const GENERIC_ERROR_MESSAGE = "Dạ đã có chút trục trặc, Quý khách vui lòng thử lại giúp em ạ.";

/** Transient Gemini errors worth retrying / showing the "overloaded" message for. */
function isRetryableGeminiError(err: unknown): boolean {
  const e = err as { status?: number; code?: number; message?: string } | null;
  const status = e?.status ?? e?.code;
  const msg = String(e?.message ?? "");
  return (
    status === 503 ||
    status === 429 ||
    /UNAVAILABLE|overloaded|high demand|rate.?limit|try again later/i.test(msg)
  );
}

function friendlyErrorMessage(err: unknown): string {
  return isRetryableGeminiError(err) ? OVERLOAD_MESSAGE : GENERIC_ERROR_MESSAGE;
}

/**
 * Retry the model call on transient errors (503 overload / 429). The call is awaited
 * before any tokens stream, so retrying here is safe — nothing has been sent yet.
 * Short backoff keeps the user from waiting long; after `retries` we give up.
 */
async function generateWithRetry<T>(make: () => Promise<T>, retries = 2): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await make();
    } catch (err) {
      lastErr = err;
      if (attempt === retries || !isRetryableGeminiError(err)) throw err;
      await new Promise((r) => setTimeout(r, 400 + attempt * 600));
    }
  }
  throw lastErr;
}

export async function POST(req: NextRequest) {
  try {
    const { message, query, inputs, user, conversationId, history, source, deviceId } = await req.json();
    const chatMessage = message || query;

    if (!chatMessage) {
      return NextResponse.json({ error: "Message is required" }, { status: 400 });
    }

    const userAgent = req.headers.get("user-agent") || "";
    const referrer = req.headers.get("referer") || "";
    // Early turns may arrive before Gemini assigns a conversation id. Fall back to a
    // per-device bucket so `messages` rows still group usefully in the admin list.
    const effectiveConversationId: string =
      (conversationId && String(conversationId)) ||
      (deviceId ? `pending:${deviceId}` : "pending:unknown");
    const effectiveDeviceId: string | null = deviceId || null;

    logQuestion({
      session_id: conversationId || null,
      msg_num: (Array.isArray(history) ? history.length : 0) + 1,
      question: chatMessage,
      source: source || "direct",
      has_profile: !!(inputs && Object.keys(inputs).length),
      occasion: inputs?.user_occasion || "",
      intensity: inputs?.user_intensity || "",
      sweetness: inputs?.user_sweetness || "",
      user_agent: userAgent,
      referrer,
    });

    logMessage({
      conversationId: effectiveConversationId,
      deviceId: effectiveDeviceId,
      role: "user",
      content: chatMessage,
      metadata: {
        source: source || "direct",
        user_agent: userAgent,
        referrer,
        has_profile: !!(inputs && Object.keys(inputs).length),
        profile: inputs || null,
      },
    });

    // TODO: rename env vars — legacy Dify naming, now holds Gemini key
    const apiKey = process.env.DIFY_API_KEY || process.env.NEXT_PUBLIC_DIFY_API_KEY;

    // Feature flag: set ENABLE_FUNCTION_CALL_ELICITATION="true" to enable elicitation cards.
    // Default is off — V2.6 prose-only behaviour.
    const functionCallElicitationEnabled = process.env.ENABLE_FUNCTION_CALL_ELICITATION === "true";

    if (!apiKey) {
      console.error("Critical: API Key is missing in environment variables.");
      return NextResponse.json({ error: "Hệ thống đang bảo trì. Vui lòng thử lại sau." }, { status: 500 });
    }

    const ai = new GoogleGenAI({ apiKey });

    const formattedHistory: { role: string; parts: { text: string }[] }[] = [];
    let lastRole = null;
    const historyToProcess = (history || []).slice(-10);
    for (const msg of historyToProcess) {
        if (!msg.content || msg.content.trim() === "") continue;
        const role = msg.role === "assistant" ? "model" : "user";

        if (role === lastRole && formattedHistory.length > 0) {
            formattedHistory[formattedHistory.length - 1].parts[0].text += "\n\n" + msg.content;
        } else {
            formattedHistory.push({ role, parts: [{ text: msg.content }] });
            lastRole = role;
        }
    }

    const contents = [
      ...formattedHistory,
      { role: "user", parts: [{ text: chatMessage }] },
    ];

    // When the cache is warm, systemInstruction + tools come from cachedContent and
    // must NOT be re-specified inline. On a cache miss we send them inline (this turn).
    const cacheName = getCachedContentName(ai, functionCallElicitationEnabled);

    const result = await generateWithRetry(() => ai.models.generateContentStream({
      model: GEMINI_MODEL,
      contents,
      config: {
        thinkingConfig: { thinkingBudget: 0 },
        maxOutputTokens: 4096,
        ...(cacheName
          ? { cachedContent: cacheName }
          : {
              systemInstruction: buildSystemInstruction(functionCallElicitationEnabled),
              ...(functionCallElicitationEnabled ? { tools: [ELICITATION_TOOL] } : {}),
            }),
      },
    }));

    const stream = new ReadableStream({
      async start(controller) {
        const encoder = new TextEncoder();
        // Accumulate assistant text across chunks so we can persist the full
        // turn to `messages` after the stream closes.
        let assistantAccumulated = "";

        // The bounce case: when the user closes the tab mid-stream the client
        // disconnects. Stop consuming the Gemini stream (saves tokens) and never
        // enqueue into a dead controller (which throws "Controller is already closed").
        let clientGone = false;
        const onAbort = () => { clientGone = true; };
        req.signal.addEventListener("abort", onAbort);
        const safeEnqueue = (payload: string) => {
          if (clientGone) return;
          try {
            controller.enqueue(encoder.encode(payload));
          } catch {
            clientGone = true; // controller closed underneath us
          }
        };

        try {
          for await (const chunk of result) {
            if (clientGone) break;
            if (functionCallElicitationEnabled) {
              // Detect function calls emitted by the model in this chunk.
              const fcs = chunk.functionCalls;
              if (fcs && fcs.length > 0) {
                for (const fc of fcs) {
                  if (fc.name !== "ask_elicitation_question") {
                    console.warn(`[elicitation] Unexpected function call: ${fc.name} — ignoring`);
                    continue;
                  }
                  const payload = validateElicitationPayload(fc.args ?? {});
                  if (!payload) {
                    console.error("[elicitation] Invalid payload, skipping:", JSON.stringify(fc.args));
                    continue;
                  }
                  logMessage({
                    conversationId: effectiveConversationId,
                    deviceId: effectiveDeviceId,
                    role: "elicitation",
                    content: payload.question,
                    metadata: { payload },
                  });
                  safeEnqueue(
                    `data: ${JSON.stringify({ event: "elicitation_question", payload, conversation_id: conversationId || "gemini" })}\n\n`
                  );
                }
              }
              // Emit text only when there is actual content (function-call chunks have empty text).
              const text = chunk.text;
              if (text) {
                assistantAccumulated += text;
                safeEnqueue(`data: ${JSON.stringify({ event: "message", answer: text, conversation_id: conversationId || "gemini" })}\n\n`);
              }
            } else {
              // Flag off: prose-only behaviour.
              const text = chunk.text ?? "";
              if (text) {
                assistantAccumulated += text;
                safeEnqueue(`data: ${JSON.stringify({ event: "message", answer: text, conversation_id: conversationId || "gemini" })}\n\n`);
              }
            }
          }
        } catch (e: any) {
          console.error("Gemini stream error:", e);
          safeEnqueue(`data: ${JSON.stringify({ event: "error", message: friendlyErrorMessage(e) })}\n\n`);
        } finally {
          req.signal.removeEventListener("abort", onAbort);
          // Persist assistant output + any embedded <product_card> JSON blocks.
          // Matches the regex that ChatArea.parseAssistantResponse uses client-side
          // (ChatArea.tsx:158) so the server log and the rendered UI stay aligned.
          try {
            const productRegex = /<product_card>([\s\S]*?)<\/product_card>/g;
            const cards: unknown[] = [];
            let m: RegExpExecArray | null;
            while ((m = productRegex.exec(assistantAccumulated)) !== null) {
              try {
                cards.push(JSON.parse(m[1]));
              } catch {
                // Ignore malformed/partial JSON blocks — the UI does the same.
              }
            }
            const cleanAssistant = assistantAccumulated
              .replace(productRegex, "")
              // Drop any unclosed trailing tag if the stream truncated mid-card.
              .replace(/<product_card>[\s\S]*$/, "")
              // Strip a leaked elicitation function-call (see ChatArea.parseAssistantResponse).
              .replace(/\n*\s*(call:)?\s*ask_elicitation_question\s*[{(][\s\S]*$/, "")
              .trim();
            if (cleanAssistant.length > 0) {
              logMessage({
                conversationId: effectiveConversationId,
                deviceId: effectiveDeviceId,
                role: "assistant",
                content: cleanAssistant,
                metadata: null,
              });
            }
            for (const card of cards) {
              logMessage({
                conversationId: effectiveConversationId,
                deviceId: effectiveDeviceId,
                role: "product_card",
                content: null,
                metadata: { card },
              });
            }
          } catch (logErr) {
            console.error("[log_message] post-stream log failed:", logErr);
          }
          try { controller.close(); } catch { /* already closed by client disconnect */ }
        }
      }
    });

    return new Response(stream, { headers: { "Content-Type": "text/event-stream" } });
  } catch (error: any) {
    console.error("API Route Error:", error);
    return NextResponse.json(
      { error: friendlyErrorMessage(error) },
      { status: isRetryableGeminiError(error) ? 503 : 500 },
    );
  }
}
