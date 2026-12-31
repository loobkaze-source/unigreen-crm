/** What the chat window and /api/kobu agree on. No server code here. */

export type KobuMessage = { role: "user" | "assistant"; content: string };

/** The longest question taken, and how much of the talk so far goes with it. */
export const MAX_QUESTION = 1000;
export const MAX_TURNS = 12;

export type KobuError = "signed_out" | "not_configured" | "too_many" | "bad_request" | "busy" | "failed";

/** One line of the reply stream: a piece of the answer, or why it stopped. */
export type KobuChunk = { text: string } | { error: KobuError };

export const KOBU_ERRORS: Record<KobuError, string> = {
  signed_out: "หมดเวลาเข้าสู่ระบบแล้วครับ รีเฟรชหน้านี้แล้วเข้าสู่ระบบใหม่นะครับ",
  not_configured: "ผมยังไม่ได้ต่อกับ AI ครับ แจ้งแอดมินให้ตั้งค่า API key ก่อนนะครับ",
  too_many: "ถามถี่ไปนิดครับ พักสักครู่แล้วลองใหม่นะครับ",
  bad_request: "ผมรับคำถามนี้ไม่ได้ครับ ลองพิมพ์ให้สั้นลงนะครับ",
  busy: "ตอนนี้ระบบ AI คนใช้เยอะครับ รอสักครู่แล้วลองใหม่นะครับ",
  failed: "ตอบไม่สำเร็จครับ ลองถามใหม่อีกครั้งนะครับ",
};

/** Pages an answer may link to. Anything else is shown as plain words. */
export const KOBU_LINKS: Record<string, string> = {
  "/my-jobs": "งานของฉัน",
  "/my-jobs/calendar": "ปฏิทินของฉัน",
  "/my-jobs/camera": "กล้องถ่ายรูป",
  "/my-jobs/team-calendar": "คิวงานช่าง (Project Engineer)",
  "/my-jobs/report": "รายงานการทำงานของฉัน",
  "/companies": "ลูกค้า",
  "/contacts": "ผู้ติดต่อ",
  "/deals": "ดีล",
  "/sites": "ไซต์งาน",
  "/sites/dashboard": "แดชบอร์ดแจ้งซ่อม",
  "/assets": "Asset",
  "/service-board": "Service Board",
  "/service-board/overview": "Service Board ภาพรวม",
  "/cases": "เคส",
  "/cases/erom-approval": "ขออนุมัติ EROM (CE07)",
  "/work-orders": "ใบงาน",
  "/site-duty": "มอบหมาย Site-Duty",
  "/service-contracts": "สัญญาบริการ",
  "/warranties": "การรับประกัน",
  "/v": "ตรวจสอบรูปถ่าย",
  "/technicians": "รายชื่อช่างและทีม",
  "/technicians/calendar": "ปฏิทินช่าง",
  "/technicians/report": "รายงานการทำงานของช่าง (แอดมิน)",
  "/products": "สินค้า",
  "/activities": "กิจกรรม",
  "/tv": "จอ TV",
  "/users": "ผู้ใช้ (แอดมิน)",
  "/audit-log": "ประวัติการเปลี่ยนแปลง (แอดมิน)",
  "/settings/pipelines": "ตั้งค่าไปป์ไลน์ (แอดมิน)",
  "/settings/service-boards": "ตั้งค่า Service Board (แอดมิน)",
  "/chat": "แชท",
  "/account": "ตั้งค่าบัญชี",
};
