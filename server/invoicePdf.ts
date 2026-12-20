import { Router, type Request, type Response } from "express";
import { asyncRoute } from "./_core/asyncRoute";
import PDFDocument from "pdfkit";
import { getDb } from "./db";
import { invoices, invoicePayments, users } from "../drizzle/schema";
import { eq, and } from "drizzle-orm";
import { authenticateRequest } from "./auth";
import { invoiceAmountToCents, summarizeInvoicePayments } from "./invoicePayments";

export const invoicePdfRouter = Router();

invoicePdfRouter.get("/api/invoices/:id/pdf", asyncRoute(async (req: Request, res: Response) => {
  try {
    // Auth
    let authUser: Awaited<ReturnType<typeof authenticateRequest>> | null = null;
    try { authUser = await authenticateRequest(req); } catch { /* not authed */ }
    if (!authUser) { res.status(401).json({ error: "Unauthorized" }); return; }

    const db = await getDb();
    if (!db) { res.status(503).json({ error: "Database unavailable" }); return; }

    const invoiceId = parseInt(req.params.id, 10);
    if (isNaN(invoiceId)) { res.status(400).json({ error: "Invalid invoice ID" }); return; }

    const [inv] = await db.select().from(invoices)
      .where(and(eq(invoices.id, invoiceId), eq(invoices.userId, authUser.id)))
      .limit(1);
    if (!inv) { res.status(404).json({ error: "Invoice not found" }); return; }

    const [user] = await db.select({
      name: users.name,
      email: users.email,
      businessName: users.businessName,
      businessPhone: users.businessPhone,
      businessAddress: users.businessAddress,
      businessWebsite: users.businessWebsite,
    }).from(users).where(eq(users.id, authUser.id)).limit(1);

    // Ledger rows decide what is still due. Legacy paid invoices with no rows
    // are treated as fully paid, matching every dashboard total.
    const payments = await db.select({ amountCents: invoicePayments.amountCents }).from(invoicePayments)
      .where(and(eq(invoicePayments.invoiceId, inv.id), eq(invoicePayments.userId, authUser.id)));
    const amountCents = invoiceAmountToCents(inv.amount);
    let paymentSummary = summarizeInvoicePayments(amountCents, payments);
    if (inv.status === "paid" && payments.length === 0) {
      paymentSummary = { amountCents, paidCents: amountCents, balanceCents: 0, state: "paid" };
    }
    let lineItems: Array<{ description: string; qty: number; unitPrice: number }> = [];
    if (inv.lineItems) {
      try {
        const parsed = JSON.parse(inv.lineItems);
        if (Array.isArray(parsed)) {
          lineItems = parsed
            .map((item: { description?: unknown; qty?: unknown; unitPrice?: unknown }) => ({
              description: String(item?.description ?? "").trim(),
              qty: Number(item?.qty),
              unitPrice: Number(item?.unitPrice),
            }))
            .filter(item => item.description && Number.isFinite(item.qty) && item.qty > 0 && Number.isFinite(item.unitPrice) && item.unitPrice >= 0);
        }
      } catch { lineItems = []; }
    }

    // ── PDF Generation ──────────────────────────────────────────────────────
    const doc = new PDFDocument({ margin: 0, size: "A4" });
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => {
      const pdf = Buffer.concat(chunks);
      // Sanitize the filename to prevent Content-Disposition header injection.
      // Strip any character that is not alphanumeric, hyphen, or underscore.
      const rawName = String(inv.invoiceNumber || inv.id).replace(/[^a-zA-Z0-9\-_]/g, "_");
      const filename = `invoice-${rawName}.pdf`;
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
      res.setHeader("Content-Length", pdf.length);
      res.end(pdf);
    });

    const W = doc.page.width;   // 595.28
    const H = doc.page.height;  // 841.89
    const MARGIN = 48;
    const CONTENT_W = W - MARGIN * 2;

    const AMBER = "#E8A020";
    const DARK  = "#18181B";
    const GRAY  = "#71717A";
    const LIGHT = "#F4F4F5";
    const BORDER = "#E4E4E7";
    const WHITE  = "#FFFFFF";

    // ── Background ──────────────────────────────────────────────────────────
    doc.rect(0, 0, W, H).fill(WHITE);

    // ── Top accent bar ──────────────────────────────────────────────────────
    doc.rect(0, 0, W, 5).fill(AMBER);

    // ── Header section ──────────────────────────────────────────────────────
    const headerY = 28;

    // Logo square
    doc.roundedRect(MARGIN, headerY, 36, 36, 6).fill(AMBER);
    doc.fontSize(18).font("Helvetica-Bold").fillColor(WHITE)
      .text("T", MARGIN, headerY + 9, { width: 36, align: "center" });

    // Business name
    const bizName = user?.businessName || user?.name || "Business";
    doc.fontSize(16).font("Helvetica-Bold").fillColor(DARK)
      .text(bizName, MARGIN + 46, headerY + 2, { width: 200 });

    // Business contact info
    let contactY = headerY + 22;
    if (user?.email) {
      doc.fontSize(9).font("Helvetica").fillColor(GRAY)
        .text(user.email, MARGIN + 46, contactY);
      contactY += 12;
    }
    if (user?.businessPhone) {
      doc.fontSize(9).font("Helvetica").fillColor(GRAY)
        .text(user.businessPhone, MARGIN + 46, contactY);
      contactY += 12;
    }
    if (user?.businessWebsite) {
      doc.fontSize(9).font("Helvetica").fillColor(GRAY)
        .text(user.businessWebsite, MARGIN + 46, contactY);
    }

    // "INVOICE" label (right side)
    doc.fontSize(28).font("Helvetica-Bold").fillColor(AMBER)
      .text("INVOICE", MARGIN, headerY + 2, { width: CONTENT_W, align: "right" });

    // Invoice meta (right side)
    const metaStartY = headerY + 38;
    const metaRightX = W - MARGIN - 160;
    const metaW = 160;

    const metaItems: { label: string; value: string; highlight?: boolean }[] = [
      { label: "Invoice #", value: inv.invoiceNumber || String(inv.id) },
      { label: "Date", value: new Date(inv.createdAt).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" }) },
    ];
    if (inv.dueDate) {
      metaItems.push({ label: "Due Date", value: new Date(inv.dueDate).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" }) });
    }
    const statusLabel = inv.status.charAt(0).toUpperCase() + inv.status.slice(1);
    const statusColor = inv.status === "paid" ? "#059669" : inv.status === "overdue" ? "#DC2626" : AMBER;
    metaItems.push({ label: "Status", value: statusLabel, highlight: true });

    let mY = metaStartY;
    for (const item of metaItems) {
      doc.fontSize(8).font("Helvetica").fillColor(GRAY)
        .text(item.label, metaRightX, mY, { width: 60 });
      if (item.highlight) {
        doc.fontSize(9).font("Helvetica-Bold").fillColor(statusColor)
          .text(item.value, metaRightX + 65, mY, { width: 95, align: "right" });
      } else {
        doc.fontSize(9).font("Helvetica-Bold").fillColor(DARK)
          .text(item.value, metaRightX + 65, mY, { width: 95, align: "right" });
      }
      mY += 16;
    }

    // ── Divider ──────────────────────────────────────────────────────────────
    const divY = Math.max(headerY + 72, mY + 8);
    doc.moveTo(MARGIN, divY).lineTo(W - MARGIN, divY)
      .strokeColor(BORDER).lineWidth(1).stroke();

    // ── Bill To section ──────────────────────────────────────────────────────
    const billY = divY + 20;
    doc.fontSize(8).font("Helvetica-Bold").fillColor(GRAY)
      .text("BILL TO", MARGIN, billY, { characterSpacing: 1 });
    doc.fontSize(13).font("Helvetica-Bold").fillColor(DARK)
      .text(inv.clientName, MARGIN, billY + 14);
    if (inv.clientEmail) {
      doc.fontSize(10).font("Helvetica").fillColor(GRAY)
        .text(inv.clientEmail, MARGIN, billY + 30);
    }

    // ── Line Items Table ──────────────────────────────────────────────────────
    const tableY = billY + 60;
    const colDesc = MARGIN;
    const colQty = MARGIN + 380;
    const colAmt = W - MARGIN - 80;
    const colAmtW = 80;

    // Table header background
    doc.rect(MARGIN, tableY, CONTENT_W, 26).fill(LIGHT);

    // Table header text
    doc.fontSize(8).font("Helvetica-Bold").fillColor(GRAY);
    doc.text("DESCRIPTION", colDesc + 10, tableY + 9);
    doc.text("QTY", colQty, tableY + 9, { width: 40, align: "center" });
    doc.text("AMOUNT", colAmt, tableY + 9, { width: colAmtW, align: "right" });

    // Table header bottom border
    doc.moveTo(MARGIN, tableY + 26).lineTo(W - MARGIN, tableY + 26)
      .strokeColor(BORDER).lineWidth(0.5).stroke();

    // Rows: itemized lines when present, otherwise one service line.
    const rows = lineItems.length > 0
      ? lineItems.map(item => ({
          description: item.description,
          qty: item.qty,
          amount: Math.round(item.qty * item.unitPrice * 100) / 100,
        }))
      : [{
          description: inv.service || "Professional Services",
          qty: 1,
          amount: amountCents / 100,
        }];

    let rowY = tableY + 38;
    for (const row of rows) {
      if (rowY > H - 150) {
        doc.addPage();
        rowY = 48;
      }
      doc.fontSize(10).font("Helvetica").fillColor(DARK)
        .text(row.description, colDesc + 10, rowY, { width: 340, height: 24, ellipsis: true });
      doc.fontSize(11).font("Helvetica").fillColor(DARK)
        .text(String(row.qty), colQty, rowY, { width: 40, align: "center" });
      doc.fontSize(11).font("Helvetica-Bold").fillColor(DARK)
        .text(`$${row.amount.toFixed(2)}`, colAmt, rowY, { width: colAmtW, align: "right" });
      doc.moveTo(MARGIN, rowY + 24).lineTo(W - MARGIN, rowY + 24)
        .strokeColor(BORDER).lineWidth(0.5).stroke();
      rowY += 32;
    }
    const rowBottomY = rowY - 8;

    // ── Totals ────────────────────────────────────────────────────────────────
    let totalY = rowBottomY + 12;
    const totalLines: Array<{ label: string; value: string }> = [];
    if (paymentSummary.paidCents > 0) {
      totalLines.push({ label: "Invoice Total", value: `$${(amountCents / 100).toFixed(2)}` });
      totalLines.push({ label: "Paid to Date", value: `-$${(paymentSummary.paidCents / 100).toFixed(2)}` });
    }
    const boxY = totalY + totalLines.length * 16 - 4;
    if (boxY > H - 130) {
      doc.addPage();
      totalY = 60;
    }
    const finalBoxY = totalY + totalLines.length * 16 - 4;
    doc.rect(W - MARGIN - 210, finalBoxY, 210, 40).fill(LIGHT);
    for (const line of totalLines) {
      doc.fontSize(10).font("Helvetica").fillColor(GRAY)
        .text(line.label, W - MARGIN - 200, totalY + 2, { width: 110 });
      doc.fontSize(10).font("Helvetica").fillColor(DARK)
        .text(line.value, W - MARGIN - 95, totalY + 2, { width: 85, align: "right" });
      totalY += 16;
    }
    const dueLabel = paymentSummary.paidCents > 0 ? "BALANCE DUE" : "TOTAL DUE";
    doc.fontSize(10).font("Helvetica-Bold").fillColor(GRAY)
      .text(dueLabel, W - MARGIN - 200, finalBoxY + 12, { width: 110 });
    doc.fontSize(18).font("Helvetica-Bold").fillColor(AMBER)
      .text(`$${(paymentSummary.balanceCents / 100).toFixed(2)}`, W - MARGIN - 95, finalBoxY + 8, { width: 85, align: "right" });
    const totalBottom = finalBoxY + 40;

    // ── Notes ─────────────────────────────────────────────────────────────────
    if (inv.notes) {
      let notesY = totalBottom + 16;
      if (notesY > H - 140) {
        doc.addPage();
        notesY = 48;
      }
      doc.fontSize(8).font("Helvetica-Bold").fillColor(GRAY)
        .text("NOTES", MARGIN, notesY, { characterSpacing: 1 });
      doc.rect(MARGIN, notesY + 14, CONTENT_W, 1).fill(BORDER);
      doc.fontSize(10).font("Helvetica").fillColor(DARK)
        .text(inv.notes, MARGIN, notesY + 22, { width: CONTENT_W, lineGap: 3 });
    }

    // ── Footer ────────────────────────────────────────────────────────────────
    doc.rect(0, H - 44, W, 44).fill(LIGHT);
    doc.moveTo(0, H - 44).lineTo(W, H - 44).strokeColor(BORDER).lineWidth(0.5).stroke();
    doc.fontSize(9).font("Helvetica").fillColor(GRAY)
      .text("Thank you for your business!", MARGIN, H - 28, { width: CONTENT_W / 2 });
    if (user?.businessWebsite) {
      doc.fontSize(9).font("Helvetica").fillColor(GRAY)
        .text(user.businessWebsite, MARGIN, H - 28, { width: CONTENT_W, align: "right" });
    }
    // Bottom accent bar
    doc.rect(0, H - 5, W, 5).fill(AMBER);

    doc.end();
  } catch (err) {
    console.error("[InvoicePDF] Error:", err);
    if (!res.headersSent) res.status(500).json({ error: "Failed to generate PDF" });
  }
}));
