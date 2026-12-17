import type { ProjectFeatureKey } from "@shared/projectFeatures";

export interface FeatureHintEntry {
  title: string;
  category: string;
  whatItIs: string;
  howToUse: [string, string, string];
  tip: string;
  guideSectionId?: string;
}

export type StudioNavHintKey =
  | ProjectFeatureKey
  | "client_access"
  | "settings"
  | "account"
  | "user_guide";

export type ClientPortalHintKey =
  | "client_brief"
  | "client_proposal"
  | "client_overview"
  | "client_timeline"
  | "client_project-cost"
  | "client_boq-estimation"
  | "client_payments"
  | "client_concept-drawings"
  | "client_renders"
  | "client_moodboards"
  | "client_drawings"
  | "client_permission-drawings"
  | "client_vendors"
  | "client_comparative-quotes"
  | "client_unit-rate-quotes"
  | "client_works-orders"
  | "client_catalogues"
  | "client_specifications"
  | "client_accessories-checklist"
  | "client_minutes"
  | "client_progress-reports"
  | "client_chat";

export type InPageHintKey =
  | "boq_upload"
  | "boq_save_revision"
  | "boq_match_offers"
  | "boq_tendering_tab"
  | "boq_save_snapshot"
  | "accounts_request_payment"
  | "accounts_direct_confirm"
  | "accounts_vendor_ledger"
  | "scheduling_import_excel"
  | "scheduling_reimport_excel"
  | "scheduling_baseline";

export type FeatureHintKey = StudioNavHintKey | ClientPortalHintKey | InPageHintKey;

export const FEATURE_HINTS: Record<FeatureHintKey, FeatureHintEntry> = {
  // ── Studio Sidebar: Project Features ───────────────────────────────────────
  dashboard: {
    title: "Dashboard",
    category: "Studio Overview",
    whatItIs: "Your studio home screen showing active projects, pending client payment alerts, and recent team activity.",
    howToUse: [
      "Check payment alerts at the top for client transfers waiting to be verified.",
      "Scan recent uploads, quotes, and schedule updates across your projects.",
      "Click any activity item to jump straight to that exact file or record.",
    ],
    tip: "Admins and designers see live payment alerts here the moment a client submits a UTR or GPay ID.",
    guideSectionId: "overview",
  },
  projects: {
    title: "Projects",
    category: "Project Management",
    whatItIs: "Central directory of all client projects, with team assignments, client details, and feature visibility controls.",
    howToUse: [
      "Click New Project to create a client project with site and contact details.",
      "Assign studio designers, project managers, or external agencies to each project.",
      "Use project settings to control which sections are enabled per project.",
    ],
    tip: "Everything else in Pixelcraft — drawings, quotes, schedules, and accounts — organises around the projects you set up here.",
    guideSectionId: "projects",
  },
  project_cost: {
    title: "Project Cost",
    category: "Budgets & Financials",
    whatItIs: "Live financial summary of total quoted value, vendor invoices, client payments made, and remaining balance per project.",
    howToUse: [
      "Choose a project from the dropdown to see its full category-wise cost summary.",
      "Compare selected vendor quotations against actual billed invoices and payments.",
      "Follow any Upload Invoice prompts so advance payments are backed by vendor bills.",
    ],
    tip: "Payments made before an invoice arrives are counted safely without ever double-counting once the invoice is uploaded.",
    guideSectionId: "accounts",
  },
  boq_estimation: {
    title: "BOQ & Cost Estimation",
    category: "Cost Planning",
    whatItIs: "Build or upload Bills of Quantities, estimate baseline costs, tender unpriced BOQs to vendors, and compare Rev 0 / Rev 1 / Rev 2 quotes.",
    howToUse: [
      "Upload an Excel/PDF BOQ or click New to build line items with quantities and rates.",
      "Review each line and click Save revision to lock in your reviewed quantities.",
      "Open 2. Tendering & Quotes to invite vendors and select the winning quote for Project Cost.",
    ],
    tip: "BOQ estimates stay separate from actual accounts — only a quote you explicitly select for Project Cost affects project totals.",
    guideSectionId: "vendors",
  },
  project_scheduling: {
    title: "Project Scheduling",
    category: "Timelines & Gantt",
    whatItIs: "Interactive Gantt chart and task schedule for planning site work, tracking delays, and sharing timelines with clients.",
    howToUse: [
      "Pick a project and add tasks directly in the app or import an Excel schedule.",
      "Set start/end dates, progress %, and dependencies to see your critical path.",
      "Export to Excel anytime, edit offline if needed, and re-import cleanly.",
    ],
    tip: "Keep dates updated here so clients always see an accurate timeline inside their Client Portal.",
    guideSectionId: "scheduling",
  },
  moodboards: {
    title: "Moodboards",
    category: "Design Concepts",
    whatItIs: "Visual inspiration boards organised by room or theme for collecting finish references, furniture ideas, and links.",
    howToUse: [
      "Select a project and create a board for each room or design direction.",
      "Upload reference images or save product links directly onto the board.",
      "Share finalized boards cleanly with clients through the Client Portal.",
    ],
    tip: "Organising boards by room makes client approvals much faster during concept presentations.",
    guideSectionId: "drawings",
  },
  renders: {
    title: "Renders",
    category: "3D Visualisations",
    whatItIs: "Gallery for storing and presenting final 3D views and room visualisations organised by project and room.",
    howToUse: [
      "Pick your project and upload high-resolution render images by room.",
      "Add version labels or notes so clients know which view is the latest.",
      "Review client feedback right alongside the approved visualisations.",
    ],
    tip: "Clients can inspect renders at full screen in their Client Portal without digging through WhatsApp chats.",
    guideSectionId: "drawings",
  },
  concept_drawings: {
    title: "Concept Drawings",
    category: "Drawings",
    whatItIs: "Store early-stage layouts, zoning plans, and furniture concept drawings before moving to detailed working drawings.",
    howToUse: [
      "Select a project and upload PDF or image concept drawings by category.",
      "Track revisions cleanly so older layout options stay archived.",
      "Share approved concept sets with clients in their portal.",
    ],
    tip: "Keep early layout iterations here so your Working Drawings section stays strictly for site-ready drawings.",
    guideSectionId: "drawings",
  },
  working_drawings: {
    title: "Working Drawings",
    category: "Drawings",
    whatItIs: "Site-ready architectural, electrical, plumbing, and carpentry drawings organised by discipline with revision tracking.",
    howToUse: [
      "Select a project and choose the drawing category (Civil, Electrical, Carpentry, etc.).",
      "Upload the latest PDF drawing set with clear revision numbers and dates.",
      "Use the built-in viewer to check multipage PDFs on desktop or mobile.",
    ],
    tip: "Always upload revised site drawings as a new version so contractors never build from an outdated sheet.",
    guideSectionId: "drawings",
  },
  permission_drawings: {
    title: "Permission Drawings",
    category: "Drawings & Approvals",
    whatItIs: "Dedicated space for society NOCs, municipal submissions, structural approvals, and compliance drawings.",
    howToUse: [
      "Select a project and upload society or authority submission drawings.",
      "Record approval status and upload stamped permission copies once received.",
      "Keep all compliance files separate from day-to-day site working drawings.",
    ],
    tip: "Having stamped approvals stored here saves hours when building management asks for documentation mid-project.",
    guideSectionId: "drawings",
  },
  vendors: {
    title: "Vendors by Category",
    category: "Vendor Directory",
    whatItIs: "Your studio's master directory of contractors and suppliers, including trade categories, contacts, bank details, and GPay QR codes.",
    howToUse: [
      "Add each vendor once with their category, contact person, and email.",
      "Save their Bank Account, IFSC, and optional UPI ID / GPay QR code.",
      "Reuse those details automatically across RFQs, quotes, and client payment requests.",
    ],
    tip: "Saving both Bank Details and a GPay QR code lets clients pay small bills in 1 tap and large bills via Net Banking.",
    guideSectionId: "vendors",
  },
  comparative_quotes: {
    title: "Comparative Quotes",
    category: "Procurement",
    whatItIs: "Compare multiple vendor quotations side by side for each trade category and mark the selected vendor for the project.",
    howToUse: [
      "Select a project to view all vendor quotes grouped by category.",
      "Compare quoted amounts, GST, notes, and attached PDF/Excel quote files.",
      "Select the winning quotation so its value feeds into Project Cost.",
    ],
    tip: "Quotes recorded in BOQ Tendering sync automatically with Comparative Quotes.",
    guideSectionId: "vendors",
  },
  unit_rate_quotes: {
    title: "Unit Rate Quotes",
    category: "Procurement",
    whatItIs: "Track and compare per-unit vendor rates (per sqft, running foot, point, or piece) across trades and projects.",
    howToUse: [
      "Select a project and category to review itemised unit-rate bids.",
      "Upload or enter vendor unit rates to benchmark pricing across suppliers.",
      "Refer back to past unit rates when estimating new projects.",
    ],
    tip: "Great for item-rate contracts where final quantities are measured on site after execution.",
    guideSectionId: "vendors",
  },
  import_quotes: {
    title: "Import Quotes",
    category: "Procurement",
    whatItIs: "Upload vendor quotation files (Excel or PDF) and automatically extract items and totals into your project.",
    howToUse: [
      "Choose the target project, vendor, and trade category.",
      "Upload the vendor's quotation spreadsheet or PDF file.",
      "Review the extracted totals and line items before saving.",
    ],
    tip: "Original uploaded quote files stay attached so you can always verify the vendor's exact document.",
    guideSectionId: "vendors",
  },
  quote_templates: {
    title: "Quote Templates",
    category: "Procurement",
    whatItIs: "Reusable quotation and BOQ templates per trade category so your team doesn't start from scratch on every new project.",
    howToUse: [
      "Create a standard item list for common trades like Civil, Electrical, or Carpentry.",
      "Save typical units, specifications, and descriptions inside each template.",
      "Download or apply templates whenever starting a new project tender.",
    ],
    tip: "Standardised templates make comparing 3 vendor quotes side by side dramatically faster.",
    guideSectionId: "vendors",
  },
  works_orders: {
    title: "Works Orders",
    category: "Site Execution",
    whatItIs: "Formal work orders and contractor agreements recording scope, timelines, and payment milestones per vendor.",
    howToUse: [
      "Select a project and vendor to upload or generate a signed works order.",
      "Record the agreed contract value and scope notes.",
      "Keep signed PDFs accessible for both site supervisors and accounts.",
    ],
    tip: "Storing signed works orders here prevents scope misunderstandings during final billing.",
    guideSectionId: "vendors",
  },
  accounts: {
    title: "Accounts",
    category: "Payments & Ledgers",
    whatItIs: "Manage Vendor Ledgers, send zero-fee payment requests to clients, verify incoming UTRs, and review payment summaries.",
    howToUse: [
      "Open Payment Requests and click Request Payment to email a client a 1-click pay link.",
      "When the client submits their Bank UTR or GPay ID, verify with the vendor and click Confirm.",
      "Check Vendor Ledger and Payments Summary to track invoices, payments, and balances.",
    ],
    tip: "Confirming a payment request automatically creates the matching Vendor Ledger entry with duplicate-UTR protection.",
    guideSectionId: "accounts",
  },
  sops: {
    title: "SOPs",
    category: "Studio Playbook",
    whatItIs: "Your studio's Standard Operating Procedures library — checklists, design standards, and step-by-step office guides.",
    howToUse: [
      "Browse SOPs by category on the left to open the full procedure.",
      "Download any attached reference templates or checklists.",
      "Admins, designers, and PMs can add or update SOPs as studio processes evolve.",
    ],
    tip: "Point new hires here during their first week so everyone follows the same studio quality standards.",
    guideSectionId: "sops",
  },
  chat: {
    title: "Chat",
    category: "Communication",
    whatItIs: "Dedicated project chat threads keeping studio team and client discussions organised by project.",
    howToUse: [
      "Pick a project thread from the left panel to view its message history.",
      "Post updates, questions, or quick decisions right in the project room.",
      "Watch the red badge in the sidebar for unread messages across projects.",
    ],
    tip: "Keeping project decisions inside Pixelcraft Chat makes them searchable months later.",
    guideSectionId: "chat",
  },
  design_intelligence: {
    title: "Design Intelligence",
    category: "AI Assistant",
    whatItIs: "AI interior design partner that answers technical questions, analyses SketchUp/DXF/PDF files, and drafts floor plans or elevations.",
    howToUse: [
      "Type a design question or attach an image, PDF, DXF, or OBJ model.",
      "Ask for space planning advice, material specs, or 1:50 SVG/DXF drawings.",
      "Click Generate Render Brief to send a concept straight to AI Renders.",
    ],
    tip: "Exported DXF drawings open at true 1:1 mm scale with named layers in AutoCAD and SketchUp.",
    guideSectionId: "ai-intelligence",
  },
  ai_renders: {
    title: "AI Renders",
    category: "AI Visualisation",
    whatItIs: "Generate photorealistic interior renders from prompts, reference photos, and your saved catalogue assets in seconds.",
    howToUse: [
      "Describe the room, pick a style preset, and optionally attach reference photos.",
      "Select furniture or finishes from your Saved Assets to include in the scene.",
      "Use smart edit tools to refine lighting, finishes, or specific areas of a render.",
    ],
    tip: "Great for exploring 2–3 material palettes with a client before committing hours to full 3D modelling.",
    guideSectionId: "ai-renders",
  },
  asset_ingestion: {
    title: "Asset Ingestion",
    category: "AI Asset Library",
    whatItIs: "Clean up product photos, remove backgrounds, and extract descriptions so furniture and finishes are ready for AI Renders.",
    howToUse: [
      "Upload a vendor product photo or screenshot.",
      "Choose Analyze-Only for descriptions or AI-Edit to clean up / isolate the product.",
      "Save the processed item into your reusable Saved Assets library.",
    ],
    tip: "Clean, isolated product images produce noticeably more faithful furniture placement in AI Renders.",
    guideSectionId: "asset-ingestion",
  },
  catalogues: {
    title: "Catalogues",
    category: "Product Library",
    whatItIs: "Searchable studio catalogue of vetted furniture, lighting, tiles, fabrics, and hardware with vendor and brand details.",
    howToUse: [
      "Filter by product category, brand, or vendor to find approved studio items.",
      "Add new products with dimensions, finish notes, prices, and spec sheets.",
      "Reuse saved items across projects instead of hunting through old folders.",
    ],
    tip: "Building a shared studio catalogue helps junior designers specify vetted products faster.",
    guideSectionId: "catalogue",
  },
  specifications: {
    title: "Specifications",
    category: "Technical Specs",
    whatItIs: "Category-wise material and finish specification documents for each project (paints, laminates, sanitaryware, hardware, lighting).",
    howToUse: [
      "Select a project and browse or create specification sheets by trade category.",
      "Upload brand codes, finish schedules, or supplier PDF spec sheets.",
      "Share approved specs cleanly with contractors and clients.",
    ],
    tip: "Clear finish schedules here cut down on wrong material deliveries at site.",
    guideSectionId: "specifications",
  },
  accessories_checklist: {
    title: "Accessories Checklist",
    category: "Styling & Handover",
    whatItIs: "Room-by-room tracker for loose furniture, art, rugs, cushions, planters, and final styling accessories.",
    howToUse: [
      "Select a project and list styling items grouped by room.",
      "Track sourcing status, vendor, budget, and delivery progress for each piece.",
      "Use it as your final handover checklist before the client shoot.",
    ],
    tip: "Keeps all small styling purchases organised so nothing is forgotten during the final handover rush.",
    guideSectionId: "projects",
  },
  meeting_minutes: {
    title: "Meeting Minutes",
    category: "Documentation",
    whatItIs: "Record client and site meeting notes, action items, decisions, and uploaded minutes documents per project.",
    howToUse: [
      "Select a project and create a new meeting record with date and attendees.",
      "Log key decisions and action items, or attach an existing PDF / Pages document.",
      "Share minutes automatically in the Client Portal for clear alignment.",
    ],
    tip: "Documenting client approvals after every meeting protects the studio from scope disputes later.",
    guideSectionId: "meeting-minutes",
  },
  progress_reports: {
    title: "Progress Reports",
    category: "Site Updates",
    whatItIs: "Visual site progress reports with dated photos and notes keeping clients updated on weekly work at site.",
    howToUse: [
      "Select a project and create a new progress report with the site visit date.",
      "Upload site photos and write concise notes on completed and upcoming work.",
      "Publish so clients can view the latest site progress anytime in their portal.",
    ],
    tip: "Regular weekly photo reports drastically reduce ad-hoc \"what's happening at site?\" phone calls.",
    guideSectionId: "projects",
  },
  project_brief: {
    title: "Briefs & Proposals",
    category: "Client Onboarding",
    whatItIs: "Capture the client's project brief, prepare your design fee proposal, and unlock the Client Portal once accepted.",
    howToUse: [
      "Select a project and complete the client's requirements and room brief.",
      "Draft the design phases, deliverables, and fee proposal.",
      "Share with the client — accepting the proposal automatically unlocks their full portal.",
    ],
    tip: "Projects without an in-app proposal automatically give clients access to the full Client Portal.",
    guideSectionId: "client-portal",
  },

  // ── Studio Sidebar: Administration & Footer ────────────────────────────────
  client_access: {
    title: "Client Access",
    category: "Administration",
    whatItIs: "Invite clients to their private Client Portal and control exactly which project(s) each client can view.",
    howToUse: [
      "Select a project and enter the client's email address to grant portal access.",
      "Send their invite link or preview what the client will see.",
      "Revoke or update access anytime without affecting project files.",
    ],
    tip: "Clients only ever see projects explicitly assigned to them here — never other studio clients.",
    guideSectionId: "client-portal",
  },
  settings: {
    title: "Settings",
    category: "Workspace Admin",
    whatItIs: "Configure your studio name, logo, team members, roles, workspace billing, and organisation defaults.",
    howToUse: [
      "Upload your studio logo so it appears on the sidebar, emails, and Client Portal.",
      "Invite team members and assign Admin, Designer, or Project Manager roles.",
      "Manage workspace settings and plan details in one place.",
    ],
    tip: "Use the team-member preview option to verify exactly what a designer or PM sees.",
    guideSectionId: "settings",
  },
  account: {
    title: "Account",
    category: "Personal Settings",
    whatItIs: "Manage your display name, correspondence email, email notification preferences, and Feature Hints toggle.",
    howToUse: [
      "Update your first and last name as shown on activity logs and BOQs.",
      "Choose which project and invitation email notifications you want to receive.",
      "Turn Feature Hints on or off whenever you like.",
    ],
    tip: "Set an optional correspondence email if you prefer system emails sent to a different inbox than your login email.",
    guideSectionId: "overview",
  },
  user_guide: {
    title: "User Guide",
    category: "Help & Reference",
    whatItIs: "Complete searchable reference guide covering every section, role permission, and workflow in Pixelcraft Designs.",
    howToUse: [
      "Pick any topic from the left menu to read step-by-step instructions.",
      "Check the Roles section to see what Admins, Designers, PMs, and Clients can do.",
      "Use \"Read full guide\" on any Feature Hint card to jump straight to that topic.",
    ],
    tip: "Bookmark sections you share often with new studio hires.",
    guideSectionId: "overview",
  },

  // ── Client Portal Tabs (Client-Friendly Language) ──────────────────────────
  client_brief: {
    title: "Project Brief",
    category: "Getting Started",
    whatItIs: "Summary of your design requirements, room preferences, and lifestyle goals shared with your design studio.",
    howToUse: [
      "Review your room-by-room requirements and priorities.",
      "Check that all key spaces and must-have items are captured accurately.",
      "Message your design team if you'd like any detail updated.",
    ],
    tip: "Your brief serves as the North Star for every layout, render, and material recommendation.",
  },
  client_proposal: {
    title: "Proposal",
    category: "Getting Started",
    whatItIs: "Your design studio's scope of work, project phases, and fee proposal ready for review and acceptance.",
    howToUse: [
      "Read through the project stages, deliverables, and fee milestones.",
      "Download a copy for your records if needed.",
      "Click Accept Proposal once you're ready to unlock your full project dashboard.",
    ],
    tip: "All project tabs (timeline, drawings, renders, and accounts) unlock automatically upon acceptance.",
  },
  client_overview: {
    title: "Overview",
    category: "Project Home",
    whatItIs: "A clean snapshot of your project's overall progress, recent updates, and pending items that need your attention.",
    howToUse: [
      "Check the progress summary to see how far along your project is.",
      "Review any pending payment requests or recent uploads highlighted here.",
      "Use the sidebar on the left to dive into drawings, renders, or accounts.",
    ],
    tip: "Start here anytime you want a 30-second update on your project.",
  },
  client_timeline: {
    title: "Timeline",
    category: "Schedule",
    whatItIs: "Your project's live work schedule showing planned dates, current progress, and upcoming milestones.",
    howToUse: [
      "Scroll through the phases to see what's happening on site this week.",
      "Check completion percentages on each task or trade.",
      "Look ahead at upcoming milestones like carpentry, painting, or handover.",
    ],
    tip: "Dates update live whenever your design team adjusts the site schedule.",
  },
  "client_project-cost": {
    title: "Project Cost",
    category: "Budget",
    whatItIs: "A transparent summary of approved vendor budgets, bills received, payments made, and remaining balance.",
    howToUse: [
      "Review total approved project value across all trade categories.",
      "Compare total billed and paid amounts to see your remaining balance.",
      "Check individual categories to understand where your budget is going.",
    ],
    tip: "Every confirmed vendor payment updates your project cost summary automatically.",
  },
  "client_boq-estimation": {
    title: "BOQ & Cost Estimation",
    category: "Budget Planning",
    whatItIs: "Detailed Bills of Quantities showing estimated quantities, specifications, and planned costs by room or category.",
    howToUse: [
      "Browse the BOQ documents prepared by your design team.",
      "Review room-wise or category-wise cost breakdowns.",
      "Download Excel or PDF summaries if you'd like to review offline.",
    ],
    tip: "BOQ figures are planning estimates — actual project costs reflect final approved vendor quotes.",
  },
  client_payments: {
    title: "Accounts",
    category: "Vendor Payments",
    whatItIs: "View pending vendor payment requests, pay vendors directly with zero gateway fees, and check your payment history.",
    howToUse: [
      "Open Payment Requests to see any vendor bills waiting for transfer.",
      "Pay directly via Net Banking, UPI/GPay (up to Rs. 1,00,000), or Corporate CSV.",
      "Paste your Bank UTR or GPay Transaction ID so your designer can confirm receipt.",
    ],
    tip: "You pay vendors directly from your bank or UPI app — Pixelcraft charges zero transaction fees.",
  },
  "client_concept-drawings": {
    title: "Concept Drawings",
    category: "Design",
    whatItIs: "Early floor plan layouts and furniture zoning concepts prepared for your feedback and approval.",
    howToUse: [
      "Click any concept drawing to view it in full screen.",
      "Compare layout options shared by your designer.",
      "Share your thoughts in Project Chat so the team can refine your favourite option.",
    ],
    tip: "Approving concept layouts early keeps the rest of the design schedule running smoothly.",
  },
  client_renders: {
    title: "Renders",
    category: "3D Views",
    whatItIs: "Photorealistic 3D views showing how your rooms, finishes, and lighting will look once complete.",
    howToUse: [
      "Click any room render to inspect finishes and colours up close.",
      "Browse across rooms to see how the overall home flows together.",
      "Note any tweaks you'd like in Project Chat before site execution begins.",
    ],
    tip: "All approved renders stay stored here so you can revisit them anytime on phone or laptop.",
  },
  client_moodboards: {
    title: "Moodboards",
    category: "Design",
    whatItIs: "Visual inspiration boards showing the colour palette, textures, furniture style, and materials chosen for your space.",
    howToUse: [
      "Browse boards by room to see the look and feel proposed for each area.",
      "Click images to inspect textures and reference pieces closely.",
      "Tell your designer which references you love most.",
    ],
    tip: "Moodboards align everyone on aesthetic direction before detailed drawings and purchases start.",
  },
  client_drawings: {
    title: "Working Drawings",
    category: "Site Drawings",
    whatItIs: "Final detailed construction drawings used by contractors on site (electrical, plumbing, ceiling, and carpentry).",
    howToUse: [
      "Browse drawings organised by trade category.",
      "Tap any PDF to open it cleanly on mobile or desktop.",
      "Download copies anytime if you want to keep a personal archive.",
    ],
    tip: "The latest revision is always shown clearly so you know what's currently being built on site.",
  },
  "client_permission-drawings": {
    title: "Permission Drawings",
    category: "Approvals",
    whatItIs: "Drawings and documents prepared for housing society NOCs, municipal filings, or building approvals.",
    howToUse: [
      "View submission drawings prepared by your design team.",
      "Download copies to forward to your society office or committee if needed.",
      "Check here for archived approval copies once stamped.",
    ],
    tip: "Keeps all society and compliance paperwork together in one tidy folder.",
  },
  client_vendors: {
    title: "Vendors",
    category: "Project Team",
    whatItIs: "Directory of the contractors and suppliers working on your project along with their trade categories.",
    howToUse: [
      "See which vendor handles each trade (carpentry, marble, electrical, etc.).",
      "Check vendor contact details whenever needed.",
      "Cross-reference vendor names with your quotes and payment requests.",
    ],
    tip: "Every vendor listed here has been linked specifically to your project by your design team.",
  },
  "client_comparative-quotes": {
    title: "Comparative Quotes",
    category: "Quotations",
    whatItIs: "Side-by-side vendor quotations collected by your designer so you can see pricing options transparently.",
    howToUse: [
      "Browse quotes grouped by trade category.",
      "Compare quoted totals and open attached vendor quote PDFs.",
      "See which vendor quote has been selected for your project.",
    ],
    tip: "Makes it easy to review why a particular vendor was recommended for quality and value.",
  },
  "client_unit-rate-quotes": {
    title: "Unit Rate Quotes",
    category: "Quotations",
    whatItIs: "Per-unit pricing quotes (such as per sqft or per point) submitted by vendors for measured site work.",
    howToUse: [
      "Review itemised unit rates across trade categories.",
      "Open attached rate sheets to check inclusions and exclusions.",
      "Refer back to agreed unit rates when final site measurements are billed.",
    ],
    tip: "Helpful for trades where exact quantities are measured once work is finished on site.",
  },
  "client_works-orders": {
    title: "Works Orders",
    category: "Agreements",
    whatItIs: "Signed contractor work orders detailing agreed scope, contract value, and execution terms.",
    howToUse: [
      "Open any works order to check what is included in a vendor's contract.",
      "Download PDF copies for your personal records.",
      "Check payment milestone terms before releasing transfers.",
    ],
    tip: "Everything agreed with each contractor is stored here for easy reference.",
  },
  client_catalogues: {
    title: "Catalogues",
    category: "Selections",
    whatItIs: "Curated product options — lights, tiles, hardware, and furniture — shared by your design team.",
    howToUse: [
      "Browse shortlisted products by category.",
      "Check brand names, finishes, and attached product sheets.",
      "Share your selections with your designer in Project Chat.",
    ],
    tip: "Keeps all shortlisted fixtures and finishes organised in one visual catalogue.",
  },
  client_specifications: {
    title: "Specifications",
    category: "Materials",
    whatItIs: "Approved material and finish specification sheets (paint codes, laminates, fittings, and brands) for your project.",
    howToUse: [
      "Open specifications by category to see exact brand and shade codes.",
      "Download spec sheets whenever you need them for future maintenance.",
      "Verify that site deliveries match the approved material codes.",
    ],
    tip: "Invaluable even years after handover when you need the exact paint code or tile name.",
  },
  "client_accessories-checklist": {
    title: "Accessories Checklist",
    category: "Final Styling",
    whatItIs: "Room-by-room list of decor, rugs, artwork, and finishing accessories planned for your handover.",
    howToUse: [
      "Review planned styling items room by room.",
      "Check which items are shortlisted, ordered, or delivered.",
      "Coordinate final styling pieces smoothly with your designer.",
    ],
    tip: "Helps bring the final finishing touches together without last-minute guesswork.",
  },
  client_minutes: {
    title: "Meeting Minutes",
    category: "Notes",
    whatItIs: "Written record of decisions, approvals, and action items from your project meetings.",
    howToUse: [
      "Open the latest meeting date to review what was agreed.",
      "Check action items assigned to you or the design team.",
      "Download or read attached meeting files right inside the portal.",
    ],
    tip: "A clear paper trail so nothing discussed in meetings ever slips through the cracks.",
  },
  "client_progress-reports": {
    title: "Progress Reports",
    category: "Site Updates",
    whatItIs: "Dated site visit updates with photos showing real progress on your project.",
    howToUse: [
      "Open the latest report to see recent site photos and work completed.",
      "Scroll back through earlier reports to see your space transform week by week.",
      "Ask any questions about a site photo directly in Project Chat.",
    ],
    tip: "Stay effortlessly updated even when you can't visit the site in person.",
  },
  client_chat: {
    title: "Chat",
    category: "Messages",
    whatItIs: "Direct message thread with your design team dedicated solely to your project.",
    howToUse: [
      "Type a message anytime to ask a question or approve a design option.",
      "Keep all project conversations in one organised place.",
      "Check back here whenever you see an unread message badge.",
    ],
    tip: "Easier to find past answers than scrolling through busy personal messaging apps.",
  },

  // ── Key In-Page Actions (BOQ, Accounts, Scheduling) ────────────────────────
  boq_upload: {
    title: "Upload BOQ",
    category: "BOQ Action",
    whatItIs: "Import an existing Excel, CSV, PDF, or Word BOQ and automatically extract line items into an editable draft.",
    howToUse: [
      "Click Upload BOQ and choose your .xlsx, .csv, .pdf, or .docx file.",
      "Review every extracted line, unit, and quantity in the editor.",
      "Click Save revision to lock in your reviewed BOQ.",
    ],
    tip: "Excel (.xlsx) files extract every row most accurately; your original uploaded file stays downloadable via Original.",
    guideSectionId: "vendors",
  },
  boq_save_revision: {
    title: "Save Revision",
    category: "BOQ Action",
    whatItIs: "Saves your current draft edits as a new numbered revision (Rev 1, Rev 2…) with author and timestamp.",
    howToUse: [
      "Finish reviewing quantities, specifications, and rates in the editor.",
      "Click Save revision to commit your changes to the project estimate.",
      "Use History anytime to compare older and newer revisions side by side.",
    ],
    tip: "You must save a revision before matching offers, generating an RFQ, or creating a snapshot.",
    guideSectionId: "vendors",
  },
  boq_match_offers: {
    title: "Match Offers",
    category: "BOQ Action",
    whatItIs: "Automatically compares existing workspace vendor quotations against your saved BOQ lines.",
    howToUse: [
      "Save your BOQ revision first so matching uses current quantities.",
      "Click Match offers to inspect suggested vendor quote matches.",
      "Confirm technical compliance and price basis before using a quote rate.",
    ],
    tip: "Matching never alters your reviewed BOQ quantities — it only links quotes for comparison.",
    guideSectionId: "vendors",
  },
  boq_tendering_tab: {
    title: "2. Tendering & Quotes",
    category: "BOQ Stage 2",
    whatItIs: "Send your unpriced BOQ to vendors, log returned quotes as Rev 0 / Rev 1 / Rev 2, and choose the winner for Project Cost.",
    howToUse: [
      "Link one or more vendors and send the unpriced BOQ via Vendor Portal or download.",
      "Upload each vendor's quote as Rev 0 (and negotiated rounds as Rev 1, Rev 2).",
      "Click Select for Project Cost on the winning revision once finalised.",
    ],
    tip: "Every quote revision syncs automatically with Comparative Quotes while keeping older rounds in history.",
    guideSectionId: "vendors",
  },
  boq_save_snapshot: {
    title: "Save Snapshot",
    category: "BOQ Milestone",
    whatItIs: "Freezes the entire saved project estimate at a point in time as an unchangeable historical record.",
    howToUse: [
      "Save any open BOQ edits first so the live estimate is up to date.",
      "Click Save snapshot and name the milestone (e.g. Pre-Tender Baseline).",
      "Select the snapshot later in Reports to re-export exact historical PDFs or Excel files.",
    ],
    tip: "Snapshots never change even when you edit BOQs later — ideal for client sign-offs.",
    guideSectionId: "vendors",
  },
  accounts_request_payment: {
    title: "Request Payment",
    category: "Accounts Action",
    whatItIs: "Sends the client a clean email and 1-click payment link (no login needed) with the vendor's bank & UPI details pre-filled.",
    howToUse: [
      "Select the project and vendor, then click Request Payment.",
      "Enter the Amount to Be Paid now (plus full Invoice Value for advances) and purpose.",
      "Click Send — the client receives a zero-fee payment card immediately.",
    ],
    tip: "The email subject starts with the vendor's name so clients immediately recognise it on their phone.",
    guideSectionId: "accounts",
  },
  accounts_direct_confirm: {
    title: "Direct Confirm",
    category: "Accounts Action",
    whatItIs: "Marks a Pending payment request as Confirmed and posts it to the Vendor Ledger when a client pays via WhatsApp or cheque.",
    howToUse: [
      "Verify with the vendor that the payment has arrived.",
      "Click Direct Confirm on the pending request row.",
      "Enter the Bank UTR / cheque reference and date to log it straight into the ledger.",
    ],
    tip: "Prevents duplicate entries automatically if that UTR already exists in the vendor's ledger.",
    guideSectionId: "accounts",
  },
  accounts_vendor_ledger: {
    title: "Vendor Ledger",
    category: "Accounts Tab",
    whatItIs: "Complete running account for a single vendor showing every invoice, confirmed payment, attached bill, and balance due.",
    howToUse: [
      "Pick a vendor to inspect all invoices and confirmed payments for the project.",
      "Upload PDF or photo copies of vendor GST bills on each invoice row.",
      "Watch the running balance update automatically after every confirmed payment.",
    ],
    tip: "All verified payment requests automatically create a matching ledger entry here.",
    guideSectionId: "accounts",
  },
  scheduling_import_excel: {
    title: "Import Schedule",
    category: "Scheduling Action",
    whatItIs: "Upload a filled Excel (.xlsx) or CSV Gantt schedule to populate project tasks and dates in one step.",
    howToUse: [
      "Click Import Schedule and choose your filled .xlsx or .csv file.",
      "Confirm the target project shown in the dialog header.",
      "Review the imported tasks and dates on the interactive Gantt chart.",
    ],
    tip: "You can also enter or edit task dates directly inside the app without touching Excel.",
    guideSectionId: "scheduling",
  },
  scheduling_reimport_excel: {
    title: "Re-import Excel",
    category: "Scheduling Action",
    whatItIs: "Upload an edited Designer Export spreadsheet to bulk-update existing task dates and progress without duplicating tasks.",
    howToUse: [
      "Export your current schedule first, then edit dates or progress in Excel.",
      "Click Re-import next to that schedule and select the updated file.",
      "Pixelcraft updates matching tasks cleanly while preserving your hierarchy.",
    ],
    tip: "Only re-import files originally exported from Pixelcraft so task IDs stay aligned.",
    guideSectionId: "scheduling",
  },
  scheduling_baseline: {
    title: "Schedule Baseline",
    category: "Scheduling Concept",
    whatItIs: "Preserves your originally committed start and finish dates alongside current live dates so delays are easy to spot.",
    howToUse: [
      "Set your initial planned start and end dates when first building the schedule.",
      "Update live dates as site realities shift while original commitments stay recorded.",
      "Review schedule variance to spot slipping trades early.",
    ],
    tip: "Keeping original dates visible helps explain client-driven delays clearly during site reviews.",
    guideSectionId: "scheduling",
  },
};
