import { describe, expect, it, vi } from "vitest";
import { Document, Paragraph, Packer } from "docx";
import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";
import { convertBoqOffice } from "../server/boqEstimation/officeConversion";
const ai = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock("@anthropic-ai/sdk", () => ({ default: class { messages = { create: ai.create }; } }));
import { extractBoqDocument } from "../server/boqEstimation/extraction";

describe("BOQ document format extraction", () => {
  it("reads CSV, Excel, Word and PDF content before requesting a reviewed AI draft", async () => {
    ai.create.mockResolvedValue({
      stop_reason: "end_turn",
      content: [{ type: "text", text: JSON.stringify({ items: [{
        itemNumber: 1, description: "Oak cabinet", unit: "each", quantity: 10,
        designerRate: 100, gstPercent: 18, categoryId: "not-in-master",
      }], warnings: [] }) }],
    });
    const word = await Packer.toBuffer(new Document({ sections: [{
      children: [new Paragraph("Item 1: Oak cabinet, quantity 10 each, rate 100, GST 18%")],
    }] }));
    const excel = new ExcelJS.Workbook();
    excel.addWorksheet("BOQ").addRows([
      ["Item", "Description", "Quantity", "Unit", "Rate", "GST"],
      [1, "Oak cabinet", 10, "each", 100, 18],
    ]);
    const pdf = await new Promise<Buffer>(resolve => {
      const document = new PDFDocument();
      const chunks: Buffer[] = [];
      document.on("data", chunk => chunks.push(chunk));
      document.on("end", () => resolve(Buffer.concat(chunks)));
      document.text("Item 1: Oak cabinet, quantity 10 each, rate 100, GST 18%"); document.end();
    });
    const formats = [
      { originalname: "BOQ.csv", buffer: Buffer.from("Item,Description,Qty,Unit,Rate,GST\n1,Oak cabinet,10,each,100,18") },
      { originalname: "BOQ.xlsx", buffer: Buffer.from(await excel.xlsx.writeBuffer()) },
      { originalname: "BOQ.docx", buffer: word },
      { originalname: "BOQ.doc", buffer: await convertBoqOffice(word, "doc") },
      { originalname: "BOQ.pdf", buffer: pdf },
    ];
    for (const file of formats) {
      const result = await extractBoqDocument(file, []);
      expect(result.items[0], file.originalname).toMatchObject({
        quantity: 10, unit: "each", designerRate: 100, itemNumber: "1", categoryId: "",
        rateSource: "designer", quotes: [],
      });
      expect(result.warnings[0]).toContain("requires review");
      const request = ai.create.mock.calls.at(-1)![0];
      expect(JSON.stringify(request.messages), file.originalname).toContain("Oak cabinet");
    }
  }, 60000);
  it("rejects truncated AI output rather than keeping a partial BOQ", async () => {
    ai.create.mockResolvedValueOnce({ stop_reason: "max_tokens", content: [] });
    await expect(extractBoqDocument({
      originalname: "BOQ.csv", buffer: Buffer.from("Item,Qty\nOak cabinet,10"),
    }, [])).rejects.toThrow("no partial import was saved");
  });
});
