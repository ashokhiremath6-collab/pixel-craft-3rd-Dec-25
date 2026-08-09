import { Document, Packer, Paragraph, TextRun, HeadingLevel, Table, TableRow, TableCell, WidthType, AlignmentType, BorderStyle } from "docx";
import fs from "fs";

const md = fs.readFileSync("docs/PixelCraft_User_Guide.md", "utf8");
const lines = md.split("\n");

function runs(text, opts = {}) {
  // split on **bold**
  const parts = text.split(/(\*\*[^*]+\*\*)/g).filter(Boolean);
  return parts.map(p =>
    p.startsWith("**")
      ? new TextRun({ text: p.slice(2, -2), bold: true, ...opts })
      : new TextRun({ text: p.replace(/\*([^*]+)\*/g, "$1").replace(/`([^`]+)`/g, "$1"), ...opts })
  );
}

const children = [];
let i = 0;
while (i < lines.length) {
  const line = lines[i];
  const t = line.trim();
  if (!t) { i++; continue; }
  if (t === "---") {
    children.push(new Paragraph({ border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: "CCCCCC" } }, spacing: { after: 200 } }));
    i++; continue;
  }
  if (t.startsWith("|")) {
    // table block
    const tblLines = [];
    while (i < lines.length && lines[i].trim().startsWith("|")) { tblLines.push(lines[i].trim()); i++; }
    const rows = tblLines.filter(l => !/^\|[\s\-|:]+\|$/.test(l)).map((l, ri) => {
      const cells = l.split("|").slice(1, -1).map(c => c.trim());
      return new TableRow({
        children: cells.map(c => new TableCell({
          width: { size: Math.floor(100 / cells.length), type: WidthType.PERCENTAGE },
          shading: ri === 0 ? { fill: "F2F2F2" } : undefined,
          children: [new Paragraph({ children: runs(c, ri === 0 ? { bold: true } : {}) })],
        })),
      });
    });
    children.push(new Table({ rows, width: { size: 100, type: WidthType.PERCENTAGE } }));
    children.push(new Paragraph({ spacing: { after: 120 } }));
    continue;
  }
  if (t.startsWith("#### ")) children.push(new Paragraph({ children: runs(t.slice(5)), heading: HeadingLevel.HEADING_4, spacing: { before: 160, after: 80 } }));
  else if (t.startsWith("### ")) children.push(new Paragraph({ children: runs(t.slice(4)), heading: HeadingLevel.HEADING_3, spacing: { before: 200, after: 100 } }));
  else if (t.startsWith("## ")) children.push(new Paragraph({ children: runs(t.slice(3)), heading: HeadingLevel.HEADING_2, spacing: { before: 280, after: 120 } }));
  else if (t.startsWith("# ")) children.push(new Paragraph({ children: runs(t.slice(2)), heading: HeadingLevel.HEADING_1, spacing: { before: 320, after: 160 } }));
  else if (/^\d+\.\s/.test(t)) children.push(new Paragraph({ children: runs(t.replace(/^\d+\.\s/, "")), numbering: undefined, bullet: undefined, spacing: { after: 60 }, indent: { left: 360 }, }));
  else if (t.startsWith("- ")) children.push(new Paragraph({ children: runs(t.slice(2)), bullet: { level: 0 }, spacing: { after: 60 } }));
  else children.push(new Paragraph({ children: runs(t.replace(/^\*(.*)\*$/, "$1")), spacing: { after: 120 } }));
  i++;
}

const doc = new Document({
  styles: {
    default: { document: { run: { font: "Calibri", size: 22 } } },
    paragraphStyles: [
      { id: "Heading1", name: "Heading 1", basedOn: "Normal", run: { size: 40, bold: true, color: "1D1D1F" } },
      { id: "Heading2", name: "Heading 2", basedOn: "Normal", run: { size: 30, bold: true, color: "0071E3" } },
      { id: "Heading3", name: "Heading 3", basedOn: "Normal", run: { size: 25, bold: true, color: "1D1D1F" } },
    ],
  },
  sections: [{ children }],
});

const buf = await Packer.toBuffer(doc);
fs.writeFileSync("docs/PixelCraft_User_Guide.docx", buf);
console.log("done", buf.length);
