import {
  Document, Packer, Paragraph, TextRun, HeadingLevel, Table, TableRow, TableCell,
  WidthType, AlignmentType, BorderStyle, ShadingType,
} from "docx";
import fs from "fs";

const BLUE = "0071E3";
const DARK = "1D1D1F";
const LIGHTBLUE = "EAF3FD";
const GOLD = "B8860B";
const GOLDBG = "FFF7E0";
const GREENBG = "EAF7EE";
const GREEN = "1E7E34";
const GREY = "F2F2F2";

const noBorder = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
const noBorders = { top: noBorder, bottom: noBorder, left: noBorder, right: noBorder };

function runs(text, opts = {}) {
  const parts = String(text).split(/(\*\*[^*]+\*\*)/g).filter(Boolean);
  return parts.map(p =>
    p.startsWith("**")
      ? new TextRun({ text: p.slice(2, -2), bold: true, ...opts })
      : new TextRun({ text: p, ...opts })
  );
}
const P = (text, opts = {}) => new Paragraph({ children: runs(text, opts.run || {}), spacing: { after: 120 }, ...opts });
const bullet = (text) => new Paragraph({ children: runs(text), bullet: { level: 0 }, spacing: { after: 60 } });
const H1 = (t) => new Paragraph({ children: runs(t), heading: HeadingLevel.HEADING_1, spacing: { before: 320, after: 160 } });
const H2 = (t) => new Paragraph({ children: runs(t), heading: HeadingLevel.HEADING_2, spacing: { before: 280, after: 120 } });
const H3 = (t) => new Paragraph({ children: runs(t), heading: HeadingLevel.HEADING_3, spacing: { before: 200, after: 100 } });

function box({ title, body, fill, titleColor, bodyLines }) {
  const children = [];
  if (title) children.push(new Paragraph({
    children: [new TextRun({ text: title, bold: true, color: titleColor || BLUE, size: 24 })],
    spacing: { after: 80 },
  }));
  if (body) children.push(new Paragraph({ children: runs(body), spacing: { after: 40 } }));
  if (bodyLines) for (const l of bodyLines) children.push(new Paragraph({ children: runs(l), bullet: { level: 0 }, spacing: { after: 40 } }));
  return [
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [new TableRow({
        children: [new TableCell({
          shading: { type: ShadingType.CLEAR, fill: fill || LIGHTBLUE },
          margins: { top: 160, bottom: 160, left: 200, right: 200 },
          borders: noBorders,
          children,
        })],
      })],
    }),
    new Paragraph({ spacing: { after: 160 } }),
  ];
}

function table(headerCells, rowsData, headerFill = BLUE) {
  const mk = (cells, isHead) => new TableRow({
    children: cells.map(c => new TableCell({
      width: { size: Math.floor(100 / cells.length), type: WidthType.PERCENTAGE },
      shading: isHead ? { type: ShadingType.CLEAR, fill: headerFill } : undefined,
      margins: { top: 80, bottom: 80, left: 120, right: 120 },
      children: [new Paragraph({ children: runs(c, isHead ? { bold: true, color: "FFFFFF" } : {}) })],
    })),
  });
  return [
    new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: [mk(headerCells, true), ...rowsData.map(r => mk(r, false))] }),
    new Paragraph({ spacing: { after: 160 } }),
  ];
}

function step(n, text) {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [new TableRow({
      children: [
        new TableCell({
          width: { size: 8, type: WidthType.PERCENTAGE },
          shading: { type: ShadingType.CLEAR, fill: BLUE },
          borders: noBorders,
          margins: { top: 100, bottom: 100, left: 100, right: 100 },
          verticalAlign: "center",
          children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: String(n), bold: true, color: "FFFFFF", size: 28 })] })],
        }),
        new TableCell({
          width: { size: 92, type: WidthType.PERCENTAGE },
          borders: noBorders,
          margins: { top: 100, bottom: 100, left: 160, right: 100 },
          verticalAlign: "center",
          children: [new Paragraph({ children: runs(text) })],
        }),
      ],
    })],
  });
}
const gap = () => new Paragraph({ spacing: { after: 80 } });

const children = [];

// ---------- Cover ----------
children.push(new Paragraph({
  alignment: AlignmentType.CENTER, spacing: { before: 600, after: 120 },
  children: [new TextRun({ text: "PixelCraft Designer", bold: true, size: 56, color: BLUE })],
}));
children.push(new Paragraph({
  alignment: AlignmentType.CENTER, spacing: { after: 240 },
  children: [new TextRun({ text: "Studio Management for Interior Designers", size: 30, color: DARK })],
}));
children.push(new Paragraph({
  alignment: AlignmentType.CENTER, spacing: { after: 240 },
  children: [new TextRun({ text: "A practical guide to projects, vendors, quotations, schedules, accounts, design assets, AI tools, and client collaboration.", italics: true, size: 24, color: "555555" })],
}));
children.push(...box({ title: null, fill: LIGHTBLUE, bodyLines: null, body: null, titleColor: BLUE,
}).slice(0, 0)); // noop
children.push(new Table({
  width: { size: 100, type: WidthType.PERCENTAGE },
  rows: [new TableRow({ children: [new TableCell({
    shading: { type: ShadingType.CLEAR, fill: BLUE }, borders: noBorders,
    margins: { top: 140, bottom: 140, left: 200, right: 200 },
    children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: "ONE STUDIO. ONE SOURCE OF TRUTH.", bold: true, color: "FFFFFF", size: 26 })] })],
  })] })],
}));
children.push(gap());

// ---------- Introduction ----------
children.push(H1("Introduction"));
children.push(P("Running an interior design studio means juggling far more than design. Vendor quotes arrive as PDFs on WhatsApp, payments are tracked in someone's head, drawings live in scattered Drive folders, and clients call every few days asking, \u201CWhat's happening with my project?\u201D"));
children.push(P("PixelCraft Designer brings all of it into one place. It is a complete studio management platform built specifically for interior design teams\u2014covering projects, vendors, quotations, schedules, drawings, renders, accounts, and client communication."));

children.push(H2("What makes it different"));
children.push(...box({ title: "Your money is always visible", body: "Every vendor quote, invoice, and payment lives in one ledger. You always know what has been quoted, paid, and outstanding\u2014per vendor and per project." }));
children.push(...box({ title: "Clients serve themselves", body: "Each client gets a private portal showing their brief, moodboards, renders, drawings, and schedule. No more repeatedly forwarding files or answering \u201CCan you send me\u2026?\u201D messages." }));
children.push(...box({ title: "Payments close themselves", body: "Send a payment request by email. The client sees the amount and GPay or bank details, pays, and confirms with one tap. Once you mark it received, it enters the accounts automatically." }));
children.push(...box({ title: "AI does the heavy lifting", body: "Generate photoreal renders from a site photo, produce floor plans and elevations exportable to AutoCAD, and process product photographs into a searchable catalogue." }));
children.push(...box({ title: "Everyone sees only what they should", body: "Admins, designers, project managers, clients, and vendors each get their own view, with per-project access control." }));

// ---------- User Guide ----------
children.push(H1("User Guide"));

children.push(H2("1. Getting Started"));
children.push(H3("Creating your workspace"));
children.push(bullet("Go to the signup page and create an account. This creates your **workspace**\u2014your studio's private space."));
children.push(bullet("Add your studio name and logo under **Settings**."));
children.push(bullet("Invite your team from **Settings \u2192 Team**: enter their email address and choose a role."));
children.push(H3("Roles at a glance"));
children.push(...table(["Role", "What they can do"], [
  ["Admin", "Everything\u2014projects, accounts, billing, and team management"],
  ["Designer", "Projects, quotes, drawings, renders, and AI tools"],
  ["Project Manager", "Schedules, tasks, and project coordination"],
  ["Client", "Read-only portal for their own project(s)"],
  ["Vendor", "Portal for submitting quotations"],
]));
children.push(H3("Logging in"));
children.push(P("Team members log in at your workspace URL. Forgot your password? Use the reset link on the login page."));

children.push(H2("2. Dashboard"));
children.push(P("Your home screen shows:"));
children.push(bullet("Project cards with cost and progress summaries"));
children.push(bullet("**Latest Activity**\u2014every upload, quote, invoice, and message across all projects, newest first"));
children.push(bullet("Quick actions to add a project or invite a teammate"));

children.push(H2("3. Projects"));
children.push(P("The Projects page is where everything begins."));
children.push(bullet("**Create a project** with client details, dates, and an optional Foyr Neo link."));
children.push(bullet("**Restrict visibility** by limiting a project to selected team members."));
children.push(bullet("**Project Brief**: capture the client's requirements and upload reference files."));
children.push(bullet("**Project Cost**: see quoted costs by category, GST-inclusive totals, and which categories still lack quotes."));

children.push(H2("4. Vendors"));
children.push(bullet("Build your vendor directory, organised by category such as carpentry, electrical, and furnishing."));
children.push(bullet("Store contact details, documents, and **bank or GPay details**. These are used automatically when you send payment requests."));
children.push(bullet("**Invite vendors to quote**: send an RFQ; the vendor receives a portal link to upload quotation documents directly."));

children.push(H2("5. Quotations"));
children.push(bullet("**Import quotes** from PDF or Excel files\u2014the app extracts line items."));
children.push(bullet("**Comparative Quotes**: view multiple vendors' quotes for the same scope side by side and award the work."));
children.push(bullet("**Unit Rate Quotes**: manage rate-card-style quotations."));
children.push(bullet("**Works Orders**: convert an awarded quote into a works order."));
children.push(bullet("**Quote Templates**: maintain a reusable Excel template library."));

children.push(H2("6. Scheduling (Gantt Chart)"));
children.push(bullet("Create tasks with dates, assignees, and status."));
children.push(bullet("Link **dependencies** between tasks; the app computes the **critical path** so you know exactly which delays affect the handover date."));
children.push(bullet("Import schedules from Excel and keep version history."));
children.push(bullet("Record **deadline extensions with reasons**, creating a complete audit trail of why dates moved."));

children.push(H2("7. Accounts & Payments"));
children.push(...box({ title: "The financial spine of PixelCraft Designer", fill: GREENBG, titleColor: GREEN, body: "Quotes, invoices, payments, and client requests stay connected, reducing duplicate entry and making project finances easier to trust." }));
children.push(H3("Vendor Ledger"));
children.push(bullet("Record invoices, with attachments, and payments by cash, cheque, UPI, or bank transfer against each vendor."));
children.push(bullet("See totals at a glance: invoiced, paid, and outstanding."));
children.push(H3("Payment Requests\u2014the client payment loop"));
children.push(step(1, "Open **Accounts \u2192 Payment Requests**, choose a vendor, and click **Request Payment**."));
children.push(gap());
children.push(step(2, "The client receives a branded email with the amount, the vendor's GPay number or bank details, and a secure **View & Confirm Payment** link."));
children.push(gap());
children.push(step(3, "The client pays and taps **\u201CI've Made the Payment.\u201D** For GPay, they can simply send a payment screenshot\u2014no transaction ID is required."));
children.push(gap());
children.push(step(4, "Click **Save to Accounts**. The request closes and the payment posts to the vendor ledger automatically."));
children.push(gap());
children.push(step(5, "If you record the payment directly in the ledger instead, the matching payment request closes itself. One action, never two."));
children.push(gap());

children.push(H2("8. Design Assets"));
children.push(...table(["Asset", "Purpose"], [
  ["Moodboards", "Assemble and share visual directions per project."],
  ["Concept & Working Drawings", "Organised by room, searchable, with upload history."],
  ["Renders", "A final render gallery, shareable with clients."],
  ["Specifications", "Per-project material and product specifications with attachments."],
  ["Catalogue", "Your studio's product library with images, vendors, and attributes."],
  ["SOPs", "Your studio's standard operating procedures, searchable by category."],
]));

children.push(H2("9. AI Tools"));
children.push(bullet("**AI Renders**: Upload a site photo, choose a style, and add instructions to generate photoreal concept renders in minutes. Products from your catalogue can be inserted directly into scenes."));
children.push(bullet("**AI Assistant**: Ask design questions, generate 1:50 floor plans and elevations as SVG, and export DXF files for AutoCAD or SketchUp. Attach PDFs, DXF, OBJ, or images for analysis."));
children.push(bullet("**Asset Ingestion**: Photograph furniture or art; the AI removes backgrounds, writes descriptions, and files each item into your catalogue."));

children.push(H2("10. Client Portal"));
children.push(P("Give clients a window into their own project\u2014without giving them access to your whole system."));
children.push(bullet("From **Client Access**, link a client's email address to their project(s)."));
children.push(bullet("The client logs in and sees the project brief, moodboards, renders, concept and working drawings, and the schedule\u2014read-only and always current."));
children.push(bullet("**Preview the portal yourself** from the eye icon in the top bar, so you know exactly what the client sees."));
children.push(...box({ title: "Result", fill: GREENBG, titleColor: GREEN, body: "Clients stop asking \u201CWhat's the latest?\u201D because they can see it for themselves." }));

children.push(H2("11. Vendor Portal"));
children.push(P("Vendors you invite to quote get their own portal:"));
children.push(bullet("They see your quote request and instructions."));
children.push(bullet("They upload quotation documents in PDF, Excel, Word, or image format."));
children.push(bullet("Submitting locks the quotation, creating a clean, timestamped record."));

children.push(H2("12. Team Communication"));
children.push(bullet("**Project Chat**: a chat thread for each project, with unread indicators. Decisions stay attached to the project instead of getting lost in WhatsApp."));
children.push(bullet("**Email notifications**: invitations, payment requests, and project updates go out automatically, with unsubscribe control."));
children.push(...box({
  title: "A note on minutes of meetings",
  body: "Make PixelCraft the home for your meeting records:",
  bodyLines: [
    "After every client or site meeting, post the **minutes of the meeting in the Project Chat**\u2014decisions, action points, and who owns them. They stay timestamped and attached to the project, visible to the whole team.",
    "If minutes are prepared as a document (Word/PDF), upload the file to the **Project Brief** section so it sits alongside the client's requirements and reference files.",
    "When a meeting changes the schedule, record it where it counts: update the task dates in the **Gantt chart** and log a **deadline extension with the reason**\u2014the minutes explain the decision, the schedule reflects it.",
  ],
}));

children.push(H2("13. Settings & Administration"));
children.push(bullet("**Team**: invite or remove members, change roles, and resend invitations."));
children.push(bullet("**Project restrictions**: control who sees which projects."));
children.push(bullet("**Billing**: view your plan, usage against limits, and upgrade options."));
children.push(bullet("**Account**: update your name, email addresses, and notification preferences."));

children.push(H2("14. Tips for a Smooth Start"));
children.push(...box({ title: "Week 1", body: "Create your projects, add vendors with their bank or GPay details, and invite your team." }));
children.push(...box({ title: "Week 2", body: "Import existing quotes and start recording invoices and payments. The ledger becomes trustworthy the moment everything goes through it." }));
children.push(...box({ title: "Week 3", body: "Link clients to their projects and send your first payment request through the app." }));

children.push(new Table({
  width: { size: 100, type: WidthType.PERCENTAGE },
  rows: [new TableRow({ children: [new TableCell({
    shading: { type: ShadingType.CLEAR, fill: GOLDBG }, borders: noBorders,
    margins: { top: 160, bottom: 160, left: 200, right: 200 },
    children: [
      new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 60 }, children: [new TextRun({ text: "GOLDEN RULE", bold: true, color: GOLD, size: 26 })] }),
      new Paragraph({ alignment: AlignmentType.CENTER, children: runs("If it is about money or files, it goes in PixelCraft\u2014not WhatsApp. Consistency is what makes every number on the dashboard true.") }),
    ],
  })] })],
}));
children.push(gap());
children.push(P("Need help? Use **Report a bug** in the sidebar, or open the built-in **User Guide** page for interactive, role-based documentation.", { run: {} }));

const doc = new Document({
  styles: {
    default: { document: { run: { font: "Calibri", size: 22 } } },
    paragraphStyles: [
      { id: "Heading1", name: "Heading 1", basedOn: "Normal", run: { size: 40, bold: true, color: DARK } },
      { id: "Heading2", name: "Heading 2", basedOn: "Normal", run: { size: 30, bold: true, color: BLUE } },
      { id: "Heading3", name: "Heading 3", basedOn: "Normal", run: { size: 25, bold: true, color: DARK } },
    ],
  },
  sections: [{ children }],
});

const buf = await Packer.toBuffer(doc);
fs.writeFileSync("docs/PixelCraft_Designer_Introduction.docx", buf);
console.log("done", buf.length);
